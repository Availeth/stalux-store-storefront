const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const ts = require("typescript")

function checkout({
  complete,
  cartId = "cart_test",
  cleanupFails = false,
  cacheTag = "test",
}) {
  const events = []
  const logs = []
  const waits = []
  const mocks = {
    "@lib/config": { sdk: { store: { cart: { complete } } } },
    "@lib/commerce/db": {},
    react: require("react"),
    "@lib/util/medusa-error": {},
    "@lib/util/shipping": {},
    "@medusajs/types": {},
    "next/cache": { revalidateTag: (tag) => events.push(tag) },
    "next/navigation": {
      redirect: (url) => {
        events.push(url)
        throw new Error("NEXT_REDIRECT")
      },
    },
    "./cookies": {
      getCartId: async () => cartId,
      getAuthHeaders: async () => ({}),
      getCacheTag: async () => cacheTag,
      removeCartId: async () => {
        await Promise.resolve()
        events.push("cookie removed")
        if (cleanupFails) throw new Error("cookie failure")
      },
    },
    "./regions": {},
    "@lib/data/locale-actions": {},
  }
  const source = ts.transpileModule(
    fs.readFileSync("src/lib/data/cart.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }
  ).outputText
  const module = { exports: {} }
  new Function("require", "module", "exports", "console", "setTimeout", source)(
    (name) => {
      assert.ok(name in mocks, name)
      return mocks[name]
    },
    module,
    module.exports,
    { error: (...args) => logs.push(args) },
    (resolve, ms) => {
      waits.push(ms)
      resolve()
    }
  )
  return { placeOrder: module.exports.placeOrder, events, logs, waits }
}

test("409 retries the same cart and headers, then redirects to the completed order", async () => {
  const calls = []
  const state = checkout({
    complete: async (...args) => {
      calls.push(args)
      if (calls.length < 3)
        throw Object.assign(new Error("conflict"), { status: 409 })
      return {
        type: "order",
        order: {
          id: "order_existing",
          shipping_address: { country_code: "us" },
        },
      }
    },
  })
  await assert.rejects(state.placeOrder(), /NEXT_REDIRECT/)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls, Array(3).fill(["cart_test", {}, {}]))
  assert.equal(calls[0][2], calls[2][2])
  assert.deepEqual(state.waits, [1000, 2000])
  assert.equal(state.events.at(-1), "/us/order/order_existing/confirmed")
})

test("persistent 409 stops after three attempts and keeps the cart for investigation", async () => {
  let calls = 0
  const state = checkout({
    complete: async () => {
      calls++
      throw Object.assign(new Error("conflict"), { status: 409 })
    },
  })
  assert.match((await state.placeOrder()).error, /cart_test/)
  assert.equal(calls, 3)
  assert.deepEqual(state.events, [])
  assert.equal(state.logs[0][1].status, 409)
})

test("payment errors, server errors, and network failures are not retried", async () => {
  for (const status of [400, 422, 500, undefined]) {
    let calls = 0
    const state = checkout({
      complete: async () => {
        calls++
        throw Object.assign(new Error("failed"), { status })
      },
    })
    assert.ok((await state.placeOrder()).error)
    assert.equal(calls, 1)
    assert.deepEqual(state.waits, [])
  }
})

test("transport failures return a safe serializable error with cart reference", async () => {
  const state = checkout({
    complete: async () => {
      throw new Error("private provider details")
    },
  })
  const result = await state.placeOrder()
  assert.match(result.error, /cart_test/)
  assert.match(result.error, /contact us before trying again/)
  assert.doesNotMatch(JSON.stringify(result), /private provider details/)
  assert.equal(state.logs[0][1].message, "private provider details")
  assert.deepEqual(state.events, [])
})

test("Medusa cart failure retains its diagnostic on the server and leaves cart intact", async () => {
  const state = checkout({
    complete: async () => ({
      type: "cart",
      cart: { id: "cart_test" },
      error: {
        type: "payment_authorization_error",
        message: "provider declined",
      },
    }),
  })
  assert.match((await state.placeOrder()).error, /cart_test/)
  assert.equal(state.logs[0][1].type, "payment_authorization_error")
  assert.deepEqual(state.events, [])
})

test("missing cart returns an actionable message without submitting completion", async () => {
  const missing = checkout({
    cartId: "",
    complete: () => assert.fail("must not submit"),
  })
  assert.match((await missing.placeOrder()).error, /expired/)
})

test("successful completion awaits cookie deletion and preserves Next's redirect", async () => {
  const state = checkout({
    complete: async () => ({
      type: "order",
      order: { id: "order_test", shipping_address: { country_code: "US" } },
    }),
  })
  await assert.rejects(state.placeOrder(), /NEXT_REDIRECT/)
  assert.deepEqual(state.events, [
    "test",
    "test",
    "cookie removed",
    "/us/order/order_test/confirmed",
  ])
})

test("cleanup failure after order creation still redirects and empty tags are skipped", async () => {
  const state = checkout({
    cacheTag: "",
    cleanupFails: true,
    complete: async () => ({
      type: "order",
      order: { id: "order_test", shipping_address: { country_code: "us" } },
    }),
  })
  await assert.rejects(state.placeOrder(), /NEXT_REDIRECT/)
  assert.deepEqual(state.events, [
    "cookie removed",
    "/us/order/order_test/confirmed",
  ])
  assert.equal(state.logs[0][1].orderId, "order_test")
})
