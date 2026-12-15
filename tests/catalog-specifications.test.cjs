const { test } = require("node:test")
const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const { createRequire } = require("node:module")
const { resolve } = require("node:path")
const { renderToStaticMarkup } = require("react-dom/server")
const ts = require("typescript")

function load(relative, dependencies = {}) {
  const filename = resolve(relative)
  const source = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText
  const requireLocal = createRequire(filename)
  const module = { exports: {} }
  new Function("require", "module", "exports", source)(
    (name) => dependencies[name] ?? requireLocal(name),
    module,
    module.exports
  )
  return module.exports
}

const specifications = load("src/lib/util/product-specifications.ts")
const catalog = load("src/lib/util/catalog-categories.ts")
const parcelWeight = load("src/app/admin/parcel-weight.ts")
const { parseCatalogSearch, productMatchesCatalogFilters } = load(
  "src/lib/util/catalog-filters.ts",
  {
    "./product-specifications": specifications,
  }
)
const ProductTabs = load(
  "src/modules/products/components/product-tabs/index.tsx",
  {
    "@lib/util/product-specifications": specifications,
  }
).default

test("admin product forms handle empty responses and preserve the submit button", (t) => {
  let result
  let submitted
  const { Form, LoginForm } = load("src/app/admin/forms.tsx", {
    react: {
      startTransition: (run) => run(),
      useActionState: () => [
        result,
        (data) => {
          submitted = data
        },
        false,
      ],
    },
    "./actions": {},
    "./parcel-weight": parcelWeight,
    "./admin.module.css": { default: {} },
    "@lib/commerce/specifications/model": {},
    "@lib/commerce/specifications/defaults": {},
    "@lib/util/product-handle": {},
  })
  const render = () => Form({ action: "product", children: "Publish product" })
  const editor = render()
  const missing = renderToStaticMarkup(editor)
  assert.doesNotMatch(missing, /name="(?:id|action)"/)
  assert.match(missing, /name="recordId"/)
  assert.match(missing, /role="alert"/)
  assert.match(missing, /didn’t confirm/)
  assert.doesNotMatch(missing, /role="status"/)
  assert.doesNotThrow(() => renderToStaticMarkup(LoginForm()))
  t.mock.method(global, "FormData", function (form, button) {
    this.intent = button.value
  })
  for (const value of ["true", "false"]) {
    let prevented = false
    editor.props.onSubmit({
      preventDefault: () => (prevented = true),
      nativeEvent: { submitter: { value } },
    })
    assert.equal(prevented, true)
    assert.equal(submitted.intent, value)
  }
  result = { error: "Select a category before publishing." }
  assert.match(renderToStaticMarkup(render()), /Select a category/)
  result = { message: "Saved" }
  const success = renderToStaticMarkup(render())
  assert.match(success, /role="status"/)
  assert.doesNotMatch(success, /role="alert"/)
})

