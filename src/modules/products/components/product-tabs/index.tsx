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

const stringOrNull = (value: unknown) => {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value)
  }

  return null
}

const extractMetadataValue = (
  metadata: Record<string, unknown>,
  keys: string[]
) => {
  for (const key of keys) {
    const value = stringOrNull(metadata[key])

    if (value) {
      return value
    }
  }

  return null
}

const getFileNameFromUrl = (url: string) => {
  try {
    const pathname = new URL(url).pathname
    const fileName = pathname.split("/").pop()

    return fileName ? decodeURIComponent(fileName) : url
  } catch {
    return url
  }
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

const getDownloads = (product: HttpTypes.StoreProduct) => {
  const metadata = (product.metadata ?? {}) as Record<string, unknown>

  const items = [
    {
      label: "3D Dataset",
      value: extractMetadataValue(metadata, [
        "cad_url",
        "cad_file",
        "step_url",
        "step_file",
      ]),
    },
    {
      label: "Schematics",
      value: extractMetadataValue(metadata, [
        "schematic_url",
        "drawing_url",
        "wiring_url",
      ]),
    },
    {
      label: "User Guide",
      value: extractMetadataValue(metadata, [
        "manual_url",
        "datasheet_url",
        "brochure_url",
      ]),
    },
    {
      label: "Compliance",
      value: extractMetadataValue(metadata, [
        "compliance_url",
        "certificate_url",
      ]),
    },
  ]

  return items.map((item) => {
    const fileName = item.value ? getFileNameFromUrl(item.value) : null

    return {
      ...item,
      fileName,
    }
  })
}

const shippingHighlights = [
  {
    title: "Fast Delivery",
    body: "Dispatch in 2-5 business days for stocked variants across supported regions.",
  },
  {
    title: "Simple Exchanges",
    body: "Need a different variant? We process exchange requests through support with minimal downtime.",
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
  const downloads = getDownloads(product)

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-6 small:grid-cols-12">
        <div className="small:col-span-8 rounded-2xl border border-[#e3bebd]/30 bg-[#f3f3f6] p-6 small:p-8">
          <h2 className="mb-6 border-b border-[#e3bebd]/30 pb-4 text-2xl font-black uppercase tracking-tight text-[#1a1c1e] small:text-3xl">
            Specifications
          </h2>

          <div className="space-y-7">
            {sections.map(({ label, rows }, index) => (
              <section
                key={`${label}-${index}`}
                aria-labelledby={`specification-section-${index}`}
              >
                <h3
                  id={`specification-section-${index}`}
                  className="break-words border-b border-[#e3bebd]/50 pb-2 text-base font-bold text-[#1a1c1e]"
                >
                  {label}
                </h3>
                {rows.length ? (
                  <dl className="divide-y divide-[#e3bebd]/25">
                    {rows.map(({ label, value }, row) => (
                      <div
                        key={`${label}-${row}`}
                        className="grid min-w-0 grid-cols-1 gap-1 py-2.5 xsmall:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xsmall:gap-4"
                      >
                        <dt className="min-w-0 [overflow-wrap:anywhere] text-xs font-semibold text-[#5b4040]">
                          {label}
                        </dt>
                        <dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm text-[#1a1c1e]">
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
                  <p className="py-3 text-sm text-[#5b4040]">
                    Specification information unavailable.
                  </p>
                )}
              </section>
            ))}
          </div>
        </div>

        <div className="min-w-0 self-start small:col-span-4 rounded-2xl bg-[#1a1c1e] p-6 text-white small:p-8">
          <h3 className="text-xl font-black uppercase tracking-tight">
            Downloads & CAD
          </h3>
          <ul className="mt-5 space-y-3">
            {downloads.map((download) => {
              if (!download.value) {
                return (
                  <li
                    key={download.label}
                    className="flex items-center justify-between bg-white/10 p-4"
                  >
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/70">
                        {download.label}
                      </p>
                      <p className="text-sm font-semibold">Unavailable</p>
                    </div>
                    <span className="text-xs font-bold uppercase tracking-[0.2em] text-white/60">
                      -
                    </span>
                  </li>
                )
              }

              return (
                <li key={download.label}>
                  <a
                    href={download.value}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 bg-white/10 p-4 transition-colors hover:bg-[#c41e3a]"
                  >
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/70">
                        {download.label}
                      </p>
                      <p className="break-all text-sm font-semibold">
                        {download.fileName ?? "Download File"}
                      </p>
                    </div>
                    <span className="text-xs font-black uppercase tracking-[0.2em]">
                      Open
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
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
