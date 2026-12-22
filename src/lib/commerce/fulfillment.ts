export const fulfillmentLabels = {
  not_fulfilled: "Unfulfilled",
  processing: "Processing",
  on_hold: "On hold",
  fulfilled: "Fulfilled",
  partially_shipped: "Partially shipped",
  shipped: "Shipped",
  delivered: "Delivered",
  canceled: "Canceled",
}

export type FulfillmentStatus = keyof typeof fulfillmentLabels

export function fulfillmentLabel(status: string) {
  if (Object.hasOwn(fulfillmentLabels, status))
    return fulfillmentLabels[status as FulfillmentStatus]
  // Imported orders can use additional Medusa statuses.
  return status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ")
}

export function canSetFulfillment(payment: string, status: string) {
  return (
    ["automatic", "not_fulfilled", "on_hold", "canceled"].includes(status) ||
    ["paid", "partially_refunded"].includes(payment)
  )
}

export function shipmentStatus(ordered: number, shipped: number) {
  if (!shipped) return "not_fulfilled"
  return shipped >= ordered ? "shipped" : "partially_shipped"
}
