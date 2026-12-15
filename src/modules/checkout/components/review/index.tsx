"use client"

import { Heading, Text, clx } from "@medusajs/ui"

import LocalizedClientLink from "@modules/common/components/localized-client-link"
import PaymentButton from "../payment-button"
import { useSearchParams } from "next/navigation"

const Review = ({ cart }: { cart: any }) => {
  const searchParams = useSearchParams()

  const isOpen = searchParams.get("step") === "review"

  const paidByGiftcard =
    cart?.gift_cards && cart?.gift_cards?.length > 0 && cart?.total === 0

  const previousStepsCompleted =
    cart.shipping_address &&
    cart.shipping_methods.length > 0 &&
    (cart.payment_collection || paidByGiftcard)

  return (
    <div className="bg-white">
      <div className="flex flex-row items-center justify-between mb-6">
        <Heading
          level="h2"
          className={clx(
            "flex flex-row text-3xl-regular gap-x-2 items-baseline",
            {
              "opacity-50 pointer-events-none select-none": !isOpen,
            }
          )}
        >
          Review
        </Heading>
      </div>
      {isOpen && !previousStepsCompleted && (
        <LocalizedClientLink
          className="underline"
          href={
            cart.shipping_methods?.length
              ? "/checkout?step=payment"
              : "/checkout?step=delivery"
          }
        >
          Refresh shipping and payment details
        </LocalizedClientLink>
      )}
      {isOpen && previousStepsCompleted && (
        <>
          <div className="flex items-start gap-x-1 w-full mb-6">
            <div className="w-full">
              <Text className="txt-medium-plus text-ui-fg-base mb-1">
                Before paying, review the Stalux Automation{" "}
                <LocalizedClientLink
                  className="underline"
                  href="/content/terms-of-use"
                  target="_blank"
                  rel="noopener"
                >
                  terms of sale and use
                </LocalizedClientLink>
                ,{" "}
                <LocalizedClientLink
                  className="underline"
                  href="/content/shipping"
                  target="_blank"
                  rel="noopener"
                >
                  shipping details
                </LocalizedClientLink>
                ,{" "}
                <LocalizedClientLink
                  className="underline"
                  href="/content/returns"
                  target="_blank"
                  rel="noopener"
                >
                  returns policy
                </LocalizedClientLink>{" "}
                and{" "}
                <LocalizedClientLink
                  className="underline"
                  href="/content/privacy-policy"
                  target="_blank"
                  rel="noopener"
                >
                  privacy policy
                </LocalizedClientLink>
                .
              </Text>
            </div>
          </div>
          <PaymentButton cart={cart} data-testid="submit-order-button" />
        </>
      )}
    </div>
  )
}

export default Review
