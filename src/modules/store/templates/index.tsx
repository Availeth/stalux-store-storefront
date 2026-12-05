import { Suspense } from "react"
import { notFound } from "next/navigation"

import { getCatalogCategories } from "@lib/data/categories"
import {
  categoryHref,
  getCategoryIds,
  getCategoryPath,
  getCategoryTree,
} from "@lib/util/catalog-categories"
import {
  CatalogSearchParams,
  parseCatalogSearch,
} from "@lib/util/catalog-filters"
import { catalogHref } from "@lib/util/catalog-query"
import { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import SkeletonProductGrid from "@modules/skeletons/templates/skeleton-product-grid"
import CatalogSidebar from "@modules/store/components/catalog-sidebar"
import CatalogSort from "@modules/store/components/catalog-sort"

import PaginatedProducts from "./paginated-products"

const StoreTemplate = async ({
  category,
  countryCode,
  searchParams,
}: {
  category?: HttpTypes.StoreProductCategory
  countryCode: string
  searchParams: CatalogSearchParams
}) => {
  const {
    filters: parsedFilters,
    page,
    query,
    sortBy,
  } = parseCatalogSearch(searchParams)
  const filters = category
    ? { ...parsedFilters, category: undefined }
    : parsedFilters
  const categories = await getCatalogCategories()
  const selectedCategory =
    category ?? categories.find(({ handle }) => handle === filters.category)
  if (!selectedCategory && filters.category) notFound()

  const refinements = new URLSearchParams()
  if (filters.category) refinements.set("category", filters.category)
  if (filters.voltage) refinements.set("voltage", filters.voltage)
  if (filters.ip) refinements.set("ip", filters.ip)
  if (filters.inStock) refinements.set("in_stock", "true")
  if (sortBy !== "created_at") refinements.set("sortBy", sortBy)
  const clearSearchHref = catalogHref(
    category ? categoryHref(category) : "/store",
    refinements
  )
  if (query) refinements.set("q", query)

  const parents = category
    ? getCategoryPath(categories, category.id).slice(0, -1)
    : []
  const children = category
    ? categories.filter(
        ({ parent_category_id }) => parent_category_id === category.id
      )
    : []

  return (
    <section
      className="bg-[#f7f8fb] py-8 small:py-10"
      data-testid="category-container"
    >
      <div className="content-container">
        <div className="grid gap-x-8 gap-y-6 small:grid-cols-[18rem_minmax(0,1fr)] small:items-start">
          <div className="min-w-0 small:col-start-2">
            {category && (
              <nav
                aria-label="Breadcrumb"
                className="mb-4 text-sm text-[#5b6474]"
              >
                <ol className="flex flex-wrap items-center gap-2">
                  <li>
                    <LocalizedClientLink
                      href={catalogHref("/store", refinements)}
                      className="underline underline-offset-4 hover:text-[#870f29]"
                    >
                      Industrial Catalog
                    </LocalizedClientLink>
                  </li>
                  {parents.map((parent) => (
                    <li key={parent.id} className="flex items-center gap-2">
                      <span aria-hidden="true">/</span>
                      <LocalizedClientLink
                        href={catalogHref(categoryHref(parent), refinements)}
                        className="underline underline-offset-4 hover:text-[#870f29]"
                      >
                        {parent.name}
                      </LocalizedClientLink>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            <header className="flex flex-col gap-6 border-b border-[#d9dee6] pb-6 medium:flex-row medium:items-end medium:justify-between">
              <div className="min-w-0">
                <h1
                  className="break-words text-[clamp(2rem,4vw,3.4rem)] font-black uppercase leading-none tracking-[-0.03em] text-[#1a1f28]"
                  data-testid={
                    category ? "category-page-title" : "store-page-title"
                  }
                >
                  {category?.name ??
                    (query
                      ? "Search Results"
                      : selectedCategory?.name ?? "Industrial Catalog")}
                </h1>
                {category?.description && (
                  <p className="mt-3 max-w-2xl whitespace-pre-wrap break-words text-sm text-[#5b6474]">
                    {category.description}
                  </p>
                )}
                {query && (
                  <>
                    <p className="mt-3 max-w-2xl break-words text-sm text-[#5b6474]">
                      Showing matches for “{query}”
                      {!category &&
                        selectedCategory &&
                        ` in ${selectedCategory.name}`}
                      .
                    </p>
                    <LocalizedClientLink
                      href={clearSearchHref}
                      className="mt-3 inline-block text-sm font-semibold text-[#a51634] underline underline-offset-4 hover:text-[#870f29]"
                    >
                      Clear search
                    </LocalizedClientLink>
                  </>
                )}
              </div>
              <CatalogSort sortBy={sortBy} />
            </header>
            {children.length > 0 && (
              <nav aria-label="Subcategories" className="mt-6">
                <ul className="flex flex-wrap gap-2">
                  {children.map((child) => (
                    <li key={child.id} className="min-w-0 max-w-full">
                      <LocalizedClientLink
                        href={catalogHref(categoryHref(child), refinements)}
                        className="inline-flex min-h-11 items-center break-words border border-[#dbe0e8] bg-white px-3 py-2 text-sm font-semibold text-[#1b3f73] hover:border-[#1b3f73] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1b3f73]"
                      >
                        {child.name}
                      </LocalizedClientLink>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </div>
          <CatalogSidebar
            categories={getCategoryTree(
              categories.map(({ id, name, handle, parent_category_id }) => ({
                id,
                name,
                handle,
                parent_category_id,
              }))
            )}
            activeCategory={selectedCategory?.handle}
            categoryPage={Boolean(category)}
          />
          <div className="min-w-0 small:col-start-2">
            <Suspense
              key={`${selectedCategory?.id ?? ""}:${refinements}:${page}`}
              fallback={<SkeletonProductGrid />}
            >
              <PaginatedProducts
                sortBy={sortBy}
                page={page}
                countryCode={countryCode}
                view="catalog"
                query={query}
                categoryIds={
                  selectedCategory
                    ? getCategoryIds(categories, selectedCategory.id)
                    : undefined
                }
                filters={filters}
              />
            </Suspense>
          </div>
        </div>
      </div>
    </section>
  )
}

export default StoreTemplate
