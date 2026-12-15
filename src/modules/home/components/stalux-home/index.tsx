import { type CatalogCategory } from "@lib/util/catalog-categories"
import { getProductPrice } from "@lib/util/get-product-price"
import { ShoppingCart } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import Link from "next/link"

import CategoryLinks from "./category-links"
import CategoryPanel from "./category-panel"

type StaluxHomeProps = {
  countryCode: string
  featuredProducts: HttpTypes.StoreProduct[]
  categories: CatalogCategory[]
}

const withCountryCode = (countryCode: string, path: string) =>
  `/${countryCode}${path}`

const getInventoryStatus = (
  product: HttpTypes.StoreProduct
): "In Stock" | "Low Stock" | "Out of Stock" | null => {
  const variants = product.variants || []
  const inventories = variants
    .map((variant) =>
      typeof variant?.inventory_quantity === "number"
        ? variant.inventory_quantity
        : null
    )
    .filter((quantity): quantity is number => quantity !== null)

  if (!inventories.length) {
    return null
  }

  const totalInventory = inventories.reduce((sum, value) => sum + value, 0)

  if (totalInventory <= 0) {
    return "Out of Stock"
  }

  if (totalInventory <= 5) {
    return "Low Stock"
  }

  return "In Stock"
}

const getProductBadge = (product: HttpTypes.StoreProduct) => {
  const tag = product.tags?.[0]
  const legacyName =
    tag && "name" in tag && typeof tag.name === "string" ? tag.name : undefined
  return tag?.value || legacyName || product.subtitle || "Stalux Component"
}

const getProductSku = (product: HttpTypes.StoreProduct) => {
  const sku = product.variants?.[0]?.sku
  return sku || "N/A"
}

