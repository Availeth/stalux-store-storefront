import {
  formatSpecification,
  readProductSpecifications,
  specificationMetadataKey,
} from "./product-specifications"
import { HttpTypes } from "@medusajs/types"
import type { SortOptions } from "@modules/store/components/refinement-list/sort-products"

export const engineeringFilters = [
  { key: "voltage", value: "24v-dc", label: "24V DC" },
  { key: "voltage", value: "230v-ac", label: "230V AC" },
  { key: "voltage", value: "480v-ac", label: "480V AC" },
  { key: "ip", value: "ip20", label: "IP20" },
  { key: "ip", value: "ip65", label: "IP65" },
  { key: "ip", value: "ip67", label: "IP67" },
] as const

export type CatalogFilters = {
  category?: string
  voltage?: "24v-dc" | "230v-ac" | "480v-ac"
  ip?: "ip20" | "ip65" | "ip67"
  inStock?: boolean
}

export type CatalogSearchParams = Record<string, string | string[] | undefined>

export function parseCatalogSearch(
  params: CatalogSearchParams | URLSearchParams
) {
  const first = (key: string) => {
    const value =
      params instanceof URLSearchParams ? params.get(key) : params[key]
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined
  }
  const voltage = first("voltage")
  const ip = first("ip")
  const sort = first("sortBy")
  const sortBy: SortOptions =
    sort === "price_asc" || sort === "price_desc" ? sort : "created_at"
  const page = Number(first("page"))
  const filters: CatalogFilters = {
    category: first("category"),
    voltage: engineeringFilters.find(
      (filter) => filter.key === "voltage" && filter.value === voltage
    )?.value as CatalogFilters["voltage"],
    ip: engineeringFilters.find(
      (filter) => filter.key === "ip" && filter.value === ip
    )?.value as CatalogFilters["ip"],
    inStock: first("in_stock") === "true",
  }

  return {
    query: first("q"),
    sortBy,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    filters,
  }
}

export const isProductInStock = (product: HttpTypes.StoreProduct) =>
  (product.variants ?? []).some(
    (variant) =>
      variant.manage_inventory === false ||
      (typeof variant.inventory_quantity === "number" &&
        variant.inventory_quantity > 0)
  )

const specificationText = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number")
    return String(value)
  if (Array.isArray(value)) return value.map(specificationText).join(" ")
  if (value && typeof value === "object") {
    return Object.entries(value)
      .map(([key, entry]) => `${key} ${specificationText(entry)}`)
      .join(" ")
  }
  return ""
}

export const productMatchesCatalogFilters = (
  product: HttpTypes.StoreProduct,
  filters: CatalogFilters
) => {
  if (filters.inStock && !isProductInStock(product)) return false
  if (!filters.voltage && !filters.ip) return true

  const metadata = { ...product.metadata }
  delete metadata[specificationMetadataKey]
  const structured =
    readProductSpecifications(product.metadata)?.sections.flatMap(
      (section) => section.fields
    ) ?? []
  const matchingText = (filter: "voltage" | "ip") =>
    structured
      .filter((field) => field.filter === filter && field.value !== undefined)
      .map((field) => formatSpecification(field.value!, field.unit))

  const legacy = () =>
    specificationText([
      product.title,
      product.subtitle,
      product.description,
      metadata,
      product.tags?.map((tag) => tag.value),
      product.variants?.map((variant) => [
        variant.title,
        variant.sku,
        variant.metadata,
        variant.options?.map((option) => option.value),
      ]),
    ])

  const normalizedLegacy = () =>
    legacy()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")

  if (filters.voltage) {
    const [voltage, current] = filters.voltage.split("-")
    const amount = Number(voltage.slice(0, -1))
    const mode = `${current[0]}[\\s.]*${current[1]}\\.?`
    const volts = "(?:v(?:olts?)?)"
    const pattern = new RegExp(
      `(?<![\\d.])([0-9]+(?:\\.[0-9]+)?)(?:\\s*(?:${volts})?\\s*[-–—/]\\s*([0-9]+(?:\\.[0-9]+)?))?\\s*${volts}\\s*${mode}\\b`,
      "gi"
    )
    const alternate = new RegExp(
      `\\b${mode}\\s*${amount}\\s*${volts}\\b|\\b${amount}\\s+${mode}\\s*${volts}\\b`,
      "i"
    )
    const values = matchingText("voltage")
    const matchesVoltage = (text: string) =>
      alternate.test(text) ||
      Array.from(text.matchAll(pattern)).some(([match, lower, upper]) => {
        if (!upper) return Number(lower) === amount
        if (Number(lower) === amount || Number(upper) === amount) return true
        return (
          !match.includes("/") &&
          Number(lower) <= amount &&
          amount <= Number(upper)
        )
      })
    if (values.length) {
      if (!values.some(matchesVoltage)) return false
    } else {
      const previousPattern = new RegExp(
        `\\b${amount}\\s*(?:v|volts?)\\s*${current[0]}\\s*${current[1]}\\b`
      )
      if (
        !matchesVoltage(legacy()) &&
        !previousPattern.test(normalizedLegacy())
      )
        return false
    }
  }

  if (filters.ip) {
    const rating = filters.ip.slice(2)
    const pattern = new RegExp(
      `\\bip[\\s-]*(?:(?:rating|protection)[\\s:-]*)?${rating}\\b`,
      "i"
    )
    const values = matchingText("ip")
    if (values.length) {
      if (
        !values.some((value) => pattern.test(value) || value.trim() === rating)
      )
        return false
    } else if (!pattern.test(legacy()) && !pattern.test(normalizedLegacy()))
      return false
  }

  return true
}
