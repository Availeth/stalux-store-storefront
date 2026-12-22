import "server-only"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { verifiedCustomer } from "./auth"
import { displayLines, displayTotals, PaymentSnapshot } from "./cart"
import { paging, paypalProvider } from "./catalog"
import {
  CommerceError,
  Connection,
  database,
  one,
  requireRecord,
  rows,
  transaction,
} from "./db"
import { PayPalRefund, refundPayPalCapture } from "./paypal"
import { centsFromDecimal } from "./shippo"
import {
  canSetFulfillment,
  fulfillmentLabels,
  shipmentStatus,
  type FulfillmentStatus,
} from "./fulfillment"

export type Order = {
  id: string
  display_id: string
  created_at: Date
  email: string
  customer_id: string | null
  capture_id: string | null
  paypal_order_id: string | null
  total_cents: string
  status: string
  fulfillment_override: FulfillmentStatus | null
  snapshot: PaymentSnapshot | { legacy: Record<string, unknown> }
}
type Shipment = {
  id: string
  purchase_order_id: string
  created_at: Date
  carrier: string
  tracking_number: string
  items: Record<string, number>
}
type PurchaseOrder = {
  id: string
  order_id: string
  status: string
  external_reference: string | null
  items: PaymentSnapshot["items"]
  declined: Record<string, number>
  supplier_snapshot: Record<string, unknown>
}
export type Refund = {
  id: string
  order_id: string
  amount_cents: string
  status: string
  provider_id: string | null
  reason: string
  created_at: Date
}

export function orderShipments(id: string) {
  return rows<Shipment>(
    `select s.* from commerce.shipments s
     join commerce.purchase_orders p on p.id=s.purchase_order_id
     where p.order_id=$1 order by s.created_at,s.id`,
    [id]
  )
}

export function orderFulfillment(order: Order, shipments: Shipment[]) {
  const shipped = shipments.reduce(
    (sum, shipment) =>
      sum +
      Object.values(shipment.items).reduce(
        (count, quantity) => count + quantity,
        0
      ),
    0
  )
  const automatic =
    "legacy" in order.snapshot
      ? String(order.snapshot.legacy.fulfillment_status || "not_fulfilled")
      : shipmentStatus(
          order.snapshot.items.reduce((sum, item) => sum + item.quantity, 0),
          shipped
        )
  return { automatic, status: order.fulfillment_override ?? automatic, shipped }
}

export async function updateOrderFulfillment(
  id: string,
  status: string,
  previous: string,
  actor: string
) {
  if (status !== "automatic" && !Object.hasOwn(fulfillmentLabels, status))
    throw new CommerceError("Choose a valid fulfillment status")

  return transaction(async (db) => {
    const order = requireRecord(
      await one<Pick<Order, "status" | "fulfillment_override">>(
        "select status,fulfillment_override from commerce.orders where id=$1 for update",
        [id],
        db
      ),
      "Order"
    )
    if ((order.fulfillment_override ?? "automatic") !== previous)
      throw new CommerceError(
        "Fulfillment changed. Reload the order and try again.",
        409
      )
    if (status === previous) return
    if (!canSetFulfillment(order.status, status))
      throw new CommerceError(
        "Review the customer payment before advancing fulfillment"
      )
    await db.query(
      "update commerce.orders set fulfillment_override=$2 where id=$1",
      [id, status === "automatic" ? null : status]
    )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,$2,$3)",
      [actor, `order.fulfillment.${status}`, id]
    )
  })
}

async function viewOrder(order: Order) {
  const shipments = await orderShipments(order.id)
  const fulfillment_status = orderFulfillment(order, shipments).status
  if ("legacy" in order.snapshot)
    return {
      ...order.snapshot.legacy,
      id: order.id,
      display_id: Number(order.display_id),
      fulfillment_status,
    }
  const { items, totals, shipping, billing } = order.snapshot
  return {
    ...displayTotals(totals),
    id: order.id,
    display_id: Number(order.display_id),
    email: order.email,
    currency_code: "usd",
    created_at: order.created_at,
    status: order.status === "cancelled" ? "canceled" : "completed",
    payment_status: order.status === "paid" ? "captured" : order.status,
    fulfillment_status,
    shipping_address: shipping,
    billing_address: billing,
    items: displayLines(items),
    shipping_methods: [
      {
        name: "US carrier shipping",
        amount: totals.shipping / 100,
        total: totals.shipping / 100,
      },
    ],
    payment_collections: [
      {
        id: order.id,
        amount: totals.total / 100,
        currency_code: "usd",
        payments: [
          {
            id: order.capture_id,
            provider_id: paypalProvider,
            amount: totals.total / 100,
            currency_code: "usd",
            created_at: order.created_at,
          },
        ],
      },
    ],
    metadata: {
      stalux_shipments: shipments.map(({ carrier, tracking_number }) => ({
        carrier,
        tracking_number,
      })),
    },
  }
}

