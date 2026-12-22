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
  if (request === "next/cache")
    return { revalidateTag() {}, revalidatePath() {} }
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
  updateOrderFulfillment,
  updatePurchaseOrder,
} = require("../src/lib/commerce/orders.ts")
const {
  readAdminOrder,
  listAdminOrders,
} = require("../src/lib/commerce/admin-orders.ts")
const {
  catalogEditor,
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
  SHIPPO_API_TOKEN: "shippo_live_fixture",
  RESEND_API_KEY: "test",
  STALUX_FROM_EMAIL: "test@example.com",
  CRON_SECRET: "worker-fixture",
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
  for (const file of fs.readdirSync("supabase/migrations").sort()) {
    if (file.endsWith(".sql"))
      await db.exec(fs.readFileSync("supabase/migrations/" + file, "utf8"))
  }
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
    ["i1", "p1", "M1", 20000, "s1", 1, null],
    ["i2", "p2", "S1", 10000, "s2", 10, null],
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
  const { writeAdmin } = require("../src/app/admin/actions.ts")
  const fulfillmentForm = new FormData()
  fulfillmentForm.set("adminAction", "fulfillment")
  fulfillmentForm.set("recordId", "order")
  fulfillmentForm.set("fulfillment", "shipped")
  fulfillmentForm.set("previous", "automatic")
  assert.match(
    (await writeAdmin({}, fulfillmentForm)).error,
    /Staff access required/
  )
  const productForm = new FormData()
  productForm.set("adminAction", "product")
  productForm.set("recordId", "p1")
  for (const intents of [[], ["invalid"], ["true", "false"]]) {
    productForm.delete("publish")
    for (const intent of intents) productForm.append("publish", intent)
    const result = await writeAdmin({}, productForm)
    assert.match(result.error, /publish the product or save a draft/)
  }
  const fields = {
    adminAction: "product",
    title: "Single motor",
    manufacturer: "Maker",
    category: "taxonomy-bearings-bushings",
    spec_values: "{}",
    price: "123.45",
    quantity: "0",
    supplier_id: "s1",
    weight_kg: "1.001",
    length: "12.5",
    width: "10",
    height: "8",
    publish: "true",
  }
  const publish = new FormData()
  for (const [key, value] of Object.entries(fields)) publish.set(key, value)
  publish.delete("weight_kg")
  assert.match((await writeAdmin({}, publish)).error, /packed weight \(kg\)/)
  publish.set("weight_kg", fields.weight_kg)
  await assert.rejects(writeAdmin({}, publish), {
    digest: /^NEXT_REDIRECT;[^;]+;\/admin\?section=products&id=/,
  })
  const [product] = (await catalogProducts({ handle: "single-motor" })).products
  assert.equal(product.variants.length, 1)
  assert.equal(product.variants[0].inventory_quantity, 0)
  assert.equal(product.variants[0].calculated_price.calculated_amount, 123.45)
  const { pricing } = await catalogEditor(product.id)
  assert.equal(pricing.supplier_id, "s1")
  assert.equal(pricing.parcel.weight, 1001)
  assert.equal(pricing.parcel.length, 12.5)
  await assert.rejects(staffAccess("operations"), { status: 403 })
  await assert.rejects(staffAccess(), { status: 403 })
  await db.query("update commerce.staff set role='admin' where user_id=$1", [
    user.id,
  ])
  assert.equal((await staffAccess()).user_id, user.id)
})

test("catalog and cart use stock regardless of legacy expiration dates", async () => {
  const available = await catalogProducts({
    voltage: "24v-dc",
    ip: "ip67",
    inStock: true,
    limit: 2,
    order: "price_asc",
  })
  assert.equal(available.count, 2)
  assert.deepEqual(available.products.map((product) => product.id).sort(), [
    "p2",
    "p3",
  ])
  for (const { variants } of available.products) {
    assert.equal(variants[0].inventory_quantity, 10)
    assert.ok(!("availability_unconfirmed" in variants[0].metadata))
  }
  assert.equal(
    (await catalogProducts({ inStock: true, limit: 1, offset: 10 })).count,
    3
  )
  assert.equal((await catalogProducts({ q: "M1" })).products[0].id, "p1")
  assert.equal(
    (await catalogProducts({ category_id: ["taxonomy-motors"] })).count,
    1
  )
  await create([["i3", 1]])
  await assert.rejects(create([["i3", 11]]), /insufficient/)
})