test("editor keeps the selected category when deeper levels are optional", () => {
  const { createElement } = require("react")
  const model = load("src/lib/commerce/specifications/model.ts")
  const { ProductEditor } = load("src/app/admin/forms.tsx", {
    "./actions": { writeAdmin: async () => ({}) },
    "./parcel-weight": parcelWeight,
    "./admin.module.css": { default: {} },
    "@lib/commerce/specifications/model": model,
    "@lib/commerce/specifications/defaults": load(
      "src/lib/commerce/specifications/defaults.ts",
      { "./model": model }
    ),
    "@lib/util/product-handle": load("src/lib/util/product-handle.ts"),
  })
  const categories = [
    { id: "root", name: "Automation", handle: "automation" },
    {
      id: "motors",
      name: "Motors",
      handle: "motors",
      parent_category_id: "root",
    },
    {
      id: "servo",
      name: "Servo",
      handle: "servo",
      parent_category_id: "motors",
    },
  ].map((category) => ({ ...category, visible: true }))
  const render = (category_id) =>
    renderToStaticMarkup(
      createElement(ProductEditor, {
        data: {
          product: { id: "demo", title: "Test part", category_id, display: {} },
          categories,
          templates: [],
          pricing: {
            price_cents: 12550,
            quantity: 6,
            parcel: { weight: 1001, length: 10, width: 8, height: 3 },
          },
          suppliers: [],
        },
      })
    )
  const root = render("root")
  assert.match(root, /Pricing, stock and shipping/)
  assert.match(root, /name="quantity"[^>]*value="6"/)
  assert.match(root, /name="price"[^>]*value="125.50"/)
  assert.match(
    root,
    /Packed weight \(kg\).*name="weight_kg"[^>]*value="1\.001"/
  )
  for (const name of [
    "price",
    "supplier_id",
    "quantity",
    "weight_kg",
    "length",
    "width",
    "height",
    "override_street",
  ]) {
    assert.equal(root.split(`name="${name}"`).length, 2)
  }
  assert.doesNotMatch(
    root,
    /sellable item|itemCount|item title|manufacturer part number|lead time|confirmed quantity|confirm supplier|confirmed_until/i
  )
  assert.match(root, /Subcategory \(optional\)/)
  assert.match(root, /name="category" value="root"/)
  assert.match(root, /Automation \/ Test part/)
  const child = render("motors")
  assert.match(child, /Level 3 subcategory \(optional\)/)
  assert.match(child, /name="category" value="motors"/)
  assert.match(child, /Automation \/ Motors \/ Test part/)
})

const metadata = {
  manufacturer_model: "Previous model",
  wiring_url: "https://example.test/wiring.pdf",
  private_document: "https://example.test/data",
  framework_setting: { enabled: true },
  stalux_spec_create_token: "internal token",
  stalux_specifications: {
    version: 1,
    classification: { mainId: "robotics", subcategoryId: "robots" },
    sections: [
      {
        label: "Common specifications",
        fields: [
          {
            id: "manufacturer_model",
            label: "Manufacturer Model",
            value: "RX-01",
          },
          {
            id: "temp",
            label: "Operating temperature",
            value: { min: -40, max: 0 },
            unit: "°C",
          },
          {
            id: "options",
            label: "Options",
            value: ["Floor mount", "Wall mount"],
          },
          { id: "unset", label: "Optional blank", value: "" },
        ],
      },
      {
        label: "Robot performance",
        fields: [
          { id: "measured", label: "Measured offset", value: 0, unit: "mm" },
          { id: "battery", label: "Battery included", value: false },
          ...Array.from({ length: 20 }, (_, index) => ({
            id: `field-${index}`,
            label: `Performance data ${index}`,
            value: `Measurement ${index}`,
          })),
        ],
      },
      {
        label: "Operating conditions",
        fields: [{ id: "pressure", label: "Pressure" }],
      },
    ],
    summaryFieldIds: ["battery", "unset"],
  },
}

test("complete sections render typed values without the downloads card", () => {
  const snapshot = specifications.readProductSpecifications(metadata)
  const html = renderToStaticMarkup(
    ProductTabs({
      product: { metadata },
      specifications: snapshot,
      classificationLabel: "Robotics / Robots",
    })
  )
  for (const value of [
    "Common specifications",
    "Operating conditions",
    "information unavailable",
    "−40",
    "Wall mount",
    "0 mm",
    "No",
    "Robotics / Robots",
    ...Array.from({ length: 20 }, (_, i) => `Measurement ${i}`),
  ]) {
    assert.ok(html.includes(value.replace("−", "-")), value)
  }
  for (const value of [
    "Optional blank",
    "Previous model",
    "internal token",
    "private_document",
    "framework_setting",
    "Downloads &amp; CAD",
    "wiring.pdf",
  ]) {
    assert.ok(!html.includes(value), value)
  }
  assert.deepEqual(specifications.getSpecificationSummary(snapshot), [
    "Battery included: No",
  ])
})

