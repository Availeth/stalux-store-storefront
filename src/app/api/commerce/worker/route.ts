import { timingSafeEqual } from "node:crypto"
import { useStaluxCommerce } from "@lib/commerce/mode"
import { deliverNotifications } from "@lib/commerce/notifications"
import { recoverRefunds } from "@lib/commerce/orders"
import { recoverPayments } from "@lib/commerce/payment"

export const maxDuration = 60

export async function GET(request: Request) {
  if (!useStaluxCommerce) return new Response(null, { status: 404 })
  const secret = process.env.CRON_SECRET
  if (!secret) return new Response(null, { status: 503 })
  const expected = Buffer.from(`Bearer ${secret}`)
  const received = Buffer.from(request.headers.get("authorization") ?? "")
  if (
    expected.length !== received.length ||
    !timingSafeEqual(new Uint8Array(expected), new Uint8Array(received))
  )
    return new Response(null, { status: 401 })
  const results = await Promise.allSettled([
    recoverPayments(),
    recoverRefunds(),
    deliverNotifications(),
  ])
  const failures = results.reduce(
    (total, result) =>
      total +
      (result.status === "rejected"
        ? 1
        : result.value.filter((job) => job.status === "rejected").length),
    0
  )
  if (failures)
    console.error("Scheduled commerce work reported errors", { failures })
  return Response.json({ failures }, { status: failures ? 503 : 200 })
}
