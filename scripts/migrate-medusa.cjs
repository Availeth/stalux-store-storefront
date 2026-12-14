const fs = require("node:fs")
const ts = require("typescript")
const { Pool } = require("pg")

// Load the same catalog dictionary and facet classifier the application uses.
require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8")
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  })
  module._compile(outputText, filename)
}
const {
  catalogTaxonomy,
} = require("../src/lib/commerce/specifications/taxonomy.ts")
const {
  initialTemplates,
  initialAssignment,
} = require("../src/lib/commerce/specifications/defaults.ts")
const {
  resolve,
  readSnapshot,
  savedFields,
} = require("../src/lib/commerce/specifications/model.ts")
const {
  engineeringFilters,
  productMatchesCatalogFilters,
} = require("../src/lib/util/catalog-filters.ts")

function validId(id) {
  return typeof id === "string" && id.length > 0
}

function dollars(value) {
  const numeric = Number(value?.value ?? value)
  return value == null || !Number.isFinite(numeric) || numeric < 0
    ? null
    : Math.round(numeric * 100)
}

function compactMetadata(metadata = {}) {
  return Object.fromEntries(
    Object.entries(metadata ?? {}).filter(([key, value]) => {
      return (
        !/^(?:_|stalux_|internal|supplier|shipping|sku|credentials|token|secret)/i.test(
          key
        ) && ["string", "number", "boolean"].includes(typeof value)
      )
    })
  )
}

function publicVariant(variant, rank) {
  return {
    rank: String(rank).padStart(4, "0"),
    options: (variant.options ?? []).map(({ id, option_id, value }) => ({
      id,
      option_id,
      value,
    })),
    images: (variant.images ?? []).map(({ id, url }) => ({ id, url })),
  }
}

