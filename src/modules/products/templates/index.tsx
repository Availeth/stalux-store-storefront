import React, { Suspense } from "react"
import { getCartQuantities } from "@lib/data/cart-quantities"

import ImageGallery from "@modules/products/components/image-gallery"
import ProductActions from "@modules/products/components/product-actions"
import ProductOnboardingCta from "@modules/products/components/product-onboarding-cta"
import ProductTabs from "@modules/products/components/product-tabs"
import RelatedProducts from "@modules/products/components/related-products"
import ProductInfo from "@modules/products/templates/product-info"
import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { CatalogCategory, categoryHref } from "@lib/util/catalog-categories"
import { ProductSpecifications } from "@lib/util/product-specifications"
import { notFound } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

type ProductTemplateProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  countryCode: string
  images: HttpTypes.StoreProductImage[]
  categoryPath: CatalogCategory[]
  specifications?: ProductSpecifications
}

const ProductTemplate: React.FC<ProductTemplateProps> = async ({
  product,
  region,
  countryCode,
  images,
  categoryPath,
  specifications,
}) => {
  if (!product || !product.id) {
    return notFound()
  }

  return (
    <div className="bg-[#f9f9fc] pb-20">
      <div
        className="content-container py-8 small:py-12"
        data-testid="product-container"
      >
        <nav
          aria-label="Breadcrumb"
          className="mb-8 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold uppercase tracking-[0.24em] text-[#5b4040]"
        >
          <LocalizedClientLink
            href="/store"
            className="transition-colors hover:text-[#9e0027]"
          >
            Products
          </LocalizedClientLink>
          <span>/</span>
          {categoryPath.length ? (
            categoryPath.map((category) => (
              <React.Fragment key={category.id}>
                <LocalizedClientLink
                  href={categoryHref(category)}
                  className="transition-colors hover:text-[#9e0027]"
                >
                  {category.name}
                </LocalizedClientLink>
                <span aria-hidden="true">/</span>
              </React.Fragment>
            ))
          ) : product.collection?.handle ? (
            <LocalizedClientLink
              href={`/collections/${product.collection.handle}`}
              className="transition-colors hover:text-[#9e0027]"
            >
              {product.collection.title}
            </LocalizedClientLink>
          ) : (
            <span>Catalog</span>
          )}
          {!categoryPath.length && <span aria-hidden="true">/</span>}
          <span aria-current="page" className="text-[#9e0027]">
            {product.title}
          </span>
        </nav>

        <section className="grid grid-cols-1 gap-8 small:grid-cols-12 small:gap-12">
          <div className="small:col-span-7">
            <ImageGallery
              images={images}
              variants={product.variants?.map(({ id, images }) => ({
                id,
                images,
                categoryPath,
                specifications,
              }))}
              productTitle={product.title}
            />
          </div>

          <div className="small:col-span-5">
            <div className="flex flex-col gap-8 small:sticky small:top-32">
              <ProductInfo product={product} />
              <ProductActions
                key={product.id}
                product={product}
                region={region}
                cartQuantities={await getCartQuantities()}
              />
              <ProductOnboardingCta />
            </div>
          </div>
        </section>

        <div className="mt-12 small:mt-16">
          <ProductTabs
            product={product}
            specifications={specifications}
            classificationLabel={categoryPath
              .map(({ name }) => name)
              .join(" / ")}
          />
        </div>
      </div>

      <div
        className="content-container mt-16 small:mt-20"
        data-testid="related-products-container"
      >
        <Suspense fallback={<SkeletonRelatedProducts />}>
          <RelatedProducts product={product} countryCode={countryCode} />
        </Suspense>
      </div>
    </div>
  )
}

export default ProductTemplate
