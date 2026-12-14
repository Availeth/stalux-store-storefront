const assert = require("node:assert/strict")
const fs = require("node:fs")
const Module = require("node:module")
const { after, before, test } = require("node:test")
const { PGlite } = require("@electric-sql/pglite")
const { resolve } = require("node:path")
const { inspectExport, applyImport } = require("../scripts/migrate-medusa.cjs")

const db = new PGlite()
const serialQueue = []
let locked = false
function acquire() {
  return new Promise((resolve) => {
    const take = () => {
      locked = true
      resolve(() => {
        locked = false
        serialQueue.shift()?.()
      })
    }
    if (locked) serialQueue.push(take)
    else take()
  })
}
async function localQuery(sql, params = []) {
  const result = await db.query(sql, params)
  return { ...result, rowCount: result.affectedRows }
}

class TestPool {
  async query(sql, params) {
    const unlock = await acquire()
    try {
      return await localQuery(sql, params)
    } finally {
      unlock()
    }
  }
  async connect() {
    const unlock = await acquire()
    return { query: localQuery, release: unlock }
  }
}

const jar = new Map()
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === "pg") return { Pool: TestPool }
  if (request === "server-only") return {}
  if (request === "next/headers")
    return {
      cookies: async () => ({
        get: (name) => (jar.has(name) ? { value: jar.get(name) } : undefined),
        set: (name, value) => jar.set(name, value),
        getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
      }),
    }
  if (request.startsWith("@lib/"))
    return originalLoad.call(
      this,
      resolve("src/lib", request.slice(5)),
      parent,
      isMain
    )
  return originalLoad.call(this, request, parent, isMain)
}

const {
  catalogCategories,
  catalogProducts,
} = require("../src/lib/commerce/catalog.ts")
const {
  getCategoryPath,
  getCategoryIds,
} = require("../src/lib/util/catalog-categories.ts")
const {
  createCart,
  changeLine,
  changeCart,
  quoteCart,
  chooseShipping,
} = require("../src/lib/commerce/cart.ts")
const {
  beginPayment,
  completePayment,
  reconcilePayPalOrder,
  recoverPayments,
} = require("../src/lib/commerce/payment.ts")
const {
  readOrder,
  issueRefund,
  updatePurchaseOrder,
} = require("../src/lib/commerce/orders.ts")
const {
  saveCategory,
  saveProduct,
  saveSupplier,
  saveTemplate,
} = require("../src/lib/commerce/catalog-admin.ts")

const buyer = {
  first_name: "Buy",
  last_name: "Test",
  address_1: "100 Main Street",
  address_2: "Suite 8",
  city: "Austin",
  province: "TX",
  postal_code: "78701",
  country_code: "us",
}
const supplier = {
  ...buyer,
  first_name: "Supplier",
  last_name: "One",
  postal_code: "77001",
}
const requestIds = []
const rates = []
const paypalOrders = new Map()
const refundsByKey = new Map()
let rateFailure = false
let captureResponseLost = false
let capturePending = false
let verifiedWebhook = true
const fakeEnvironment = {
  STALUX_DATABASE_URL: "postgres://test",
  NEXT_PUBLIC_SUPABASE_URL: "https://test.supabase.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test",
  STALUX_CHECKOUT_ENABLED: "true",
  SHIPPO_API_TOKEN: "test",
  PAYPAL_ENVIRONMENT: "live",
  PAYPAL_CLIENT_ID: "test",
  NEXT_PUBLIC_PAYPAL_CLIENT_ID: "test",
  PAYPAL_CLIENT_SECRET: "test",
  PAYPAL_WEBHOOK_ID: "local",
}
const oldEnvironment = Object.fromEntries(
  Object.keys(fakeEnvironment).map((key) => [key, process.env[key]])
)
const originalFetch = global.fetch

