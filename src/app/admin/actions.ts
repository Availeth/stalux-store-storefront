"use server"

import { revalidatePath, revalidateTag } from "next/cache"
import { redirect } from "next/navigation"
import { authClient, serviceClient, staffAccess } from "@lib/commerce/auth"
import {
  saveCategory,
  saveProduct,
  saveSupplier,
  saveTemplate,
} from "@lib/commerce/catalog-admin"
import { CommerceError, database } from "@lib/commerce/db"
import { issueRefund, updatePurchaseOrder } from "@lib/commerce/orders"
import { centsFromDecimal } from "@lib/commerce/shippo"
import type { Entries, Template } from "@lib/commerce/specifications/model"
import { checkPayPalWebhook } from "@lib/commerce/paypal"
import { usStateCode } from "@lib/util/us-states"
import { randomUUID } from "node:crypto"
import { convertParcelWeight } from "./parcel-weight"

export type ActionState = {
  error?: string
  message?: string
}
const value = (form: FormData, key: string) =>
  String(form.get(key) ?? "").trim()
const exists = (form: FormData, key: string) => form.has(key)
const address = (form: FormData) =>
  Object.fromEntries(
    [
      "first_name",
      "last_name",
      "company",
      "address_1",
      "address_2",
      "city",
      "province",
      "postal_code",
      "phone",
    ]
      .map((key) => [key, value(form, key)])
      .concat([["country_code", "us"]])
  )
const json = (form: FormData, key: string) => {
  try {
    return JSON.parse(value(form, key))
  } catch {
    throw new CommerceError("Review the form values and try again")
  }
}

function message(error: unknown): ActionState {
  if (error instanceof CommerceError) return { error: error.message }
  if ((error as { code?: string })?.code === "23505")
    return {
      error: "The URL handle or manufacturer part number is already in use",
    }
  if ((error as { code?: string })?.code === "23514")
    return { error: "One or more values are outside the allowed range" }
  console.error("Admin action failed", {
    error: error instanceof Error ? error.name : "Unknown",
  })
  return { error: "The change could not be saved. Try again" }
}

export async function adminLogin(
  _: ActionState,
  form: FormData
): Promise<ActionState> {
  const { error } = await (
    await authClient()
  ).auth.signInWithPassword({
    email: value(form, "email"),
    password: String(form.get("password") ?? ""),
  })
  if (error) return { error: "Unable to sign in. Check your staff credentials" }
  redirect("/admin")
}

export async function adminLogout() {
  await (await authClient()).auth.signOut()
  redirect("/admin")
}

