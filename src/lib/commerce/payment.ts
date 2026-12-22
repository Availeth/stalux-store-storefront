import "server-only"
import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import {
  calculateTotals,
  cartItems,
  currentQuote,
  loadCart,
  PaymentSnapshot,
  releasePayment,
  requireCartCookie,
  validateAddress,
} from "./cart"
import {
  CommerceError,
  Connection,
  database,
  one,
  requireRecord,
  rows,
  transaction,
} from "./db"
import {
  capturePayPalOrder,
  createPayPalOrder,
  getPayPalOrder,
  PayPalOrder,
  formattedCents,
  checkPayPalWebhook,
} from "./paypal"
import { paymentBlocker } from "./readiness"
import { centsFromDecimal, validParcel } from "./shippo"

type Attempt = {
  id: string
  cart_id: string
  paypal_order_id: string | null
  status: string
  snapshot: PaymentSnapshot
  expires_at: Date
}
const expires = (attempt: Attempt) => new Date(attempt.expires_at).getTime()
const activeAttempt = (cartId: string, db: Connection = database()) =>
  one<Attempt>(
    "select * from commerce.payments where cart_id=$1 and status<>'released'",
    [cartId],
    db
  )

export async function beginPayment(id: string) {
  await requireCartCookie(id)
  // Never wait for provider I/O while holding a cart or inventory lock.
  if (process.env.VERCEL_ENV === "production" && !paymentBlocker()) {
    await checkPayPalWebhook()
  }
  const attempt = await transaction(async (db) => {
    const cart = await loadCart(id, db, true)
    const existing = await activeAttempt(id, db)
    if (
      existing &&
      (["capturing", "paid", "reversed"].includes(existing.status) ||
        expires(existing) > Date.now())
    )
      return existing
    const blocked = paymentBlocker()
    if (blocked) throw new CommerceError(blocked, 503)
    if (existing) await releasePayment(id, db)
    const shipping = validateAddress(cart.shipping_address)
    const billing = validateAddress(cart.billing_address)
    if (!cart.email) throw new CommerceError("Enter your contact email")
    await db.query(
      `select i.id from commerce.items i join commerce.cart_items ci on ci.item_id=i.id
      where ci.cart_id=$1 order by i.id for update of i`,
      [id]
    )
    const items = await cartItems(id, db)
    const quote = currentQuote(cart, items)
    if (!cart.selected || !quote || !items.length)
      throw new CommerceError("Select a current shipping rate before paying")
    if (
      items.some(
        (item) =>
          item.available < item.quantity ||
          !validParcel(item.parcel) ||
          !item.price_cents ||
          !item.origin
      )
    ) {
      throw new CommerceError(
        "There is no longer enough stock for one or more products"
      )
    }
    const totals = await calculateTotals(cart, items, quote.cents, db)
    if (!Number.isSafeInteger(totals.total) || totals.total <= 0)
      throw new CommerceError("Contact us for a quote for this order")
    const snapshot: PaymentSnapshot = {
      customerId: cart.customer_id,
      email: cart.email,
      shipping,
      billing,
      items,
      quote,
      totals,
    }
    for (const item of items) {
      await db.query(
        "update commerce.items set reserved_quantity=reserved_quantity+$2 where id=$1",
        [item.id, item.quantity]
      )
    }
    return requireRecord(
      await one<Attempt>(
        `insert into commerce.payments(id,cart_id,status,snapshot,expires_at)
      values($1,$2,'creating',$3,now()+interval '15 minutes') returning *`,
        [randomUUID(), id, snapshot],
        db
      ),
      "Payment"
    )
  })
  if (attempt.paypal_order_id) return attempt
  if (attempt.status !== "creating")
    throw new CommerceError("This checkout cannot start a new PayPal payment")
  const provider = await createPayPalOrder(
    attempt.id,
    attempt.snapshot.totals.total,
    attempt.snapshot.shipping
  )
  if (!provider.id)
    throw new CommerceError("PayPal did not return an order reference", 502)
  return requireRecord(
    await one<Attempt>(
      `update commerce.payments set paypal_order_id=$2,status='ready'
    where id=$1 and status in ('creating','ready') and (paypal_order_id is null or paypal_order_id=$2) returning *`,
      [attempt.id, provider.id]
    ),
    "Payment. Your checkout may have changed"
  )
}

