import type { HttpTypes } from "@medusajs/types"

// Matches the quantity constraint on commerce.cart_items.
export const MAX_LINE_QUANTITY = 999

export function lineLimit(
  variant?: Pick<
    HttpTypes.StoreProductVariant,
    "manage_inventory" | "allow_backorder" | "inventory_quantity"
  > | null
) {
  if (!variant) return 0
  if (!variant.manage_inventory || variant.allow_backorder)
    return MAX_LINE_QUANTITY
  return Math.min(
    MAX_LINE_QUANTITY,
    Math.max(0, variant.inventory_quantity ?? 0)
  )
}

export function purchaseQuantities(
  variant: HttpTypes.StoreProductVariant | undefined,
  cart: ReadonlyMap<string, number>
) {
  const inCart = variant ? cart.get(variant.id) ?? 0 : 0
  const limit = lineLimit(variant)
  const remaining = Math.max(0, limit - inCart)
  return { inCart, limit, remaining, atLimit: limit > 0 && remaining === 0 }
}
