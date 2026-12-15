import "server-only"
import { randomUUID } from "node:crypto"
import {
  productMatchesCatalogFilters,
  engineeringFilters,
} from "../util/catalog-filters"
import type { HttpTypes } from "@medusajs/types"
import {
  PRODUCT_HANDLE_MAX_LENGTH,
  productHandleFromTitle,
} from "../util/product-handle"
import {
  CommerceError,
  Connection,
  database,
  one,
  requireRecord,
  rows,
  transaction,
} from "./db"
import { Address, Parcel, validParcel } from "./shippo"
import { validateAddress } from "./cart"
import { initialAssignment } from "./specifications/defaults"
import {
  categoryPath,
  fieldErrors,
  inputTypes,
  resolve,
  toSnapshot,
  type Assignment,
  type Category,
  type Entries,
  type Template,
} from "./specifications/model"

type CategoryRow = Category & {
  description: string
  rank: number
  visible: boolean
  assignment: Assignment
}
type TemplateRow = {
  template_id: string
  version: number
  definition: Template
}
type Binding = { versions: Record<string, number>; assignment?: Assignment }
type ProductPricing = {
  price_cents: number | null
  supplier_id: string | null
  origin_override?: Address | null
  parcel: Parcel | null
  quantity: number
}

// Use the same row for display and saving, including previously inactive products.
const primaryItem = `select id,part_number,price_cents,supplier_id,origin_override,parcel,
  confirmed_quantity as quantity from commerce.items where product_id=$1
  order by active desc,display->>'rank',id limit 1`
type StoredItem = ProductPricing & { id: string; part_number: string | null }

export type EditorProduct = {
  id: string
  title: string
  handle: string
  manufacturer: string
  category_id: string | null
  type_id: string | null
  revision: number
  published: boolean
  display: {
    description?: string
    subtitle?: string
    images?: { id: string; url: string }[]
    thumbnail?: string
    metadata?: Record<string, unknown>
  }
  spec_values: Entries
  template_versions: Binding
}
const idPattern = /^[a-z0-9][a-z0-9_-]{0,100}$/i
const handlePattern = /^[a-z0-9][a-z0-9-]{0,100}$/
const catalogWriteLock = "select pg_advisory_xact_lock(7093641)"

async function availableProductHandle(title: string, db: Connection) {
  const base = productHandleFromTitle(title)
  const matching = await rows<{ handle: string }>(
    "select handle from commerce.products where handle like $1",
    [`${base.slice(0, PRODUCT_HANDLE_MAX_LENGTH - 11)}%`],
    db
  )
  const taken = new Set(matching.map(({ handle }) => handle))
  let candidate = base
  for (let number = 2; taken.has(candidate); number++) {
    const suffix = `-${number}`
    const stem = base
      .slice(0, PRODUCT_HANDLE_MAX_LENGTH - suffix.length)
      .replace(/-+$/, "")
    candidate = stem + suffix
  }
  return candidate
}
const obsoleteField = (id: string) =>
  ["stalux_part_number", "manufacturer_part_number"].includes(id)

export function productFacets(product: Record<string, unknown>) {
  return engineeringFilters
    .filter((filter) =>
      productMatchesCatalogFilters(
        product as unknown as HttpTypes.StoreProduct,
        { [filter.key]: filter.value }
      )
    )
    .map((filter) => filter.value)
}

export async function catalogSettings(
  db: Connection = database(),
  binding?: Binding
) {
  const [categories, all] = await Promise.all([
    rows<CategoryRow>(
      "select id,handle,name,parent_id parent_category_id,description,rank,visible,assignment from commerce.categories order by rank,name",
      [],
      db
    ),
    rows<TemplateRow>(
      `select t.* from commerce.template_versions t
      where ($1::jsonb ? t.template_id and t.version=($1::jsonb->>t.template_id)::int)
      or (not ($1::jsonb ? t.template_id) and not exists(select 1 from commerce.template_versions later
        where later.template_id=t.template_id and later.version>t.version)) order by t.template_id`,
      [binding?.versions ?? {}],
      db
    ),
  ])
  return {
    categories,
    templates: all.map((row) => ({
      ...row.definition,
      fields: row.definition.fields.filter((field) => !obsoleteField(field.id)),
    })),
    versions: Object.fromEntries(
      all.map((row) => [row.template_id, row.version])
    ),
  }
}

