"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { startTransition, useId, useOptimistic, useState } from "react"

import { CatalogCategory, categoryHref } from "@lib/util/catalog-categories"
import {
  engineeringFilters,
  parseCatalogSearch,
} from "@lib/util/catalog-filters"
import { catalogHref } from "@lib/util/catalog-query"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

type CategoryOption = CatalogCategory & { children: CatalogCategory[] }

export default function CatalogSidebar({
  categories,
  activeCategory,
  categoryPage,
}: {
  categories: CategoryOption[]
  activeCategory?: string
  categoryPage: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [filterQuery, setFilterQuery] = useOptimistic(searchParams.toString())
  const { filters } = parseCatalogSearch(new URLSearchParams(filterQuery))
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const filterCount = [
    !categoryPage && filters.category,
    filters.voltage,
    filters.ip,
    filters.inStock,
  ].filter(Boolean).length

  const applyFilters = (params: URLSearchParams) => {
    params.delete("page")
    startTransition(() => {
      setFilterQuery(params.toString())
      router.push(catalogHref(pathname, params), { scroll: false })
    })
  }

  const updateFilter = (key: string, value?: string) => {
    const params = new URLSearchParams(filterQuery)
    if (value) params.set(key, value)
    else params.delete(key)
    applyFilters(params)
  }

  const clearFilters = () => {
    const params = new URLSearchParams(filterQuery)
    for (const key of ["category", "voltage", "ip", "in_stock"])
      params.delete(key)
    applyFilters(params)
  }

  const categoryLink = (category?: CatalogCategory) => {
    const params = new URLSearchParams(filterQuery)
    params.delete("page")
    params.delete("category")
    if (category && !categoryPage) params.set("category", category.handle)
    return catalogHref(
      category && categoryPage ? categoryHref(category) : "/store",
      params
    )
  }

  const categoryClass = (active: boolean) =>
    [
      "flex min-h-11 w-full items-center justify-between px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.16em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a51634]",
      active
        ? "bg-[#f7e8ec] text-[#a51634]"
        : "text-[#4f5e74] hover:bg-[#f4f6fa]",
    ].join(" ")

  return (
    <aside
      aria-label="Catalog filters"
      className="h-fit border border-[#dbe0e8] bg-white small:sticky small:top-[13rem] small:col-start-1 small:row-span-2 small:row-start-1 small:max-h-[calc(100dvh-13rem)] small:overflow-y-auto"
      data-testid="catalog-sidebar"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((open) => !open)}
        className="flex min-h-11 w-full items-center justify-between px-4 py-2 text-left text-sm font-semibold text-[#1b3f73] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1b3f73] small:hidden"
      >
        Filters{filterCount > 0 && ` (${filterCount})`}
        <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      <div
        id={panelId}
        className={`${expanded ? "block" : "hidden"} p-5 small:block`}
      >
        <div className="flex flex-col items-start gap-3">
          <div>
            <h2 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#6f7f95]">
              Product Categories
            </h2>
          </div>
          {filterCount > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="shrink-0 text-xs font-semibold text-[#a51634] underline underline-offset-4 hover:text-[#870f29]"
            >
              Clear filters
            </button>
          )}
        </div>

        <ul className="mt-6 space-y-2" aria-label="Product categories">
          <li>
            <LocalizedClientLink
              href={categoryLink()}
              aria-current={!activeCategory ? "page" : undefined}
              className={categoryClass(!activeCategory)}
            >
              All products
            </LocalizedClientLink>
          </li>
          {categories.map((category) => (
            <li key={category.id}>
              {category.children.length ? (
                <details
                  open={
                    category.handle === activeCategory ||
                    category.children.some(
                      ({ handle }) => handle === activeCategory
                    ) ||
                    undefined
                  }
                >
                  <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-[#4f5e74] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a51634]">
                    {category.name}
                  </summary>
                  <ul className="ml-3 border-l border-[#dbe0e8]">
                    {[category, ...category.children].map((child) => (
                      <li key={child.id}>
                        <LocalizedClientLink
                          href={categoryLink(child)}
                          aria-current={
                            activeCategory === child.handle ? "page" : undefined
                          }
                          className={categoryClass(
                            activeCategory === child.handle
                          )}
                        >
                          {child.id === category.id
                            ? `All ${category.name}`
                            : child.name}
                        </LocalizedClientLink>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <LocalizedClientLink
                  href={categoryLink(category)}
                  aria-current={
                    activeCategory === category.handle ? "page" : undefined
                  }
                  className={categoryClass(activeCategory === category.handle)}
                >
                  {category.name}
                </LocalizedClientLink>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-8 border-t border-[#e1e5ec] pt-6">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#8a97a9]">
            Voltage &amp; IP rating
          </h3>
          <ul
            className="mt-4 flex flex-wrap gap-2"
            aria-label="Engineering specifications"
          >
            {engineeringFilters.map((filter) => {
              const active = filters[filter.key] === filter.value
              return (
                <li key={filter.value}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      updateFilter(
                        filter.key,
                        active ? undefined : filter.value
                      )
                    }
                    className={`min-h-9 border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a51634] ${
                      active
                        ? "border-[#a51634] bg-[#f7e8ec] text-[#a51634]"
                        : "border-transparent bg-[#eef2f7] text-[#5f6f86] hover:border-[#bdc9da]"
                    }`}
                  >
                    {filter.label}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="mt-8 border-t border-[#e1e5ec] pt-6">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#8a97a9]">
            Availability
          </h3>
          <label className="mt-4 flex cursor-pointer items-center gap-3 text-xs font-medium text-[#5f6f86]">
            <input
              type="checkbox"
              checked={Boolean(filters.inStock)}
              onChange={(event) =>
                updateFilter(
                  "in_stock",
                  event.target.checked ? "true" : undefined
                )
              }
              className="h-4 w-4 rounded border-[#bdc9da] text-[#a51634] focus:ring-[#a51634]"
            />
            In stock only
          </label>
        </div>
      </div>
    </aside>
  )
}