test("purchase limits distinguish zero stock, backorders and the per-line cap", () => {
  const { purchaseQuantities } = require("../src/lib/util/cart-quantity.ts")
  const variant = { id: "part", manage_inventory: true, inventory_quantity: 0 }
  const cart = new Map([["part", 1]])
  assert.deepEqual(purchaseQuantities(variant, cart), {
    inCart: 1,
    remaining: 0,
    limit: 0,
    atLimit: false,
  })
  for (const change of [
    { allow_backorder: true },
    { manage_inventory: false },
    { inventory_quantity: 1200 },
  ]) {
    assert.equal(
      purchaseQuantities({ ...variant, ...change }, cart).remaining,
      998
    )
  }
})

test("adding the last unit twice returns a safe message and keeps one in the cart", async (t) => {
  const {
    addToCart,
    retrieveCart,
    updateLineItem,
    deleteLineItem,
  } = require("../src/lib/data/cart.ts")
  const { getCartQuantities } = require("../src/lib/data/cart-quantities.ts")
  jar.clear()
  t.after(() => jar.clear())

  const motor = { variantId: "i1", quantity: 1, countryCode: "us" }
  assert.deepEqual(await addToCart(motor), { error: null })
  assert.deepEqual(await addToCart(motor), {
    error: "All available units are already in your cart.",
  })
  const { items } = await retrieveCart()
  assert.equal(items.length, 1)
  assert.equal(items[0].quantity, 1)
  const lineId = items[0].id
  const update = await updateLineItem({ lineId, quantity: 2 })
  assert.match(update.error, /insufficient stock/)
  assert.equal((await getCartQuantities()).get("i1"), 1)
  await deleteLineItem(lineId)
  assert.equal((await getCartQuantities()).has("i1"), false)
  assert.deepEqual(await addToCart(motor), { error: null })
})

