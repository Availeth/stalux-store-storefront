import { authClient } from "@lib/commerce/auth"
import { useStaluxCommerce } from "@lib/commerce/mode"
import { transferCart } from "@lib/data/customer"
import { NextResponse } from "next/server"
import type { EmailOtpType } from "@supabase/supabase-js"

export async function GET(request: Request) {
  if (!useStaluxCommerce) return new Response(null, { status: 404 })
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const token_hash = url.searchParams.get("token_hash")
  const type = url.searchParams.get("type")
  const auth = (await authClient()).auth
  const result = code
    ? await auth.exchangeCodeForSession(code)
    : token_hash &&
      type &&
      [
        "email",
        "signup",
        "invite",
        "magiclink",
        "recovery",
        "email_change",
      ].includes(type)
    ? await auth.verifyOtp({ token_hash, type: type as EmailOtpType })
    : null
  if (!result || result.error)
    return NextResponse.redirect(new URL("/auth/recover?retry=1", url))
  await transferCart().catch(() => {})
  return NextResponse.redirect(new URL("/us/account", url))
}
