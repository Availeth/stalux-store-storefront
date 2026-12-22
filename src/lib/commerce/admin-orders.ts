import "server-only"
import type { HttpTypes } from "@medusajs/types"
import type { Address } from "./shippo"
import { one, rows } from "./db"
import { shipmentStatus } from "./fulfillment"
import {
  orderFulfillment,
  orderShipments,
  type Order,
  type Refund,
} from "./orders"

// Keep addresses, checkout snapshots and payment references out of the list.
export async function listAdminOrders(
  offset: number,
  query: string,
  limit = 101
) {
  const orders = await rows<{
    id: string
    number: string
    date: Date
    email: string
    name: string
    payment: string
    total: string
    fulfillment_override: string | null
    imported_status: string | null
    ordered: number
    shipped: number
  }>(
    `with summaries as (
       select id,display_id,created_at,email,status,total_cents,fulfillment_override,snapshot,
         concat_ws(' ', address->>'first_name', address->>'last_name') as name
       from commerce.orders
       cross join lateral (select coalesce(snapshot->'shipping',snapshot#>'{legacy,shipping_address}') address) shipping
     )
     select id,display_id as number,created_at as date,email,name,status as payment,total_cents as total,
       fulfillment_override,snapshot#>>'{legacy,fulfillment_status}' as imported_status,
       (select coalesce(sum((item->>'quantity')::int),0)::int
        from jsonb_array_elements(snapshot->'items') item) as ordered,
       (select coalesce(sum(q.value::int),0)::int
        from commerce.purchase_orders p join commerce.shipments s on s.purchase_order_id=p.id
        cross join lateral jsonb_each_text(s.items) q where p.order_id=o.id) as shipped
     from summaries o
     where $1 = '' or display_id::text = ltrim($1, '#')
       or strpos(lower(email),lower($1)) > 0
       or strpos(lower(name),lower($1)) > 0
     order by created_at desc,id limit $3 offset $2`,
    [query, offset, limit]
  )
  return orders.map(
    ({
      fulfillment_override,
      imported_status,
      ordered,
      shipped,
      ...order
    }) => ({
      ...order,
      fulfillment:
        fulfillment_override ||
        imported_status ||
        shipmentStatus(ordered, shipped),
      manual: !!fulfillment_override,
    })
  )
}

type Line = {
  id: string
  title: string
  variant?: string | null
  part?: string | null
  thumbnail?: string | null
  quantity: number
  unit: number | null
  total: number | null
  service?: string
  supplier?: string | null
}

type Receipt = {
  items: Line[]
  shipping?: Address | null
  billing?: Address | null
  methods: string[]
  subtotal: number | null
  shippingCost: number | null
  discount: number | null
  tax: number | null
  tracking: { carrier: string; tracking_number: string }[]
}

function legacyCents(value: unknown) {
  const amount =
    typeof value === "object" && value && "value" in value ? value.value : value
  return amount != null && Number.isFinite(Number(amount))
    ? Math.round(Number(amount) * 100)
    : null
}

// Only historical Medusa orders store prices in dollars. Never look up today's catalog price.
export function orderReceipt(snapshot: Order["snapshot"]): Receipt {
  if ("legacy" in snapshot) {
    const legacy = snapshot.legacy as Partial<HttpTypes.StoreOrder>
    return {
      shipping: legacy.shipping_address as Address | null,
      billing: legacy.billing_address as Address | null,
      items: (legacy.items ?? []).map((item) => ({
        id: item.id,
        title: item.product_title || item.title,
        variant: item.variant_title,
        part: item.variant_sku,
        thumbnail: item.thumbnail,
        quantity: item.quantity,
        unit: legacyCents(item.unit_price),
        total: legacyCents(item.subtotal ?? item.total),
      })),
      methods: (legacy.shipping_methods ?? []).map((method) => method.name),
      subtotal: legacyCents(legacy.item_subtotal ?? legacy.subtotal),
      shippingCost: legacyCents(legacy.shipping_total),
      discount: legacyCents(legacy.discount_total),
      tax: legacyCents(legacy.tax_total),
      tracking:
        (legacy.metadata?.stalux_shipments as Receipt["tracking"]) ?? [],
    }
  }
  const { items, shipping, billing, totals, quote } = snapshot
  const services = new Map(
    quote.lines.map((line) => [line.itemId, line.service])
  )
  return {
    shipping,
    billing,
    items: items.map((item) => ({
      id: item.id,
      title: item.product_title,
      variant: item.title,
      part: item.part_number,
      thumbnail: item.thumbnail,
      quantity: item.quantity,
      unit: item.price_cents,
      total: item.price_cents == null ? null : item.quantity * item.price_cents,
      service: services.get(item.id),
      supplier: item.supplier_name,
    })),
    methods: Array.from(
      new Set(quote.lines.map((line) => line.service).filter(Boolean))
    ),
    subtotal: totals.subtotal,
    shippingCost: totals.shipping,
    discount: totals.discount,
    tax: totals.tax,
    tracking: [],
  }
}

export async function readAdminOrder(id: string) {
  const [order, shipments, suppliers, refunds, history] = await Promise.all([
    one<Order>("select * from commerce.orders where id=$1", [id]),
    orderShipments(id),
    rows<{
      id: string
      name: string
      status: string
      external_reference: string | null
      declined: Record<string, number>
    }>(
      `select id,supplier_snapshot->>'name' name,status,external_reference,declined
       from commerce.purchase_orders where order_id=$1 order by name,id`,
      [id]
    ),
    rows<Refund>(
      "select * from commerce.refunds where order_id=$1 order by created_at desc",
      [id]
    ),
    rows<{ action: string; created_at: Date }>(
      `select action,created_at from commerce.audit
      where entity_id=$1 and action like 'order.fulfillment.%' order by id desc limit 10`,
      [id]
    ),
  ])
  if (!order) return null
  return {
    order,
    receipt: orderReceipt(order.snapshot),
    fulfillment: orderFulfillment(order, shipments),
    shipments,
    suppliers,
    refunds,
    history,
  }
}
