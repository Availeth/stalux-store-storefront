import "server-only"
import { HttpTypes } from "@medusajs/types"
import { one, rows, requireRecord } from "./db"

export const region = {
  id: "us",
  name: "United States",
  currency_code: "usd",
  countries: [{ iso_2: "us", display_name: "United States" }],
}

export const paypalProvider = "pp_paypal_default"
export const shippingOption = {
  id: "shippo-us",
  name: "US carrier shipping",
  price_type: "calculated",
  insufficient_inventory: false,
}

type Query = Record<string, unknown>

export function paging(query: Query) {
  const integer = (value: unknown, fallback: number, max: number) => {
    const number = Number(value)
    return Number.isSafeInteger(number) && number >= 0
      ? Math.min(number, max)
      : fallback
  }
  return [integer(query.limit, 12, 100), integer(query.offset, 0, 1000000)]
}

export const availableQuantity = `case when i.confirmed_until > now() and i.supplier_id is not null
    and i.parcel is not null and i.price_cents is not null
    and i.manufacturer_key is not null and i.part_number is not null
  then greatest(i.confirmed_quantity - i.reserved_quantity, 0) else 0 end`

export const publicItem = `i.display || jsonb_build_object(
  'id',i.id,'product_id',i.product_id,'title',i.title,'sku',null,
  'manage_inventory',true,'allow_backorder',false,'inventory_quantity',${availableQuantity},
  'calculated_price',case when i.price_cents is not null then jsonb_build_object(
    'calculated_amount',i.price_cents / 100.0,'original_amount',i.price_cents / 100.0,
    'currency_code','usd','calculated_price',jsonb_build_object('price_list_type',null)) end,
  'metadata',jsonb_build_object('manufacturer_part_number',i.part_number,'lead_days',i.lead_days,
    'availability_unconfirmed',i.confirmed_until is null or i.confirmed_until<=now())
)`

const asArray = (value: unknown) =>
  value == null ? null : Array.isArray(value) ? value : [value]

export async function catalogProducts(query: Query) {
  const [limit, offset] = paging(query)
  const sort =
    query.order === "price_asc"
      ? "price asc nulls last"
      : query.order === "price_desc"
      ? "price desc nulls last"
      : "created_at desc"
  const filters = [query.voltage, query.ip].filter(
    (value): value is string => typeof value === "string" && Boolean(value)
  )
  const result = await one<{
    products: HttpTypes.StoreProduct[]
    count: number
  }>(
    `
    with matching as materialized (
      select p.id,p.created_at,(select min(i.price_cents) from commerce.items i where i.product_id=p.id and i.active) price
      from commerce.products p where p.published
        and ($1::text[] is null or p.id=any($1)) and ($2::text[] is null or p.handle=any($2))
        and ($3::text[] is null or p.collection_id=any($3))
        and ($4::text[] is null or p.category_id=any($4) or exists(
          select 1 from commerce.product_categories pc where pc.product_id=p.id and pc.category_id=any($4)))
        and ($5::text is null or to_tsvector('simple',p.search_text) @@ websearch_to_tsquery('simple',$5)
          or exists(select 1 from commerce.items i where i.product_id=p.id and i.active and lower(i.part_number)=lower($5)))
        and p.facets @> $6::text[]
        and (not $7::boolean or exists(select 1 from commerce.items i where i.product_id=p.id and i.active and (${availableQuantity})>0))
    ), page as (
      select * from matching order by ${sort}, id limit $8 offset $9
    )
    select (select count(*)::int from matching) count, coalesce((
      select jsonb_agg(
        p.display || jsonb_build_object('id',p.id,'title',p.title,'handle',p.handle,'created_at',p.created_at,
          'collection_id',p.collection_id,'collection',
          (select to_jsonb(c) from commerce.collections c where c.id=p.collection_id),
          'variants',coalesce((select jsonb_agg(${publicItem} order by i.display->>'rank',i.id)
            from commerce.items i where i.product_id=p.id and i.active),'[]'::jsonb))
        order by ${sort.replace("created_at", "page.created_at")}, page.id)
      from page join commerce.products p on p.id=page.id
    ),'[]'::jsonb) products
  `,
    [
      asArray(query.id),
      asArray(query.handle),
      asArray(query.collection_id),
      asArray(query.category_id),
      typeof query.q === "string" ? query.q.trim().slice(0, 200) || null : null,
      filters,
      Boolean(query.inStock),
      limit,
      offset,
    ]
  )
  if (!result) return { products: [], count: 0 }
  for (const product of result.products) {
    const variants = product.variants ?? []
    if (
      variants.length < 2 ||
      variants.every((variant) => variant.options?.length)
    )
      continue
    const optionId = `${product.id}-part-number`
    const values = variants.map((variant) => ({
      id: variant.id,
      option_id: optionId,
      value: String(
        variant.metadata?.manufacturer_part_number ||
          variant.title ||
          variant.id
      ),
    }))
    const unique = new Set(values.map((option) => option.value))
    if (unique.size !== values.length) {
      values.forEach((option, index) => {
        option.value = `${option.value} · ${index + 1}`
      })
    }
    product.options = [
      { id: optionId, title: "Manufacturer part number", values },
    ] as typeof product.options
    variants.forEach((variant, index) => {
      variant.options = [values[index]] as typeof variant.options
    })
  }
  return result
}

export function catalogCategories(query: Query) {
  const [limit, offset] = paging(query)
  return rows(
    `with recursive visible_categories as (
    select * from commerce.categories where visible and parent_id is null
    union all
    select c.* from commerce.categories c join visible_categories parent on parent.id=c.parent_id where c.visible
  )
  select id,handle,name,description,rank,parent_id as parent_category_id
    from visible_categories where ($1::text[] is null or handle=any($1))
    order by rank,id limit $2 offset $3`,
    [asArray(query.handle), limit, offset]
  )
}

export function catalogCollections(query: Query, id?: string) {
  const [limit, offset] = paging(query)
  return rows(
    "select id,handle,title from commerce.collections where ($1::text is null or handle=$1) and ($2::text is null or id=$2) order by title,id limit $3 offset $4",
    [query.handle ?? null, id ?? null, limit, offset]
  )
}

export async function catalogVariant(id: string) {
  return requireRecord(
    await one(
      `select ${publicItem} variant from commerce.items i join commerce.products p on p.id=i.product_id
    where i.id=$1 and i.active and p.published`,
      [id]
    ),
    "Item"
  )
}
