export const productKey = "stalux_specifications"
export const libraryKey = "stalux_specification_templates"
export const assignmentKey = "stalux_specification_assignment"
export const commonId = "common"
export const inputTypes = [
  "text",
  "long-text",
  "number",
  "range",
  "boolean",
  "select",
  "multi-select",
] as const

export type InputType = (typeof inputTypes)[number]
export type Value =
  | string
  | number
  | boolean
  | string[]
  | { min: number; max: number }
export type Entry = Value | { min: string; max: string }
export type Entries = Record<string, Entry | undefined>

export type Field = {
  id: string
  label: string
  section: string
  input: InputType
  unit?: string
  help?: string
  required?: boolean
  choices?: string[]
  typeIds?: string[]
  retired?: boolean
  filter?: "voltage" | "ip"
}

export type Template = {
  id: string
  name: string
  fields: Field[]
  summaryFieldIds: string[]
}
export type ProductType = { id: string; label: string }
export type Assignment = { templateId?: string | null; types?: ProductType[] }
export type Category = {
  id: string
  name: string
  handle: string
  parent_category_id?: string | null
  metadata?: Record<string, unknown> | null
}

export type Classification = {
  mainId: string
  subcategoryId: string
  typeId?: string
}
export type Snapshot = {
  version: 1
  classification: Classification
  sections: { label: string; fields: SavedField[] }[]
  retained?: SavedField[]
  summaryFieldIds: string[]
}

type SavedField = Pick<Field, "id" | "label" | "input" | "unit" | "filter"> & {
  value?: Value
}

export const emptyClassification: Classification = {
  mainId: "",
  subcategoryId: "",
}

export function categoryPath(id: string, categories: Map<string, Category>) {
  const path: Category[] = []
  const seen = new Set<string>()
  let category = categories.get(id)
  while (category && !seen.has(category.id)) {
    path.unshift(category)
    seen.add(category.id)
    category = categories.get(category.parent_category_id ?? "")
  }
  return path
}

export function readSnapshot(
  metadata?: Record<string, unknown> | null
): Snapshot | undefined {
  const value = metadata?.[productKey] as Snapshot | undefined
  if (
    value?.version === 1 &&
    value.classification &&
    Array.isArray(value.sections)
  )
    return value
}

export const savedFields = (snapshot?: Snapshot) => [
  ...(snapshot?.sections.flatMap(({ fields }) => fields) ?? []),
  ...(snapshot?.retained ?? []),
]

export function getAssignment(category: Category): Assignment {
  return (category.metadata?.[assignmentKey] as Assignment | undefined) ?? {}
}

export function resolve(
  categories: Category[],
  templates: Template[],
  defaults: (category: Category) => Assignment,
  classification: Classification,
  override?: { id: string; assignment: Assignment }
) {
  const category = categories.find(
    ({ id }) => id === (classification.subcategoryId || classification.mainId)
  )
  const categoryById = new Map(categories.map((item) => [item.id, item]))
  const assignmentFor = (item: Category) => {
    const saved =
      item.id === override?.id ? override.assignment : getAssignment(item)
    return { ...defaults(item), ...saved }
  }
  const types = category ? assignmentFor(category).types ?? [] : []
  let current = category
  let template: Template | undefined
  let missingTemplate = false
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    const assignment = assignmentFor(current)
    if (assignment.templateId) {
      template = templates.find(({ id }) => id === assignment.templateId)
      missingTemplate = !template
      break
    }
    current = categoryById.get(current.parent_category_id ?? "")
  }
  const common = templates.find(({ id }) => id === commonId)
  const fields = new Map<string, Field>()
  for (const field of [
    ...(common?.fields ?? []),
    ...(template?.fields ?? []),
  ]) {
    if (
      field.typeIds?.length &&
      (!classification.typeId || !field.typeIds.includes(classification.typeId))
    )
      continue
    if (!fields.has(field.id)) fields.set(field.id, field)
  }
  const typeRequired = types.some(({ id }) =>
    template?.fields.some(
      (field) => !field.retired && field.typeIds?.includes(id)
    )
  )
  return {
    fields: Array.from(fields.values()),
    template,
    summaryFieldIds: (
      template?.summaryFieldIds ??
      common?.summaryFieldIds ??
      []
    ).filter((id) => fields.has(id)),
    types,
    typeRequired,
    missingTemplate: missingTemplate || !common,
  }
}

