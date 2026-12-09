"use server"

import { revalidatePath, revalidateTag } from "next/cache"
import { redirect } from "next/navigation"
import {
  authClient,
  serviceClient,
  staffAccess,
  staffSession,
} from "@lib/commerce/auth"
import {
  saveCategory,
  saveProduct,
  saveSupplier,
  saveTemplate,
} from "@lib/commerce/catalog-admin"
import { CommerceError, database } from "@lib/commerce/db"
import { useStaluxCommerce } from "@lib/commerce/mode"
import { issueRefund, updatePurchaseOrder } from "@lib/commerce/orders"
import { centsFromDecimal } from "@lib/commerce/shippo"
import type { Entries, Template } from "@lib/commerce/specifications/model"
import { randomUUID } from "node:crypto"

export type ActionState = {
  error?: string
  message?: string
  factor?: string
  secret?: string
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
  if (!useStaluxCommerce) return { error: "The Stalux admin is unavailable" }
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
  if (!useStaluxCommerce) return
  await (await authClient()).auth.signOut()
  redirect("/admin")
}

export async function staffMfa(
  _: ActionState,
  form: FormData
): Promise<ActionState> {
  if (!useStaluxCommerce || !(await staffSession()))
    return { error: "Staff access required" }
  const auth = (await authClient()).auth
  const factorId = value(form, "factor")
  if (!factorId) {
    const { data, error } = await auth.mfa.enroll({
      factorType: "totp",
      issuer: "Stalux",
    })
    if (error || !data)
      return { error: "Unable to set up an authenticator. Try again" }
    return { factor: data.id, secret: data.totp.secret }
  }
  const { error } = await auth.mfa.challengeAndVerify({
    factorId,
    code: value(form, "code"),
  })
  if (error)
    return {
      factor: factorId,
      error: "The verification code was rejected",
      secret: value(form, "secret") || undefined,
    }
  redirect("/admin")
}

export async function writeAdmin(
  _: ActionState,
  form: FormData
): Promise<ActionState> {
  if (!useStaluxCommerce) return { error: "The Stalux admin is unavailable" }
  let target: string | undefined
  const action = value(form, "action")
  const id = value(form, "id")
  try {
    if (action === "product") {
      const { user_id: actor } = await staffAccess("catalog")
      const count = Math.min(100, Number(value(form, "itemCount")) || 0)
      const items = Array.from({ length: count }, (_, index) => {
        const read = (key: string) => value(form, `item-${index}-${key}`)
        const decimals = ["weight", "length", "width", "height"].map(read)
        const [weight, length, width, height] = decimals.map(Number)
        const origin = read("override_street")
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
          : null
        return {
          id: read("id"),
          title: read("title"),
          part_number: read("part_number"),
          price_cents: centsFromDecimal(read("price")),
          supplier_id: read("supplier_id") || null,
          parcel: decimals.every(Boolean)
            ? { weight, length, width, height }
            : null,
          confirmed_quantity: Number(read("confirmed_quantity") || 0),
          confirmed_until: read("confirmed_until")
            ? read("confirmed_until") + "Z"
            : null,
          lead_days: read("lead_days") ? Number(read("lead_days")) : null,
          active: exists(form, `item-${index}-active`),
          reconfirm: exists(form, `item-${index}-reconfirm`),
          origin_override: origin,
        }
      })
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
          items,
          upgrade: exists(form, "upgrade"),
          publish: value(form, "publish") === "true",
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
      const rate = value(form, "rate")
      const bps = Math.round(Number(rate) * 100)
      if (
        !/^[A-Z]{2}$/.test(value(form, "state")) ||
        !/^\d{1,3}(?:\.\d{1,2})?$/.test(rate) ||
        !Number.isInteger(bps) ||
        bps < 0 ||
        bps > 10000
      )
        throw new CommerceError("Enter a US state and tax percentage")
      await database().query(
        `insert into commerce.tax_rules values($1,$2,$3) on conflict(state)
        do update set rate_bps=excluded.rate_bps,tax_shipping=excluded.tax_shipping`,
        [value(form, "state"), bps, exists(form, "tax_shipping")]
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
