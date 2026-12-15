"use client"

import { isPaypal } from "@lib/constants"
import { HttpTypes } from "@medusajs/types"
import { Button } from "@medusajs/ui"
import dynamic from "next/dynamic"

const PayPalPaymentButton = dynamic(() => import("./paypal-payment-button"), {
  loading: () => (
    <Button disabled isLoading>
      Loading PayPal
    </Button>
  ),
})

export default function PaymentButton({
  cart,
  "data-testid": dataTestId,
}: {
  cart: HttpTypes.StoreCart
  "data-testid": string
}) {
  const paymentSession = cart.payment_collection?.payment_sessions?.find(
    (session) =>
      isPaypal(session.provider_id) &&
      (session.status === "pending" || session.status === "authorized")
  )

  return (
    <PayPalPaymentButton
      cart={cart}
      paymentSession={paymentSession}
      notReady={
        !cart.shipping_address ||
        !cart.billing_address ||
        !cart.email ||
        !cart.shipping_methods?.length
      }
      data-testid={dataTestId}
    />
  )
}
