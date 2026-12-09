import Link from "next/link"
import { useStaluxCommerce } from "@lib/commerce/mode"
import { Metadata } from "next"

import LoginTemplate from "@modules/account/templates/login-template"

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Medusa Store account.",
}

export default function Login() {
  return <>
    <LoginTemplate />
    {useStaluxCommerce && <div className="pb-8 text-center"><Link className="underline" href="/auth/recover">Recover your account</Link></div>}
  </>
}