function catalog(exported, report) {
  const byHandle = new Map(
    (exported.categories ?? []).map((category) => [category.handle, category])
  )
  function seeded(category, parent, rank) {
    if (byHandle.has(category.handle)) return byHandle.get(category.handle)
    const record = {
      id: "taxonomy-" + category.handle,
      ...category,
      rank,
      is_active: true,
      parent_category_id: parent ?? null,
    }
    delete record.children
    byHandle.set(record.handle, record)
    return record
  }
  catalogTaxonomy.forEach((root, rank) => {
    const parent = seeded(root, null, rank)
    root.children.forEach((child, index) => seeded(child, parent.id, index))
  })
  const categories = Array.from(byHandle.values())
  const library = new Map(
    initialTemplates.map((template) => [template.id, template])
  )
  const stored = exported.store?.metadata?.stalux_specification_templates
  for (const template of Array.isArray(stored)
    ? stored
    : stored?.templates ?? []) {
    if (validId(template?.id) && Array.isArray(template.fields))
      library.set(template.id, template)
  }
  const templates = Array.from(library.values())
  const suppliers = new Map()
  const parts = new Set()
  const products = []
  for (const product of exported.products ?? []) {
    const snapshot = readSnapshot(product.metadata)
    const manufacturerValue =
      savedFields(snapshot).find((field) =>
        ["manufacturer", "brand"].includes(field.id)
      )?.value ??
      product.metadata?.manufacturer ??
      product.metadata?.brand ??
      ""
    const manufacturer =
      typeof manufacturerValue === "string" ? manufacturerValue.trim() : ""
    const categoriesForProduct = (product.categories ?? []).map((category) =>
      typeof category === "string" ? category : category.id
    )
    const category =
      categories.find(
        (category) => category.id === snapshot?.classification?.subcategoryId
      ) ??
      categories.find((category) => category.id === categoriesForProduct[0])
    if (!category)
      report.issues.push({
        code: "missing_primary_category",
        product: product.id,
      })
    const resolved = resolve(
      categories,
      templates,
      initialAssignment,
      snapshot?.classification ?? {
        mainId: category?.parent_category_id ?? "",
        subcategoryId: category?.id ?? "",
      }
    )
    const binding = {
      assignment: { templateId: resolved.template?.id, types: resolved.types },
      versions: {
        common: 1,
        ...(resolved.template ? { [resolved.template.id]: 1 } : {}),
      },
    }
    const cleanSnapshot = snapshot && {
      ...snapshot,
      sections: snapshot.sections.map((section) => ({
        ...section,
        fields: section.fields.filter(
          (field) =>
            !["stalux_part_number", "manufacturer_part_number"].includes(
              field.id
            )
        ),
      })),
      retained: undefined,
    }
    const display = {
      subtitle: product.subtitle ?? null,
      description: product.description ?? null,
      thumbnail: product.thumbnail ?? product.images?.[0]?.url ?? null,
      images: (product.images ?? []).map(({ id, url }) => ({ id, url })),
      options: (product.options ?? []).map(({ id, title, values }) => ({
        id,
        title,
        values: (values ?? []).map(({ id, value, option_id }) => ({
          id,
          value,
          option_id,
        })),
      })),
      tags: (product.tags ?? []).map(({ id, value }) => ({ id, value })),
      metadata: {
        ...compactMetadata(product.metadata),
        ...(cleanSnapshot ? { stalux_specifications: cleanSnapshot } : {}),
      },
    }
    const items = (product.variants ?? []).map((variant, index) => {
      const single = product.variants.length === 1
      const part =
        variant.metadata?.manufacturer_part_number ??
        (single
          ? savedFields(snapshot).find(
              (field) => field.id === "manufacturer_part_number"
            )?.value ?? product.metadata?.manufacturer_part_number
          : "")
      const hasIdentity =
        typeof part === "string" && part.trim() && manufacturer
      const key = hasIdentity
        ? JSON.stringify([
            manufacturer.toLowerCase(),
            part.trim().toLowerCase(),
          ])
        : null
      const duplicate = key && parts.has(key)
      if (key) parts.add(key)
      if (!key || duplicate)
        report.issues.push({
          code: duplicate ? "duplicate_part_number" : "missing_part_number",
          item: variant.id,
        })
      const originId =
        variant.metadata?.shippo_origin_location_id ??
        product.metadata?.shippo_origin_location_id ??
        variant.metadata?.shipping_origin_location_id ??
        product.metadata?.shipping_origin_location_id ??
        variant.metadata?.shipping_origin_id ??
        product.metadata?.shipping_origin_id
      const location = (exported.locations ?? []).find(
        (location) => location.id === originId
      )
      const source =
        location?.address ??
        variant.metadata?.shippo_origin_address ??
        product.metadata?.shippo_origin_address ??
        variant.metadata?.shipping_origin_address ??
        product.metadata?.shipping_origin_address
      let supplierId = null
      let itemOrigin = null
      if (
        source &&
        String(source.country_code ?? source.country).toLowerCase() === "us"
      ) {
        const label =
          variant.metadata?.supplier_id ??
          product.metadata?.supplier_id ??
          location?.name ??
          originId
        const origin = {
          first_name: source.first_name ?? label ?? "Shipping",
          last_name: source.last_name ?? "Department",
          company: source.company ?? location?.name,
          address_1: source.address_1,
          address_2: source.address_2,
          city: source.city,
          province: source.province?.toUpperCase(),
          postal_code: source.postal_code,
          country_code: "us",
          phone: source.phone,
        }
        if (
          origin.address_1 &&
          origin.city &&
          origin.province &&
          origin.postal_code
        ) {
          const { createHash } = require("node:crypto")
          const supplierReference =
            variant.metadata?.supplier_id ?? product.metadata?.supplier_id
          supplierId =
            (validId(supplierReference)
              ? "source-supplier-" + supplierReference
              : originId) ??
            "supplier-" +
              createHash("sha256")
                .update(JSON.stringify(origin))
                .digest("hex")
                .slice(0, 20)
          if (!suppliers.has(supplierId))
            suppliers.set(supplierId, { name: label ?? "Supplier", origin })
          itemOrigin = origin
        }
      }
      const parcel = Object.fromEntries(
        ["weight", "length", "width", "height"].map((key) => [
          key,
          Number(variant[key] ?? product[key]),
        ])
      )
      const hasParcel = Object.values(parcel).every(
        (value) => Number.isFinite(value) && value > 0
      )
      const prices = (variant.prices ?? []).filter(
        (price) =>
          price.currency_code?.toLowerCase() === "usd" &&
          !price.price_list_id &&
          !price.rules_count &&
          Object.keys(price.rules ?? {}).length === 0
      )
      const candidates = Array.from(
        new Set(prices.map((price) => dollars(price.amount)))
      ).filter((cents) => cents > 0 && cents <= 100000000)
      const price = candidates.length === 1 ? candidates[0] : null
      if (!price)
        report.issues.push({
          code: "missing_or_ambiguous_usd_price",
          item: variant.id,
        })
      if (!supplierId || !hasParcel)
        report.issues.push({ code: "missing_shipping_setup", item: variant.id })
      return {
        id: variant.id,
        title: variant.title ?? product.title,
        part: typeof part === "string" ? part.trim() || null : null,
        manufacturer:
          hasIdentity && !duplicate ? manufacturer.toLowerCase() : null,
        price,
        supplierId,
        origin: itemOrigin,
        active: !duplicate,
        parcel: hasParcel ? parcel : null,
        display: publicVariant(variant, index),
      }
    })
    const facets = engineeringFilters
      .filter((filter) =>
        productMatchesCatalogFilters(
          {
            ...display,
            title: product.title,
            variants: (product.variants ?? []).map((variant) => ({
              title: variant.title,
              sku: variant.sku,
              options: variant.options,
              metadata: compactMetadata(variant.metadata),
            })),
          },
          { [filter.key]: filter.value }
        )
      )
      .map((filter) => filter.value)
    products.push({
      product,
      categories: categoriesForProduct,
      category: category?.id ?? null,
      manufacturer,
      display,
      items,
      facets,
      binding,
      values: Object.fromEntries(
        savedFields(snapshot)
          .filter((field) => field.value !== undefined)
          .map((field) => [field.id, field.value])
      ),
      type: snapshot?.classification?.typeId ?? null,
    })
  }
  return { templates, categories, suppliers, products }
}

