import { HttpTypes } from "@medusajs/types"
import { Text } from "@medusajs/ui"
import { fulfillmentLabel } from "@lib/commerce/fulfillment"

type OrderDetailsProps = {
  order: HttpTypes.StoreOrder
  showStatus?: boolean
}

const OrderDetails = ({ order, showStatus }: OrderDetailsProps) => {
  const formatStatus = (str: string) => {
    const formatted = str.split("_").join(" ")

    return formatted.slice(0, 1).toUpperCase() + formatted.slice(1)
  }

  return (
    <div>
      <Text>
        Contact email{" "}
        <span
          className="text-ui-fg-medium-plus font-semibold"
          data-testid="order-email"
        >
          {order.email}
        </span>
        .
      </Text>
      <Text className="mt-2">
        Order date:{" "}
        <span data-testid="order-date">
          {new Date(order.created_at).toDateString()}
        </span>
      </Text>
      <Text className="mt-2 text-ui-fg-interactive">
        Order number: <span data-testid="order-id">{order.display_id}</span>
      </Text>
      <Text className="mt-2">
        Save your order number and this page for future reference.
      </Text>

      <div className="flex flex-wrap items-center text-compact-small gap-x-4 mt-4">
        <Text>
          Fulfillment status:{" "}
          <span className="text-ui-fg-subtle " data-testid="order-status">
            {fulfillmentLabel(order.fulfillment_status)}
          </span>
        </Text>
        {showStatus && (
          <Text>
            Payment status:{" "}
            <span
              className="text-ui-fg-subtle "
              data-testid="order-payment-status"
            >
              {formatStatus(order.payment_status)}
            </span>
          </Text>
        )}
      </div>
    </div>
  )
}

export default OrderDetails