export async function readOrder(id: string) {
  const [customer, jar] = await Promise.all([verifiedCustomer(), cookies()])
  const receipt = jar.get("stalux_receipt")?.value ?? null
  const order = requireRecord(
    await one<Order>(
      `select * from commerce.orders where id=$1
    and (customer_id=$2 or guest_cart_id=$3)`,
      [id, customer?.id ?? null, receipt]
    ),
    "Order"
  )
  return { order: await viewOrder(order) }
}

export async function listCustomerOrders(query: Record<string, unknown>) {
  const customer = await verifiedCustomer()
  if (!customer) throw new CommerceError("Sign in to view your orders", 401)
  const [limit, offset] = paging(query)
  const orders = await rows<Order>(
    "select * from commerce.orders where customer_id=$1 order by created_at desc,id limit $2 offset $3",
    [customer.id, limit, offset]
  )
  return { orders: await Promise.all(orders.map(viewOrder)) }
}

export async function readPurchaseOrder(id: string) {
  const order = requireRecord(
    await one<PurchaseOrder>(
      "select * from commerce.purchase_orders where id=$1",
      [id]
    ),
    "Purchase order"
  )
  const shipments = await rows<Shipment>(
    "select * from commerce.shipments where purchase_order_id=$1 order by created_at",
    [id]
  )
  const orderRecord = requireRecord(
    await one<Order>("select * from commerce.orders where id=$1", [
      order.order_id,
    ]),
    "Order"
  )
  const refunds = await rows<Refund>(
    "select * from commerce.refunds where order_id=$1 order by created_at desc",
    [order.order_id]
  )
  return { order, shipments, orderRecord, refunds }
}

export async function updatePurchaseOrder(
  id: string,
  action: "submit" | "acknowledge" | "decline" | "ship",
  quantities: Record<string, number>,
  external: { reference: string; carrier: string; tracking: string },
  actor: string
) {
  await transaction(async (db) => {
    const order = requireRecord(
      await one<PurchaseOrder>(
        "select * from commerce.purchase_orders where id=$1 for update",
        [id],
        db
      ),
      "Purchase order"
    )
    const currentPayment = requireRecord(
      await one<Order>(
        "select * from commerce.orders where id=$1",
        [order.order_id],
        db
      ),
      "Order"
    )
    if (
      ["reversed", "cancelled", "refunded", "unpaid"].includes(
        currentPayment.status
      )
    ) {
      throw new CommerceError(
        "Review the customer payment before advancing this purchase order"
      )
    }
    if (
      action === "submit" &&
      order.status === "prepared" &&
      external.reference
    ) {
      await db.query(
        "update commerce.purchase_orders set status='submitted',external_reference=$2,updated_at=now() where id=$1",
        [id, external.reference]
      )
    } else if (action === "acknowledge" && order.status === "submitted") {
      await db.query(
        "update commerce.purchase_orders set status='acknowledged',updated_at=now() where id=$1",
        [id]
      )
    } else if (action === "decline" || action === "ship") {
      if (!["submitted", "acknowledged"].includes(order.status))
        throw new CommerceError("Submit the purchase order first")
      const shipments = await rows<Shipment>(
        "select * from commerce.shipments where purchase_order_id=$1",
        [id],
        db
      )
      const entries = Object.entries(quantities)
      const allowed = new Map(
        order.items.map((item) => {
          const shipped = shipments.reduce(
            (sum, shipment) => sum + (shipment.items[item.id] ?? 0),
            0
          )
          return [
            item.id,
            item.quantity - shipped - (order.declined[item.id] ?? 0),
          ]
        })
      )
      if (
        !entries.length ||
        entries.some(
          ([itemId, quantity]) =>
            !Number.isSafeInteger(quantity) ||
            quantity < 1 ||
            quantity > (allowed.get(itemId) ?? 0)
        )
      ) {
        throw new CommerceError(
          "Enter quantities up to the amount outstanding for each line"
        )
      }
      const done = order.items.every(
        (item) => (quantities[item.id] ?? 0) === (allowed.get(item.id) ?? 0)
      )
      if (action === "decline") {
        const declined = { ...order.declined }
        for (const [itemId, quantity] of entries)
          declined[itemId] = (declined[itemId] ?? 0) + quantity
        await db.query(
          "update commerce.purchase_orders set declined=$2,status=$3,updated_at=now() where id=$1",
          [
            id,
            declined,
            done && !shipments.length
              ? "declined"
              : done
              ? "shipped"
              : order.status,
          ]
        )
      } else {
        if (!external.carrier || !external.tracking)
          throw new CommerceError("Enter the carrier and tracking number")
        const shipment = randomUUID()
        await db.query(
          "insert into commerce.shipments(id,purchase_order_id,carrier,tracking_number,items) values($1,$2,$3,$4,$5)",
          [shipment, id, external.carrier, external.tracking, quantities]
        )
        await db.query(
          "update commerce.purchase_orders set status=$2,updated_at=now() where id=$1",
          [id, done ? "shipped" : "acknowledged"]
        )
        const customerOrder = requireRecord(
          await one<Order>(
            "select * from commerce.orders where id=$1",
            [order.order_id],
            db
          ),
          "Order"
        )
        await db.query(
          "insert into commerce.outbox(id,kind,payload) values($1,'tracking',$2)",
          [
            `shipment-${shipment}`,
            {
              to: customerOrder.email,
              subject: `Shipment for Stalux order #${customerOrder.display_id}`,
              text: `A shipment for order #${customerOrder.display_id} is on its way. ${external.carrier} tracking number: ${external.tracking}.`,
            },
          ]
        )
      }
    } else
      throw new CommerceError(
        "That purchase order status change is unavailable"
      )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,$2,$3)",
      [actor, `purchase_order.${action}`, id]
    )
  })
}

