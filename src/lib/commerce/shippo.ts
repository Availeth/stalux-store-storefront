import "server-only"
import { CommerceError } from "./db"

export type Address = Record<string, string | null | undefined>
export type Parcel = {
  weight: number
  length: number
  width: number
  height: number
}
export type SourcedItem = {
  id: string
  title: string
  product_title: string
  product_handle: string
  part_number: string | null
  price_cents: number | null
  supplier_id: string | null
  supplier_name: string | null
  origin: Address | null
  parcel: Parcel | null
  quantity: number
  available: number
  thumbnail: string | null
}
export type QuoteLine = {
  itemId: string
  supplierId: string
  rateId: string
  service: string
  quantity: number
  unitCents: number
}
export type Quote = {
  version: number
  fingerprint: string
  expires: number
  lines: QuoteLine[]
  cents: number
}

function asShippoAddress(address: Address, fallbackName?: string | null) {
  return {
    name:
      [address.first_name, address.last_name].filter(Boolean).join(" ") ||
      address.name ||
      address.company ||
      fallbackName,
    company: address.company,
    street1: address.address_1,
    street2: address.address_2,
    city: address.city,
    state: address.province,
    zip: address.postal_code,
    country: address.country_code?.toUpperCase(),
    phone: address.phone,
  }
}

export function validParcel(parcel: Parcel | null): parcel is Parcel {
  return Boolean(
    parcel &&
      [parcel.weight, parcel.length, parcel.width, parcel.height].every(
        (value) => Number.isFinite(value) && value > 0
      )
  )
}

export function centsFromDecimal(amount: unknown): number | null {
  if (typeof amount !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(amount))
    return null
  const [dollars, cents = ""] = amount.split(".")
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"))
}

type Rate = {
  test?: boolean
  object_id?: string
  provider?: string
  amount?: string
  currency?: string
  servicelevel?: { name?: string }
}

async function rateFor(
  origin: ReturnType<typeof asShippoAddress>,
  destination: Address,
  parcel: Parcel
) {
  const token = process.env.SHIPPO_API_TOKEN
  if (
    !token ||
    (process.env.VERCEL_ENV === "production" &&
      !token.startsWith("shippo_live_"))
  )
    throw new CommerceError("Shipping quotes are temporarily unavailable", 503)
  const response = await fetch("https://api.goshippo.com/shipments/", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: `ShippoToken ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      address_from: origin,
      address_to: asShippoAddress(destination),
      parcels: [
        {
          length: String(parcel.length),
          width: String(parcel.width),
          height: String(parcel.height),
          distance_unit: "cm",
          weight: String(parcel.weight),
          mass_unit: "g",
        },
      ],
      async: false,
    }),
  })
  if (!response.ok)
    throw new CommerceError("Carrier rates are temporarily unavailable", 502)
  const { rates } = (await response.json()) as { rates?: Rate[] }
  const lowest = (rates ?? [])
    .flatMap((rate) => {
      const cents = centsFromDecimal(rate.amount)
      return rate.object_id &&
        !(rate.test && token.startsWith("shippo_live_")) &&
        rate.currency === "USD" &&
        cents !== null &&
        cents > 0
        ? [
            {
              rateId: rate.object_id,
              service: [rate.provider, rate.servicelevel?.name]
                .filter(Boolean)
                .join(" "),
              unitCents: cents,
            },
          ]
        : []
    })
    .sort((left, right) => left.unitCents - right.unitCents)[0]
  if (!lowest)
    throw new CommerceError(
      "No US shipping rate was returned for one or more packages",
      422
    )
  return lowest
}

export async function getRates(items: SourcedItem[], destination: Address) {
  const quotes = new Map<string, ReturnType<typeof rateFor>>()
  const result: QuoteLine[] = []
  // Bound concurrent upstream requests while sharing identical origins and packages.
  for (let index = 0; index < items.length; index += 5) {
    result.push(
      ...(await Promise.all(
        items.slice(index, index + 5).map(async (item) => {
          const { supplier_id, supplier_name, origin, parcel } = item
          if (!supplier_id || !origin || !validParcel(parcel))
            throw new CommerceError(
              `Shipping details are missing for ${item.product_title}`
            )
          const sender = asShippoAddress(origin, supplier_name)
          const key = JSON.stringify([sender, parcel])
          const rate = quotes.get(key) ?? rateFor(sender, destination, parcel)
          quotes.set(key, rate)
          return {
            itemId: item.id,
            supplierId: supplier_id,
            quantity: item.quantity,
            ...(await rate),
          }
        })
      ))
    )
  }
  return result
}