test("legacy scalar fallback keeps false, zero, and all populated values", () => {
  const legacy = {
    offset: 0,
    certified: false,
    cad_file: "/models/part.step",
    empty: " ",
    tag: "PLC",
  }
  assert.deepEqual(specifications.legacySpecifications(legacy), [
    { label: "Offset", value: "0" },
    { label: "Certified", value: "false" },
    { label: "Tag", value: "PLC" },
  ])
  assert.equal(
    specifications.readProductSpecifications({
      stalux_specifications: { version: 99 },
    }),
    undefined
  )
})

test("structured filters match voltage notation, range and each applicable IP rating", () => {
  const product = {
    title: "Product with obsolete rating 24 VDC and IP20",
    variants: [{ inventory_quantity: 3 }],
    metadata: {
      stalux_specifications: {
        version: 1,
        classification: { mainId: "main", subcategoryId: "child" },
        summaryFieldIds: [],
        sections: [
          {
            label: "Electrical",
            fields: [
              {
                label: "Supply",
                id: "supply",
                filter: "voltage",
                value: "200–240 VAC, single phase",
              },
              { label: "Arm", id: "ip_arm", filter: "ip", value: "IP 65" },
              { label: "Wrist", id: "ip_wrist", filter: "ip", value: "IP-67" },
            ],
          },
        ],
      },
    },
  }
  assert.equal(
    productMatchesCatalogFilters(product, {
      voltage: "230v-ac",
      ip: "ip67",
      inStock: true,
    }),
    true
  )
  assert.equal(productMatchesCatalogFilters(product, { ip: "ip65" }), true)
  assert.equal(productMatchesCatalogFilters(product, { ip: "ip20" }), false)
  assert.equal(
    productMatchesCatalogFilters(product, { voltage: "24v-dc" }),
    false
  )
  assert.equal(
    productMatchesCatalogFilters(product, { voltage: "480v-ac" }),
    false
  )
  assert.equal(
    productMatchesCatalogFilters(
      { title: "DC 24 volts, IP rating 20" },
      { voltage: "24v-dc", ip: "ip20" }
    ),
    true
  )
  assert.equal(
    productMatchesCatalogFilters({ title: "24.5 VDC" }, { voltage: "24v-dc" }),
    false
  )
})

test("category hierarchy preserves direct links and includes descendants in parent results", () => {
  const categories = [
    {
      id: "child",
      handle: "tooling",
      name: "Tooling",
      parent_category_id: "parent",
    },
    { id: "parent", handle: "robotics", name: "Robotics" },
    { id: "other", handle: "bearings", name: "Bearings" },
  ]
  assert.deepEqual(
    catalog.getCategoryPath(categories, "child").map(({ id }) => id),
    ["parent", "child"]
  )
  assert.deepEqual(
    catalog.getCategoryTree(categories)[0].children.map(({ id }) => id),
    ["child"]
  )
  assert.deepEqual(catalog.getCategoryIds(categories, "parent"), [
    "parent",
    "child",
  ])
  assert.equal(catalog.categoryHref(categories[0]), "/categories/tooling")
})

test("catalog and category pages parse the same shareable search controls", () => {
  assert.deepEqual(
    parseCatalogSearch({
      q: ["  vector drive  ", "ignored"],
      category: "drives-inverters",
      voltage: "230v-ac",
      ip: "ip65",
      in_stock: "true",
      sortBy: "price_desc",
      page: "2",
    }),
    {
      query: "vector drive",
      sortBy: "price_desc",
      page: 2,
      filters: {
        category: "drives-inverters",
        voltage: "230v-ac",
        ip: "ip65",
        inStock: true,
      },
    }
  )

  const invalid = parseCatalogSearch({
    page: "2abc",
    sortBy: "unknown",
    voltage: "invalid",
  })
  assert.equal(invalid.page, 1)
  assert.equal(invalid.sortBy, "created_at")
  assert.equal(invalid.filters.voltage, undefined)
})