function matchingCapture(attempt: Attempt, order: PayPalOrder) {
  const units = order.purchase_units ?? []
  const unit = units[0]
  const captures = unit?.payments?.captures ?? []
  if (
    order.id !== attempt.paypal_order_id ||
    units.length !== 1 ||
    unit.reference_id !== attempt.id
  ) {
    throw new CommerceError("PayPal order reference does not match", 409)
  }
  if (!captures.length) {
    if (
      order.status === "APPROVED" &&
      (unit.amount?.currency_code !== "USD" ||
        centsFromDecimal(unit.amount.value) !== attempt.snapshot.totals.total)
    ) {
      throw new CommerceError("PayPal approval amount does not match", 409)
    }
    return undefined
  }
  const capture = captures[0]
  if (
    captures.length !== 1 ||
    capture.amount.currency_code !== "USD" ||
    centsFromDecimal(capture.amount.value) !== attempt.snapshot.totals.total
  ) {
    throw new CommerceError("PayPal capture amount does not match", 409)
  }
  return capture
}

async function finalize(attempt: Attempt, order: PayPalOrder) {
  const capture = matchingCapture(attempt, order)
  if (
    !capture ||
    capture.status !== "COMPLETED" ||
    order.status !== "COMPLETED"
  )
    return undefined
  return transaction(async (db) => {
    await loadCart(attempt.cart_id, db, true)
    const existing = await one<{ id: string }>(
      "select id from commerce.orders where payment_id=$1",
      [attempt.id],
      db
    )
    if (existing) return existing
    const current = requireRecord(
      await activeAttempt(attempt.cart_id, db),
      "Payment"
    )
    if (current.id !== attempt.id || current.status !== "capturing")
      throw new CommerceError("Payment requires review", 409)
    const id = randomUUID()
    const { items, customerId, email, totals, shipping } = attempt.snapshot
    const saved = requireRecord(
      await one<{ id: string; display_id: string }>(
        `insert into commerce.orders
      (id,customer_id,guest_cart_id,email,payment_id,paypal_order_id,capture_id,total_cents,snapshot)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id,display_id`,
        [
          id,
          customerId,
          attempt.cart_id,
          email,
          attempt.id,
          order.id,
          capture.id,
          totals.total,
          attempt.snapshot,
        ],
        db
      ),
      "Order"
    )
    const bySupplier = new Map<string, typeof items>()
    for (const item of items) {
      await db.query(
        `update commerce.items set reserved_quantity=reserved_quantity-$2,
        confirmed_quantity=greatest(confirmed_quantity-$2,0) where id=$1`,
        [item.id, item.quantity]
      )
      const supplier = item.supplier_id!
      bySupplier.set(supplier, [...(bySupplier.get(supplier) ?? []), item])
    }
    for (const [supplierId, lines] of Array.from(bySupplier)) {
      await db.query(
        `insert into commerce.purchase_orders(id,order_id,supplier_id,supplier_snapshot,items)
        select $1,$2,id,jsonb_build_object('name',name,'contact_email',contact_email,'destination',$4::jsonb),$5
        from commerce.suppliers where id=$3`,
        [
          randomUUID(),
          id,
          supplierId,
          JSON.stringify(shipping),
          JSON.stringify(lines),
        ]
      )
    }
    await db.query(
      "update commerce.payments set status='paid',capture_id=$2 where id=$1",
      [attempt.id, capture.id]
    )
    await db.query(
      "insert into commerce.outbox(id,kind,payload) values($1,'order_confirmation',$2)",
      [
        `order-${id}`,
        {
          to: email,
          subject: `Stalux order #${saved.display_id}`,
          text: [
            `We received your payment for Stalux order #${saved.display_id}.`,
            ...items.map(
              (item) =>
                `${item.quantity} × ${item.product_title}` +
                (item.part_number ? ` (${item.part_number})` : "")
            ),
            `Subtotal $${formattedCents(totals.subtotal)}`,
            `Discount $${formattedCents(totals.discount)}`,
            `Shipping $${formattedCents(totals.shipping)}`,
            ...(totals.tax ? [`Tax $${formattedCents(totals.tax)}`] : []),
            `Paid via PayPal · USD $${formattedCents(totals.total)}`,
            "We'll email you when each shipment is dispatched.",
            "For help, email request@staluxautomation.com with your order number.",
          ].join("\n"),
        },
      ]
    )
    return saved
  })
}

