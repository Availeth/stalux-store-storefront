import { Metadata } from "next"

import { CatalogSearchParams } from "@lib/util/catalog-filters"
import StoreTemplate from "@modules/store/templates"

export const metadata: Metadata = {
  title: "Store",
  description: "Explore all of our products.",
}

type Params = {
  searchParams: Promise<CatalogSearchParams>
  params: Promise<{
    countryCode: string
  }>
}

export default async function StorePage(props: Params) {
  const params = await props.params
  const searchParams = await props.searchParams
  return (
    <StoreTemplate
      countryCode={params.countryCode}
      searchParams={searchParams}
    />
  )
}
