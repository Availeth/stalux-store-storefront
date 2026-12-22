import "server-only"
import { createHash, randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { MAX_LINE_QUANTITY } from "../util/cart-quantity"
import { usStateCode } from "../util/us-states"
import { paymentBlocker } from "./readiness"
import { shippingAddressError } from "../util/shipping"
import {
  availableQuantity,
  paypalProvider,
  region,
  shippingOption,
} from "./catalog"
import {
  CommerceError,
  Connection,
  database,
  one,
  requireRecord,
  rows,
  transaction,
} from "./db"
import { Address, getRates, Quote, SourcedItem } from "./shippo"

export type Cart = {
  id: string
  customer_id: string | null
  email: string | null
  shipping_address: Address | null
  billing_address: Address | null
  promo_code: string | null
  version: number
  quote: Quote | null
  selected: boolean
}
export type Totals = {
  subtotal: number
  shipping: number
  tax: number
  discount: number
  total: number
}
export type PaymentSnapshot = {
  customerId: string | null
  email: string
  shipping: Address
  billing: Address
  quote: Quote
  items: (SourcedItem & { line_id: string })[]
  totals: Totals
}

export async function requireCartCookie(id: string) {
  if ((await cookies()).get("stalux_cart")?.value !== id)
    throw new CommerceError("Your cart session has expired", 404)
}

export const loadCart = async (
  id: string,
  db: Connection = database(),
  lock = false
) =>
  requireRecord(
    await one<Cart>(
      `select * from commerce.carts where id=$1${lock ? " for update" : ""}`,
      [id],
      db
    ),
    "Cart"
  )

export function cartItems(id: string, db: Connection = database()) {
  return rows<SourcedItem & { line_id: string }>(
    `
    select i.id,i.title,p.title product_title,p.handle product_handle,i.part_number,
      case when p.published and i.active then i.price_cents end price_cents,
      i.supplier_id,s.name supplier_name,coalesce(i.origin_override,s.origin) origin,i.parcel,ci.quantity,ci.id line_id,
      case when p.published and i.active then (${availableQuantity}) else 0 end available,
      p.display->>'thumbnail' thumbnail
    from commerce.cart_items ci join commerce.items i on i.id=ci.item_id
    join commerce.products p on p.id=i.product_id left join commerce.suppliers s on s.id=i.supplier_id
    where ci.cart_id=$1 order by i.id`,
    [id],
    db
  )
}

function fingerprint(items: SourcedItem[], address: Address | null) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        process.env.SHIPPO_API_TOKEN?.startsWith("shippo_live_")
          ? "live"
          : "test",
        address,
        items.map((item) => [
          item.id,
          item.supplier_id,
          item.origin,
          item.parcel,
          item.quantity,
        ]),
      ])
    )
    .digest("hex")
}

export function currentQuote(cart: Cart, items: SourcedItem[]) {
  const quote = cart.quote
  return quote &&
    quote.expires > Date.now() &&
    quote.version === cart.version &&
    quote.fingerprint === fingerprint(items, cart.shipping_address)
    ? quote
    : null
}

async function activePromotion(code: string | null, db: Connection) {
  return code
    ? one<{ kind: "fixed" | "percent"; amount: number }>(
        `select kind,amount from commerce.promotions where code=$1 and active
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())`,
        [code],
        db
      )
    : undefined
}

export async function calculateTotals(
  cart: Cart,
  items: SourcedItem[],
  shipping: number,
  db: Connection = database()
): Promise<Totals> {
  const subtotal = items.reduce(
    (sum, item) => sum + (item.price_cents ?? 0) * item.quantity,
    0
  )
  const promotion = await activePromotion(cart.promo_code, db)
  const discount = promotion
    ? Math.min(
        subtotal,
        promotion.kind === "fixed"
          ? promotion.amount
          : Math.round((subtotal * promotion.amount) / 10000)
      )
    : 0
  return {
    subtotal,
    shipping,
    tax: 0,
    discount,
    total: subtotal - discount + shipping,
  }
}

export function displayLines(items: PaymentSnapshot["items"]) {
  return items.map((item) => {
    const price = (item.price_cents ?? 0) / 100
    return {
      id: item.line_id,
      title: item.product_title,
      variant_title: item.title,
      thumbnail: item.thumbnail,
      quantity: item.quantity,
      unit_price: price,
      original_unit_price: price,
      subtotal: price * item.quantity,
      total: price * item.quantity,
      original_total: price * item.quantity,
      product_title: item.product_title,
      product_handle: item.product_handle,
      variant_id: item.id,
      variant: {
        id: item.id,
        title: item.title,
        manage_inventory: true,
        allow_backorder: false,
        inventory_quantity: item.available,
        options: [],
        product: { handle: item.product_handle },
      },
      product: { handle: item.product_handle, title: item.product_title },
      metadata: { manufacturer_part_number: item.part_number },
    }
  })
}

