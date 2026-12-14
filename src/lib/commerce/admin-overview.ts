import "server-only"

import type { StaffRole } from "./auth"
import { one, rows } from "./db"
import type { Order } from "./orders"

const activityDays = 14
const queueStatuses = ["prepared", "submitted", "acknowledged"] as const

async function orderOverview() {
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const start = new Date(today)
  start.setUTCDate(today.getUTCDate() - (activityDays - 1))
  const end = new Date(today)
  end.setUTCDate(today.getUTCDate() + 1)

  const [dailyRows, queueRows, recentOrders] = await Promise.all([
    rows<{ day: string; count: string }>(
      `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)
       from commerce.orders
       where created_at >= $1 and created_at < $2
       group by 1`,
      [start, end]
    ),
    rows<{ status: (typeof queueStatuses)[number]; count: string }>(
      `select status, count(*)
       from commerce.purchase_orders
       where status = any($1::text[])
       group by status`,
      [queueStatuses]
    ),
    rows<
      Pick<
        Order,
        "id" | "display_id" | "email" | "status" | "total_cents" | "created_at"
      >
    >(
      `select id, display_id, email, status, total_cents, created_at
       from commerce.orders
       order by created_at desc, id
       limit 5`
    ),
  ])

  const dailyCounts = new Map(
    dailyRows.map(({ day, count }) => [day, Number(count)])
  )
  const activity = Array.from({ length: activityDays }, (_, index) => {
    const date = new Date(start)
    date.setUTCDate(start.getUTCDate() + index)
    const day = date.toISOString().slice(0, 10)
    return { day, count: dailyCounts.get(day) ?? 0 }
  })
  const queue = queueStatuses.map((status) => ({
    status,
    count: Number(queueRows.find((row) => row.status === status)?.count ?? 0),
  }))
  return { activity, queue, recentOrders }
}

async function catalogOverview() {
  const [totals, recentProducts] = await Promise.all([
    one<{ published: string; drafts: string }>(
      `select count(*) filter (where published) as published,
         count(*) filter (where not published) as drafts
       from commerce.products`
    ),
    rows<{
      id: string
      title: string
      manufacturer: string
      published: boolean
      updated_at: Date
    }>(
      `select id, title, manufacturer, published, updated_at
       from commerce.products
       order by updated_at desc, id
       limit 5`
    ),
  ])
  return {
    published: Number(totals?.published ?? 0),
    drafts: Number(totals?.drafts ?? 0),
    recentProducts,
  }
}

export async function adminOverview(role: StaffRole) {
  const [orders, catalog, suppliers] = await Promise.all([
    role === "catalog" ? undefined : orderOverview(),
    role === "operations" ? undefined : catalogOverview(),
    one<{ count: string }>("select count(*) from commerce.suppliers"),
  ])
  return { orders, catalog, suppliers: Number(suppliers?.count ?? 0) }
}
