import { shippingRatesKey } from "@lib/util/shipping"
import { HttpTypes } from "@medusajs/types"
import Addresses from "@modules/checkout/components/addresses"
import Review from "@modules/checkout/components/review"
import Shipping from "@modules/checkout/components/shipping"

export default function CheckoutForm({
  cart,
  customer,
}: {
  cart: HttpTypes.StoreCart
  customer: HttpTypes.StoreCustomer | null
}) {
  return (
    <div className="w-full self-start grid grid-cols-1 gap-y-8">
      <Addresses cart={cart} customer={customer} />

      <Shipping key={shippingRatesKey(cart)} cart={cart} />

      <Review cart={cart} />
    </div>
  )
}