before(async () => {
  Object.assign(process.env, fakeEnvironment)
  await db.exec(
    "create schema auth; create table auth.users(id uuid primary key);"
  )
  const file = fs
    .readdirSync("supabase/migrations")
    .find((name) => name.endsWith("_stalux_commerce.sql"))
  await db.exec(fs.readFileSync("supabase/migrations/" + file, "utf8"))
  await db.exec(
    "insert into auth.users values ('11111111-1111-4111-8111-111111111111')"
  )
  const { imported, report } = inspectExport({})
  assert.equal(report.categories, 28)
  await applyImport({ query: localQuery }, {}, imported, report)
  await db.exec(`
    INSERT INTO commerce.products (id,handle,title,manufacturer,category_id,published,facets,search_text) VALUES
    ('p1','motor','Motor','Maker','taxonomy-motors',true,'{230v-ac,ip65}','motor Maker M1'),
    ('p2','sensor','Sensor','Maker','taxonomy-position-proximity',true,'{24v-dc,ip67}','sensor Maker S1'),
    ('p3','stale-sensor','Stale Sensor','Maker','taxonomy-position-proximity',true,'{24v-dc,ip67}','stale sensor Maker S2');
    INSERT INTO commerce.tax_rules VALUES ('TX', 500, true);
    INSERT INTO commerce.promotions(code,kind,amount) VALUES ('TEST','fixed',500);
  `)
  for (const [id, name, origin] of [
    ["s1", "Supplier One", supplier],
    ["s2", "Supplier Two", { ...supplier, postal_code: "90210" }],
  ]) {
    await db.query(
      "insert into commerce.suppliers(id,name,origin) values ($1,$2,$3)",
      [id, name, origin]
    )
  }
  for (const entry of [
    ["i1", "p1", "M1", 20000, "s1", 1, new Date(Date.now() + 3600000)],
    ["i2", "p2", "S1", 10000, "s2", 10, new Date(Date.now() + 3600000)],
    ["i3", "p3", "S2", 10000, "s2", 10, new Date(Date.now() - 3600000)],
  ]) {
    await db.query(
      `insert into commerce.items(id,product_id,part_number,title,price_cents,supplier_id,confirmed_quantity,confirmed_until,parcel,manufacturer_key)
      values ($1,$2,$3,$3,$4,$5,$6,$7,$8,'maker')`,
      [...entry, { weight: 900, length: 20, width: 15, height: 10 }]
    )
  }
  global.fetch = async (url, init) => {
    const request = new URL(url)
    const path = request.pathname
    const body = init.body
      ? JSON.parse(
          init.body === "grant_type=client_credentials" ? "{}" : init.body
        )
      : undefined
    const mockId = init.headers?.["PayPal-Request-Id"]
    if (path === "/shipments/") {
      rates.push(body)
      if (rateFailure) return new Response(null, { status: 500 })
      return Response.json({
        rates: [
          { object_id: "high", currency: "USD", amount: "22.00" },
          { object_id: "invalid", currency: "EUR", amount: "1.00" },
          {
            object_id: "rate-" + body.address_from.zip,
            currency: "USD",
            amount: body.address_from.zip === "77001" ? "7.50" : "9.25",
          },
        ],
      })
    }
    assert.equal(request.hostname, "api-m.paypal.com")
    if (path === "/v1/oauth2/token")
      return Response.json({ access_token: "fake", expires_in: 600 })
    if (path === "/v1/notifications/verify-webhook-signature")
      return Response.json({
        verification_status: verifiedWebhook ? "SUCCESS" : "FAILURE",
      })
    if (path === "/v2/checkout/orders") {
      requestIds.push(mockId)
      const id = "order-" + body.purchase_units[0].reference_id
      const order = paypalOrders.get(id) ?? {
        id,
        status: "APPROVED",
        purchase_units: body.purchase_units,
      }
      paypalOrders.set(id, order)
      return Response.json(order)
    }
    if (path.endsWith("/capture")) {
      requestIds.push(mockId)
      const order = paypalOrders.get(path.split("/").at(-2))
      const [unit] = order.purchase_units
      unit.payments = {
        captures: [
          {
            id: "capture-" + order.id,
            status: capturePending ? "PENDING" : "COMPLETED",
            amount: unit.amount,
          },
        ],
      }
      order.status = "COMPLETED"
      if (captureResponseLost) return new Response(null, { status: 502 })
      return Response.json(order)
    }
    if (path.endsWith("/refund")) {
      const refund = refundsByKey.get(mockId) ?? {
        id: "refund-" + mockId,
        status: "COMPLETED",
        amount: body.amount,
      }
      refundsByKey.set(mockId, refund)
      return Response.json(refund)
    }
    if (path.startsWith("/v2/checkout/orders/"))
      return Response.json(paypalOrders.get(path.split("/").at(-1)))
    throw new Error("Unexpected provider endpoint " + path)
  }
})