export const sameFormat = (
  left: Pick<Field, "input" | "unit">,
  right: Pick<Field, "input" | "unit">
) => left.input === right.input && (left.unit || "") === (right.unit || "")

export function groupFields<T extends { section: string }>(fields: T[]) {
  const groups = new Map<string, T[]>()
  for (const field of fields) {
    const group = groups.get(field.section) ?? []
    group.push(field)
    groups.set(field.section, group)
  }
  return Array.from(groups)
}

export function normalize(
  field: Field,
  entry?: Entry
): { value?: Value; error?: string } {
  if (
    entry == null ||
    (typeof entry === "string" && !entry.trim()) ||
    (Array.isArray(entry) && !entry.length)
  )
    return {}
  switch (field.input) {
    case "number": {
      const value = numeric(entry)
      return value === undefined
        ? { error: "Enter a valid number." }
        : { value }
    }
    case "range": {
      if (typeof entry !== "object" || !("min" in entry))
        return { error: "Enter a valid range." }
      if (entry.min === "" && entry.max === "") return {}
      const min = numeric(entry.min)
      const max = numeric(entry.max)
      if (min === undefined || max === undefined)
        return { error: "Enter both ends of the range." }
      return min <= max
        ? { value: { min, max } }
        : { error: "Minimum must be at or below maximum." }
    }
    case "boolean":
      return typeof entry === "boolean"
        ? { value: entry }
        : { error: "Choose Yes or No." }
    case "select":
      return typeof entry === "string" && field.choices?.includes(entry)
        ? { value: entry }
        : { error: "Choose one of the available options." }
    case "multi-select":
      return Array.isArray(entry) &&
        entry.every((value) => field.choices?.includes(value))
        ? { value: entry }
        : { error: "Choose from the available options." }
    default:
      return typeof entry === "string"
        ? { value: entry.trim() }
        : { error: "Enter a text value." }
  }
}

function numeric(value: unknown) {
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined
  if (
    typeof value !== "string" ||
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())
  )
    return
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

export function fieldErrors(
  fields: Field[],
  values: Entries,
  publishing: boolean
) {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    if (field.retired) continue
    const { value, error } = normalize(field, values[field.id])
    if (error) errors[field.id] = error
    else if (publishing && field.required && value === undefined)
      errors[field.id] = "Enter a value before publishing."
  }
  return errors
}

export function formatValue(value: Entry | undefined, unit?: string) {
  if (value === undefined || value === "") return ""
  let text: string
  if (typeof value === "boolean") text = value ? "Yes" : "No"
  else if (Array.isArray(value)) text = value.join(", ")
  else if (typeof value === "object")
    text =
      value.min === "" && value.max === "" ? "" : `${value.min}–${value.max}`
  else text = String(value)
  return text && unit ? `${text} ${unit}` : text
}

export function toSnapshot(
  classification: Classification,
  fields: Field[],
  values: Entries,
  summaryFieldIds: string[]
): Snapshot {
  const groups = groupFields(
    fields.filter((field) => !field.retired || values[field.id] !== undefined)
  )
  return {
    version: 1,
    classification,
    summaryFieldIds: summaryFieldIds.slice(0, 2),
    sections: groups.map(([label, entries]) => ({
      label,
      fields: entries.map((field) => ({
        id: field.id,
        label: field.label,
        input: field.input,
        unit: field.unit,
        filter: field.filter,
        value: field.retired
          ? (values[field.id] as Value | undefined)
          : normalize(field, values[field.id]).value,
      })),
    })),
  }
}
