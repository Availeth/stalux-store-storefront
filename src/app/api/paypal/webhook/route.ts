import { useStaluxCommerce } from "@lib/commerce/mode"
import { verifyPayPalEvent, PayPalRefund } from "@lib/commerce/paypal"
import { reconcilePayPalOrder } from "@lib/commerce/payment"
import { reconcileRefund, reverseCapture } from "@lib/commerce/orders"

export async function POST(request: Request) {
  if (!useStaluxCommerce) return new Response(null, { status: 404 })
  const event = await request.json().catch(() => null)
  if (
    !event ||
    typeof event.id !== "string" ||
    typeof event.event_type !== "string"
  ) {
    return new Response(null, { status: 400 })
  }
  try {
    if (!(await verifyPayPalEvent(request.headers, event)))
      return new Response(null, { status: 401 })
    const { event_type: type, resource } = event
    const orderId = resource?.supplementary_data?.related_ids?.order_id
    if (
      typeof orderId === "string" &&
      /^PAYMENT\.CAPTURE\.(COMPLETED|PENDING|DENIED|DECLINED|FAILED)$/.test(
        type
      )
    ) {
      await reconcilePayPalOrder(orderId)
    }
    if (
      type === "PAYMENT.CAPTURE.REFUNDED" &&
      typeof resource?.id === "string"
    ) {
      const related = resource.supplementary_data?.related_ids?.capture_id
      const link = resource.links?.find?.(
        (link: { rel: string; href: string }) => link.rel === "up"
      )?.href
      await reconcileRefund({
        id: event.id,
        resource: resource as PayPalRefund,
        captureId:
          typeof related === "string"
            ? related
            : typeof link === "string"
            ? link.split("/").at(-1)
            : undefined,
      })
    }
    if (
      type === "PAYMENT.CAPTURE.REVERSED" &&
      typeof resource?.id === "string"
    ) {
      await reverseCapture(event.id, resource.id)
    }
    return new Response(null, { status: 204 })
  } catch (error) {
    console.error("PayPal event could not be reconciled", {
      eventId: event.id,
      error: error instanceof Error ? error.name : "Unknown",
    })
    return new Response(null, { status: 503 })
  }
}
