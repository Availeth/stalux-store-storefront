import { Suspense } from "react"

import { parseCatalogSearch } from "@lib/util/catalog-filters"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import SkeletonProductGrid from "@modules/skeletons/templates/skeleton-product-grid"
import CatalogSort from "@modules/store/components/catalog-sort"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import PaginatedProducts from "@modules/store/templates/paginated-products"
import { HttpTypes } from "@medusajs/types"

export default function CollectionTemplate({
  sortBy,
  collection,
  page,
  countryCode,
}: {
  sortBy?: SortOptions
  collection: HttpTypes.StoreCollection
  page?: string
  countryCode: string
}) {
  const { page: pageNumber, sortBy: sort } = parseCatalogSearch({
    page,
    sortBy,
  })

  return (
    <section className="bg-[#f7f8fb] py-8">
      <div className="content-container">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b border-[#d9dee6] pb-5">
          <div className="min-w-0">
            <LocalizedClientLink
              href="/store"
              className="mb-3 inline-block text-sm font-medium text-[#1b3f73] underline underline-offset-4 hover:text-[#870f29]"
            >
              All products
            </LocalizedClientLink>
            <h1 className="break-words text-[clamp(2rem,4vw,3.4rem)] font-black uppercase leading-none tracking-[-0.03em] text-[#1a1f28]">
              {collection.title}
            </h1>
          </div>
          <CatalogSort sortBy={sort} />
        </header>
        <Suspense
          key={`${collection.id}:${sort}:${pageNumber}`}
          fallback={<SkeletonProductGrid variant="collection" />}
        >
          <PaginatedProducts
            sortBy={sort}
            page={pageNumber}
            collectionId={collection.id}
            countryCode={countryCode}
            view="catalog"
          />
        </Suspense>
      </div>
    </section>
  )
}