after(async () => {
  global.fetch = originalFetch
  Module._load = originalLoad
  for (const [key, value] of Object.entries(oldEnvironment)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  await db.close()
})

async function create(items) {
  const { cart } = await createCart(null)
  jar.set("stalux_cart", cart.id)
  for (const [variantId, quantity] of items)
    await changeLine(cart.id, { variantId, quantity })
  await changeCart(cart.id, {
    email: "buyer@example.com",
    shipping_address: buyer,
    billing_address: buyer,
  })
  return cart.id
}

test("password sign-in grants only the permissions of the current staff role", async (t) => {
  const { adminLogin } = require("../src/app/admin/actions.ts")
  const { staffAccess } = require("../src/lib/commerce/auth.ts")
  const user = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "staff@example.com",
  }
  t.mock.method(global, "fetch", async (url, init) => {
    const { pathname, search } = new URL(url)
    if (pathname === "/auth/v1/token" && search === "?grant_type=password") {
      const { email, password } = JSON.parse(init.body)
      if (email !== user.email || password !== "test-password")
        return Response.json(
          { message: "Invalid credentials" },
          { status: 400 }
        )
      return Response.json({
        access_token: "test-session",
        refresh_token: "test-refresh",
        expires_in: 3600,
        user,
      })
    }
    assert.equal(pathname, "/auth/v1/user")
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer test-session"
    )
    return Response.json(user)
  })
  t.after(async () => {
    jar.clear()
    await db.query("delete from commerce.staff where user_id=$1", [user.id])
  })

  const form = new FormData()
  form.set("email", user.email)
  form.set("password", "wrong")
  assert.ok((await adminLogin({}, form)).error)
  await assert.rejects(staffAccess("catalog"), { status: 403 })
  form.set("password", "test-password")
  await assert.rejects(adminLogin({}, form), {
    digest: /^NEXT_REDIRECT;[^;]+;\/admin;/,
  })
  await assert.rejects(staffAccess("catalog"), { status: 403 })

  await db.query("insert into commerce.staff values ($1,'catalog')", [user.id])
  assert.equal((await staffAccess("catalog")).user_id, user.id)
  await assert.rejects(staffAccess("operations"), { status: 403 })
  await assert.rejects(staffAccess(), { status: 403 })
  await db.query("update commerce.staff set role='admin' where user_id=$1", [
    user.id,
  ])
  assert.equal((await staffAccess()).user_id, user.id)
})

test("catalog filters at the database and ignores expired quantities", async () => {
  const available = await catalogProducts({
    voltage: "24v-dc",
    ip: "ip67",
    inStock: true,
    limit: 1,
    order: "price_asc",
  })
  assert.equal(available.count, 1)
  assert.deepEqual(
    available.products.map((product) => product.id),
    ["p2"]
  )
  assert.equal(
    (await catalogProducts({ inStock: true, limit: 1, offset: 10 })).count,
    2
  )
  assert.equal((await catalogProducts({ q: "M1" })).products[0].id, "p1")
  assert.equal(
    (await catalogProducts({ category_id: ["taxonomy-motors"] })).count,
    1
  )
  await assert.rejects(create([["i3", 1]]), /insufficient/)
})

test("rejects incomplete PayPal configuration before creating a payment attempt", async () => {
  const id = await create([["i2", 1]])
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  try {
    delete process.env.PAYPAL_ENVIRONMENT
    await assert.rejects(beginPayment(id), /PayPal is temporarily unavailable/)
    process.env.PAYPAL_ENVIRONMENT = fakeEnvironment.PAYPAL_ENVIRONMENT
    process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID = "different-client"
    await assert.rejects(beginPayment(id), /PayPal is temporarily unavailable/)
    process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID =
      fakeEnvironment.NEXT_PUBLIC_PAYPAL_CLIENT_ID
    delete process.env.PAYPAL_WEBHOOK_ID
    await assert.rejects(beginPayment(id), /PayPal is temporarily unavailable/)
  } finally {
    Object.assign(process.env, fakeEnvironment)
  }
  const payment = await db.query(
    "select id from commerce.payments where cart_id=$1",
    [id]
  )
  assert.equal(payment.rows.length, 0)
})

