import { createServerClient } from "@supabase/ssr"
import { NextRequest, NextResponse } from "next/server"

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  if (
    !/^\/(?:us|admin|auth)(?:\/|$)/.test(pathname) &&
    !pathname.includes(".")
  ) {
    const url = request.nextUrl.clone()
    url.pathname = "/us" + (pathname === "/" ? "" : pathname)
    return NextResponse.redirect(url)
  }

  let response = NextResponse.next({ request })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const hasSession = request.cookies
    .getAll()
    .some(
      ({ name }) =>
        name.startsWith("sb-") && /-auth-token(?:\.\d+)?$/.test(name)
    )

  if (url && key && hasSession) {
    const client = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(values) {
          values.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          values.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, { ...options, httpOnly: true })
          )
        },
      },
    })
    await client.auth.getClaims()
  }

  return response
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|images|assets|png|svg|jpg|jpeg|gif|webp).*)",
  ],
}