export async function writeAdmin(
  _: ActionState,
  form: FormData
): Promise<ActionState> {
  let target: string | undefined
  const action = value(form, "adminAction")
  const id = value(form, "recordId")
  try {
    if (action === "verify-paypal") {
      await staffAccess()
      try {
        await checkPayPalWebhook(true)
        return {
          message:
            "PayPal accepted the app credentials. The webhook destination and capture subscriptions match the store.",
        }
      } catch {
        return {
          error:
            "Could not verify PayPal. Check the app credentials, store URL, webhook ID and capture event subscriptions.",
        }
      }
    }
    if (action === "product") {
      const { user_id: actor } = await staffAccess("catalog")
      const [intent, ...duplicates] = form.getAll("publish")
      if (duplicates.length || (intent !== "true" && intent !== "false")) {
        return {
          error: "Choose whether to publish the product or save a draft.",
        }
      }
      const read = (key: string) => value(form, key)
      const decimals = ["weight_kg", "length", "width", "height"].map(read)
      const [weightKg, length, width, height] = decimals.map(Number)
      const pricing = {
        price_cents: centsFromDecimal(read("price")),
        supplier_id: read("supplier_id") || null,
        quantity: Number(read("quantity") || NaN),
        parcel: decimals.every(Boolean)
          ? {
              weight: convertParcelWeight(weightKg, "g"),
              length,
              width,
              height,
            }
          : null,
        origin_override: read("override_street")
          ? {
              first_name: read("override_first"),
              last_name: read("override_last"),
              address_1: read("override_street"),
              address_2: read("override_suite"),
              city: read("override_city"),
              province: read("override_state").toUpperCase(),
              postal_code: read("override_zip"),
              country_code: "us",
            }
          : null,
      }
      const values: Entries = json(form, "spec_values")
      const images = value(form, "images")
        .split(/\r?\n/)
        .map((text) => text.trim())
        .filter(Boolean)
      if (
        images.some(
          (url) =>
            !/^https:\/\//.test(url) &&
            !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(url)
        )
      ) {
        throw new CommerceError("Use HTTPS links for catalog images")
      }
      const photo = form.get("photo")
      if (photo instanceof File && photo.size) {
        const mime = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/avif": "avif",
        } as Record<string, string>
        const extension = mime[photo.type]
        if (!extension || photo.size > 4194304)
          throw new CommerceError(
            "Choose a JPG, PNG, WebP, or AVIF image up to 4 MB"
          )
        const bucket = serviceClient().storage.from("catalog-media")
        const { data, error } = await bucket.upload(
          `${randomUUID()}.${extension}`,
          photo,
          { contentType: photo.type }
        )
        if (!data || error)
          throw new CommerceError("Photo upload failed. Try again")
        images.push(bucket.getPublicUrl(data.path).data.publicUrl)
      }
      const product = await saveProduct(
        {
          id,
          title: value(form, "title"),
          handle: value(form, "handle"),
          revision: Number(value(form, "revision")),
          manufacturer: value(form, "manufacturer"),
          category: value(form, "category"),
          type: value(form, "type"),
          description: value(form, "description"),
          subtitle: value(form, "subtitle"),
          images,
          values,
          pricing,
          initialQuantity: exists(form, "initialQuantity")
            ? Number(read("initialQuantity"))
            : undefined,
          upgrade: exists(form, "upgrade"),
          publish: intent === "true",
        },
        actor
      )
      revalidateTag("stalux-products")
      revalidatePath("/us", "layout")
      target = `/admin?section=products&id=${encodeURIComponent(
        product
      )}&saved=1`
    } else if (action === "category") {
      const { user_id: actor } = await staffAccess("catalog")
      const types = value(form, "types")
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [id, ...label] = line.split("=")
          return { id: id.trim(), label: label.join("=").trim() || id.trim() }
        })
      if (
        types.some((type) => !/^[a-z0-9][a-z0-9_-]*$/.test(type.id)) ||
        new Set(types.map((type) => type.id)).size !== types.length
      ) {
        throw new CommerceError(
          "Product types need distinct keys such as servo-motor"
        )
      }
      await saveCategory(
        {
          id,
          name: value(form, "name"),
          handle: value(form, "handle"),
          description: value(form, "description"),
          parent: value(form, "parent"),
          rank: Number(value(form, "rank") || 0),
          visible: exists(form, "visible"),
          assignment: {
            templateId: value(form, "template") || null,
            types: types.length ? types : undefined,
          },
        },
        actor
      )
      revalidatePath("/us", "layout")
    } else if (action === "template") {
      const { user_id: actor } = await staffAccess("catalog")
      const template = json(form, "definition") as Template
      await saveTemplate(template, actor)
      target = `/admin?section=templates&id=${encodeURIComponent(
        template.id
      )}&saved=1`
    } else if (action === "supplier") {
      const { user_id: actor } = await staffAccess("catalog", "operations")
      await saveSupplier(
        id,
        value(form, "name"),
        value(form, "email"),
        address(form),
        actor
      )
    } else if (action === "purchase-order") {
      const { user_id: actor } = await staffAccess("operations")
      const operation = value(form, "operation")
      if (!["submit", "acknowledge", "decline", "ship"].includes(operation))
        throw new CommerceError("Choose a purchase order action")
      const quantities = Object.fromEntries(
        Array.from(form.entries())
          .filter(
            ([key, entry]) => key.startsWith("line-") && Number(entry) > 0
          )
          .map(([key, entry]) => [key.slice(5), Number(entry)])
      )
      await updatePurchaseOrder(
        id,
        operation as "submit" | "acknowledge" | "decline" | "ship",
        quantities,
        {
          reference: value(form, "reference"),
          carrier: value(form, "carrier"),
          tracking: value(form, "tracking"),
        },
        actor
      )
    } else if (action === "refund") {
      const { user_id: actor } = await staffAccess("operations")
      const refundId = value(form, "refund_id")
      if (!/^[0-9a-f-]{36}$/i.test(refundId))
        throw new CommerceError("Refund request is unavailable")
      await issueRefund(
        id,
        refundId,
        centsFromDecimal(value(form, "amount")) ?? 0,
        value(form, "reason"),
        actor
      )
    } else if (action === "tax") {
      await staffAccess()
      const state = usStateCode(value(form, "state"))
      const rate = value(form, "rate")
      const bps = Math.round(Number(rate) * 100)
      if (
        !state ||
        !/^\d{1,3}(?:\.\d{1,2})?$/.test(rate) ||
        !Number.isInteger(bps) ||
        bps < 0 ||
        bps > 10000
      )
        throw new CommerceError("Enter a US state and tax percentage")
      await database().query(
        `insert into commerce.tax_rules values($1,$2,$3) on conflict(state)
        do update set rate_bps=excluded.rate_bps,tax_shipping=excluded.tax_shipping`,
        [state, bps, exists(form, "tax_shipping")]
      )
    } else if (action === "promotion") {
      await staffAccess()
      const code = value(form, "code").toUpperCase()
      const kind = value(form, "kind")
      const amount = centsFromDecimal(value(form, "amount"))
      if (!code || !amount || !["percent", "fixed"].includes(kind))
        throw new CommerceError("Enter a promotion code and amount")
      await database().query(
        `insert into commerce.promotions(code,kind,amount,active,ends_at) values($1,$2,$3,$4,$5)
        on conflict(code) do update set kind=excluded.kind,amount=excluded.amount,active=excluded.active,ends_at=excluded.ends_at`,
        [
          code,
          kind,
          amount,
          exists(form, "active"),
          value(form, "ends_at") || null,
        ]
      )
    } else if (action === "invite") {
      await staffAccess()
      const role = value(form, "role")
      const url = process.env.NEXT_PUBLIC_BASE_URL
      if (!["admin", "catalog", "operations"].includes(role) || !url)
        throw new CommerceError(
          "Choose a staff role and configure the public app URL"
        )
      const { data, error } =
        await serviceClient().auth.admin.inviteUserByEmail(
          value(form, "email"),
          { redirectTo: new URL("/auth/callback", url).href }
        )
      if (error || !data.user)
        throw new CommerceError("Staff invitation failed")
      await database().query(
        "insert into commerce.staff(user_id,role) values($1,$2)",
        [data.user.id, role]
      )
    } else return { error: "This action is unavailable" }
    revalidatePath("/admin")
  } catch (error) {
    return message(error)
  }
  if (target) redirect(target)
  return { message: "Saved" }
}