test("uses both supplier origins, keeps a lost capture recoverable, and supports split fulfillment and a partial refund", async () => {
  const first = await create([
    ["i1", 1],
    ["i2", 2],
  ])
  const competing = await create([["i1", 1]])
  await quoteCart(competing)
  await chooseShipping(competing, "shippo-us")
  jar.set("stalux_cart", first)
  rateFailure = true
  await assert.rejects(quoteCart(first), /temporarily unavailable/)
  rateFailure = false
  const quote = await quoteCart(first)
  assert.equal(quote.cents, 2600)
  assert.deepEqual(
    new Set(rates.slice(-2).map((request) => request.address_from.zip)),
    new Set(["77001", "90210"])
  )
  assert.equal(rates.at(-1).address_to.street2, "Suite 8")
  await chooseShipping(first, "shippo-us")
  await changeCart(first, { promo_codes: ["TEST"] })
  await assert.rejects(beginPayment(first), /Select a current shipping rate/)
  await quoteCart(first)
  await chooseShipping(first, "shippo-us")
  const attempt = await beginPayment(first)
  assert.equal(attempt.snapshot.totals.total, 44205)
  assert.equal((await beginPayment(first)).id, attempt.id)
  jar.set("stalux_cart", competing)
  await assert.rejects(beginPayment(competing), /confirmed supplier stock/)
  jar.set("stalux_cart", first)
  captureResponseLost = true
  await assert.rejects(completePayment(first), /PayPal/)
  captureResponseLost = false
  assert.equal(
    (await db.query("select count(*)::int n from commerce.orders")).rows[0].n,
    0
  )

  const providerHeaders = Object.fromEntries(
    [
      "auth-algo",
      "cert-url",
      "transmission-id",
      "transmission-sig",
      "transmission-time",
    ].map((field) => ["paypal-" + field, "test"])
  )
  const payload = {
    id: "evt-completed",
    event_type: "PAYMENT.CAPTURE.COMPLETED",
    resource: {
      supplementary_data: {
        related_ids: { order_id: attempt.paypal_order_id },
      },
    },
  }
  const handler = require("../src/app/api/paypal/webhook/route.ts")
  verifiedWebhook = false
  const unverified = await handler.POST(
    new Request("https://example.com/api/paypal/webhook", {
      method: "POST",
      headers: providerHeaders,
      body: JSON.stringify(payload),
    })
  )
  assert.equal(unverified.status, 401)
  verifiedWebhook = true
  for (let replay = 0; replay < 2; replay++) {
    const response = await handler.POST(
      new Request("https://example.com/api/paypal/webhook", {
        method: "POST",
        headers: providerHeaders,
        body: JSON.stringify(payload),
      })
    )
    assert.equal(response.status, 204)
  }
  const { order } = await completePayment(first)
  assert.equal((await completePayment(first)).order.id, order.id)
  await reconcilePayPalOrder(attempt.paypal_order_id)
  assert.equal(requestIds.filter((id) => id.startsWith("capture-")).length, 1)
  const orders = (
    await db.query(
      "select id,supplier_id,status from commerce.purchase_orders order by supplier_id"
    )
  ).rows
  assert.equal(orders.length, 2)
  assert.equal((await readOrder(order.id)).order.shipping_total, 26)
  jar.delete("stalux_receipt")
  await assert.rejects(readOrder(order.id), /Order is unavailable/)
  await completePayment(first)

  const actor = "11111111-1111-4111-8111-111111111111"
  const [one, two] = orders
  await updatePurchaseOrder(one.id, "submit", {}, { reference: "PO-1" }, actor)
  await updatePurchaseOrder(
    one.id,
    "ship",
    { i1: 1 },
    { carrier: "UPS", tracking: "TRACK-1" },
    actor
  )
  await updatePurchaseOrder(two.id, "submit", {}, { reference: "PO-2" }, actor)
  await updatePurchaseOrder(
    two.id,
    "ship",
    { i2: 1 },
    { carrier: "FedEx", tracking: "TRACK-2" },
    actor
  )
  await updatePurchaseOrder(two.id, "decline", { i2: 1 }, {}, actor)
  await assert.rejects(
    updatePurchaseOrder(
      two.id,
      "ship",
      { i2: 1 },
      { carrier: "FedEx", tracking: "TRACK-3" },
      actor
    )
  )
  const refundId = "22222222-2222-4222-8222-222222222222"
  await issueRefund(
    order.id,
    refundId,
    10500,
    "Supplier declined one item",
    actor
  )
  await issueRefund(
    order.id,
    refundId,
    10500,
    "Supplier declined one item",
    actor
  )
  assert.equal(refundsByKey.size, 1)
  assert.deepEqual(
    (await readOrder(order.id)).order.metadata.stalux_shipments.map(
      (shipment) => shipment.tracking_number
    ),
    ["TRACK-1", "TRACK-2"]
  )
  assert.equal(
    (await readOrder(order.id)).order.payment_status,
    "partially_refunded"
  )
})

