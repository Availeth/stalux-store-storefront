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
