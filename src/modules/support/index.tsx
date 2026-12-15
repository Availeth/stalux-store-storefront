import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { productContactUrl } from "@lib/constants"

export const topics = {
  quote: {
    title: "Request a quote",
    details:
      "Include the manufacturer, exact part number, quantity, destination ZIP code and when you need the parts.",
    fields: [
      "Manufacturer",
      "Part number",
      "Quantity",
      "Delivery ZIP code",
      "Needed by",
    ],
  },
  technical: {
    title: "Technical support",
    details:
      "Tell us the part number, model revision and the specification or document you need.",
    fields: ["Part number", "Revision", "Question or document needed"],
  },
  order: {
    title: "Order help",
    details:
      "Use your checkout email address and include your order number or checkout reference. Never email passwords or card details.",
    fields: ["Order number or reference", "How can we help?"],
  },
  returns: {
    title: "Returns and warranty",
    details:
      "Include the order number, part number, quantity and condition. Attach photos if the item arrived damaged.",
    fields: [
      "Order number",
      "Part number",
      "Quantity",
      "Condition",
      "Reason for request",
    ],
  },
  privacy: {
    title: "Privacy questions",
    details:
      "Use the email associated with your account or order and tell us what you need. Leave out passwords and payment information.",
    fields: ["How can we help?"],
  },
}

export type Topic = keyof typeof topics

export function SupportPage({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="content-container grid items-start gap-10 py-10 small:grid-cols-[minmax(0,1fr)_260px] small:py-16">
      <article className="w-full max-w-3xl">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-[#a51634]">
          Stalux Automation
        </p>
        <h1 className="mb-8 text-4xl font-black tracking-tight text-[#1a1c1e] small:text-5xl">
          {title}
        </h1>
        {children}
      </article>
      <nav
        className="border-t-4 border-[#a51634] bg-[#f4f6f8] px-5 py-3"
        aria-label="Customer service"
      >
        {[
          ["/customer-service", "Help and tracking"],
          ["/contact?topic=quote", "Request a quote"],
          ["/contact?topic=technical", "Technical support"],
          ["/content/shipping", "Shipping and delivery"],
          ["/content/returns", "Returns and refunds"],
          ["/content/warranty", "Warranty"],
          ["/content/privacy-policy", "Privacy policy"],
          ["/content/terms-of-use", "Terms of sale and use"],
        ].map(([href, label]) => (
          <LocalizedClientLink
            key={href}
            href={href}
            className="block border-b border-gray-200 py-3 text-sm font-semibold last:border-0 hover:underline"
          >
            {label}
          </LocalizedClientLink>
        ))}
      </nav>
    </div>
  )
}

export function EmailRequest({ topic, part }: { topic: Topic; part?: string }) {
  const { title, details, fields } = topics[topic]
  const draft = fields
    .map((field) => field + " — " + (field === "Part number" ? part ?? "" : ""))
    .join("\r\n")
  const href =
    productContactUrl +
    "?subject=" +
    encodeURIComponent("Stalux | " + title) +
    "&body=" +
    encodeURIComponent(draft)
  return (
    <div className="mt-6 border-t border-gray-200 pt-6">
      {part && (
        <p className="mb-2 break-words font-semibold">Part number {part}</p>
      )}
      <p className="mb-4 leading-7">{details}</p>
      <a
        className="inline-block rounded-md bg-[#a51634] px-5 py-3 font-semibold text-white hover:bg-[#870f29]"
        href={href}
      >
        Open email draft <span aria-hidden="true">↗</span>
      </a>
      <p className="mt-4 break-words text-sm text-gray-600">
        Send the draft from your email app or write directly to{" "}
        <a href={productContactUrl} className="underline">
          {productContactUrl.slice(7)}
        </a>
        .
      </p>
    </div>
  )
}
