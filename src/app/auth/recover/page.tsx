import { authClient } from "@lib/commerce/auth"
import { useStaluxCommerce } from "@lib/commerce/mode"
import { notFound, redirect } from "next/navigation"

async function recover(form: FormData) {
  "use server"
  if (!useStaluxCommerce) notFound()
  const email = String(form.get("email") ?? "").trim()
  const host = process.env.NEXT_PUBLIC_BASE_URL
  if (host)
    await (
      await authClient()
    ).auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: new URL("/auth/callback", host).href,
      },
    })
  redirect("/auth/recover?sent=1")
}

export default async function Recovery({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; retry?: string }>
}) {
  if (!useStaluxCommerce) notFound()
  const { sent, retry } = await searchParams
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="mb-4 text-3xl font-semibold">
        Access your Stalux account
      </h1>
      {sent ? (
        <p>Check your email for a sign-in link.</p>
      ) : (
        <form action={recover} className="flex flex-col gap-4">
          <p>
            {retry
              ? "That link could not be used. Request another sign-in link."
              : "Enter the email address you used with Stalux."}
          </p>
          <label className="flex flex-col gap-1">
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              className="border p-2"
            />
          </label>
          <button className="bg-black p-3 text-white">
            Email me a sign-in link
          </button>
        </form>
      )}
    </main>
  )
}
