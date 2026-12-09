import Link from "next/link"

import {
  categoryHref,
  type CatalogCategory,
} from "@lib/util/catalog-categories"

const linkClassName =
  "flex min-h-11 items-center rounded-md px-3 py-2 text-sm hover:bg-[#f3f3f6] hover:text-[#9e0027] focus-visible:bg-[#f3f3f6] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#9e0027]"

export default function CategoryLinks({
  categories,
  countryCode,
}: {
  categories: CatalogCategory[]
  countryCode: string
}) {
  const ids = new Set(categories.map(({ id }) => id))
  const childrenByParent = new Map<string | null, CatalogCategory[]>()

  for (const category of categories) {
    const parentId = category.parent_category_id
    const group = parentId && ids.has(parentId) ? parentId : null
    const siblings = childrenByParent.get(group) ?? []
    siblings.push(category)
    childrenByParent.set(group, siblings)
  }

  function renderLinks(parentId: string | null) {
    return childrenByParent.get(parentId)?.map((category) => (
      <li key={category.id}>
        <Link
          href={`/${countryCode}${categoryHref(category)}`}
          prefetch={false}
          className={`${linkClassName} ${
            parentId === null ? "font-semibold" : ""
          }`}
        >
          {category.name}
        </Link>
        {childrenByParent.has(category.id) && (
          <ul className="ml-4 border-l border-[#e8e8ea] pl-1">
            {renderLinks(category.id)}
          </ul>
        )}
      </li>
    ))
  }

  return (
    <ul>
      <li>
        <Link
          href={`/${countryCode}/store`}
          className={`${linkClassName} font-semibold text-[#9e0027]`}
        >
          All products
        </Link>
      </li>
      {renderLinks(null)}
    </ul>
  )
}
