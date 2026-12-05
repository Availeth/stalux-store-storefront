// Public product snapshot written by the Medusa Admin specification workflow.
export const specificationMetadataKey = "stalux_specifications"

type Value = string | number | boolean | string[] | { min: number; max: number }

type Field = {
  id: string
  label: string
  unit?: string
  filter?: "voltage" | "ip"
  value?: Value
}

type Section = { label: string; fields: Field[] }

export type ProductSpecifications = {
  version: 1
  classification: { mainId: string; subcategoryId: string; typeId?: string }
  sections: Section[]
  summaryFieldIds: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value))

export function readProductSpecifications(
  metadata: Record<string, unknown> | null | undefined
): ProductSpecifications | undefined {
  const snapshot = metadata?.[specificationMetadataKey]
  if (
    !isRecord(snapshot) ||
    snapshot.version !== 1 ||
    !isRecord(snapshot.classification) ||
    !Array.isArray(snapshot.sections)
  ) {
    return
  }

  const { mainId, subcategoryId, typeId } = snapshot.classification
  if (typeof mainId !== "string" || typeof subcategoryId !== "string") return

  const sections = snapshot.sections.flatMap((section): Section[] => {
    if (
      !isRecord(section) ||
      typeof section.label !== "string" ||
      !Array.isArray(section.fields)
    )
      return []

    return [
      {
        label: section.label,
        fields: section.fields.flatMap((field): Field[] => {
          if (
            !isRecord(field) ||
            typeof field.id !== "string" ||
            typeof field.label !== "string"
          )
            return []
          return [
            {
              id: field.id,
              label: field.label,
              unit: typeof field.unit === "string" ? field.unit : undefined,
              filter:
                field.filter === "voltage" || field.filter === "ip"
                  ? field.filter
                  : undefined,
              value: readValue(field.value),
            },
          ]
        }),
      },
    ]
  })

  return {
    version: 1,
    classification: {
      mainId,
      subcategoryId,
      typeId: typeof typeId === "string" ? typeId : undefined,
    },
    sections,
    summaryFieldIds: Array.isArray(snapshot.summaryFieldIds)
      ? snapshot.summaryFieldIds
          .filter((id): id is string => typeof id === "string")
          .slice(0, 2)
      : [],
  }
}

function readValue(value: unknown): Value | undefined {
  if (typeof value === "string") return value.trim() || undefined
  if (
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value
  if (Array.isArray(value)) {
    const items = value.filter(
      (item): item is string => typeof item === "string" && Boolean(item.trim())
    )
    return items.length ? items : undefined
  }
  if (
    isRecord(value) &&
    typeof value.min === "number" &&
    typeof value.max === "number" &&
    Number.isFinite(value.min) &&
    Number.isFinite(value.max) &&
    value.min <= value.max
  ) {
    return { min: value.min, max: value.max }
  }
}

export function formatSpecification(value: Value, unit?: string): string {
  let text: string
  if (typeof value === "boolean") text = value ? "Yes" : "No"
  else if (Array.isArray(value)) text = value.join(", ")
  else if (typeof value === "object") text = `${value.min}–${value.max}`
  else text = String(value)

  return unit ? `${text} ${unit}` : text
}

export function getSpecificationSummary(snapshot?: ProductSpecifications) {
  if (!snapshot) return []
  const fields = snapshot.sections.flatMap((section) => section.fields)
  return Array.from(new Set(snapshot.summaryFieldIds)).flatMap((id) => {
    const field = fields.find((candidate) => candidate.id === id)
    return field?.value === undefined
      ? []
      : [`${field.label}: ${formatSpecification(field.value, field.unit)}`]
  })
}

const legacyAliases: Record<string, string[]> = {
  manufacturer: ["manufacturer", "brand", "manufacturer_brand"],
  manufacturer_model: ["manufacturer_model", "model", "model_number"],
  manufacturer_part_number: [
    "manufacturer_part_number",
    "mfr_part_number",
    "mpn",
  ],
  stalux_part_number: ["stalux_part_number"],
  operating_temperature: ["operating_temperature_range", "temperature_range"],
  storage_temperature: ["storage_temperature_range"],
  operating_humidity: ["ambient_humidity", "humidity"],
  ip_rating: ["ip", "ingress_protection", "ingress_protection_rating"],
  ip_arm: ["arm_ip", "arm_ip_rating"],
  ip_wrist: ["wrist_ip", "wrist_ip_rating", "eoat_ip_rating"],
  power_supply_voltage: ["supply_voltage"],
  certifications: ["certifications_compliance", "regulatory_compliance"],
  mounting_type: ["mounting"],
}

export function legacySpecifications(
  metadata: Record<string, unknown> | null | undefined,
  snapshot?: ProductSpecifications
) {
  const populated =
    snapshot?.sections
      .flatMap((section) => section.fields)
      .filter((field) => field.value !== undefined) ?? []
  const duplicates = new Set(
    populated.flatMap(({ id }) => [id, ...(legacyAliases[id] ?? [])])
  )
  if (populated.some(({ filter }) => filter === "voltage"))
    duplicates.add("voltage")
  if (snapshot?.classification.subcategoryId) {
    for (const key of [
      "category",
      "subcategory",
      "product_category",
      "product_subcategory",
    ])
      duplicates.add(key)
  }

  return Object.entries(metadata ?? {}).flatMap(([key, raw]) => {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]+/g, "_")
    if (
      duplicates.has(normalized) ||
      /^(?:_|stalux_spec|specifications?_|templates?_|classification_|internal_)/i.test(
        key
      ) ||
      /^(?:classification|primary_category|primary_subcategory|product_type_id)(?:_id)?$/.test(
        normalized
      ) ||
      /(?:^|_)(?:url|file|href|link)s?$/.test(normalized) ||
      (typeof raw !== "string" &&
        typeof raw !== "number" &&
        typeof raw !== "boolean")
    )
      return []

    const value = readValue(raw)
    if (
      value === undefined ||
      (typeof value === "string" &&
        /^(?:\w+:\/\/|https?:|data:|blob:|\/\/|\/.*\.(?:pdf|zip|step|stp|dwg|dxf)(?:$|[?#]))/i.test(
          value
        ))
    )
      return []
    return [
      {
        label: key
          .replace(/_/g, " ")
          .replace(/\b\w/g, (character) => character.toUpperCase()),
        value: String(value),
      },
    ]
  })
}