async function refundState(
  refund: Refund,
  provider: PayPalRefund,
  db: Connection
) {
  const cents = centsFromDecimal(provider.amount?.value)
  if (
    provider.amount?.currency_code !== "USD" ||
    cents !== Number(refund.amount_cents)
  )
    throw new CommerceError("Refund amount requires reconciliation", 409)
  const status =
    provider.status === "COMPLETED"
      ? "completed"
      : ["FAILED", "CANCELLED"].includes(provider.status)
      ? "failed"
      : "pending"
  await db.query(
    "update commerce.refunds set status=$2,provider_id=$3 where id=$1 and status not in ('completed','failed')",
    [refund.id, status, provider.id]
  )
  if (status === "completed") {
    await db.query(
      `update commerce.orders o set status=case when total_cents <= (
      select coalesce(sum(amount_cents),0) from commerce.refunds where order_id=o.id and status='completed'
    ) then 'refunded' else 'partially_refunded' end where id=$1`,
      [refund.order_id]
    )
  }
}

export async function issueRefund(
  orderId: string,
  id: string,
  cents: number,
  reason: string,
  actor: string
) {
  const { refund, order } = await transaction(async (db) => {
    const order = requireRecord(
      await one<Order>(
        "select * from commerce.orders where id=$1 for update",
        [orderId],
        db
      ),
      "Order"
    )
    if (
      !order.capture_id ||
      !["paid", "partially_refunded", "refunded"].includes(order.status)
    ) {
      throw new CommerceError("This order does not have a refundable capture")
    }
    const existing = await one<Refund>(
      "select * from commerce.refunds where id=$1 and order_id=$2",
      [id, orderId],
      db
    )
    if (existing) {
      if (Number(existing.amount_cents) !== cents)
        throw new CommerceError("Use the original refund amount when retrying")
      return { refund: existing, order }
    }
    const total = await one<{ cents: string }>(
      "select coalesce(sum(amount_cents),0) cents from commerce.refunds where order_id=$1 and status<>'failed'",
      [orderId],
      db
    )
    if (
      !Number.isSafeInteger(cents) ||
      cents <= 0 ||
      cents + Number(total?.cents) > Number(order.total_cents) ||
      !reason
    ) {
      throw new CommerceError(
        "Enter a refund reason and an amount up to the remaining captured balance"
      )
    }
    const refund = requireRecord(
      await one<Refund>(
        `insert into commerce.refunds(id,order_id,amount_cents,status,reason)
      values($1,$2,$3,'requested',$4) returning *`,
        [id, orderId, cents, reason],
        db
      ),
      "Refund"
    )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,'refund.requested',$2)",
      [actor, id]
    )
    return { refund, order }
  })
  if (refund.status !== "requested") return
  if (Date.now() - new Date(refund.created_at).getTime() > 4 * 3600000) {
    throw new CommerceError(
      "Reconcile this request in PayPal before proceeding",
      409
    )
  }
  await requestProviderRefund(refund, order.capture_id!)
}

async function requestProviderRefund(refund: Refund, captureId: string) {
  const provider = await refundPayPalCapture(
    captureId,
    refund.id,
    Number(refund.amount_cents)
  )
  await transaction(async (db) => {
    await db.query("select id from commerce.orders where id=$1 for update", [
      refund.order_id,
    ])
    await refundState(refund, provider, db)
  })
}

export async function recoverRefunds() {
  const refunds = await rows<
    Refund & { capture_id: string }
  >(`select r.*,o.capture_id from commerce.refunds r
    join commerce.orders o on o.id=r.order_id where r.status='requested' and o.capture_id is not null
    and r.created_at between now()-interval '4 hours' and now()-interval '2 minutes' order by r.created_at limit 20`)
  return Promise.allSettled(
    refunds.map((refund) => requestProviderRefund(refund, refund.capture_id))
  )
}

