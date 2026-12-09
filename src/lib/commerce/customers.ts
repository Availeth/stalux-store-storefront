import "server-only"
import { randomUUID } from "node:crypto"
import { authClient, verifiedCustomer } from "./auth"
import { CommerceError, database, rows } from "./db"

async function requireCustomer() {
  const customer = await verifiedCustomer()
  if (!customer) throw new CommerceError("Sign in to continue", 401)
  return customer
}

export async function customerView() {
  const customer = await requireCustomer()
  const addresses = await rows<{
    id: string
    address: Record<string, unknown>
  }>(
    "select id,address from commerce.addresses where customer_id=$1 order by id",
    [customer.id]
  )
  return {
    customer: {
      ...customer.profile,
      id: customer.id,
      email: customer.email,
      has_account: true,
      addresses: addresses.map(({ id, address }) => ({ ...address, id })),
    },
  }
}

export async function updateCustomerProfile(patch: Record<string, unknown>) {
  const customer = await requireCustomer()
  if (
    typeof patch.email === "string" &&
    patch.email.trim().toLowerCase() !== customer.email
  ) {
    const { error } = await (
      await authClient()
    ).auth.updateUser({ email: patch.email.trim().toLowerCase() })
    if (error) throw new CommerceError(error.message)
  }
  const profile = Object.fromEntries(
    ["first_name", "last_name", "phone", "company_name"]
      .filter((key) => typeof patch[key] === "string")
      .map((key) => [key, String(patch[key]).trim().slice(0, 200)])
  )
  await database().query(
    "update commerce.customers set profile=profile || $2::jsonb where id=$1",
    [customer.id, profile]
  )
  return customerView()
}

export async function updateAddress(
  method: "create" | "update" | "delete",
  id: string,
  address: Record<string, unknown>
) {
  const customer = await requireCustomer()
  if (method === "create") {
    await database().query(
      "insert into commerce.addresses(id,customer_id,address) values($1,$2,$3)",
      [randomUUID(), customer.id, address]
    )
  } else if (method === "update") {
    await database().query(
      "update commerce.addresses set address=address || $3::jsonb where id=$1 and customer_id=$2",
      [id, customer.id, address]
    )
  } else {
    await database().query(
      "delete from commerce.addresses where id=$1 and customer_id=$2",
      [id, customer.id]
    )
  }
  return customerView()
}