function commerceRules(exported, report) {
  const promotions = []
  for (const promotion of exported.promotions ?? []) {
    if (promotion.status !== "active") continue
    const method = promotion.application_method
    const restricted = [
      promotion.rules,
      method?.buy_rules,
      method?.target_rules,
    ].some((rules) => rules?.length)
    const amount = dollars(method?.value)
    if (
      promotion.type !== "standard" ||
      promotion.is_automatic ||
      promotion.is_tax_inclusive ||
      restricted ||
      promotion.limit != null ||
      promotion.campaign?.budget ||
      method?.target_type !== "order" ||
      !["fixed", "percentage"].includes(method?.type) ||
      (method.type === "fixed" &&
        method.currency_code?.toLowerCase() !== "usd") ||
      !amount ||
      (method.type === "percentage" && amount > 10000) ||
      !promotion.code
    ) {
      report.issues.push({
        code: "promotion_requires_review",
        promotion: promotion.id,
      })
      continue
    }
    promotions.push({
      code: promotion.code.toUpperCase(),
      kind: method.type === "percentage" ? "percent" : "fixed",
      amount,
      starts: promotion.campaign?.starts_at ?? null,
      ends: promotion.campaign?.ends_at ?? null,
    })
  }
  const taxes = (exported.approvedTaxRules ?? []).map((rule) => ({
    state: String(rule.state).toUpperCase(),
    rate: Number(rule.rate_bps),
    shipping: rule.tax_shipping,
  }))
  if (
    taxes.some(
      (rule) =>
        !/^[A-Z]{2}$/.test(rule.state) ||
        !Number.isInteger(rule.rate) ||
        rule.rate < 0 ||
        rule.rate > 10000 ||
        typeof rule.shipping !== "boolean"
    )
  )
    throw new Error("Invalid approvedTaxRules")
  if (
    !taxes.length &&
    (exported.taxRegions ?? []).some(
      (region) => region.country_code?.toLowerCase() === "us"
    )
  ) {
    report.issues.push({ code: "us_sales_tax_requires_approved_mapping" })
  }
  return { promotions, taxes }
}

