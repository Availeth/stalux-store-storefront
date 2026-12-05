import { sdk } from "@lib/config"
import { getCategoryPath } from "@lib/util/catalog-categories"
import { HttpTypes } from "@medusajs/types"
import { cache } from "react"
import { getCacheOptions } from "./cookies"

export const listCategories = async (query?: Record<string, any>) => {
  const next = {
    ...(await getCacheOptions("categories")),
    revalidate: 60,
  }
  const limit = query?.limit || 100

  return sdk.client
    .fetch<HttpTypes.StoreProductCategoryListResponse>(
      "/store/product-categories",
      {
        query: {
          fields: "id,name,handle,description,rank,parent_category_id",
          limit,
          ...query,
        },
        next,
        cache: "force-cache",
      }
    )
    .then(({ product_categories }) => product_categories)
}

export const getCatalogCategories = cache(async () => {
  const categories: HttpTypes.StoreProductCategory[] = []
  const limit = 100
  for (let offset = 0; ; offset += limit) {
    const batch = await listCategories({ limit, offset })
    categories.push(...batch)
    if (batch.length < limit) return categories
  }
})

export const getCategoryByHandle = cache(async (handle: string) => {
  const categories = await getCatalogCategories()
  // Existing flat category links remain canonical. Accept the hierarchy as an alias.
  const category = categories.find((item) => item.handle === handle)
  if (category) return category

  const trail = handle.split("/")
  const leaf = categories.find((item) => item.handle === trail.at(-1))
  if (
    leaf &&
    getCategoryPath(categories, leaf.id)
      .map((item) => item.handle)
      .join("/") === handle
  ) {
    return leaf
  }
})
