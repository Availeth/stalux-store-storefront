import "server-only"
import { requirePayPalCheckoutConfiguration } from "./paypal"
import { CommerceError } from "./db"

export function checkoutChecks() {
  let paypal = false
  try {
    requirePayPalCheckoutConfiguration()
    paypal = true
  } catch (error) {
    if (!(error instanceof CommerceError)) throw error
  }
  const production = process.env.VERCEL_ENV === "production"
  const live = process.env.PAYPAL_ENVIRONMENT === "live"
  const shippo = process.env.SHIPPO_API_TOKEN?.trim()
  return {
    enabled: process.env.STALUX_CHECKOUT_ENABLED === "true",
    paypal: paypal && (!production || live),
    shipping: Boolean(
      shippo && ((!production && !live) || shippo.startsWith("shippo_live_"))
    ),
    email: Boolean(
      process.env.RESEND_API_KEY?.trim() &&
        process.env.STALUX_FROM_EMAIL?.trim()
    ),
    worker: Boolean(process.env.CRON_SECRET?.trim()),
  }
}

// Only gate new payments. Existing approvals, webhooks and refunds must keep working.
export function paymentBlocker() {
  const checks = checkoutChecks()
  if (!checks.enabled) return "Checkout is temporarily paused"
  if (!checks.paypal) return "PayPal is temporarily unavailable"
  if (!checks.shipping) return "Shipping quotes are temporarily unavailable"
  if (process.env.PAYPAL_ENVIRONMENT === "live" && !checks.worker)
    return "Checkout is temporarily paused"
  return null
}