async function applyImport(db, exported, imported, report) {
  await db.query("begin")
  try {
    await db.query("select pg_advisory_xact_lock(7093641)")
    for (const promotion of imported.rules.promotions) {
      await db.query(
        `insert into commerce.promotions(code,kind,amount,starts_at,ends_at) values($1,$2,$3,$4,$5)
        on conflict(code) do update set kind=excluded.kind,amount=excluded.amount,starts_at=excluded.starts_at,ends_at=excluded.ends_at`,
        [
          promotion.code,
          promotion.kind,
          promotion.amount,
          promotion.starts,
          promotion.ends,
        ]
      )
    }
    for (const tax of imported.rules.taxes) {
      await db.query(
        `insert into commerce.tax_rules values($1,$2,$3) on conflict(state)
        do update set rate_bps=excluded.rate_bps,tax_shipping=excluded.tax_shipping`,
        [tax.state, tax.rate, tax.shipping]
      )
    }
    for (const template of imported.templates) {
      await db.query(
        "insert into commerce.template_versions(template_id,version,definition) values($1,1,$2) on conflict do nothing",
        [template.id, template]
      )
    }
    // Insert parents and children first, then link them so the order of the export is immaterial.
    for (const category of imported.categories) {
      await db.query(
        `insert into commerce.categories(id,handle,name,description,rank,visible,assignment)
        values($1,$2,$3,$4,$5,$6,$7) on conflict(id) do update set handle=excluded.handle,name=excluded.name,
        description=excluded.description,rank=excluded.rank,visible=excluded.visible,assignment=excluded.assignment`,
        [
          category.id,
          category.handle,
          category.name,
          category.description ?? "",
          category.rank ?? 0,
          category.is_active !== false && !category.is_internal,
          category.metadata?.stalux_specification_assignment ??
            initialAssignment(category),
        ]
      )
    }
    for (const category of imported.categories) {
      if (!category.parent_category_id) continue
      await db.query(
        "update commerce.categories set parent_id=$2 where id=$1",
        [category.id, category.parent_category_id]
      )
    }
    for (const collection of exported.collections ?? []) {
      await db.query(
        "insert into commerce.collections values($1,$2,$3) on conflict(id) do update set handle=excluded.handle,title=excluded.title",
        [collection.id, collection.handle, collection.title]
      )
    }
    for (const [id, supplier] of imported.suppliers) {
      await db.query(
        `insert into commerce.suppliers(id,name,origin) values($1,$2,$3)
        on conflict(id) do update set name=excluded.name,origin=excluded.origin`,
        [id, supplier.name, supplier.origin]
      )
    }
    for (const record of imported.products) {
      const {
        product,
        display,
        items,
        facets,
        manufacturer,
        category,
        type,
        binding,
        values,
      } = record
      await db.query(
        `insert into commerce.products(id,handle,title,manufacturer,category_id,collection_id,type_id,published,display,spec_values,
        template_versions,facets,search_text,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,coalesce($14::timestamptz,now()))
        on conflict(id) do update set handle=excluded.handle,title=excluded.title,manufacturer=excluded.manufacturer,category_id=excluded.category_id,
        collection_id=excluded.collection_id,type_id=excluded.type_id,published=excluded.published,display=excluded.display,
        spec_values=excluded.spec_values,template_versions=excluded.template_versions,facets=excluded.facets,
        search_text=excluded.search_text,revision=commerce.products.revision+1`,
        [
          product.id,
          product.handle,
          product.title,
          manufacturer,
          category,
          product.collection_id ?? product.collection?.id ?? null,
          type,
          product.status === "published",
          display,
          values,
          binding,
          facets,
          [
            product.title,
            manufacturer,
            product.subtitle,
            product.description,
            ...items.map((item) => item.part),
          ]
            .filter(Boolean)
            .join(" "),
          product.created_at ?? null,
        ]
      )
      await db.query(
        "delete from commerce.product_categories where product_id=$1",
        [product.id]
      )
      for (const categoryId of record.categories) {
        if (!imported.categories.some((category) => category.id === categoryId))
          continue
        await db.query(
          "insert into commerce.product_categories values($1,$2) on conflict do nothing",
          [product.id, categoryId]
        )
      }
      await db.query(
        "update commerce.items set active=false where product_id=$1 and not(id=any($2::text[]))",
        [product.id, items.map((item) => item.id)]
      )
      for (const item of items) {
        await db.query(
          `insert into commerce.items(id,product_id,manufacturer_key,part_number,title,price_cents,supplier_id,parcel,active,display,origin_override)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict(id) do update set manufacturer_key=excluded.manufacturer_key,
          part_number=excluded.part_number,title=excluded.title,price_cents=excluded.price_cents,supplier_id=excluded.supplier_id,
          parcel=excluded.parcel,active=excluded.active,display=excluded.display,origin_override=excluded.origin_override`,
          [
            item.id,
            product.id,
            item.manufacturer,
            item.part,
            item.title,
            item.price,
            item.supplierId,
            item.parcel,
            item.active,
            item.display,
            item.origin,
          ]
        )
      }
    }
    const customerIds = new Map()
    for (const customer of exported.customers ?? []) {
      if (!customer.email) continue
      const { id, email, first_name, last_name, phone, company_name } = customer
      const result = await db.query(
        `insert into commerce.customers(id,email,profile) values($1,$2,$3)
        on conflict(email) do update set profile=case when commerce.customers.user_id is null then excluded.profile else commerce.customers.profile end returning id`,
        [
          id,
          email.toLowerCase(),
          { first_name, last_name, phone, company_name },
        ]
      )
      const target = result.rows[0].id
      customerIds.set(id, target)
      for (const { id: addressId, ...address } of customer.addresses ?? []) {
        if (validId(addressId))
          await db.query(
            "insert into commerce.addresses values($1,$2,$3) on conflict(id) do nothing",
            [addressId, target, address]
          )
      }
    }
    for (const order of exported.orders ?? []) {
      if (
        !order.email ||
        !Number.isSafeInteger(Number(order.display_id)) ||
        dollars(order.total) === null
      )
        continue
      const paypal = (order.payment_collections ?? [])
        .flatMap((collection) => collection.payments ?? [])
        .find((payment) => payment.provider_id?.startsWith("pp_paypal"))
      const capture =
        paypal?.data?.capture_id ?? paypal?.data?.captureId ?? null
      const paypalOrder =
        paypal?.data?.order_id ?? paypal?.data?.order?.id ?? null
      const status =
        order.status === "canceled"
          ? "cancelled"
          : {
              captured: "paid",
              refunded: "refunded",
              partially_refunded: "partially_refunded",
              canceled: "cancelled",
            }[order.payment_status] ?? "unpaid"
      const customerId = customerIds.get(order.customer_id) ?? null
      const {
        id,
        display_id,
        email,
        currency_code,
        created_at,
        items,
        shipping_address,
        billing_address,
        shipping_methods,
        fulfillment_status,
        payment_status,
        subtotal,
        item_subtotal,
        shipping_total,
        discount_total,
        tax_total,
        total,
      } = order
      const legacy = {
        id,
        display_id,
        email,
        currency_code,
        created_at,
        items,
        shipping_address,
        billing_address,
        shipping_methods,
        fulfillment_status,
        payment_status,
        subtotal,
        item_subtotal,
        shipping_total,
        discount_total,
        tax_total,
        total,
        status: order.status,
        metadata: {
          stalux_shipments: (order.fulfillments ?? [])
            .flatMap((fulfillment) =>
              (fulfillment.labels ?? []).map((label) => ({
                carrier: fulfillment.provider_id ?? "Carrier",
                tracking_number: label.tracking_number,
              }))
            )
            .filter((label) => label.tracking_number),
        },
      }
      await db.query(
        `insert into commerce.orders(id,display_id,customer_id,email,paypal_order_id,capture_id,total_cents,status,snapshot,created_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10::timestamptz,now()))
        on conflict(id) do update set customer_id=coalesce(commerce.orders.customer_id,excluded.customer_id),
          paypal_order_id=excluded.paypal_order_id,capture_id=excluded.capture_id,total_cents=excluded.total_cents,
          status=excluded.status,snapshot=excluded.snapshot`,
        [
          id,
          display_id,
          customerId,
          email,
          paypalOrder,
          capture,
          dollars(total),
          status,
          { legacy },
          created_at ?? null,
        ]
      )
      for (const refund of paypal?.refunds ?? []) {
        const amount = dollars(refund.amount)
        if (amount > 0 && validId(refund.id)) {
          await db.query(
            `insert into commerce.refunds(id,order_id,amount_cents,status,provider_id,reason)
            values($1,$2,$3,'completed',$4,'Imported refund') on conflict(id) do nothing`,
            [refund.id, id, amount, refund.metadata?.paypal_refund_id ?? null]
          )
        }
      }
    }
    if (exported.orders?.length)
      await db.query(`select setval('commerce.order_number',
        greatest((select last_value from commerce.order_number),coalesce((select max(display_id) from commerce.orders),1)),true)`)
    await db.query("commit")
  } catch (error) {
    await db.query("rollback")
    throw error
  }
}

