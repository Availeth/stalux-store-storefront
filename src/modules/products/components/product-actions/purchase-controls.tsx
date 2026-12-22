import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { productContactUrl } from "@lib/constants"
import { ShoppingCart } from "@medusajs/icons"
import { Button } from "@medusajs/ui"

export type PurchaseControlsProps = {
  availability: "In Stock" | "Backorder" | "Out of Stock" | null
  inCart: number
  atLimit: boolean
  quotePart?: string
  quantity: number | ""
  maxQuantity: number
  onQuantityChange: (quantity: number | "") => void
  onAddToCart: () => void
  disabled: boolean
  isAdding: boolean
  error: string | null
}

const stepButtonClass =
  "h-11 w-9 shrink-0 rounded-base border border-[#c8d3e0] bg-white text-lg leading-none text-[#1b3f73] hover:bg-[#edf1f6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1b3f73] disabled:text-[#a2adbb] disabled:hover:bg-white"

const actionLinkClass =
  "block rounded-md bg-[#a51634] px-4 py-3 text-center font-semibold text-white hover:bg-[#870f29]"

export default function PurchaseControls({
  availability,
  inCart,
  atLimit,
  quotePart,
  quantity,
  maxQuantity,
  onQuantityChange,
  onAddToCart,
  disabled,
  isAdding,
  error,
  buttonTestId,
}: PurchaseControlsProps & { buttonTestId: string }) {
  if (atLimit) {
    return (
      <div className="space-y-3">
        <p className="text-sm" role="status">
          {inCart === 1
            ? "The last available unit is in your cart."
            : `${inCart} in your cart. You’ve reached the limit for this item.`}
        </p>
        <LocalizedClientLink className={actionLinkClass} href="/cart">
          View cart
        </LocalizedClientLink>
      </div>
    )
  }
  if (quotePart) {
    return (
      <div className="space-y-3">
        <p className="text-sm" role="status">
          {availability === "Out of Stock"
            ? "Out of stock. Request a quote for pricing and delivery."
            : "Request a quote for pricing and delivery."}
        </p>
        <LocalizedClientLink
          className={actionLinkClass}
          href={"/contact?topic=quote&part=" + encodeURIComponent(quotePart)}
        >
          Request a quote
        </LocalizedClientLink>
      </div>
    )
  }
  const currentQuantity = quantity === "" ? 1 : quantity

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <p className="font-semibold text-[#1a1c1e]" role="status">
          {availability ?? "Select a variant"}
          {inCart > 0 && ` · ${inCart} in your cart`}
        </p>
        <a
          href={productContactUrl}
          className="text-[#1b3f73] underline underline-offset-2 hover:text-[#10253e]"
        >
          Need it sooner?
        </a>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label="Decrease quantity"
            className={stepButtonClass}
            disabled={disabled || currentQuantity <= 1}
            onClick={() => onQuantityChange(currentQuantity - 1)}
          >
            &minus;
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={maxQuantity}
            step={1}
            aria-label="Quantity"
            className="h-11 w-11 appearance-none rounded-base border border-[#c8d3e0] bg-white px-1 text-center text-sm font-semibold tabular-nums text-[#1a1c1e] [appearance:textfield] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1b3f73] disabled:bg-[#f4f6f8] disabled:text-[#66758a] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            disabled={disabled}
            value={quantity}
            onChange={(event) => {
              const { value, valueAsNumber, validity } = event.currentTarget
              if (!validity.badInput) {
                onQuantityChange(value === "" ? "" : valueAsNumber)
              }
            }}
            onBlur={() => {
              if (quantity === "") onQuantityChange(1)
            }}
          />
          <button
            type="button"
            aria-label="Increase quantity"
            className={stepButtonClass}
            disabled={disabled || currentQuantity >= maxQuantity}
            onClick={() => onQuantityChange(currentQuantity + 1)}
          >
            +
          </button>
        </div>

        <Button
          onClick={onAddToCart}
          disabled={disabled || quantity === ""}
          variant="primary"
          className="h-11 flex-1 basis-32 gap-2 whitespace-nowrap rounded-base border-0 bg-gradient-to-br from-[#9e0027] to-[#c41e3a] text-sm font-semibold text-white shadow-none hover:brightness-110 disabled:bg-[#edf1f6] disabled:bg-none disabled:text-[#66758a] disabled:brightness-100"
          isLoading={isAdding}
          data-testid={buttonTestId}
        >
          <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
          Add to cart
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