test("pending captures retain their stock hold until confirmed and pre-capture expiry releases a hold", async () => {
  const id = await create([["i2", 1]])
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  const attempt = await beginPayment(id)
  capturePending = true
  await assert.rejects(completePayment(id), /confirmation/i)
  capturePending = false
  await db.query(
    "update commerce.payments set expires_at=now()-interval '10 minutes' where id=$1",
    [attempt.id]
  )
  await recoverPayments()
  assert.equal(
    (
      await db.query(
        "select reserved_quantity from commerce.items where id='i2'"
      )
    ).rows[0].reserved_quantity,
    1
  )
  paypalOrders.get(
    attempt.paypal_order_id
  ).purchase_units[0].payments.captures[0].status = "COMPLETED"
  await reconcilePayPalOrder(attempt.paypal_order_id)
  assert.equal(
    (
      await db.query(
        "select reserved_quantity from commerce.items where id='i2'"
      )
    ).rows[0].reserved_quantity,
    0
  )
  const waiting = await create([["i2", 1]])
  await quoteCart(waiting)
  await chooseShipping(waiting, "shippo-us")
  const created = await beginPayment(waiting)
  await db.query(
    "update commerce.payments set expires_at=now()-interval '1 minute' where id=$1",
    [created.id]
  )
  await recoverPayments()
  assert.equal(
    (
      await db.query(
        "select reserved_quantity from commerce.items where id='i2'"
      )
    ).rows[0].reserved_quantity,
    0
  )
})

test("migration keeps part numbers, media, and order IDs while requiring fresh supplier stock", async () => {
  const source = {
    locations: [
      { id: "src-location", name: "Migration Supplier", address: supplier },
    ],
    products: [
      {
        id: "medusa-product",
        handle: "legacy-handle",
        title: "Legacy part",
        status: "published",
        metadata: {
          manufacturer: "Imported Maker",
          manufacturer_part_number: "IMP-001",
          shippo_origin_location_id: "src-location",
        },
        categories: ["taxonomy-motors"],
        thumbnail: "https://example.com/part.jpg",
        variants: [
          {
            id: "medusa-variant",
            title: "Default",
            sku: "legacy-sku",
            price_cents: 22200,
            prices: [{ amount: 222, currency_code: "usd" }],
            weight: 1000,
            length: 20,
            width: 10,
            height: 10,
            inventory_quantity: 100,
          },
        ],
      },
    ],
    customers: [{ id: "medusa-customer", email: "migration@example.com" }],
    orders: [
      {
        id: "medusa-order",
        display_id: 200,
        customer_id: "medusa-customer",
        email: "migration@example.com",
        currency_code: "usd",
        total: 230,
        payment_status: "captured",
        payment_collections: [
          {
            payments: [
              {
                provider_id: "pp_paypal_default",
                data: {
                  capture_id: "old-capture",
                  order_id: "old-paypal-order",
                },
              },
            ],
          },
        ],
      },
    ],
  }
  const { imported, report } = inspectExport(source)
  assert.deepEqual(report.issues, [])
  await applyImport({ query: localQuery }, source, imported, report)
  await applyImport({ query: localQuery }, source, imported, report)
  const { products } = await catalogProducts({ handle: "legacy-handle" })
  assert.equal(products[0].thumbnail, "https://example.com/part.jpg")
  assert.equal(products[0].variants[0].sku, null)
  assert.equal(
    products[0].variants[0].metadata.manufacturer_part_number,
    "IMP-001"
  )
  assert.equal(products[0].variants[0].inventory_quantity, 0)
  const result = (
    await db.query(
      "select display_id,capture_id from commerce.orders where id='medusa-order'"
    )
  ).rows[0]
  assert.equal(Number(result.display_id), 200)
  assert.equal(result.capture_id, "old-capture")
})