async function exportMedusa(path) {
  const base = process.env.MEDUSA_BACKEND_URL
  const token = process.env.MEDUSA_EXPORT_ADMIN_TOKEN
  if (!base || !token)
    throw new Error("Set MEDUSA_BACKEND_URL and MEDUSA_EXPORT_ADMIN_TOKEN")
  async function read(endpoint, query) {
    const url = new URL("/admin/" + endpoint, base)
    Object.entries(query).forEach(([name, value]) =>
      url.searchParams.set(name, value)
    )
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(30000),
    })
    if (!response.ok)
      throw new Error(
        `Medusa export of ${endpoint} failed with HTTP ${response.status}`
      )
    return response.json()
  }
  async function list(endpoint, key, fields) {
    const entries = []
    for (let offset = 0; ; offset += 100) {
      const result = await read(endpoint, {
        limit: 100,
        offset,
        ...(fields ? { fields } : {}),
      })
      if (!Array.isArray(result[key]))
        throw new Error("Invalid export response for " + endpoint)
      entries.push(...result[key])
      if (result[key].length < 100) return entries
    }
  }
  const [
    categories,
    products,
    collections,
    locations,
    customers,
    orders,
    stores,
    taxRegions,
    promotions,
  ] = await Promise.all([
    list("product-categories", "product_categories"),
    list(
      "products",
      "products",
      "+metadata,+variants.metadata,*variants.prices,*options.values,*variants.options,*variants.images,*categories,*images,*tags"
    ),
    list("collections", "collections"),
    list("stock-locations", "stock_locations", "*address"),
    list("customers", "customers", "*addresses"),
    list(
      "orders",
      "orders",
      "*items,*shipping_address,*billing_address,*shipping_methods,*payment_collections.payments.refunds,*fulfillments.labels"
    ),
    list("stores", "stores"),
    list("tax-regions", "tax_regions"),
    list("promotions", "promotions"),
  ])
  const payload = {
    categories,
    products,
    collections,
    locations,
    customers,
    orders,
    taxRegions,
    promotions,
    store: stores[0],
  }
  fs.writeFileSync(path, JSON.stringify(payload), { mode: 0o600, flag: "wx" })
  console.log(
    "Wrote a private Medusa export",
    Object.fromEntries(
      Object.entries(payload)
        .filter(([, value]) => Array.isArray(value))
        .map(([key, value]) => [key, value.length])
    )
  )
}