export async function catalogEditor(id?: string) {
  const product = id
    ? requireRecord(
        await one<EditorProduct>(
          "select * from commerce.products where id=$1",
          [id]
        ),
        "Product"
      )
    : undefined
  const [settings, pinned, pricing, suppliers] = await Promise.all([
    catalogSettings(),
    product?.template_versions.versions
      ? catalogSettings(database(), product.template_versions)
      : undefined,
    id ? one<StoredItem>(primaryItem, [id]) : undefined,
    rows<{ id: string; name: string }>(
      "select id,name from commerce.suppliers order by name"
    ),
  ])
  return { product, pricing, suppliers, ...settings, pinned }
}

export async function saveProduct(
  input: {
    id: string
    title: string
    handle: string
    manufacturer: string
    category: string
    type: string
    revision: number
    description: string
    subtitle: string
    images: string[]
    upgrade: boolean
    publish: boolean
    values: Entries
    pricing: ProductPricing
    initialQuantity?: number
  },
  actor: string
) {
  return transaction(async (db) => {
    if (!input.title.trim()) throw new CommerceError("Enter a product title")
    await db.query(catalogWriteLock)
    const existing = input.id
      ? requireRecord(
          await one<EditorProduct>(
            "select * from commerce.products where id=$1 for update",
            [input.id],
            db
          ),
          "Product"
        )
      : undefined
    if (existing && existing.revision !== input.revision)
      throw new CommerceError(
        "The product was edited elsewhere. Reload and try again",
        409
      )
    if (
      input.handle &&
      input.handle !== existing?.handle &&
      !handlePattern.test(input.handle)
    )
      throw new CommerceError(
        "Use lowercase letters, numbers, and hyphens for the URL handle"
      )
    const pinned =
      !input.upgrade &&
      existing?.published &&
      existing?.category_id === input.category &&
      existing?.type_id === (input.type || null)
        ? existing.template_versions
        : undefined
    const { categories, templates, versions } = await catalogSettings(
      db,
      pinned?.versions ? pinned : undefined
    )
    const byId = new Map(categories.map((category) => [category.id, category]))
    const trail = categoryPath(input.category, byId)
    const selectedCategory = byId.get(input.category)
    if (input.category && !selectedCategory)
      throw new CommerceError("Choose an existing category")
    const problems: string[] = []
    if (input.publish) {
      if (!selectedCategory)
        problems.push("Select a category before publishing.")
      else if (trail.some(({ id }) => !byId.get(id)?.visible))
        problems.push("Choose a visible category with no hidden parents.")
    }
    const classification = {
      mainId: trail[0]?.id ?? "",
      subcategoryId: selectedCategory?.id ?? "",
      typeId: input.type || undefined,
    }
    const configured = resolve(
      categories.map((category) => ({
        ...category,
        metadata: {
          stalux_specification_assignment: pinned?.assignment
            ? category.id === selectedCategory?.id
              ? pinned.assignment
              : {}
            : category.assignment,
        },
      })),
      templates,
      pinned?.assignment ? () => ({}) : initialAssignment,
      classification
    )
    const values = { ...existing?.spec_values, ...input.values }
    const errors = fieldErrors(configured.fields, values, input.publish)
    if (Object.keys(errors).length) {
      problems.push(
        configured.fields
          .filter((field) => errors[field.id])
          .map((field) => `${field.label}: ${errors[field.id]}`)
          .join(" ")
      )
    }
    if (input.publish && configured.missingTemplate) {
      problems.push(
        "The selected category needs an available specification template before publishing."
      )
    }
    if (
      (configured.typeRequired && input.publish && !input.type) ||
      (input.type && !configured.types.some((type) => type.id === input.type))
    ) {
      problems.push("Select an applicable product type.")
    }
    const { price_cents, supplier_id, parcel, quantity, origin_override } =
      input.pricing
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647)
      problems.push("Enter a whole number of units, zero or greater.")
    if (input.publish) {
      if (!input.manufacturer) problems.push("Enter a manufacturer.")
      if (!price_cents || price_cents < 0)
        problems.push("Enter a positive USD price.")
      if (!supplier_id) problems.push("Choose a supplier.")
      if (!validParcel(parcel))
        problems.push(
          "Enter the packed weight (kg) and length, width and height (cm)."
        )
    }
    if (problems.length) throw new CommerceError(problems.join(" "))
    const origin = origin_override ? validateAddress(origin_override) : null
    const id = existing?.id ?? randomUUID()
    const current = existing
      ? await one<StoredItem>(primaryItem + " for update", [id], db)
      : undefined
    // A sale can reduce stock while someone is editing other product details.
    const stock =
      current && quantity === input.initialQuantity
        ? current.quantity
        : quantity
    const snapshot = toSnapshot(
      classification,
      configured.fields.filter((field) => !field.retired),
      values,
      configured.summaryFieldIds
    )
    const images = input.images.map((url) => ({ id: url, url }))
    const display = {
      ...existing?.display,
      description: input.description,
      subtitle: input.subtitle,
      images,
      thumbnail: images[0]?.url ?? null,
      metadata: {
        ...existing?.display.metadata,
        stalux_specifications: snapshot,
      },
    }
    const facets = productFacets({
      ...display,
      title: input.title,
      variants: [
        {
          title: input.title,
          metadata: { manufacturer_part_number: current?.part_number },
        },
      ],
    })
    const selected = [configured.template?.id, "common"].filter(
      (key): key is string => !!key && versions[key] !== undefined
    )
    const binding: Binding = {
      assignment: {
        templateId: configured.template?.id ?? null,
        types: configured.types,
      },
      versions: Object.fromEntries(selected.map((key) => [key, versions[key]])),
    }
    const search = [
      input.title,
      input.manufacturer,
      input.subtitle,
      input.description,
      current?.part_number,
    ].join(" ")
    const handle =
      input.handle ||
      existing?.handle ||
      (await availableProductHandle(input.title, db))
    await db.query(
      `insert into commerce.products(id,handle,title,manufacturer,category_id,type_id,published,display,spec_values,template_versions,facets,search_text)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict(id) do update set handle=excluded.handle,title=excluded.title,
      manufacturer=excluded.manufacturer,category_id=excluded.category_id,type_id=excluded.type_id,published=excluded.published,
      display=excluded.display,spec_values=excluded.spec_values,template_versions=excluded.template_versions,
      facets=excluded.facets,search_text=excluded.search_text,updated_at=now(),revision=commerce.products.revision+1`,
      [
        id,
        handle,
        input.title,
        input.manufacturer,
        selectedCategory?.id ?? null,
        input.type || null,
        input.publish,
        display,
        values,
        binding,
        facets,
        search,
      ]
    )
    const itemId = current?.id ?? randomUUID()
    // Keep older rows for existing orders, with only one price available for sale.
    if (existing) {
      await db.query(
        "update commerce.items set active=false where product_id=$1 and id<>$2 and active",
        [id, itemId]
      )
    }
    await db.query(
      `insert into commerce.items(id,product_id,manufacturer_key,title,price_cents,supplier_id,parcel,origin_override,confirmed_quantity,active)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
      on conflict(id) do update set manufacturer_key=excluded.manufacturer_key,title=excluded.title,
      price_cents=excluded.price_cents,supplier_id=excluded.supplier_id,parcel=excluded.parcel,
      origin_override=excluded.origin_override,confirmed_quantity=excluded.confirmed_quantity,active=true`,
      [
        itemId,
        id,
        input.manufacturer.trim().toLowerCase() || null,
        input.title,
        price_cents,
        supplier_id,
        parcel,
        origin,
        stock,
      ]
    )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,$2,$3)",
      [actor, input.publish ? "product.publish" : "product.draft", id]
    )
    return id
  })
}