test("publishing pins specification versions and field validation runs on upgrade", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const base = {
    title: "Pin test",
    handle: "pin-test",
    manufacturer: "Pin Maker",
    category: "taxonomy-bearings-bushings",
    type: "",
    revision: 0,
    description: "",
    subtitle: "",
    images: [],
    upgrade: false,
    publish: true,
    values: {},
    items: [
      {
        id: "",
        title: "Part",
        part_number: "PIN-1",
        price_cents: 5000,
        supplier_id: "s1",
        confirmed_quantity: 0,
        confirmed_until: null,
        lead_days: null,
        parcel: { weight: 100, length: 1, width: 2, height: 3 },
        active: true,
      },
    ],
  }
  const id = await saveProduct({ ...base, id: "" }, actor)
  const item = (
    await db.query("select id from commerce.items where product_id=$1", [id])
  ).rows[0]
  await saveTemplate(
    {
      id: "common",
      name: "Updated common",
      summaryFieldIds: [],
      fields: [
        {
          id: "temperature",
          label: "Temperature",
          section: "General",
          input: "number",
          required: true,
        },
      ],
    },
    actor
  )
  const edit = { ...base, id, items: [{ ...base.items[0], id: item.id }] }
  await saveProduct(edit, actor)
  await assert.rejects(
    saveProduct({ ...edit, revision: 1, upgrade: true }, actor),
    /Temperature/
  )
  await saveProduct(
    { ...edit, revision: 1, upgrade: true, values: { temperature: 0 } },
    actor
  )
  const product = (await catalogProducts({ id })).products[0]
  assert.equal(
    product.metadata.stalux_specifications.sections[0].fields[0].value,
    0
  )
})

test("a supplier can ship different products from different origins under one purchase order", async () => {
  await db.query(
    `insert into commerce.items(id,product_id,manufacturer_key,part_number,title,price_cents,supplier_id,
    origin_override,parcel,confirmed_quantity,confirmed_until)
    values ('i-override','p2','maker','OVERRIDE-2','Second warehouse',10000,'s2',$1,$2,2,now()+interval '1 hour')`,
    [
      { ...supplier, postal_code: "77001" },
      { weight: 900, length: 20, width: 15, height: 10 },
    ]
  )
  const id = await create([
    ["i2", 1],
    ["i-override", 1],
  ])
  const quote = await quoteCart(id)
  assert.equal(quote.cents, 1675)
  assert.deepEqual(
    quote.lines.map((line) => line.supplierId),
    ["s2", "s2"]
  )
  await chooseShipping(id, "shippo-us")
  await beginPayment(id)
  const { order } = await completePayment(id)
  const { rows } = await db.query(
    "select supplier_id,items from commerce.purchase_orders where order_id=$1",
    [order.id]
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].items.length, 2)
})

test("generates unique product handles and preserves saved URLs after title edits", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const draft = {
    id: "",
    title: "Mótór / 1326AB-B740E-21-K7",
    handle: "",
    manufacturer: "",
    category: "",
    type: "",
    revision: 0,
    description: "",
    subtitle: "",
    images: [],
    upgrade: false,
    publish: false,
    values: {},
    items: [],
  }
  const first = await saveProduct(draft, actor)
  const second = await saveProduct(draft, actor)
  const custom = await saveProduct({ ...draft, handle: "custom-motor" }, actor)
  await saveProduct(
    { ...draft, id: first, title: "Updated motor title" },
    actor
  )
  const { rows } = await db.query(
    "select handle from commerce.products where id=any($1::text[]) order by handle",
    [[first, second, custom]]
  )
  assert.deepEqual(
    rows.map(({ handle }) => handle),
    ["custom-motor", "motor-1326ab-b740e-21-k7", "motor-1326ab-b740e-21-k7-2"]
  )
})