export function displayTotals(totals: Totals) {
  return {
    subtotal: totals.subtotal / 100,
    item_total: totals.subtotal / 100,
    item_subtotal: totals.subtotal / 100,
    shipping_total: totals.shipping / 100,
    shipping_subtotal: totals.shipping / 100,
    tax_total: totals.tax / 100,
    discount_total: totals.discount / 100,
    discount_subtotal: totals.discount / 100,
    total: totals.total / 100,
    original_total: totals.total / 100,
  }
}

export async function displayCart(id: string) {
  const cart = await loadCart(id)
  const [items, payment] = await Promise.all([
    cartItems(id),
    one<{
      paypal_order_id: string | null
      status: string
      snapshot: PaymentSnapshot
      expired: boolean
    }>(
      "select paypal_order_id,status,snapshot,expires_at<=now() expired from commerce.payments where cart_id=$1 and status<>'released'",
      [id]
    ),
  ])
  if (payment?.status === "paid" || payment?.status === "reversed")
    throw new CommerceError("Cart has already completed", 404)
  const quote = currentQuote(cart, items)
  // A payment in progress uses its saved total, including any tax from before
  // tax collection was removed. This also covers a retried order creation.
  const activePayment =
    payment &&
    (payment.status === "capturing" ||
      (["creating", "ready"].includes(payment.status) && !payment.expired))
      ? payment
      : null
  const totals =
    activePayment?.snapshot.totals ??
    (await calculateTotals(cart, items, cart.selected ? quote?.cents ?? 0 : 0))
  return {
    ...displayTotals(totals),
    id: cart.id,
    metadata: {
      payment_blocker: activePayment ? null : paymentBlocker(),
      quote_expires: activePayment ? null : quote?.expires,
    },
    currency_code: "usd",
    region_id: region.id,
    region,
    customer_id: cart.customer_id,
    email: cart.email,
    shipping_address: cart.shipping_address,
    billing_address: cart.billing_address,
    items: displayLines(activePayment?.snapshot.items ?? items),
    promotions: cart.promo_code ? [{ code: cart.promo_code }] : [],
    shipping_methods:
      activePayment || (cart.selected && quote)
        ? [
            {
              id: shippingOption.id,
              shipping_option_id: shippingOption.id,
              name:
                Array.from(
                  new Set(
                    (activePayment?.snapshot.quote ?? quote)?.lines
                      .map((line) => line.service)
                      .filter(Boolean)
                  )
                ).join(" + ") || shippingOption.name,
              amount: totals.shipping / 100,
            },
          ]
        : [],
    payment_collection: activePayment?.paypal_order_id
      ? {
          id: cart.id,
          payment_sessions: [
            {
              id: activePayment.paypal_order_id,
              provider_id: paypalProvider,
              status: "pending",
              data: {
                order_id: activePayment.paypal_order_id,
                intent: "CAPTURE",
              },
            },
          ],
        }
      : null,
  }
}

export async function createCart(customerId: string | null) {
  const id = randomUUID()
  await database().query(
    "insert into commerce.carts(id,customer_id) values($1,$2)",
    [id, customerId]
  )
  return { cart: { id, region_id: region.id } }
}

// Call while holding the cart row lock. Only pre-capture attempts may be cancelled through edits.
export async function releasePayment(id: string, db: Connection) {
  const attempt = await one<{
    id: string
    status: string
    snapshot: PaymentSnapshot
  }>(
    "select id,status,snapshot from commerce.payments where cart_id=$1 and status <> 'released' for update",
    [id],
    db
  )
  if (!attempt) return
  if (["capturing", "paid", "reversed"].includes(attempt.status)) {
    throw new CommerceError(
      "This payment is being processed. Return to Payment to check its status",
      409
    )
  }
  for (const item of attempt.snapshot.items) {
    await db.query(
      "update commerce.items set reserved_quantity=reserved_quantity-$2 where id=$1",
      [item.id, item.quantity]
    )
  }
  await db.query("update commerce.payments set status='released' where id=$1", [
    attempt.id,
  ])
}

export function validateAddress(
  address: Address | null,
  options?: Parameters<typeof shippingAddressError>[1]
): Address {
  if (!address || address.country_code?.toLowerCase() !== "us")
    throw new CommerceError("Enter a complete US shipping address")
  const invalid = shippingAddressError(
    { ...address, country_code: "us" },
    options
  )
  if (invalid) throw new CommerceError(invalid)
  const province = usStateCode(address.province ?? "")
  if (!province) throw new CommerceError("Enter a valid US state")
  return {
    ...address,
    country_code: "us",
    province,
    postal_code: address.postal_code!.trim(),
  }
}

