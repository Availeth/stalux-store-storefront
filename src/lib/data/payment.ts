"use server"

import { beginPayment } from "@lib/commerce/payment"

export async function startPayPalCheckout(cartId: string) {
  try {
    const attempt = await beginPayment(cartId)
    return attempt.paypal_order_id
  } catch {
    return null
  }
}