function inspectExport(exported) {
  const report = { issues: [] }
  const imported = catalog(exported, report)
  imported.rules = commerceRules(exported, report)
  for (const order of exported.orders ?? []) {
    const paypal = (order.payment_collections ?? [])
      .flatMap((collection) => collection.payments ?? [])
      .find((payment) => payment.provider_id?.startsWith("pp_paypal"))
    if (
      !order.email ||
      !Number.isSafeInteger(Number(order.display_id)) ||
      dollars(order.total) === null
    ) {
      report.issues.push({ code: "incomplete_order", order: order.id })
    } else if (
      ["captured", "partially_refunded", "refunded"].includes(
        order.payment_status
      ) &&
      !(paypal?.data?.capture_id ?? paypal?.data?.captureId)
    )
      report.issues.push({ code: "missing_capture_reference", order: order.id })
  }
  Object.assign(report, {
    categories: imported.categories.length,
    suppliers: imported.suppliers.size,
    products: imported.products.length,
    items: imported.products.reduce(
      (sum, product) => sum + product.items.length,
      0
    ),
    customers: exported.customers?.length ?? 0,
    orders: exported.orders?.length ?? 0,
  })
  return { imported, report }
}

async function main() {
  const [command, path] = process.argv.slice(2)
  if (
    !["seed", "export", "preview", "apply"].includes(command) ||
    (command !== "seed" && !path)
  ) {
    throw new Error(
      "Usage: node scripts/migrate-medusa.cjs seed | export <file> | preview <file> | apply <file>"
    )
  }
  if (command === "export") return exportMedusa(path)
  const exported =
    command === "seed" ? {} : JSON.parse(fs.readFileSync(path, "utf8"))
  const { imported, report } = inspectExport(exported)
  console.log(JSON.stringify(report, null, 2))
  if (command === "preview") return
  const url = process.env.STALUX_DATABASE_URL
  if (!url)
    throw new Error("Set STALUX_DATABASE_URL for the target commerce database")
  if (
    command === "apply" &&
    report.issues.some((issue) => issue.code === "incomplete_order")
  ) {
    throw new Error("Resolve incomplete orders before importing")
  }
  if (command === "apply" && process.env.STALUX_CHECKOUT_ENABLED === "true")
    throw new Error("Pause checkout before importing commerce data")
  const pool = new Pool({
    connectionString: url,
    max: 1,
    connectionTimeoutMillis: 5000,
  })
  try {
    const db = await pool.connect()
    try {
      await applyImport(db, exported, imported, report)
    } finally {
      db.release()
    }
  } finally {
    await pool.end()
  }
}

module.exports = { inspectExport, applyImport }
if (require.main === module)
  main().catch((error) => {
    console.error("Migration failed:", error.code ?? error.message)
    process.exitCode = 1
  })
