"use client"

import { Heading, Text, clx } from "@medusajs/ui"

import { getCheckoutStep } from "@lib/util/shipping"
import { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import PaymentButton from "../payment-button"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect } from "react"

const Review = ({ cart }: { cart: HttpTypes.StoreCart }) => {
  const searchParams = useSearchParams()
  const router = useRouter()

  const isOpen = searchParams.get("step") === "review"
  const nextStep = getCheckoutStep(cart)
  const readyForReview = nextStep === "review"
  const blocker = cart.metadata?.payment_blocker
  const expires = cart.metadata?.quote_expires

  useEffect(() => {
    if (!isOpen || !readyForReview || typeof expires !== "number") return
    const timer = window.setTimeout(
      () => router.refresh(),
      Math.max(0, expires - Date.now())
    )
    return () => window.clearTimeout(timer)
  }, [expires, isOpen, readyForReview, router])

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
          Payment
        </Heading>
      </div>
      {isOpen && !readyForReview && (
        <LocalizedClientLink
          className="underline"
          href={`/checkout?step=${nextStep}`}
        >
          {nextStep === "address"
            ? "Complete your shipping address"
            : "Get a current shipping rate"}
        </LocalizedClientLink>
      )}
      {isOpen && readyForReview && typeof blocker === "string" && (
        <p role="status">
          {blocker}{" "}
          <LocalizedClientLink className="underline" href="/contact">
            Contact Stalux
          </LocalizedClientLink>
        </p>
      )}
      {isOpen && readyForReview && !blocker && (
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
