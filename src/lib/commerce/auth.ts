import "server-only"
import { createServerClient } from "@supabase/ssr"
import { createClient } from "@supabase/supabase-js"
import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { CommerceError, one } from "./db"

export function supabaseSettings() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) throw new Error("Supabase Auth is not configured")
  return { url, key }
}

export async function authClient() {
  const { url, key } = supabaseSettings()
  const jar = await cookies()
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) =>
            jar.set(name, value, { ...options, httpOnly: true })
          )
        } catch {
          /* Middleware refreshes sessions before a Server Component renders. */
        }
      },
    },
  })
}

export function serviceClient() {
  const { url } = supabaseSettings()
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new CommerceError("The storage service is unavailable", 503)
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export async function verifiedUser() {
  const jar = await cookies()
  if (
    !jar
      .getAll()
      .some(
        ({ name }) =>
          name.startsWith("sb-") && /-auth-token(?:\.\d+)?$/.test(name)
      )
  )
    return null
  const { data } = await (await authClient()).auth.getUser()
  return data.user
}

export async function verifiedCustomer() {
  const user = await verifiedUser()
  if (!user?.email || !user.email_confirmed_at) return undefined
  const existing = await one<{
    id: string
    email: string
    profile: Record<string, unknown>
  }>("select id,email,profile from commerce.customers where user_id=$1", [
    user.id,
  ])
  if (existing) {
    if (existing.email !== user.email.toLowerCase()) {
      return one<{
        id: string
        email: string
        profile: Record<string, unknown>
      }>(
        "update commerce.customers set email=$2 where id=$1 returning id,email,profile",
        [existing.id, user.email.toLowerCase()]
      )
    }
    return existing
  }
  return one<{ id: string; email: string; profile: Record<string, unknown> }>(
    `insert into commerce.customers(id,user_id,email,profile) values($1,$2,$3,$4)
     on conflict(email) do update set user_id=excluded.user_id
       where commerce.customers.user_id is null or commerce.customers.user_id=excluded.user_id
     returning id,email,profile`,
    [
      randomUUID(),
      user.id,
      user.email.toLowerCase(),
      {
        first_name: String(user.user_metadata.first_name ?? ""),
        last_name: String(user.user_metadata.last_name ?? ""),
        phone: String(user.user_metadata.phone ?? ""),
      },
    ]
  )
}

export type StaffRole = "admin" | "catalog" | "operations"
export async function staffSession() {
  const user = await verifiedUser()
  if (!user) return null
  return (
    (await one<{ user_id: string; role: StaffRole }>(
      "select user_id,role from commerce.staff where user_id=$1",
      [user.id]
    )) ?? null
  )
}

export async function staffMfaSatisfied() {
  if (
    process.env.NODE_ENV === "development" &&
    process.env.STALUX_LOCAL_SKIP_STAFF_MFA === "true" &&
    [
      process.env.NEXT_PUBLIC_BASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.STALUX_DATABASE_URL,
    ].every((value) =>
      ["localhost", "127.0.0.1", "[::1]"].includes(
        URL.parse(value ?? "")?.hostname ?? ""
      )
    )
  ) {
    return true
  }

  const { data } = await (
    await authClient()
  ).auth.mfa.getAuthenticatorAssuranceLevel()
  return data?.currentLevel === "aal2"
}

export async function staffAccess(...roles: StaffRole[]) {
  const staff = await staffSession()
  if (!staff || (staff.role !== "admin" && !roles.includes(staff.role))) {
    throw new CommerceError("Staff access required", 403)
  }
  if (!(await staffMfaSatisfied()))
    throw new CommerceError("Complete staff MFA to continue", 403)
  return staff
}
