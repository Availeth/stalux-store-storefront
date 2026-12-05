export const catalogRefinementKeys = [
  "category",
  "voltage",
  "ip",
  "in_stock",
  "sortBy",
] as const

export function catalogHref(path: string, params: URLSearchParams) {
  const query = params.toString()
  return query ? `${path}?${query}` : path
}
