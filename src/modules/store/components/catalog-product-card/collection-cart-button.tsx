"use client"

import { addToCart } from "@lib/data/cart"
import { useState } from "react"

export default function CollectionCartButton({
  variantId,
  countryCode,
  productTitle,
  unavailableLabel,
  className,
}: {
  variantId?: string
  countryCode: string
  productTitle: string
  unavailableLabel: string
  className: string
}) {
  const [isAdding, setIsAdding] = useState(false)
  const [added, setAdded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleAdd = async () => {
    if (!variantId || isAdding) return

    setIsAdding(true)
    setAdded(false)
    setError(null)

    try {
      await addToCart({ variantId, quantity: 1, countryCode })
      setAdded(true)
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to add to cart. Please try again."
      )
    } finally {
      setIsAdding(false)
    }
  }

  const label = !variantId
    ? unavailableLabel
    : isAdding
    ? "Adding…"
    : added
    ? "Added to cart"
    : "Add to cart"

  return (
    <div className="relative z-20 min-w-0">
      <button
        type="button"
        className={`${className} disabled:cursor-not-allowed disabled:bg-[#edf1f6] disabled:text-[#66758a]`}
        aria-label={`${label} for ${productTitle}`}
        disabled={!variantId || isAdding}
        onClick={handleAdd}
      >
        {label}
      </button>
      <span className="sr-only" role="status">
        {added && `${productTitle} added to your cart.`}
      </span>
      {error && (
        <p role="alert" className="mt-2 break-words text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