export default function StaluxHome({
  countryCode,
  featuredProducts,
  categories,
}: StaluxHomeProps) {
  return (
    <div className="bg-[#f9f9fc] pb-16 text-[#1a1c1e] md:pb-20">
      <div className="content-container grid gap-y-10 py-8 md:gap-y-16 md:py-12 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-x-8 lg:[&>section]:col-start-2">
        <section className="grid items-center gap-8 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h1 className="text-balance text-[clamp(2.75rem,5.2vw,4.5rem)] font-black leading-[0.95] tracking-tight text-[#1a1c1e]">
              TORQUED TO <span className="text-[#c41e3a]">SPEC.</span>
            </h1>
            <p className="mt-5 max-w-md text-base font-medium leading-relaxed text-[#5b4040]">
              High-performance motion control systems engineered for continuous
              industrial reliability.
            </p>
            <Link
              href={withCountryCode(countryCode, "/store")}
              className="mt-7 inline-flex min-h-11 items-center gap-3 rounded-md bg-[#c41e3a] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#9e0027] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#9e0027]"
            >
              Shop products <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#e8e8ea]">
            <img
              src="https://lh3.googleusercontent.com/aida-public/AB6AXuCJlzCaSaYHsKZzgoneXYAJykk0pGT-NIR8i7oFTn35j3o_FJU6L3UwOV-WeQyciSQ-UoiEoiG1xUFiW9ifWmniNMHaPgLDpz58xCM5EhzWQ_rfHJFB89MdR0GIB7_F22LeKVdJRvkOLZLwNeg9orAFWnAT_oXLuGDe2q6XcAQ3wowInxhZPUgGaj-9dXl31E-BfKe1I8p7AFPaneRB5noiiiLi60K0TXjntboErqjbb626pxFWfVkeZmrOwaN3Ednao9Lpi1bPWGp_"
              alt="Automated assembly line in a precision industrial facility"
              className="h-full w-full object-cover"
              fetchPriority="high"
            />
          </div>
        </section>

        <CategoryPanel>
          <CategoryLinks categories={categories} countryCode={countryCode} />
        </CategoryPanel>

        <section id="featured-products" className="scroll-mt-52">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
            <h2 className="text-2xl font-black uppercase tracking-tight text-[#1a1c1e] md:text-3xl">
              Featured Components
            </h2>
            <Link
              href={withCountryCode(countryCode, "/store")}
              className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#9e0027] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9e0027]"
            >
              View all products <span aria-hidden="true">→</span>
            </Link>
          </div>

          {featuredProducts.length > 0 ? (
            <div className="grid gap-[1px] overflow-hidden rounded-xl bg-[#e3bebd]/30 sm:grid-cols-2 xl:grid-cols-4">
              {featuredProducts.map((product) => {
                const image = product.thumbnail || product.images?.[0]?.url
                const productStatus = getInventoryStatus(product)
                const price = getProductPrice({ product }).cheapestPrice
                const stockStyles =
                  productStatus === "Low Stock"
                    ? "bg-[#ffdad6] text-[#93000a]"
                    : productStatus === "Out of Stock"
                    ? "bg-[#1a1c1e] text-white"
                    : "bg-[#e8e8ea] text-[#1a1c1e]"
                const productHref = product.handle
                  ? withCountryCode(countryCode, `/products/${product.handle}`)
                  : withCountryCode(countryCode, "/store")

                return (
                  <Link
                    href={productHref}
                    prefetch={true}
                    aria-label={`Shop ${product.title}`}
                    key={product.id}
                    className="flex h-full flex-col bg-white p-6 hover:bg-[#faf8f9] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#9e0027]"
                  >
                    <div className="relative mb-6 aspect-square">
                      {image ? (
                        <img
                          src={image}
                          alt={product.title}
                          className="h-full w-full object-contain mix-blend-multiply"
                        />
                      ) : (
                        <div className="h-full w-full rounded-lg bg-[#f3f3f6]" />
                      )}
                      {productStatus && (
                        <span
                          className={`absolute right-0 top-0 px-2 py-1 text-[9px] font-black uppercase tracking-wider ${stockStyles}`}
                        >
                          {productStatus}
                        </span>
                      )}
                    </div>

                    <div className="flex grow flex-col">
                      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#5b4040]">
                        {getProductBadge(product)}
                      </p>
                      <h3 className="mt-2 text-lg font-black uppercase tracking-tight text-[#1a1c1e]">
                        {product.title}
                      </h3>

                      <div className="mt-5 grid grid-cols-2 gap-4 border-y border-[#e3bebd]/20 py-4">
                        <div>
                          <span className="block text-[9px] uppercase tracking-tight text-[#5b4040]">
                            Variants
                          </span>
                          <span className="text-xs font-bold uppercase">
                            {product.variants?.length || 0}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9px] uppercase tracking-tight text-[#5b4040]">
                            SKU
                          </span>
                          <span className="text-xs font-bold uppercase">
                            {getProductSku(product)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-6 flex items-end justify-between">
                        <div>
                          <span className="block text-[10px] uppercase tracking-[0.2em] text-[#5b4040]">
                            Unit Price
                          </span>
                          <span className="text-2xl font-black tracking-tight text-[#1a1c1e]">
                            {price?.calculated_price || "Contact Sales"}
                          </span>
                        </div>
                        <span
                          aria-hidden="true"
                          className="inline-flex h-11 w-11 items-center justify-center bg-[#1a1c1e] text-white transition hover:bg-[#c41e3a]"
                        >
                          <ShoppingCart className="h-5 w-5" />
                        </span>
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-white p-8">
              <p className="text-sm font-medium text-[#5b4040]">
                Looking for a specific part?{" "}
                <Link
                  href={withCountryCode(countryCode, "/contact?topic=quote")}
                  className="font-semibold underline"
                >
                  Request pricing and availability
                </Link>
                .
              </p>
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[#f3f3f6] p-6 md:p-10">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-5">
            <div>
              <h2 className="text-3xl font-black uppercase tracking-tight text-[#1a1c1e] md:text-4xl">
                Core Infrastructure
              </h2>
              <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-[#5b4040]">
                Specialized Automation Modules
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <article className="group relative overflow-hidden rounded-xl bg-white p-8 transition hover:bg-[#e8e8ea] md:col-span-2 xl:row-span-2">
              <div className="relative z-10 flex h-full flex-col justify-between">
                <div>
                  <h3 className="text-4xl font-black uppercase leading-none tracking-tight text-[#1a1c1e] md:text-5xl">
                    AC <br />
                    Drives
                  </h3>
                  <p className="mt-4 max-w-xs text-sm text-[#5b4040]">
                    Versatile frequency inverters for standard applications and
                    complex process control.
                  </p>
                </div>
                <div className="mt-8 flex flex-wrap gap-2">
                  <span className="bg-[#e8e8ea] px-2 py-1 text-[10px] font-bold uppercase tracking-tight">
                    0.75kW - 630kW
                  </span>
                  <span className="bg-[#e8e8ea] px-2 py-1 text-[10px] font-bold uppercase tracking-tight">
                    EtherNet/IP
                  </span>
                  <span className="bg-[#e8e8ea] px-2 py-1 text-[10px] font-bold uppercase tracking-tight">
                    IP66 Options
                  </span>
                </div>
                <Link
                  href={withCountryCode(countryCode, "/store")}
                  className="mt-6 inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.2em] text-[#c41e3a] transition group-hover:gap-3"
                >
                  View Series <span aria-hidden>→</span>
                </Link>
              </div>
              <span className="pointer-events-none absolute -bottom-12 -right-8 text-[9rem] font-black text-[#e8e8ea] transition group-hover:text-[#c41e3a]/15">
                AC
              </span>
            </article>

            <article className="rounded-xl bg-white p-8 transition hover:bg-[#e8e8ea]">
              <h4 className="text-2xl font-black uppercase tracking-tight text-[#1a1c1e]">
                Servo Drives
              </h4>
              <p className="mt-3 text-sm text-[#5b4040]">
                High-dynamic response for precision positioning.
              </p>
              <Link
                href={withCountryCode(countryCode, "/store")}
                className="mt-7 inline-flex text-[10px] font-black uppercase tracking-[0.2em] text-[#1a1c1e] transition hover:text-[#c41e3a]"
              >
                Browse Range
              </Link>
            </article>

            <article className="rounded-xl bg-white p-8 transition hover:bg-[#e8e8ea]">
              <h4 className="text-2xl font-black uppercase tracking-tight text-[#1a1c1e]">
                Motion Control
              </h4>
              <p className="mt-3 text-sm text-[#5b4040]">
                Multi-axis synchronization for advanced robotics.
              </p>
              <Link
                href={withCountryCode(countryCode, "/store")}
                className="mt-7 inline-flex text-[10px] font-black uppercase tracking-[0.2em] text-[#1a1c1e] transition hover:text-[#c41e3a]"
              >
                Browse Range
              </Link>
            </article>

            <article className="rounded-xl bg-[#1a1c1e] p-8 text-white md:col-span-2">
              <h4 className="text-3xl font-black uppercase tracking-tight">
                Soft Starters
              </h4>
              <p className="mt-3 max-w-md text-sm text-[#f0f0f3]">
                Reduced mechanical stress and electrical surges during motor
                startup.
              </p>
              <Link
                href={withCountryCode(countryCode, "/store")}
                className="mt-8 inline-flex rounded-md bg-[#c41e3a] px-6 py-3 text-xs font-black uppercase tracking-[0.2em] text-white transition hover:bg-[#9e0027]"
              >
                Shop Specials
              </Link>
            </article>
          </div>
        </section>

        <section className="relative overflow-hidden rounded-2xl bg-[#c41e3a] p-8 text-white md:p-12">
          <div className="relative z-10 grid gap-10 lg:grid-cols-2">
            <div>
              <h2 className="text-4xl font-black uppercase leading-[0.95] tracking-tight md:text-5xl">
                Custom System <br />
                Integration?
              </h2>
              <p className="mt-6 max-w-xl text-base text-[#ffdada]">
                Our engineering team provides full documentation and CAD files
                for seamless deployment into existing infrastructure.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href={withCountryCode(countryCode, "/contact?topic=quote")}
                  className="inline-flex rounded-md bg-white px-6 py-3 text-xs font-black uppercase tracking-[0.2em] text-[#c41e3a] transition hover:bg-[#f3f3f6]"
                >
                  Request Quote
                </Link>
                <Link
                  href={withCountryCode(
                    countryCode,
                    "/contact?topic=technical"
                  )}
                  className="inline-flex rounded-md border border-white/30 px-6 py-3 text-xs font-black uppercase tracking-[0.2em] text-white transition hover:bg-white/10"
                >
                  Technical Support
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <article className="rounded-md border border-white/10 bg-white/5 p-6 backdrop-blur-md">
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-white">
                  Technical Docs
                </h3>
                <p className="mt-3 text-[11px] uppercase leading-relaxed tracking-tight text-[#ffdada]">
                  Full schematic libraries available for V-Series and S-Series
                  units.
                </p>
              </article>
              <article className="rounded-md border border-white/10 bg-white/5 p-6 backdrop-blur-md">
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-white">
                  3D CAD Files
                </h3>
                <p className="mt-3 text-[11px] uppercase leading-relaxed tracking-tight text-[#ffdada]">
                  Downloadable STEP and SolidWorks models for rapid prototyping.
                </p>
              </article>
            </div>
          </div>

          <span className="pointer-events-none absolute -right-10 -top-20 text-[14rem] font-black text-[#920023]/20 md:text-[20rem]">
            STALUX
          </span>
        </section>
      </div>
    </div>
  )
}