export async function completePayment(id: string) {
  await requireCartCookie(id)
  const attempt = await transaction(async (db) => {
    await loadCart(id, db, true)
    const active = requireRecord(await activeAttempt(id, db), "Payment")
    if (active.status === "ready" && expires(active) > Date.now()) {
      await db.query(
        "update commerce.payments set status='capturing' where id=$1",
        [active.id]
      )
      active.status = "capturing"
    }
    if (
      !active.paypal_order_id ||
      !["capturing", "paid", "reversed"].includes(active.status)
    ) {
      throw new CommerceError(
        "Return to Payment to renew your PayPal session",
        409
      )
    }
    return active
  })
  let saved = await one<{ id: string }>(
    "select id from commerce.orders where payment_id=$1",
    [attempt.id]
  )
  if (!saved) {
    const order = await getPayPalOrder(attempt.paypal_order_id!)
    const existing = matchingCapture(attempt, order)
    if (
      existing?.status === "DENIED" ||
      existing?.status === "DECLINED" ||
      existing?.status === "FAILED" ||
      order.status === "VOIDED"
    ) {
      await abandonCapture(attempt)
      throw new CommerceError(
        "PayPal declined the payment. Restart checkout",
        402
      )
    }
    if (!existing && order.status !== "APPROVED")
      throw new CommerceError("Approve the order in PayPal to continue", 409)
    saved =
      (await finalize(
        attempt,
        existing ? order : await capturePayPalOrder(order.id, attempt.id)
      )) ?? undefined
  }
  const confirmed = requireRecord(
    saved,
    "Payment confirmation. PayPal may still be processing the charge"
  )
  const jar = await cookies()
  jar.set("stalux_receipt", id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 86400,
    path: "/",
  })
  return {
    type: "order",
    order: { id: confirmed.id, shipping_address: { country_code: "us" } },
  }
}

async function abandonCapture(attempt: Attempt) {
  await transaction(async (db) => {
    await loadCart(attempt.cart_id, db, true)
    const current = await activeAttempt(attempt.cart_id, db)
    if (current?.id !== attempt.id || current.status !== "capturing") return
    await db.query("update commerce.payments set status='ready' where id=$1", [
      current.id,
    ])
    await releasePayment(attempt.cart_id, db)
  })
}

export async function reconcilePayPalOrder(paypalOrderId: string) {
  const attempt = await one<Attempt>(
    "select * from commerce.payments where paypal_order_id=$1 and status='capturing'",
    [paypalOrderId]
  )
  if (!attempt) return
  const order = await getPayPalOrder(paypalOrderId)
  const capture = matchingCapture(attempt, order)
  if (capture?.status === "COMPLETED") await finalize(attempt, order)
  else if (
    !capture &&
    order.status === "APPROVED" &&
    expires(attempt) < Date.now() - 120000 &&
    expires(attempt) > Date.now() - 4 * 3600000
  ) {
    await finalize(attempt, await capturePayPalOrder(order.id, attempt.id))
  } else if (
    ["DENIED", "DECLINED", "FAILED"].includes(capture?.status ?? "") ||
    order.status === "VOIDED" ||
    (!capture &&
      ["CREATED", "PAYER_ACTION_REQUIRED"].includes(order.status) &&
      expires(attempt) < Date.now() - 120000)
  ) {
    await abandonCapture(attempt)
  }
}

export async function recoverPayments() {
  const attempts = await rows<Attempt>(`select * from commerce.payments
    where status in ('creating','ready','capturing') and expires_at<=now()
    order by expires_at limit 50`)
  return Promise.allSettled(
    attempts.map(async (attempt) => {
      if (attempt.status === "capturing" && attempt.paypal_order_id)
        return reconcilePayPalOrder(attempt.paypal_order_id)
      return transaction(async (db) => {
        await loadCart(attempt.cart_id, db, true)
        const active = await activeAttempt(attempt.cart_id, db)
        if (
          active?.id === attempt.id &&
          ["creating", "ready"].includes(active.status) &&
          expires(active) <= Date.now()
        ) {
          await releasePayment(attempt.cart_id, db)
        }
      })
    })
  )
}