test("publishes products at deep category levels with inherited specifications", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const hierarchy = [
    ["servo-products", "Servo Products"],
    ["servo-drive-control", "Servo Drive/Servo Control"],
    ["parker", "Parker"],
    ["compumotor", "Compumotor"],
  ]
  await saveTemplate(
    {
      id: "servo-drive-specs",
      name: "Servo drives",
      summaryFieldIds: ["drive-voltage"],
      fields: [
        {
          id: "drive-voltage",
          label: "Drive voltage",
          section: "Electrical",
          input: "number",
          required: true,
          typeIds: ["servo-drive"],
        },
      ],
    },
    actor
  )
  for (const [index, [id, name]] of hierarchy.entries()) {
    await saveCategory(
      {
        id,
        handle: id,
        name,
        description: "",
        rank: 0,
        visible: true,
        parent: hierarchy[index - 1]?.[0] ?? "",
        assignment:
          index === 1
            ? {
                templateId: "servo-drive-specs",
                types: [{ id: "servo-drive", label: "Servo drive" }],
              }
            : {},
      },
      actor
    )
  }

  const product = {
    id: "",
    title: "6K2-NK",
    handle: "",
    manufacturer: "Parker",
    category: "compumotor",
    type: "servo-drive",
    revision: 0,
    description: "",
    subtitle: "",
    images: [],
    upgrade: false,
    publish: true,
    values: { temperature: 0, "drive-voltage": 24 },
    items: [
      {
        id: "",
        title: "6K2-NK",
        part_number: "6K2-NK",
        price_cents: 20000,
        supplier_id: "s1",
        confirmed_quantity: 0,
        confirmed_until: null,
        lead_days: null,
        parcel: { weight: 100, length: 1, width: 2, height: 3 },
        active: true,
      },
    ],
  }
  await assert.rejects(
    saveProduct({ ...product, category: "parker" }, actor),
    /deepest visible subcategory/
  )
  await assert.rejects(
    saveProduct({ ...product, type: "" }, actor),
    /applicable product type/
  )
  const id = await saveProduct(product, actor)

  const categories = await catalogCategories({ limit: 100 })
  const result = await catalogProducts({
    category_id: getCategoryIds(categories, "servo-products"),
  })
  assert.deepEqual(
    result.products.map((product) => product.id),
    [id]
  )
  const published = result.products[0]
  const specs = published.metadata.stalux_specifications
  assert.equal(specs.classification.typeId, "servo-drive")
  assert.equal(
    specs.sections
      .flatMap((section) => section.fields)
      .find((field) => field.id === "drive-voltage").value,
    24
  )
  assert.deepEqual(
    [
      ...getCategoryPath(categories, specs.classification.subcategoryId).map(
        ({ name }) => name
      ),
      published.title,
    ],
    [
      "Servo Products",
      "Servo Drive/Servo Control",
      "Parker",
      "Compumotor",
      "6K2-NK",
    ]
  )
})

test("saves a supplier with only a ship-from location and uses it for rates", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const id = "supplier-address-only"
  const origin = {
    address_1: "200 Main Street",
    city: "Houston",
    province: "tx",
    postal_code: "77001",
    country_code: "us",
  }
  for (const field of ["address_1", "city", "province", "postal_code"]) {
    await assert.rejects(
      saveSupplier(id, "", "", { ...origin, [field]: "" }, actor),
      /shipping address|state code|ZIP code/
    )
  }
  await saveSupplier(
    id,
    "Warehouse",
    "orders@example.com",
    { ...origin, first_name: "Shipping" },
    actor
  )
  await saveSupplier(id, "", "", origin, actor)
  const { rows: [saved] } = await db.query(
    "select name,contact_email,origin from commerce.suppliers where id=$1",
    [id]
  )
  assert.equal(saved.name, "200 Main Street, Houston, TX 77001")
  assert.equal(saved.contact_email, null)
  assert.deepEqual(saved.origin, { ...origin, province: "TX" })

  await db.query(
    `insert into commerce.items(id,product_id,manufacturer_key,part_number,title,price_cents,supplier_id,
    parcel,confirmed_quantity,confirmed_until)
    values ('i-address-only','p1','maker','ADDR-ONLY','Warehouse item',10000,$1,$2,2,now()+interval '1 hour')`,
    [id, { weight: 900, length: 20, width: 15, height: 10 }]
  )
  const cart = await create([["i-address-only", 1]])
  const quote = await quoteCart(cart)
  assert.equal(quote.cents, 750)
  assert.equal(rates.at(-1).address_from.name, saved.name)
  assert.equal(rates.at(-1).address_to.name, "Buy Test")
})
