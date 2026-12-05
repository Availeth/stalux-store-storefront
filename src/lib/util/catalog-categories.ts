export type CatalogCategory = {
  id: string
  name: string
  handle: string
  parent_category_id?: string | null
}

export function getCategoryPath<T extends CatalogCategory>(
  categories: T[],
  id?: string
) {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const path: T[] = []
  const seen = new Set<string>()
  let category = id ? byId.get(id) : undefined

  while (category && !seen.has(category.id)) {
    path.unshift(category)
    seen.add(category.id)
    category = byId.get(category.parent_category_id ?? "")
  }
  return path
}

export function getCategoryTree<T extends CatalogCategory>(categories: T[]) {
  const ids = new Set(categories.map(({ id }) => id))
  return categories
    .filter(
      ({ parent_category_id }) =>
        !parent_category_id || !ids.has(parent_category_id)
    )
    .map((category) => ({
      ...category,
      children: categories.filter(
        ({ parent_category_id }) => parent_category_id === category.id
      ),
    }))
}

export function getCategoryIds(categories: CatalogCategory[], rootId: string) {
  const ids = new Set([rootId])
  for (const category of categories) {
    if (
      getCategoryPath(categories, category.id).some(({ id }) => id === rootId)
    ) {
      ids.add(category.id)
    }
  }
  return Array.from(ids)
}

export const categoryHref = ({ handle }: CatalogCategory) =>
  `/categories/${handle}`