test("partial adds respect remaining stock per variant and recover after a stock change", async (t) => {
  const {
    addToCart,
    retrieveCart,
    updateLineItem,
  } = require("../src/lib/data/cart.ts")
  const { getCartQuantities } = require("../src/lib/data/cart-quantities.ts")
  const {
    lineLimit,
    purchaseQuantities,
  } = require("../src/lib/util/cart-quantity.ts")
  await create([
    ["i1", 1],
    ["i2", 6],
  ])
  t.after(async () => {
    jar.clear()
    await db.exec(
      "update commerce.items set confirmed_quantity=10 where id='i2'"
    )
  })
  const inCart = await getCartQuantities()
  const { products } = await catalogProducts({ id: ["p1", "p2"] })
  for (const {
    variants: [variant],
  } of products) {
    const { remaining, atLimit } = purchaseQuantities(variant, inCart)
    assert.equal(remaining, variant.id === "i1" ? 0 : 4)
    assert.equal(atLimit, variant.id === "i1")
  }
  const sensor = { variantId: "i2", quantity: 4, countryCode: "us" }
  await db.exec("update commerce.items set confirmed_quantity=8 where id='i2'")
  assert.deepEqual(await addToCart(sensor), {
    error: "You can add 2 more units to your cart.",
  })
  assert.equal((await getCartQuantities()).get("i2"), 6)
  assert.deepEqual(await addToCart({ ...sensor, quantity: 2 }), { error: null })
  const item = (await retrieveCart()).items.find(
    (item) => item.variant_id === "i2"
  )
  assert.equal(item.quantity, 8)
  assert.equal(lineLimit(item.variant), 8)
  assert.deepEqual(await updateLineItem({ lineId: item.id, quantity: 3 }), {
    error: null,
  })
  assert.equal((await getCartQuantities()).get("i2"), 3)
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
  assert.equal(attempt.snapshot.totals.tax, 0)
  assert.equal(attempt.snapshot.totals.total, 42100)
  assert.equal(
    paypalOrders.get(attempt.paypal_order_id).purchase_units[0].amount.value,
    "421.00"
  )
  assert.equal((await beginPayment(first)).id, attempt.id)
  jar.set("stalux_cart", competing)
  await assert.rejects(beginPayment(competing), /enough stock/)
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
  const receipt = (await readOrder(order.id)).order
  assert.equal(receipt.shipping_total, 26)
  assert.equal(receipt.tax_total, 0)
  assert.equal(receipt.total, 421)
  const email = (
    await db.query("select payload from commerce.outbox where id=$1", [
      `order-${order.id}`,
    ])
  ).rows[0].payload
  assert.doesNotMatch(email.text, /\bTax \$/)
  jar.delete("stalux_receipt")
  await assert.rejects(readOrder(order.id), /Order is unavailable/)
  await completePayment(first)

  const actor = "11111111-1111-4111-8111-111111111111"
  const [one, two] = orders
  const initial = await readAdminOrder(order.id)
  assert.equal(initial.fulfillment.status, "not_fulfilled")
  assert.equal(initial.receipt.subtotal, 40000)
  assert.equal(initial.receipt.discount, 500)
  assert.equal(initial.receipt.shippingCost, 2600)
  assert.equal(initial.receipt.items[1].total, 20000)
  assert.equal(initial.receipt.shipping.address_2, "Suite 8")
  assert.equal(initial.receipt.billing.postal_code, "78701")
  assert.equal(initial.suppliers.length, 2)
  assert.equal((await listAdminOrders(0, "buy test"))[0].id, order.id)
  assert.equal((await listAdminOrders(0, "unknown")).length, 0)
  await updateOrderFulfillment(order.id, "processing", "automatic", actor)
  await assert.rejects(
    updateOrderFulfillment(order.id, "delivered", "automatic", actor),
    /Fulfillment changed/
  )
  await assert.rejects(
    updateOrderFulfillment(order.id, "paid", "processing", actor),
    /valid fulfillment/
  )
  assert.equal(
    (await readOrder(order.id)).order.fulfillment_status,
    "processing"
  )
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
  const manual = await readAdminOrder(order.id)
  assert.equal(manual.fulfillment.status, "processing")
  assert.equal(manual.fulfillment.automatic, "partially_shipped")
  assert.equal(manual.shipments.length, 2)
  assert.equal(manual.history[0].action, "order.fulfillment.processing")
  const [listed] = await listAdminOrders(0, "#" + manual.order.display_id)
  assert.equal(listed.manual, true)
  assert.equal(listed.fulfillment, "processing")
  assert.equal(listed.payment, "paid")
  await updateOrderFulfillment(order.id, "automatic", "processing", actor)
  assert.equal(
    (await readOrder(order.id)).order.fulfillment_status,
    "partially_shipped"
  )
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
    pricing: {
      price_cents: 5000,
      supplier_id: "s1",
      quantity: 5,
      parcel: { weight: 100, length: 1, width: 2, height: 3 },
    },
  }
  const draft = {
    ...base,
    id: "",
    publish: false,
    category: "",
    pricing: { ...base.pricing, parcel: null },
  }
  const id = await saveProduct(draft, actor)
  await assert.rejects(
    saveProduct({ ...draft, id, publish: true }, actor),
    /Select a category.*packed weight/
  )
  const saved = await db.query(
    "select published,revision from commerce.products where id=$1",
    [id]
  )
  assert.deepEqual(saved.rows, [{ published: false, revision: 0 }])
  const edit = { ...base, id }
  await saveProduct(edit, actor)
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
  await saveProduct({ ...edit, revision: 1 }, actor)
  await assert.rejects(
    saveProduct({ ...edit, revision: 2, upgrade: true }, actor),
    /Temperature/
  )
  await saveProduct(
    { ...edit, revision: 2, upgrade: true, values: { temperature: 0 } },
    actor
  )
  const product = (await catalogProducts({ id })).products[0]
  assert.equal(product.variants[0].inventory_quantity, 5)
  assert.equal(
    product.metadata.stalux_specifications.sections[0].fields[0].value,
    0
  )
})