export async function changeCart(
  id: string,
  patch: {
    email?: string
    shipping_address?: Address
    billing_address?: Address
    promo_codes?: string[]
  }
) {
  await requireCartCookie(id)
  const changes = [
    "email",
    "shipping_address",
    "billing_address",
    "promo_codes",
  ].some((key) => key in patch)
  if (!changes) return { cart: await displayCart(id) }
  await transaction(async (db) => {
    const cart = await loadCart(id, db, true)
    const shipping = patch.shipping_address
      ? validateAddress(patch.shipping_address)
      : cart.shipping_address
    const billing = patch.billing_address
      ? validateAddress(patch.billing_address)
      : cart.billing_address
    const email = patch.email?.trim().toLowerCase() ?? cart.email
    if (email && !/^\S+@[^\s@]+\.\S+$/.test(email))
      throw new CommerceError("Enter a valid email address")
    const code = patch.promo_codes
      ? patch.promo_codes[0]?.trim().toUpperCase() || null
      : cart.promo_code
    if (patch.promo_codes?.length && !(await activePromotion(code, db)))
      throw new CommerceError("This promotion code is unavailable")
    await releasePayment(id, db)
    await db.query(
      `update commerce.carts set email=$2,shipping_address=$3,billing_address=$4,promo_code=$5,
      version=version+1,quote=null,selected=false where id=$1`,
      [id, email, shipping, billing, code]
    )
  })
  return { cart: await displayCart(id) }
}

export async function changeLine(
  id: string,
  change: { variantId?: string; lineId?: string; quantity: number }
) {
  await requireCartCookie(id)
  const { variantId, lineId, quantity } = change
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 0 ||
    quantity > MAX_LINE_QUANTITY ||
    (variantId && !quantity)
  ) {
    throw new CommerceError("Enter a valid quantity")
  }
  await transaction(async (db) => {
    await loadCart(id, db, true)
    await releasePayment(id, db)
    const line = await one<{ item_id: string; quantity: number }>(
      "select item_id,quantity from commerce.cart_items where cart_id=$1 and (id=$2 or item_id=$3)",
      [id, lineId ?? null, variantId ?? null],
      db
    )
    const itemId = variantId ?? line?.item_id
    if (!itemId) throw new CommerceError("Item is unavailable", 404)
    // Adds are incremental. Editing a cart line replaces its quantity.
    const inCart = variantId ? line?.quantity ?? 0 : 0
    const next = quantity + inCart
    if (!next)
      await db.query(
        "delete from commerce.cart_items where cart_id=$1 and item_id=$2",
        [id, itemId]
      )
    else {
      const item = await one<{ available: number }>(
        `select (${availableQuantity}) available from commerce.items i
        join commerce.products p on p.id=i.product_id where i.id=$1 and i.active and p.published`,
        [itemId],
        db
      )
      if (next > MAX_LINE_QUANTITY)
        throw new CommerceError(
          `You can order up to ${MAX_LINE_QUANTITY} units of this item.`
        )
      if (!item || next > item.available) {
        const remaining = (item?.available ?? 0) - inCart
        if (inCart && remaining === 0)
          throw new CommerceError(
            "All available units are already in your cart."
          )
        if (inCart && remaining > 0)
          throw new CommerceError(
            `You can add ${remaining} more ${
              remaining === 1 ? "unit" : "units"
            } to your cart.`
          )
        throw new CommerceError(
          "There is insufficient stock for this quantity. Please review your cart."
        )
      }
      await db.query(
        `insert into commerce.cart_items(id,cart_id,item_id,quantity) values($1,$2,$3,$4)
        on conflict(cart_id,item_id) do update set quantity=excluded.quantity`,
        [randomUUID(), id, itemId, next]
      )
    }
    await db.query(
      "update commerce.carts set version=version+1,quote=null,selected=false where id=$1",
      [id]
    )
  })
  return { cart: { id } }
}

export async function quoteCart(id: string) {
  await requireCartCookie(id)
  const [cart, items] = await Promise.all([loadCart(id), cartItems(id)])
  const destination = validateAddress(cart.shipping_address)
  const existing = currentQuote(cart, items)
  if (!items.length || items.some((item) => item.available < item.quantity))
    throw new CommerceError("Supplier availability changed. Review your cart")
  if (existing) return existing
  const lines = await getRates(items, destination)
  const quote: Quote = {
    version: cart.version,
    fingerprint: fingerprint(items, destination),
    expires: Date.now() + 10 * 60 * 1000,
    lines,
    cents: lines.reduce((sum, line) => sum + line.unitCents * line.quantity, 0),
  }
  return transaction(async (db) => {
    const latest = await loadCart(id, db, true)
    const latestItems = await cartItems(id, db)
    if (
      latestItems.some((item) => item.available < item.quantity) ||
      latest.version !== cart.version ||
      fingerprint(latestItems, latest.shipping_address) !== quote.fingerprint
    ) {
      throw new CommerceError("Cart changed. Refresh shipping rates", 409)
    }
    const saved = currentQuote(latest, latestItems)
    if (saved) return saved
    await db.query(
      "update commerce.carts set quote=$2,selected=false where id=$1",
      [id, quote]
    )
    return quote
  })
}

export async function chooseShipping(id: string, optionId: string) {
  await requireCartCookie(id)
  if (optionId !== shippingOption.id)
    throw new CommerceError("Choose a valid carrier rate")
  await transaction(async (db) => {
    const cart = await loadCart(id, db, true)
    const items = await cartItems(id, db)
    if (
      items.some((item) => item.available < item.quantity) ||
      !currentQuote(cart, items)
    )
      throw new CommerceError("Refresh shipping rates before continuing")
    if (!cart.selected)
      await db.query("update commerce.carts set selected=true where id=$1", [
        id,
      ])
  })
  return { cart: await displayCart(id) }
}