export async function saveCategory(
  category: {
    id: string
    handle: string
    name: string
    description: string
    rank: number
    parent: string
    visible: boolean
    assignment: Assignment
  },
  actor: string
) {
  if (!category.name || !handlePattern.test(category.handle))
    throw new CommerceError("Enter a name and a valid URL handle")
  await transaction(async (db) => {
    await db.query(catalogWriteLock)
    const id = category.id || randomUUID()
    const ancestors = await rows<{ id: string }>(
      `with recursive tree as (
      select id,parent_id from commerce.categories where id=$1 union
      select c.id,c.parent_id from commerce.categories c join tree on c.id=tree.parent_id
    ) select id from tree`,
      [category.parent || null],
      db
    )
    if (ancestors.some((parent) => parent.id === id))
      throw new CommerceError("Choose a parent outside this category's branch")
    await db.query(
      `insert into commerce.categories(id,handle,name,description,rank,parent_id,visible,assignment)
      values($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict(id) do update set handle=excluded.handle,name=excluded.name,description=excluded.description,
      rank=excluded.rank,parent_id=excluded.parent_id,visible=excluded.visible,assignment=excluded.assignment`,
      [
        id,
        category.handle,
        category.name,
        category.description,
        category.rank,
        category.parent || null,
        category.visible,
        category.assignment,
      ]
    )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,'category.save',$2)",
      [actor, id]
    )
  })
}