test("a supplier can ship different products from different origins under one purchase order", async () => {
  await db.query(
    `insert into commerce.items(id,product_id,manufacturer_key,part_number,title,price_cents,supplier_id,
    origin_override,parcel,confirmed_quantity)
    values ('i-override','p2','maker','OVERRIDE-2','Second warehouse',10000,'s2',$1,$2,2)`,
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
    pricing: {
      price_cents: null,
      supplier_id: null,
      parcel: null,
      quantity: 0,
    },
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

test("publishes at any visible category level and inherits specifications", async () => {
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
    pricing: {
      price_cents: 20000,
      supplier_id: "s1",
      quantity: 0,
      parcel: { weight: 100, length: 1, width: 2, height: 3 },
    },
  }
  await assert.rejects(
    saveProduct({ ...product, type: "" }, actor),
    /applicable product type/
  )
  const ids = []
  for (const [category] of hierarchy) {
    ids.push(
      await saveProduct(
        {
          ...product,
          category,
          type: category === "servo-products" ? "" : product.type,
        },
        actor
      )
    )
  }
  const categories = await catalogCategories({ limit: 100 })
  for (const [level, [category]] of hierarchy.entries()) {
    const result = await catalogProducts({
      category_id: getCategoryIds(categories, category),
    })
    assert.deepEqual(
      result.products.map(({ id }) => id).sort(),
      ids.slice(level).sort()
    )
    const direct = result.products.find(({ id }) => id === ids[level])
    const { classification } = direct.metadata.stalux_specifications
    assert.deepEqual(
      getCategoryPath(categories, classification.subcategoryId).map(
        ({ id }) => id
      ),
      hierarchy.slice(0, level + 1).map(([id]) => id)
    )
  }
  const published = (await catalogProducts({ id: ids.at(-1) })).products[0]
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

test("adding a child keeps the parent's products and hidden branches cannot publish", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const parent = "taxonomy-motors"
  const child = {
    id: "specialty-motors",
    handle: "specialty-motors",
    name: "Specialty motors",
    description: "",
    parent,
    visible: false,
    rank: 0,
    assignment: {},
  }
  await saveCategory(child, actor)
  await saveCategory(
    {
      ...child,
      id: "custom-motors",
      handle: "custom-motors",
      name: "Custom motors",
      parent: child.id,
      visible: true,
    },
    actor
  )
  const { products } = await catalogProducts({ category_id: [parent] })
  assert.ok(products.some(({ id }) => id === "p1"))
  for (const category of [child.id, "custom-motors"]) {
    await assert.rejects(
      saveProduct(
        {
          id: "",
          title: "Hidden motor",
          category,
          publish: true,
          type: "",
          values: { temperature: 0 },
          pricing: {
            price_cents: null,
            supplier_id: null,
            parcel: null,
            quantity: 0,
          },
        },
        actor
      ),
      /visible category/
    )
  }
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
  const {
    rows: [saved],
  } = await db.query(
    "select name,contact_email,origin from commerce.suppliers where id=$1",
    [id]
  )
  assert.equal(saved.name, "200 Main Street, Houston, TX 77001")
  assert.equal(saved.contact_email, null)
  assert.deepEqual(saved.origin, { ...origin, province: "TX" })

  await db.query(
    `insert into commerce.items(id,product_id,manufacturer_key,part_number,title,price_cents,supplier_id,
    parcel,confirmed_quantity)
    values ('i-address-only','p1','maker','ADDR-ONLY','Warehouse item',10000,$1,$2,2)`,
    [id, { weight: 900, length: 20, width: 15, height: 10 }]
  )
  await saveSupplier(id, "", "", origin, actor)
  const cart = await create([["i-address-only", 1]])
  const quote = await quoteCart(cart)
  assert.equal(quote.cents, 750)
  assert.equal(rates.at(-1).address_from.name, saved.name)
  assert.equal(rates.at(-1).address_to.name, "Buy Test")
  await saveSupplier(id, "", "", { ...origin, postal_code: "77002" }, actor)
  const refreshed = await quoteCart(cart)
  assert.notEqual(refreshed.fingerprint, quote.fingerprint)
  assert.equal(rates.at(-1).address_from.zip, "77002")
})

test("live checkout requires shipping and worker settings and never allows sandbox in production", () => {
  const { paymentBlocker } = require("../src/lib/commerce/readiness.ts")
  const vercel = process.env.VERCEL_ENV
  try {
    process.env.VERCEL_ENV = "production"
    process.env.RESEND_API_KEY = ""
    assert.equal(paymentBlocker(), null)
    for (const [key, value] of Object.entries({
      PAYPAL_ENVIRONMENT: "sandbox",
      STALUX_CHECKOUT_ENABLED: "false",
      SHIPPO_API_TOKEN: "shippo_test_fixture",
      CRON_SECRET: "",
    })) {
      process.env[key] = value
      assert.ok(paymentBlocker(), key)
      process.env[key] = fakeEnvironment[key]
    }
  } finally {
    Object.assign(process.env, fakeEnvironment)
    if (vercel === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = vercel
  }
})

test("retry after correcting package dimensions adds the Shippo rate once without a destination tax rule", async (t) => {
  const { displayCart } = require("../src/lib/commerce/cart.ts")
  const id = await create([["i2", 1]])
  await changeCart(id, {
    shipping_address: {
      ...buyer,
      province: "NY",
      city: "New York",
      postal_code: "10011",
    },
  })
  const original = (
    await db.query("select parcel from commerce.items where id='i2'")
  ).rows[0].parcel
  const setParcel = (parcel) =>
    db.query("update commerce.items set parcel=$1 where id='i2'", [parcel])
  t.after(() => setParcel(original))
  t.mock.method(global, "fetch", async (_, init) => {
    const [parcel] = JSON.parse(init.body).parcels
    assert.equal(parcel.distance_unit, "cm")
    if (parcel.length === "300") return Response.json({ rates: [] })
    assert.equal(parcel.length, "30")
    return Response.json({
      rates: [
        {
          object_id: "ground",
          provider: "USPS",
          currency: "USD",
          amount: "7.80",
        },
      ],
    })
  })
  await setParcel({ length: 300, width: 200, height: 250, weight: 350 })
  await assert.rejects(quoteCart(id), { status: 422 })
  assert.equal((await displayCart(id)).shipping_methods.length, 0)
  await setParcel({ length: 30, width: 20, height: 25, weight: 350 })
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  const { cart } = await chooseShipping(id, "shippo-us")
  assert.equal(cart.metadata.payment_blocker, null)
  assert.equal(cart.tax_total, 0)
  assert.equal(cart.shipping_methods[0].name, "USPS")
  assert.equal(cart.shipping_subtotal, 7.8)
  assert.equal(cart.total, 107.8)
})

test("a destination without a tax rule can pay, but an expired shipping rate still blocks checkout", async () => {
  const { displayCart } = require("../src/lib/commerce/cart.ts")
  const id = await create([["i2", 1]])
  const address = {
    ...buyer,
    province: "ca",
    city: "Los Angeles",
    postal_code: "90001",
  }
  await changeCart(id, { shipping_address: address })
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  const ready = await displayCart(id)
  assert.equal(ready.tax_total, 0)
  assert.equal(ready.metadata.payment_blocker, null)
  assert.equal(ready.total, ready.item_subtotal + ready.shipping_total)
  await db.query(
    "update commerce.carts set quote=jsonb_set(quote,'{expires}','1') where id=$1",
    [id]
  )
  await assert.rejects(beginPayment(id), /current shipping rate/)
  assert.equal((await displayCart(id)).shipping_methods.length, 0)
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  const attempt = await beginPayment(id)
  assert.equal(attempt.snapshot.totals.tax, 0)
  assert.equal(attempt.snapshot.totals.total, ready.total * 100)
  const { order } = await completePayment(id)
  assert.equal((await readOrder(order.id)).order.total, ready.total)
})

test("a payment started before tax collection was removed retains its original total", async () => {
  const { displayCart } = require("../src/lib/commerce/cart.ts")
  const id = await create([["i3", 1]])
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  const originalFetch = global.fetch
  try {
    global.fetch = async (url, init) =>
      new URL(url).pathname === "/v2/checkout/orders"
        ? new Response(null, { status: 502 })
        : originalFetch(url, init)
    await assert.rejects(beginPayment(id), /PayPal/)
  } finally {
    global.fetch = originalFetch
  }

  const {
    rows: [pending],
  } = await db.query(
    "select id,snapshot from commerce.payments where cart_id=$1",
    [id]
  )
  const totals = pending.snapshot.totals
  totals.tax = 500
  totals.total += totals.tax
  await db.query("update commerce.payments set snapshot=$2 where id=$1", [
    pending.id,
    pending.snapshot,
  ])
  const creating = await displayCart(id)
  assert.equal(creating.total, totals.total / 100)
  assert.equal(creating.tax_total, 5)
  assert.equal(creating.payment_collection, null)
  const attempt = await beginPayment(id)
  assert.equal(attempt.id, pending.id)
  assert.equal((await displayCart(id)).total, creating.total)
  const { order } = await completePayment(id)
  const receipt = (await readOrder(order.id)).order
  assert.equal(receipt.total, creating.total)
  assert.equal(receipt.tax_total, 5)
})

test("PayPal checks the exact webhook destination and subscriptions before live checkout", async () => {
  const { checkPayPalWebhook } = require("../src/lib/commerce/paypal.ts")
  const oldBase = process.env.NEXT_PUBLIC_BASE_URL
  const original = global.fetch
  try {
    process.env.NEXT_PUBLIC_BASE_URL = "https://shop.example"
    const hook = {
      url: "https://old.example/hooks",
      event_types: [{ name: "*" }],
    }
    global.fetch = async (url, init) =>
      new URL(url).pathname.startsWith("/v1/notifications/webhooks/")
        ? Response.json(hook)
        : original(url, init)
    await assert.rejects(checkPayPalWebhook(true), /webhook URL/)
    hook.url = "https://shop.example/api/paypal/webhook"
    hook.event_types = [{ name: "PAYMENT.CAPTURE.COMPLETED" }]
    await assert.rejects(checkPayPalWebhook(true), /subscriptions/)
    hook.event_types = [
      "COMPLETED",
      "PENDING",
      "DENIED",
      "REFUNDED",
      "REVERSED",
    ].map((name) => ({ name: "PAYMENT.CAPTURE." + name }))
    await checkPayPalWebhook(true)
  } finally {
    global.fetch = original
    if (oldBase === undefined) delete process.env.NEXT_PUBLIC_BASE_URL
    else process.env.NEXT_PUBLIC_BASE_URL = oldBase
  }
})

test("worker rejects unauthenticated requests and sends queued email once with a stable key", async () => {
  const { GET } = require("../src/app/api/commerce/worker/route.ts")
  const original = global.fetch
  const url = "https://shop.example/api/commerce/worker"
  const request = () =>
    new Request(url, {
      headers: { authorization: "Bearer " + fakeEnvironment.CRON_SECRET },
    })
  const sent = new Map()
  try {
    global.fetch = async (target, init) => {
      if (target !== "https://api.resend.com/emails")
        return original(target, init)
      const key = init.headers["Idempotency-Key"]
      assert.ok(key && !sent.has(key))
      sent.set(key, JSON.parse(init.body))
      return Response.json({ id: key })
    }
    assert.equal((await GET(new Request(url))).status, 401)
    process.env.RESEND_API_KEY = ""
    try {
      assert.equal((await GET(request())).status, 200)
      assert.equal(sent.size, 0)
    } finally {
      process.env.RESEND_API_KEY = fakeEnvironment.RESEND_API_KEY
    }
    assert.equal((await GET(request())).status, 200)
    assert.ok(
      Array.from(sent.values()).some((message) =>
        message.text.includes("Paid via PayPal")
      )
    )
    const count = sent.size
    assert.equal((await GET(request())).status, 200)
    assert.equal(sent.size, count)
  } finally {
    global.fetch = original
  }
})

test("a production checkout fails before reserving stock when PayPal still calls the legacy store", async () => {
  const oldVercel = process.env.VERCEL_ENV
  const fetch = global.fetch
  const id = await create([["i2", 1]])
  await quoteCart(id)
  await chooseShipping(id, "shippo-us")
  try {
    process.env.VERCEL_ENV = "production"
    let hookUrl = "https://old.example/hooks"
    global.fetch = async (url, init) =>
      new URL(url).pathname.startsWith("/v1/notifications/webhooks/")
        ? Response.json({ url: hookUrl, event_types: [{ name: "*" }] })
        : fetch(url, init)
    await assert.rejects(beginPayment(id), /webhook URL/)
    assert.equal(
      (await db.query("select 1 from commerce.payments where cart_id=$1", [id]))
        .rows.length,
      0
    )
    hookUrl = "https://www.staluxautomation.com/api/paypal/webhook"
    const attempt = await beginPayment(id)
    const order = paypalOrders.get(attempt.paypal_order_id)
    const amount = order.purchase_units[0].amount
    const expected = amount.value
    amount.value = "0.01"
    const previous = requestIds.length
    await assert.rejects(completePayment(id), /approval amount does not match/)
    assert.equal(requestIds.length, previous)
    amount.value = expected
    await completePayment(id)
    assert.equal(requestIds.length, previous + 1)
  } finally {
    global.fetch = fetch
    if (oldVercel === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = oldVercel
  }
})

test("quotes cannot carry over from Shippo test mode or after stock runs out", async () => {
  const id = await create([["i2", 1]])
  const original = global.fetch
  const stock = await db.query(
    "select confirmed_quantity from commerce.items where id='i2'"
  )
  try {
    process.env.SHIPPO_API_TOKEN = "shippo_test_fixture"
    await quoteCart(id)
    process.env.SHIPPO_API_TOKEN = fakeEnvironment.SHIPPO_API_TOKEN
    await assert.rejects(chooseShipping(id, "shippo-us"), /Refresh shipping/)
    global.fetch = async () =>
      Response.json({
        rates: [
          { test: true, object_id: "test", currency: "USD", amount: "1.00" },
        ],
      })
    await assert.rejects(quoteCart(id), /No US shipping rate/)
    global.fetch = original
    await quoteCart(id)
    await db.exec(
      "update commerce.items set confirmed_quantity=0 where id='i2'"
    )
    await assert.rejects(quoteCart(id), /availability changed/)
    await assert.rejects(chooseShipping(id, "shippo-us"), /Refresh shipping/)
  } finally {
    global.fetch = original
    process.env.SHIPPO_API_TOKEN = fakeEnvironment.SHIPPO_API_TOKEN
    await db.query(
      "update commerce.items set confirmed_quantity=$1 where id='i2'",
      [stock.rows[0].confirmed_quantity]
    )
  }
})

test("one product price and quantity work through checkout without a part number or stock confirmation", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const pricing = {
    price_cents: 10000,
    supplier_id: "s1",
    quantity: 3,
    parcel: { weight: 900, length: 20, width: 15, height: 10 },
  }
  const product = {
    id: "",
    title: "Warehouse motor",
    handle: "",
    manufacturer: "Maker",
    category: "taxonomy-bearings-bushings",
    type: "",
    revision: 0,
    description: "",
    subtitle: "",
    images: [],
    upgrade: false,
    publish: true,
    values: { temperature: 0 },
    pricing,
  }
  for (const quantity of [-1, 1.5, NaN, 2147483648]) {
    await assert.rejects(
      saveProduct({ ...product, pricing: { ...pricing, quantity } }, actor),
      /whole number/
    )
  }
  const id = await saveProduct(product, actor)
  const [{ id: itemId, inventory_quantity }] = (await catalogProducts({ id }))
    .products[0].variants
  assert.equal(inventory_quantity, 3)
  const cart = await create([[itemId, 1]])
  await quoteCart(cart)
  await chooseShipping(cart, "shippo-us")
  await beginPayment(cart)
  await completePayment(cart)
  const edit = {
    ...product,
    id,
    initialQuantity: 3,
    pricing: { ...pricing, supplier_id: "s2", origin_override: supplier },
  }
  await saveProduct(edit, actor)
  const saved = (await catalogEditor(id)).pricing
  assert.equal(saved.id, itemId)
  assert.equal(saved.quantity, 2)
  assert.equal(saved.supplier_id, "s2")
  assert.deepEqual(saved.origin_override, supplier)
  await saveProduct(
    {
      ...edit,
      revision: 1,
      initialQuantity: 2,
      pricing: { ...pricing, quantity: 7 },
    },
    actor
  )
  assert.equal((await catalogEditor(id)).pricing.quantity, 7)
  await create([[itemId, 7]])
  await saveProduct(
    {
      ...edit,
      revision: 2,
      initialQuantity: 7,
      pricing: { ...pricing, quantity: 0 },
    },
    actor
  )
  assert.equal((await catalogProducts({ id, inStock: true })).count, 0)
  await assert.rejects(create([[itemId, 1]]), /insufficient stock/)

  await db.query(
    "update commerce.items set active=false,part_number='LEGACY-42' where id=$1",
    [itemId]
  )
  await saveProduct({ ...edit, revision: 3, initialQuantity: 0 }, actor)
  const { variants } = (await catalogProducts({ id })).products[0]
  assert.equal(variants.length, 1)
  assert.equal(variants[0].id, itemId)
  assert.equal(variants[0].metadata.manufacturer_part_number, "LEGACY-42")
  assert.equal(variants[0].inventory_quantity, 3)
})

test("saving an older product retains the first active price and keeps the older rows", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  await db.exec(`
    insert into commerce.products(id,handle,title,manufacturer)
    values ('legacy-multi','legacy-multi','Legacy motor','Maker');
    insert into commerce.items(id,product_id,title,active,price_cents,confirmed_quantity,display) values
    ('older','legacy-multi','Older',false,1000,0,'{"rank":"0000"}'),
    ('primary','legacy-multi','Primary',true,2500,2,'{"rank":"0001"}'),
    ('extra','legacy-multi','Extra',true,3000,1,'{"rank":"0002"}');
  `)
  const { product, pricing } = await catalogEditor("legacy-multi")
  assert.equal(pricing.id, "primary")
  assert.equal(pricing.price_cents, 2500)
  await saveProduct(
    {
      ...product,
      category: "taxonomy-bearings-bushings",
      type: "",
      description: "",
      subtitle: "",
      images: [],
      upgrade: false,
      publish: true,
      values: { temperature: 0 },
      pricing: {
        ...pricing,
        supplier_id: "s1",
        parcel: { weight: 10, length: 2, width: 2, height: 3 },
      },
    },
    actor
  )
  const { variants } = (await catalogProducts({ id: product.id })).products[0]
  assert.deepEqual(
    variants.map((v) => v.id),
    ["primary"]
  )
  assert.equal(variants[0].inventory_quantity, 2)
  const { rows } = await db.query(
    "select id from commerce.items where product_id=$1 and not active order by id",
    [product.id]
  )
  assert.deepEqual(
    rows.map((row) => row.id),
    ["extra", "older"]
  )
})

test("manual fulfillment preserves the paid checkout, tracking and notification queue", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const id = "checkout-test"
  const item = {
    id: "motor",
    line_id: "motor-line",
    product_title: "Motor",
    part_number: "MPL-B320P-MK24AA",
    title: "Servo",
    price_cents: 100,
    quantity: 1,
  }
  const snapshot = {
    items: [item],
    totals: { subtotal: 100, shipping: 781, discount: 0, tax: 0, total: 881 },
    quote: { lines: [{ itemId: item.id, service: "Ground" }] },
    shipping: buyer,
    billing: { ...buyer, company: "Billing Co." },
  }
  await db.query(
    `insert into commerce.orders(id,guest_cart_id,email,snapshot,total_cents,capture_id,paypal_order_id)
    values($1,'checkout-guest','checkout@example.com',$2,881,'example-capture','example-paypal')`,
    [id, snapshot]
  )
  await db.query(
    `insert into commerce.purchase_orders(id,order_id,supplier_id,supplier_snapshot,items,status)
    values('checkout-po',$1,'s1','{}',$2,'submitted')`,
    [id, JSON.stringify([item])]
  )
  jar.set("stalux_receipt", "checkout-guest")
  const initial = await readAdminOrder(id)
  assert.equal(initial.receipt.items[0].unit, 100)
  assert.equal(initial.receipt.items[0].part, item.part_number)
  assert.equal(initial.receipt.shippingCost, 781)
  assert.deepEqual(initial.receipt.methods, ["Ground"])
  assert.equal(initial.receipt.billing.company, "Billing Co.")
  const queueSize = async () =>
    (await db.query("select count(*) as n from commerce.outbox")).rows[0].n
  const before = await queueSize()
  await updateOrderFulfillment(id, "fulfilled", "automatic", actor)
  const updated = await readAdminOrder(id)
  assert.equal(updated.order.status, "paid")
  assert.equal(updated.order.capture_id, "example-capture")
  assert.equal(Number(updated.order.total_cents), 881)
  assert.deepEqual(updated.order.snapshot, snapshot)
  assert.equal(updated.shipments.length, 0)
  assert.equal(updated.suppliers[0].status, "submitted")
  assert.equal(await queueSize(), before)
  await updatePurchaseOrder(
    "checkout-po",
    "ship",
    { motor: 1 },
    { carrier: "UPS", tracking: "EXAMPLE" },
    actor
  )
  assert.equal((await readOrder(id)).order.fulfillment_status, "fulfilled")
  await updateOrderFulfillment(id, "automatic", "fulfilled", actor)
  const { order } = await readOrder(id)
  assert.equal(order.fulfillment_status, "shipped")
  assert.equal(order.payment_status, "captured")
  assert.equal(order.metadata.stalux_shipments[0].tracking_number, "EXAMPLE")
  assert.equal(
    (await listAdminOrders(0, "checkout@example.com"))[0].fulfillment,
    "shipped"
  )
  assert.equal((await readAdminOrder(id)).history.length, 2)
  jar.delete("stalux_receipt")
})

test("legacy fulfillment can be restored and unpaid orders cannot be advanced manually", async () => {
  const actor = "11111111-1111-4111-8111-111111111111"
  const id = "legacy-fulfillment"
  const legacy = {
    fulfillment_status: "partially_fulfilled",
    items: [
      {
        id: "legacy-line",
        title: "Sensor",
        quantity: 2,
        unit_price: 2.15,
        subtotal: 4.3,
      },
    ],
    item_subtotal: 4.3,
    shipping_address: buyer,
    metadata: {
      stalux_shipments: [{ carrier: "UPS", tracking_number: "OLD" }],
    },
  }
  await db.query(
    "insert into commerce.orders(id,email,snapshot,total_cents,status) values($1,'old@example.com',$2,430,'unpaid')",
    [id, { legacy }]
  )
  const original = await readAdminOrder(id)
  assert.equal(original.receipt.subtotal, 430)
  assert.equal(original.receipt.items[0].unit, 215)
  assert.equal(original.receipt.tracking[0].tracking_number, "OLD")
  await assert.rejects(
    updateOrderFulfillment(id, "shipped", "automatic", actor),
    /payment/
  )
  await updateOrderFulfillment(id, "on_hold", "automatic", actor)
  assert.equal(
    (await listAdminOrders(0, "old@example.com"))[0].fulfillment,
    "on_hold"
  )
  await updateOrderFulfillment(id, "automatic", "on_hold", actor)
  assert.equal(
    (await readAdminOrder(id)).fulfillment.status,
    "partially_fulfilled"
  )
  assert.equal(
    (await listAdminOrders(0, "old@example.com"))[0].fulfillment,
    "partially_fulfilled"
  )
})
