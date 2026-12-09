import { useStaluxCommerce } from "@lib/commerce/mode"
import { Metadata } from "next"
import { notFound } from "next/navigation"

import { getCategoryByHandle, getCatalogCategories } from "@lib/data/categories"
import { listRegions } from "@lib/data/regions"
import { CatalogSearchParams } from "@lib/util/catalog-filters"
import { StoreRegion } from "@medusajs/types"
import StoreTemplate from "@modules/store/templates"

type Props = {
  params: Promise<{ category: string[]; countryCode: string }>
  searchParams: Promise<CatalogSearchParams>
}

// These pages render live supplier availability and the visitor’s cart.
export const dynamic = "force-dynamic"

export async function generateStaticParams() {
  if (useStaluxCommerce) return []
  const product_categories = await getCatalogCategories()

  if (!product_categories) {
    return []
  }

  const countryCodes = await listRegions().then((regions: StoreRegion[]) =>
    regions?.map((r) => r.countries?.map((c) => c.iso_2)).flat()
  )

  const categoryHandles = product_categories.map(
    (category: any) => category.handle
  )

  const staticParams = countryCodes
    ?.map((countryCode: string | undefined) =>
      categoryHandles.map((handle: any) => ({
        countryCode,
        category: [handle],
      }))
    )
    .flat()

  return staticParams
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params
  const category = await getCategoryByHandle(params.category.join("/"))
  if (!category) notFound()

  return {
    title: `${category.name} | Stalux Automation`,
    description: category.description || `Browse ${category.name} products.`,
    alternates: {
      canonical: `/${params.countryCode}/categories/${category.handle}`,
    },
  }
}

export default async function CategoryPage(props: Props) {
  const searchParams = await props.searchParams
  const params = await props.params
  const productCategory = await getCategoryByHandle(params.category.join("/"))

  if (!productCategory) {
    notFound()
  }

  return (
    <StoreTemplate
      category={productCategory}
      searchParams={searchParams}
      countryCode={params.countryCode}
    />
  )
}
