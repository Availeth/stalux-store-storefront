import "server-only"
import { CommerceError } from "./db"

export type Capture = {
  id: string
  status: string
  amount: { currency_code: string; value: string }
}
export type PayPalOrder = {
  id: string
  status: string
  purchase_units?: {
    reference_id?: string
    amount?: Capture["amount"]
    payments?: { captures?: Capture[] }
  }[]
}
export type PayPalRefund = {
  id: string
  status: string
  amount: Capture["amount"]
  invoice_id?: string
}

function paypalConfiguration() {
  const environment = process.env.PAYPAL_ENVIRONMENT
  const client = process.env.PAYPAL_CLIENT_ID
  const secret = process.env.PAYPAL_CLIENT_SECRET
  if (
    (environment !== "live" && environment !== "sandbox") ||
    !client ||
    !secret
  ) {
    throw new CommerceError("PayPal is temporarily unavailable", 503)
  }
  const baseUrl =
    environment === "live"
      ? "https://api-m.paypal.com"
      : "https://api-m.sandbox.paypal.com"
  return { baseUrl, client, secret }
}

export function requirePayPalCheckoutConfiguration() {
  const { client } = paypalConfiguration()
  if (
    process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID !== client ||
    !process.env.PAYPAL_WEBHOOK_ID
  ) {
    throw new CommerceError("PayPal is temporarily unavailable", 503)
  }
}

let oauth:
  | { baseUrl: string; client: string; token: string; expires: number }
  | undefined

async function accessToken({
  baseUrl,
  client,
  secret,
}: ReturnType<typeof paypalConfiguration>) {
  if (
    oauth?.baseUrl === baseUrl &&
    oauth.client === client &&
    oauth.expires > Date.now()
  ) {
    return oauth.token
  }
  const response = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${client}:${secret}`).toString(
        "base64"
      )}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  })
  if (!response.ok)
    throw new CommerceError("PayPal is temporarily unavailable", 502)
  const data = (await response.json()) as {
    access_token: string
    expires_in: number
  }
  oauth = {
    baseUrl,
    client,
    token: data.access_token,
    expires: Date.now() + Math.max(0, data.expires_in - 60) * 1000,
  }
  return oauth.token
}

async function call<T>(path: string, body?: unknown, requestId?: string) {
  const config = paypalConfiguration()
  const access = await accessToken(config)
  const response = await fetch(config.baseUrl + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(16000),
    headers: {
      Authorization: `Bearer ${access}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(requestId ? { "PayPal-Request-Id": requestId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const result = (await response.json().catch(() => ({}))) as {
      details?: { issue?: string }[]
    }
    const issue = result.details?.[0]?.issue
    throw new PayPalRequestError(response.status, issue)
  }
  return response.json() as Promise<T>
}

export class PayPalRequestError extends CommerceError {
  constructor(readonly providerStatus: number, readonly issue?: string) {
    super(
      "PayPal could not process this request. Check the payment status before retrying",
      502
    )
  }
}

export const formattedCents = (cents: number) =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`
const requestId = (action: string, id: string) =>
  `${action}-${id.replaceAll("-", "").slice(0, 29)}`

export const createPayPalOrder = (
  id: string,
  cents: number,
  shipTo: Record<string, string | null | undefined>
) =>
  call<PayPalOrder>(
    "/v2/checkout/orders",
    {
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: id,
          custom_id: id,
          amount: { currency_code: "USD", value: formattedCents(cents) },
          shipping: {
            name: {
              full_name: [shipTo.first_name, shipTo.last_name]
                .filter(Boolean)
                .join(" "),
            },
            address: {
              address_line_1: shipTo.address_1,
              address_line_2: shipTo.address_2 || undefined,
              admin_area_1: shipTo.province,
              admin_area_2: shipTo.city,
              postal_code: shipTo.postal_code,
              country_code: "US",
            },
          },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: { shipping_preference: "SET_PROVIDED_ADDRESS" },
        },
      },
    },
    requestId("create", id)
  )

export const getPayPalOrder = (id: string) =>
  call<PayPalOrder>(`/v2/checkout/orders/${encodeURIComponent(id)}`)
export const capturePayPalOrder = (id: string, attemptId: string) =>
  call<PayPalOrder>(
    `/v2/checkout/orders/${encodeURIComponent(id)}/capture`,
    {},
    requestId("capture", attemptId)
  )
export const refundPayPalCapture = (
  id: string,
  refundId: string,
  cents: number
) =>
  call<PayPalRefund>(
    `/v2/payments/captures/${encodeURIComponent(id)}/refund`,
    {
      amount: { currency_code: "USD", value: formattedCents(cents) },
      invoice_id: refundId,
    },
    requestId("refund", refundId)
  )

let checkedHook: { key: string; until: number } | undefined

export async function checkPayPalWebhook(force = false) {
  requirePayPalCheckoutConfiguration()
  const hook = process.env.PAYPAL_WEBHOOK_ID!
  const expected = new URL(
    "/api/paypal/webhook",
    // The sign-in redirect origin can be a Vercel alias. PayPal needs the canonical, non-redirecting endpoint.
    process.env.VERCEL_ENV === "production"
      ? "https://www.staluxautomation.com"
      : process.env.NEXT_PUBLIC_BASE_URL
  ).href
  const key = [
    paypalConfiguration().baseUrl,
    process.env.PAYPAL_CLIENT_ID,
    hook,
    expected,
  ].join("|")
  if (!force && checkedHook?.key === key && checkedHook.until > Date.now())
    return
  checkedHook = undefined
  const result = await call<{ url?: string; event_types?: { name: string }[] }>(
    "/v1/notifications/webhooks/" + encodeURIComponent(hook)
  )
  const events = new Set(result.event_types?.map((event) => event.name))
  const required = ["COMPLETED", "PENDING", "REFUNDED", "REVERSED"]
  if (
    result.url !== expected ||
    !expected.startsWith("https://") ||
    (!events.has("*") &&
      (!required.every((name) => events.has("PAYMENT.CAPTURE." + name)) ||
        !(
          events.has("PAYMENT.CAPTURE.DENIED") ||
          events.has("PAYMENT.CAPTURE.DECLINED")
        )))
  ) {
    throw new CommerceError(
      "Check the PayPal webhook URL and capture event subscriptions",
      503
    )
  }
  checkedHook = { key, until: Date.now() + 5 * 60 * 1000 }
}

export async function verifyPayPalEvent(
  headers: Headers,
  event: Record<string, unknown>
) {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID
  if (!webhookId)
    throw new CommerceError("PayPal webhooks are not configured", 503)
  const fields = Object.fromEntries(
    [
      "auth_algo",
      "cert_url",
      "transmission_id",
      "transmission_sig",
      "transmission_time",
    ].map((field) => [
      field,
      headers.get(`paypal-${field.replaceAll("_", "-")}`),
    ])
  )
  if (Object.values(fields).some((value) => !value)) return false
  const result = await call<{ verification_status: string }>(
    "/v1/notifications/verify-webhook-signature",
    {
      ...fields,
      webhook_id: webhookId,
      webhook_event: event,
    }
  )
  return result.verification_status === "SUCCESS"
}
