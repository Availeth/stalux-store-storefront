import "server-only"
import type { HttpTypes } from "@medusajs/types"
import { verifiedCustomer } from "./auth"
import {
  catalogCategories,
  catalogCollections,
  catalogProducts,
  catalogVariant,
  region,
  paypalProvider,
  shippingOption,
} from "./catalog"
import {
  changeCart,
  changeLine,
  chooseShipping,
  createCart,
  displayCart,
  loadCart,
  quoteCart,
  requireCartCookie,
} from "./cart"
import { customerView, updateAddress, updateCustomerProfile } from "./customers"
import { CommerceError, database, requireRecord } from "./db"
import {
  confirmOrderTransfer,
  listCustomerOrders,
  readOrder,
  requestOrderTransfer,
} from "./orders"
import { beginPayment, completePayment } from "./payment"

type StoreRequest = Pick<RequestInit, "method" | "cache"> & {
  query?: Record<string, unknown>
  body?: unknown
  headers?: Record<string, string | null | undefined>
  next?: { tags?: string[]; revalidate?: number | false }
}

// Retain the storefront's existing call signatures while handling them in process.
type StoreAction<Args extends unknown[], Result = unknown> = (
  ...args: [...Args, ...requestOptions: unknown[]]
) => Promise<Result>

type Storefront = {
  client: { fetch: typeof storeFetch }
  store: {
    cart: {
      create: StoreAction<[], Awaited<ReturnType<typeof createCart>>>
      update: StoreAction<
        [string, HttpTypes.StoreUpdateCart],
        HttpTypes.StoreCartResponse
      >
      createLineItem: StoreAction<
        [string, { variant_id: string; quantity: number }]
      >
      updateLineItem: StoreAction<[string, string, { quantity: number }]>
      deleteLineItem: StoreAction<[string, string]>
      addShippingMethod: StoreAction<[string, { option_id: string }]>
      complete: StoreAction<[string], HttpTypes.StoreCompleteCartResponse>
      transferCart: StoreAction<[string]>
    }
    payment: {
      initiatePaymentSession: StoreAction<
        [{ id: string }, { provider_id: string }]
      >
    }
    customer: {
      update: StoreAction<
        [HttpTypes.StoreUpdateCustomer],
        HttpTypes.StoreCustomerResponse
      >
      createAddress: StoreAction<
        [Record<string, unknown>],
        HttpTypes.StoreCustomerResponse
      >
      updateAddress: StoreAction<
        [string, HttpTypes.StoreUpdateCustomerAddress],
        HttpTypes.StoreCustomerResponse
      >
      deleteAddress: StoreAction<[string]>
    }
    order: {
      requestTransfer: StoreAction<
        [string],
        Awaited<ReturnType<typeof requestOrderTransfer>>
      >
      acceptTransfer: StoreAction<
        [string, { token: string }],
        Awaited<ReturnType<typeof confirmOrderTransfer>>
      >
      declineTransfer: StoreAction<
        [string, { token: string }],
        Awaited<ReturnType<typeof confirmOrderTransfer>>
      >
    }
  }
}

async function storeFetch<T>(path: string, init?: StoreRequest): Promise<T> {
  const query = init?.query ?? {}
  const segments = path.split("/").filter(Boolean)
  const [, resource, id, action] = segments
  let result: unknown
  switch (resource) {
    case "regions":
      result = id ? { region } : { regions: [region] }
      break
    case "products":
      result = await catalogProducts(query)
      break
    case "product-categories":
      result = { product_categories: await catalogCategories(query) }
      break
    case "product-variants":
      result = await catalogVariant(id)
      break
    case "collections": {
      const collections = await catalogCollections(query, id)
      result = id
        ? { collection: requireRecord(collections[0], "Collection") }
        : { collections }
      break
    }
    case "carts":
      await requireCartCookie(id)
      if (query.fields === "id,region_id") {
        const cart = await loadCart(id)
        const complete = await database().query(
          "select 1 from commerce.orders where guest_cart_id=$1 limit 1",
          [id]
        )
        if (complete.rowCount)
          throw new CommerceError("Cart has already completed", 404)
        result = { cart: { id: cart.id, region_id: region.id } }
      } else result = { cart: await displayCart(id) }
      break
    case "shipping-options": {
      if (action === "calculate") {
        const cartId = (init?.body as { cart_id?: string })?.cart_id
        if (!cartId || id !== shippingOption.id)
          throw new CommerceError("Shipping option unavailable")
        const quote = await quoteCart(cartId)
        result = {
          shipping_option: {
            ...shippingOption,
            calculated_price: { calculated_amount: quote.cents / 100 },
          },
        }
      } else {
        await requireCartCookie(String(query.cart_id))
        result = { shipping_options: [shippingOption] }
      }
      break
    }
    case "payment-providers":
      result = {
        payment_providers: process.env.PAYPAL_CLIENT_ID
          ? [{ id: paypalProvider }]
          : [],
      }
      break
    case "customers":
      result = await customerView()
      break
    case "orders":
      result = id ? await readOrder(id) : await listCustomerOrders(query)
      break
    case "locales":
      result = { locales: [] }
      break
    default:
      throw new CommerceError("Storefront operation is unavailable", 404)
  }
  return result as T
}

export const postgresStorefront = {
  client: { fetch: storeFetch },
  store: {
    cart: {
      create: async () => createCart((await verifiedCustomer())?.id ?? null),
      update: changeCart,
      createLineItem: (
        cartId: string,
        item: { variant_id: string; quantity: number }
      ) =>
        changeLine(cartId, {
          variantId: item.variant_id,
          quantity: item.quantity,
        }),
      updateLineItem: (
        cartId: string,
        lineId: string,
        item: { quantity: number }
      ) => changeLine(cartId, { lineId, quantity: item.quantity }),
      deleteLineItem: (cartId: string, lineId: string) =>
        changeLine(cartId, { lineId, quantity: 0 }),
      addShippingMethod: (cartId: string, option: { option_id: string }) =>
        chooseShipping(cartId, option.option_id),
      complete: completePayment,
      transferCart: async (id: string) => {
        await requireCartCookie(id)
        const customer = await verifiedCustomer()
        if (customer)
          await database().query(
            `update commerce.carts set customer_id=$2 where id=$1 and customer_id is null
          and not exists(select 1 from commerce.payments where cart_id=$1 and status <> 'released')`,
            [id, customer.id]
          )
      },
    },
    payment: {
      initiatePaymentSession: async (
        cart: { id: string },
        data: { provider_id: string }
      ) => {
        if (data.provider_id !== paypalProvider)
          throw new CommerceError("Choose PayPal to continue")
        await beginPayment(cart.id)
        return { cart: await displayCart(cart.id) }
      },
    },
    customer: {
      update: updateCustomerProfile,
      createAddress: (data: Record<string, unknown>) =>
        updateAddress("create", "", data),
      updateAddress: (id: string, data: Record<string, unknown>) =>
        updateAddress("update", id, data),
      deleteAddress: (id: string) => updateAddress("delete", id, {}),
    },
    order: {
      requestTransfer: requestOrderTransfer,
      acceptTransfer: (id: string, { token }: { token: string }) =>
        confirmOrderTransfer(id, token, true),
      declineTransfer: (id: string, { token }: { token: string }) =>
        confirmOrderTransfer(id, token, false),
    },
  },
} as unknown as Storefront
