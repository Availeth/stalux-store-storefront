import { useStaluxCommerce } from "@lib/commerce/mode"
import { getCatalogCategories } from "@lib/data/categories"
import { getCategoryPath } from "@lib/util/catalog-categories"
import { readProductSpecifications } from "@lib/util/product-specifications"
import { Metadata } from "next"
import { notFound } from "next/navigation"
import { listProducts } from "@lib/data/products"
import { getRegion, listRegions } from "@lib/data/regions"
import ProductTemplate from "@modules/products/templates"
import { cache } from "react"

type Props = {
  params: Promise<{ countryCode: string; handle: string }>
}

// These pages render live supplier availability and the visitor’s cart.
export const dynamic = "force-dynamic"

export async function generateStaticParams() {
  if (useStaluxCommerce) return []
  try {
    const countryCodes = await listRegions().then((regions) =>
      regions?.map((r) => r.countries?.map((c) => c.iso_2)).flat()
    )

    if (!countryCodes) {
      return []
    }

    const promises = countryCodes.map(async (country) => {
      const { response } = await listProducts({
        countryCode: country,
        queryParams: { limit: 100, fields: "handle" },
      })

      return {
        country,
        products: response.products,
      }
    })

    const countryProducts = await Promise.all(promises)

    return countryProducts
      .flatMap((countryData) =>
        countryData.products.map((product) => ({
          countryCode: countryData.country,
          handle: product.handle,
        }))
      )
      .filter((param) => param.handle)
  } catch (error) {
    console.error(
      `Failed to generate static paths for product pages: ${
        error instanceof Error ? error.message : "Unknown error"
      }.`
    )
    return []
  }
}

// Metadata and the page share one product lookup during a server render.
const getProduct = cache(async (countryCode: string, handle: string) => {
  return listProducts({
    countryCode,
    queryParams: { handle },
  }).then(({ response }) => response.products[0])
})

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params
  const { handle } = params
  const region = await getRegion(params.countryCode)

  if (!region) {
    notFound()
  }

  const product = await getProduct(params.countryCode, handle)

  if (!product) {
    notFound()
  }

  return {
    title: `${product.title} | Stalux`,
    description: `${product.title}`,
    openGraph: {
      title: `${product.title} | Stalux`,
      description: `${product.title}`,
      images: product.thumbnail ? [product.thumbnail] : [],
    },
  }
}

export default async function ProductPage(props: Props) {
  const params = await props.params
  const [region, pricedProduct] = await Promise.all([
    getRegion(params.countryCode),
    getProduct(params.countryCode, params.handle),
  ])

  if (!region) {
    notFound()
  }

  if (!pricedProduct) {
    notFound()
  }

  const specifications = readProductSpecifications(pricedProduct.metadata)
  const classification = specifications?.classification
  const categories = classification
    ? await getCatalogCategories().catch(() => [])
    : []
  const categoryPath = getCategoryPath(
    categories,
    classification?.subcategoryId
  )
  if (!categoryPath.length)
    categoryPath.push(...getCategoryPath(categories, classification?.mainId))

  return (
    <ProductTemplate
      product={pricedProduct}
      specifications={specifications}
      categoryPath={categoryPath}
      region={region}
      countryCode={params.countryCode}
      images={pricedProduct.images ?? []}
    />
  )
}
