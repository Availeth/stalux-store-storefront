"use client"

import { addToCart } from "@lib/data/cart"
import { useIntersection } from "@lib/hooks/use-in-view"
import { purchaseQuantities } from "@lib/util/cart-quantity"
import { HttpTypes } from "@medusajs/types"
import OptionSelect from "@modules/products/components/product-actions/option-select"
import { isEqual } from "lodash"
import { useParams, usePathname, useSearchParams } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import ProductPrice from "../product-price"
import MobileActions from "./mobile-actions"
import PurchaseControls, {
  type PurchaseControlsProps,
} from "./purchase-controls"

type ProductActionsProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  cartQuantities: ReadonlyMap<string, number>
  disabled?: boolean
}

const optionsAsKeymap = (
  variantOptions: HttpTypes.StoreProductVariant["options"]
) => {
  return variantOptions?.reduce((acc: Record<string, string>, varopt: any) => {
    acc[varopt.option_id] = varopt.value
    return acc
  }, {})
}

export default function ProductActions({
  product,
  cartQuantities,
  disabled,
}: ProductActionsProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [options, setOptions] = useState<Record<string, string | undefined>>(
    () => {
      const variant =
        product.variants?.find(
          (variant) => variant.id === searchParams.get("v_id")
        ) ?? (product.variants?.length === 1 ? product.variants[0] : undefined)
      return optionsAsKeymap(variant?.options ?? null) ?? {}
    }
  )
  const [requestedQuantity, setRequestedQuantity] = useState<number | "">(1)
  const [isAdding, setIsAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const countryCode = useParams().countryCode as string

  const selectedVariant = useMemo(() => {
    if (product.variants?.length === 1) return product.variants[0]
    return product.variants?.find((v) => {
      const variantOptions = optionsAsKeymap(v.options)
      return isEqual(variantOptions, options)
    })
  }, [product.variants, options])

  // update the options when a variant is selected
  const setOptionValue = (optionId: string, value: string) => {
    if (options[optionId] === value) return
    setOptions((prev) => ({
      ...prev,
      [optionId]: value,
    }))
    setRequestedQuantity(1)
    setError(null)
  }

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString())
    const value = selectedVariant?.id ?? null

    if (params.get("v_id") === value) {
      return
    }

    if (value) {
      params.set("v_id", value)
    } else {
      params.delete("v_id")
    }

    // Variant data is already loaded. Keep the URL and gallery in sync without
    // another server render or interrupting an in-flight cart action.
    const query = params.toString()
    window.history.replaceState(null, "", pathname + (query ? "?" + query : ""))
  }, [pathname, searchParams, selectedVariant?.id])

  const availableStock = Math.max(0, selectedVariant?.inventory_quantity ?? 0)
  const tracksInventory = selectedVariant?.manage_inventory === true
  const { inCart, limit, remaining, atLimit } = purchaseQuantities(
    selectedVariant,
    cartQuantities
  )
  const maxQuantity = Math.max(1, remaining)
  const quantity =
    requestedQuantity === "" ? "" : Math.min(requestedQuantity, maxQuantity)
  const exceedsStock =
    tracksInventory && availableStock < inCart + (quantity || 1)
  let availability: PurchaseControlsProps["availability"] = null
  if (selectedVariant) {
    availability = "In Stock"
    if (exceedsStock) {
      availability = selectedVariant.allow_backorder
        ? "Backorder"
        : "Out of Stock"
    }
  }

  const optionsDisabled = !!disabled || isAdding
  const quoteOnly =
    selectedVariant && (!limit || !selectedVariant.calculated_price)
  const purchaseDisabled =
    optionsDisabled || !selectedVariant || !!quoteOnly || atLimit

  const handleQuantityChange = (next: number | "") => {
    if (next !== "" && !Number.isSafeInteger(next)) return

    setRequestedQuantity(
      next === "" ? next : Math.min(Math.max(1, next), maxQuantity)
    )
    setError(null)
  }

  const actionsRef = useRef<HTMLDivElement>(null)

  const inView = useIntersection(actionsRef, "0px")
  const hasMultipleVariants = (product.variants?.length ?? 0) > 1

  const handleAddToCart = async () => {
    if (!selectedVariant?.id || purchaseDisabled || quantity === "") return

    setIsAdding(true)
    setError(null)

    try {
      const result = await addToCart({
        variantId: selectedVariant.id,
        quantity,
        countryCode,
      })
      setError(result.error)
    } catch {
      setError("Unable to add this item. Please check your cart and try again.")
    } finally {
      setIsAdding(false)
    }
  }

  const purchaseControls: PurchaseControlsProps = {
    availability,
    inCart,
    atLimit,
    quotePart: quoteOnly
      ? String(
          selectedVariant.metadata?.manufacturer_part_number ||
            selectedVariant.sku ||
            product.title
        )
      : undefined,
    quantity,
    maxQuantity,
    onQuantityChange: handleQuantityChange,
    onAddToCart: handleAddToCart,
    disabled: purchaseDisabled,
    isAdding,
    error,
  }

  return (
    <>
      <div className="flex flex-col gap-y-3" ref={actionsRef}>
        <div className="rounded-2xl border border-[#e3bebd]/35 bg-white p-6 shadow-[0_24px_50px_-36px_rgba(26,28,30,0.6)]">
          {hasMultipleVariants && (
            <div className="flex flex-col gap-y-5">
              {(product.options || []).map((option) => {
                return (
                  <div key={option.id}>
                    <OptionSelect
                      option={option}
                      current={options[option.id]}
                      updateOption={setOptionValue}
                      title={option.title ?? ""}
                      data-testid="product-options"
                      disabled={optionsDisabled}
                    />
                  </div>
                )
              })}
            </div>
          )}

          <ProductPrice product={product} variant={selectedVariant} />
          {typeof selectedVariant?.metadata?.manufacturer_part_number ===
            "string" && (
            <p className="mt-2 text-sm">
              Manufacturer part number{" "}
              {selectedVariant.metadata.manufacturer_part_number}
            </p>
          )}

          <div className="mt-6">
            <PurchaseControls
              {...purchaseControls}
              buttonTestId="add-product-button"
            />
          </div>

          <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#5b4040]">
            US delivery • Technical support
          </p>
        </div>

        <MobileActions
          product={product}
          variant={selectedVariant}
          options={options}
          updateOptions={setOptionValue}
          purchaseControls={purchaseControls}
          show={!inView}
          optionsDisabled={optionsDisabled}
        />
      </div>
    </>
  )
}
