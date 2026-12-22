import { HttpTypes } from "@medusajs/types"

import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getCartQuantities } from "@lib/data/cart-quantities"
import { purchaseQuantities } from "@lib/util/cart-quantity"
import { getProductPrice } from "@lib/util/get-product-price"
import { isProductInStock } from "@lib/util/catalog-filters"

import {
  getSpecificationSummary,
  legacySpecifications,
  readProductSpecifications,
} from "@lib/util/product-specifications"
import CollectionCartButton from "./collection-cart-button"
import ProductImage from "./product-image"

const getSpecificationLines = (product: HttpTypes.StoreProduct) => {
  const snapshot = readProductSpecifications(product.metadata)
  const summary = getSpecificationSummary(snapshot)
  if (summary.length) return summary

  const specs = legacySpecifications(product.metadata, snapshot)
    .slice(0, 2)
    .map(({ label, value }) => `${label}: ${value}`)

  if (specs.length < 2) {
    const variantTitle = product.variants?.[0]?.title

    if (
      variantTitle &&
      variantTitle !== product.title &&
      variantTitle.toLowerCase() !== "default variant"
    ) {
      specs.push(variantTitle)
    }
  }

  if (specs.length < 2) {
    const sku = product.variants?.[0]?.sku

    if (sku) {
      specs.push(`SKU: ${sku}`)
    }
  }

  if (specs.length < 2 && (product.variants?.length ?? 0) > 1) {
    specs.push(`Variants: ${product.variants?.length}`)
  }

  if (specs.length < 2) {
    specs.push("Industrial-grade component")
  }

  return specs.slice(0, 2)
}

const getInventoryState = (product: HttpTypes.StoreProduct) => {
  if (isProductInStock(product)) {
    return {
      label: "In Stock",
      className: "bg-[#e8f6ec] text-[#17763d]",
    }
  }

  return {
    label: "Out of Stock",
    className: "bg-[#fff1dc] text-[#9a5d00]",
  }
}

const getSeriesLabel = (product: HttpTypes.StoreProduct) => {
  const tagLabel = (product.tags?.[0] as { value?: string } | undefined)?.value

  if (tagLabel) {
    return tagLabel
  }

  const handlePrefix = product.handle?.split("-")?.[0]

  if (handlePrefix) {
    return `${handlePrefix.toUpperCase()} Series`
  }

  return "Catalog Item"
}

const cardActionClass =
  "inline-flex min-h-9 items-center justify-center whitespace-nowrap bg-[#a51634] px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white transition-colors hover:bg-[#870f29] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1b3f73]"

export default async function CatalogProductCard({
  product,
  collectionCountryCode,
}: {
  product: HttpTypes.StoreProduct
  collectionCountryCode?: string
}) {
  const { cheapestPrice } = getProductPrice({ product })
  const specificationLines = collectionCountryCode
    ? []
    : getSpecificationLines(product)
  const inventoryState = getInventoryState(product)
  const seriesLabel = collectionCountryCode ? null : getSeriesLabel(product)
  const imageSources = Array.from(
    new Set(
      [
        product.thumbnail,
        ...(product.images ?? []).map(({ url }) => url),
      ].filter((url): url is string => Boolean(url))
    )
  )

  if (!product.handle) {
    return null
  }

  const productHref = `/products/${product.handle}`
  const variant = product.variants?.[0]
  const hasMultipleVariants = (product.variants?.length ?? 0) > 1
  const cart = collectionCountryCode ? await getCartQuantities() : new Map()
  const { limit, atLimit } = purchaseQuantities(variant, cart)
  const canOrder = variant?.calculated_price && limit > 0

  let action = (
    <span className={`${cardActionClass} group-hover:bg-[#870f29]`}>
      View Product
    </span>
  )

  if (collectionCountryCode && variant && !hasMultipleVariants && !canOrder) {
    const part = String(
      variant.metadata?.manufacturer_part_number || variant.sku || product.title
    )
    action = (
      <LocalizedClientLink
        href={"/contact?topic=quote&part=" + encodeURIComponent(part)}
        className={`${cardActionClass} relative z-20`}
      >
        Request a quote
      </LocalizedClientLink>
    )
  } else if (collectionCountryCode && !hasMultipleVariants && atLimit) {
    action = (
      <LocalizedClientLink
        href="/cart"
        className={`${cardActionClass} relative z-20`}
      >
        View cart
      </LocalizedClientLink>
    )
  } else if (collectionCountryCode) {
    action = hasMultipleVariants ? (
      <LocalizedClientLink
        href={productHref}
        className={`${cardActionClass} relative z-20`}
      >
        Select options
      </LocalizedClientLink>
    ) : (
      <CollectionCartButton
        variantId={canOrder ? variant.id : undefined}
        countryCode={collectionCountryCode}
        productTitle={product.title}
        unavailableLabel={variant ? "Out of stock" : "Unavailable"}
        className={cardActionClass}
      />
    )
  }

  return (
    <article
      className="group relative flex h-full flex-col border border-[#dde3eb] bg-white transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_18px_45px_-28px_rgba(19,35,63,0.45)]"
      data-testid="product-wrapper"
    >
      <div className="relative aspect-square overflow-hidden bg-[#f4f6fa] p-8">
        <ProductImage
          key={JSON.stringify(imageSources)}
          sources={imageSources}
          title={product.title}
        />
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          {seriesLabel && (
            <span className="min-w-0 text-[10px] font-bold uppercase tracking-[0.2em] text-[#9aa7b8] [overflow-wrap:anywhere]">
              {seriesLabel}
            </span>
          )}
          <span
            className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[0.14em] ${inventoryState.className}`}
          >
            {inventoryState.label}
          </span>
        </div>

        <h3 className="mb-3 min-h-10 text-base font-bold uppercase leading-tight tracking-[0.02em] text-[#1a1f28] [overflow-wrap:anywhere]">
          <LocalizedClientLink
            href={productHref}
            className="after:absolute after:inset-0 after:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1b3f73]"
          >
            {product.title}
          </LocalizedClientLink>
        </h3>

        {specificationLines.length > 0 && (
          <div className="mb-5 space-y-1 bg-[#f1f4f8] p-3">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#8a97a9]">
              Specifications
            </p>
            {specificationLines.map((line, index) => (
              <p
                key={`${line}-${index}`}
                className="break-words text-xs font-medium text-[#4c5a71]"
              >
                {line}
              </p>
            ))}
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col">
            {cheapestPrice?.price_type === "sale" && (
              <span className="text-xs text-[#8d98ab] line-through">
                {cheapestPrice.original_price}
              </span>
            )}
            <span className="text-xl font-black tracking-[-0.01em] text-[#1a1f28]">
              {cheapestPrice?.calculated_price || "Price on request"}
            </span>
          </div>
          {action}
        </div>
      </div>
    </article>
  )
}