export async function saveTemplate(template: Template, actor: string) {
  if (
    !template ||
    typeof template.name !== "string" ||
    !template.name.trim() ||
    !idPattern.test(template.id) ||
    !Array.isArray(template.fields) ||
    !Array.isArray(template.summaryFieldIds) ||
    template.summaryFieldIds.length > 2
  )
    throw new CommerceError("Enter a valid template")
  const keys = new Set<string>()
  for (const field of template.fields) {
    if (
      !field ||
      !idPattern.test(field.id) ||
      obsoleteField(field.id) ||
      keys.has(field.id) ||
      !inputTypes.includes(field.input) ||
      typeof field.label !== "string" ||
      !field.label.trim() ||
      typeof field.section !== "string" ||
      !field.section.trim() ||
      (["select", "multi-select"].includes(field.input) &&
        (!Array.isArray(field.choices) ||
          !field.choices.length ||
          field.choices.some((choice) => typeof choice !== "string"))) ||
      (field.typeIds !== undefined &&
        (!Array.isArray(field.typeIds) ||
          field.typeIds.some((id) => typeof id !== "string")))
    ) {
      throw new CommerceError(
        "Each field needs a unique key, label, section, supported input type, and choices for select inputs"
      )
    }
    keys.add(field.id)
  }
  if (template.summaryFieldIds.some((id) => !keys.has(id)))
    throw new CommerceError("Choose product card fields from this template")
  await transaction(async (db) => {
    await db.query("select pg_advisory_xact_lock(hashtext($1))", [template.id])
    const previous = await one<{ definition: Template }>(
      "select definition from commerce.template_versions where template_id=$1 order by version desc limit 1",
      [template.id],
      db
    )
    const existingFields = new Map(
      previous?.definition.fields.map((field) => [field.id, field])
    )
    for (const field of template.fields) {
      const original = existingFields.get(field.id)
      if (
        original &&
        (original.input !== field.input ||
          (original.unit ?? "") !== (field.unit ?? ""))
      ) {
        throw new CommerceError(
          `Add a new field key to change the type or unit of ${original.label}`
        )
      }
    }
    await db.query(
      `insert into commerce.template_versions(template_id,version,definition)
      select $1,coalesce(max(version),0)+1,$2 from commerce.template_versions where template_id=$1`,
      [template.id, template]
    )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,'template.version',$2)",
      [actor, template.id]
    )
  })
}

export async function saveSupplier(
  id: string,
  name: string,
  email: string,
  address: Address,
  actor: string
) {
  const origin = validateAddress(
    { ...address, province: address.province?.trim().toUpperCase() },
    { requireContactName: false }
  )
  const supplierName =
    name.trim() ||
    origin.company?.trim() ||
    `${origin.address_1}, ${origin.city}, ${origin.province} ${origin.postal_code}`
  await transaction(async (db) => {
    const key = id || randomUUID()
    await db.query(
      `insert into commerce.suppliers(id,name,contact_email,origin) values($1,$2,$3,$4)
      on conflict(id) do update set name=excluded.name,contact_email=excluded.contact_email,origin=excluded.origin,updated_at=now()`,
      [key, supplierName, email || null, origin]
    )
    await db.query(
      "insert into commerce.audit(actor,action,entity_id) values($1,'supplier.save',$2)",
      [actor, key]
    )
  })
}
