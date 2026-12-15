import {
  formatSpecification,
  legacySpecifications,
  ProductSpecifications,
} from "@lib/util/product-specifications"
import { HttpTypes } from "@medusajs/types"

type ProductTabsProps = {
  product: HttpTypes.StoreProduct
  specifications?: ProductSpecifications
  classificationLabel?: string
}

const getProductDetails = (product: HttpTypes.StoreProduct) => {
  const { length, width, height } = product
  const dimensions =
    length != null && width != null && height != null
      ? `${length}L × ${width}W × ${height}H`
      : undefined

  return [
    { label: "Material", value: product.material?.trim() },
    {
      label: "Country of origin",
      value: product.origin_country?.toUpperCase(),
    },
    { label: "Product type", value: product.type?.value },
    {
      label: "Weight",
      value: product.weight == null ? undefined : `${product.weight} g`,
    },
    { label: "Dimensions", value: dimensions },
    {
      label: "Variants",
      value: product.variants?.length
        ? String(product.variants.length)
        : undefined,
    },
    {
      label: "Primary variant SKU",
      value: product.variants?.find((variant) => variant.sku)?.sku,
    },
  ].flatMap(({ label, value }) => (value ? [{ label, value }] : []))
}

const shippingHighlights = [
  {
    title: "US delivery",
    body: "Check shipping prices at checkout. Contact us before ordering if you need a specific delivery date.",
  },
  {
    title: "Returns and exchanges",
    body: "Check eligibility for your part with Stalux before you order or ship an item back.",
  },
  {
    title: "Engineering Support",
    body: "Application engineers are available for sizing, commissioning, and integration guidance.",
  },
]

const ProductTabs = ({
  product,
  specifications,
  classificationLabel,
}: ProductTabsProps) => {
  type Row = { label: string; value: string | string[] }
  const sections: { label: string; rows: Row[] }[] =
    specifications?.sections.map(({ label, fields }, index) => ({
      label,
      rows: [
        ...(index === 0 && classificationLabel
          ? [
              {
                label: "Product category / subcategory",
                value: classificationLabel,
              },
            ]
          : []),
        ...fields.flatMap(({ label, value, unit }) =>
          value === undefined
            ? []
            : [
                {
                  label,
                  value: Array.isArray(value)
                    ? value.map((item) => formatSpecification(item, unit))
                    : formatSpecification(value, unit),
                },
              ]
        ),
      ],
    })) ?? []
  const details = [
    ...getProductDetails(product),
    ...legacySpecifications(product.metadata, specifications),
  ]
  if (!sections.length || details.length)
    sections.push({ label: "Product details", rows: details })
  return (
    <div className="space-y-6">
      <section
        aria-labelledby="product-specifications-heading"
        className="min-w-0 rounded-2xl bg-[#1a1c1e] p-6 text-white small:p-8"
      >
        <h2
          id="product-specifications-heading"
          className="text-xl font-black uppercase tracking-tight"
        >
          Specifications
        </h2>

        <div className="mt-5 space-y-6">
          {sections.map(({ label, rows }, index) => (
            <section
              key={`${label}-${index}`}
              aria-labelledby={`specification-section-${index}`}
            >
              <h3
                id={`specification-section-${index}`}
                className="mb-3 [overflow-wrap:anywhere] text-base font-bold"
              >
                {label}
              </h3>
              {rows.length ? (
                <dl className="grid grid-cols-1 gap-3 small:grid-cols-2">
                  {rows.map(({ label, value }, row) => (
                    <div
                      key={`${label}-${row}`}
                      className="min-w-0 bg-white/10 p-4 [overflow-wrap:anywhere]"
                    >
                      <dt className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/70">
                        {label}
                      </dt>
                      <dd className="whitespace-pre-wrap text-sm font-semibold">
                        {Array.isArray(value) ? (
                          <ul className="list-inside list-disc">
                            {value.map((item, index) => (
                              <li key={`${item}-${index}`}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          value
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="bg-white/10 p-4 text-sm text-white/70">
                  Specification information unavailable.
                </p>
              )}
            </section>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 small:grid-cols-3">
        {shippingHighlights.map((highlight) => (
          <article
            key={highlight.title}
            className="rounded-xl border border-[#e3bebd]/30 bg-white p-5"
          >
            <h4 className="text-[11px] font-black uppercase tracking-[0.22em] text-[#1a1c1e]">
              {highlight.title}
            </h4>
            <p className="mt-3 text-sm leading-relaxed text-[#5b4040]">
              {highlight.body}
            </p>
          </article>
        ))}
      </section>
    </div>
  )
}

export default ProductTabs