export async function reverseCapture(eventId: string, captureId: string) {
  await transaction(async (db) => {
    const order = await one<Order>(
      "select * from commerce.orders where capture_id=$1 for update",
      [captureId],
      db
    )
    if (!order) return
    const accepted = await db.query(
      "insert into commerce.provider_events(id) values($1) on conflict do nothing",
      [eventId]
    )
    if (!accepted.rowCount) return
    if (order.status !== "refunded")
      await db.query(
        "update commerce.orders set status='reversed' where id=$1",
        [order.id]
      )
    await db.query(
      "update commerce.payments set status='reversed' where capture_id=$1",
      [captureId]
    )
    await db.query(
      "insert into commerce.audit(action,entity_id) values('capture.reversed',$1)",
      [order.id]
    )
  })
}

export async function reconcileRefund(event: {
  id: string
  resource: PayPalRefund
  captureId?: string
}) {
  await transaction(async (db) => {
    const refund = await one<Refund>(
      `select r.* from commerce.refunds r join commerce.orders o on o.id=r.order_id
      where r.provider_id=$1 or (r.id=$2 and o.capture_id=$3)`,
      [
        event.resource.id,
        event.resource.invoice_id ?? null,
        event.captureId ?? null,
      ],
      db
    )
    const order = await one<Order>(
      "select * from commerce.orders where id=$1 or capture_id=$2 for update",
      [refund?.order_id ?? null, event.captureId ?? null],
      db
    )
    if (!order) return
    if (!refund) {
      // Leave an unmatched refund for manual reconciliation. It may have been issued outside Stalux.
      await db.query(
        "insert into commerce.audit(action,entity_id) values('refund.unmatched',$1)",
        [order.id]
      )
      return
    }
    const inserted = await db.query(
      "insert into commerce.provider_events(id) values($1) on conflict do nothing",
      [event.id]
    )
    if (inserted.rowCount) await refundState(refund, event.resource, db)
  })
}

const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex")
export async function requestOrderTransfer(id: string) {
  const customer = await verifiedCustomer()
  if (!customer) throw new CommerceError("Sign in to request this order", 401)
  const url = process.env.NEXT_PUBLIC_BASE_URL
  if (!url)
    throw new CommerceError("Order transfers are temporarily unavailable", 503)
  await transaction(async (db) => {
    const order = await one<Order>(
      "select * from commerce.orders where id=$1 and customer_id is null for update",
      [id],
      db
    )
    if (!order) return
    const pending = await one(
      "select order_id from commerce.order_transfers where order_id=$1 and expires_at>now()",
      [id],
      db
    )
    if (pending) return
    const token = randomBytes(32).toString("base64url")
    await db.query(
      `insert into commerce.order_transfers values ($1,$2,$3,now()+interval '24 hours')
      on conflict(order_id) do update set customer_id=$2,token_hash=$3,expires_at=now()+interval '24 hours'`,
      [id, customer.id, tokenHash(token)]
    )
    const target = new URL(
      `/us/order/${encodeURIComponent(id)}/transfer/${token}`,
      url
    )
    await db.query(
      "insert into commerce.outbox(id,kind,payload) values($1,'order_transfer',$2)",
      [
        randomUUID(),
        {
          to: order.email,
          subject: `Stalux order #${order.display_id} transfer request`,
          text: `Review the order transfer at ${target}`,
        },
      ]
    )
  })
  return { order: { id, email: "the email address on your order" } }
}

export async function confirmOrderTransfer(
  id: string,
  token: string,
  accept: boolean
) {
  const customer = await verifiedCustomer()
  const order = await transaction(async (db) => {
    if (accept && !customer)
      throw new CommerceError("Sign in to accept the order transfer", 401)
    const transfer = requireRecord(
      await one<{ customer_id: string }>(
        `select customer_id from commerce.order_transfers
      where order_id=$1 and token_hash=$2 and expires_at>now() for update`,
        [id, tokenHash(token)],
        db
      ),
      "Transfer"
    )
    if (accept && transfer.customer_id !== customer?.id)
      throw new CommerceError(
        "Sign in as the customer who requested the transfer",
        403
      )
    const order = requireRecord(
      await one<Order>(
        `update commerce.orders set customer_id=$2 where id=$1 and customer_id is null returning *`,
        [id, accept ? transfer.customer_id : null],
        db
      ),
      "Order"
    )
    await db.query("delete from commerce.order_transfers where order_id=$1", [
      id,
    ])
    return order
  })
  return { order: accept ? await viewOrder(order) : { id } }
}
