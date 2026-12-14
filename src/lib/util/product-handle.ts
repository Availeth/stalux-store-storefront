export const PRODUCT_HANDLE_MAX_LENGTH = 101

export function productHandleFromTitle(title: string) {
  return (
    title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, PRODUCT_HANDLE_MAX_LENGTH)
      .replace(/-+$/, "") || "product"
  )
}
