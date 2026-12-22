import "server-only"
import { cache } from "react"
import { retrieveCart } from "./cart"

export const getCartQuantities = cache(async () => {
  const cart = await retrieveCart()
  const quantities = new Map<string, number>()
  for (const item of cart?.items ?? []) {
    if (item.variant_id) quantities.set(item.variant_id, item.quantity)
  }
  return quantities
})
