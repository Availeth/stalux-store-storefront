import { notFound } from "next/navigation"
import { EmailRequest, SupportPage, type Topic } from "@modules/support"

type Guide = { title: string; topic: Topic; sections: [string, string][] }
const guides: Record<string, Guide> = {
  "privacy-policy": {
    title: "Privacy policy",
    topic: "privacy",
    sections: [
      [
        "Information we use",
        "We use your name, contact details, shipping and billing addresses, cart contents and order history to run your account, calculate shipping and tax, process purchases and provide support. You can check out without an account.",
      ],
      [
        "Processing your order",
        "PayPal handles your payment. We receive transaction references and payment status. We share the delivery details needed to quote and ship your order with Shippo, carriers and the suppliers fulfilling it.",
      ],
      [
        "Store services and cookies",
        "Vercel hosts the store. Supabase provides account and order storage. When automatic order emails are enabled, Resend delivers them. Cookies keep your cart, sign-in and order confirmation available between pages.",
      ],
      [
        "Questions about your data",
        "Contact us to ask about your information, request a copy or correction, or ask about deletion. Include only the details needed to identify your request.",
      ],
    ],
  },
  "terms-of-use": {
    title: "Terms of sale and use",
    topic: "order",
    sections: [
      [
        "Selecting parts",
        "Check the manufacturer, part number, revision and technical requirements before ordering. Ask us to confirm any specifications you need before purchase.",
      ],
      [
        "Pricing and checkout",
        "Prices are in US dollars. Review the quantities, delivery address, shipping charges, discounts and tax before approving payment through PayPal. Supplier availability and rates are checked during checkout.",
      ],
      [
        "Order confirmation",
        "Keep the order number shown after checkout. If PayPal shows a charge but the store does not confirm your order, contact us before paying again.",
      ],
      [
        "Your account",
        "Use accurate contact and delivery details. Keep your login private and tell us if you notice an order you did not place.",
      ],
    ],
  },
  shipping: {
    title: "Shipping and delivery",
    topic: "quote",
    sections: [
      [
        "Delivery area",
        "Online checkout supports US destinations where a carrier rate and applicable tax settings are available. If checkout cannot quote your address, contact us with the parts and delivery ZIP code.",
      ],
      [
        "Shipping prices",
        "Enter your address at checkout to see shipping before payment. We use the lowest available eligible carrier rate for each packed unit, based on its weight, size, origin and destination. For combined packing or expedited shipping, request a quote before ordering.",
      ],
      [
        "Split shipments",
        "Parts may ship separately from different suppliers. Each shipment can have its own tracking number. Contact us before ordering if you need a specific delivery date.",
      ],
    ],
  },
  returns: {
    title: "Returns and refunds",
    topic: "returns",
    sections: [
      [
        "Before ordering",
        "Ask us to confirm the return window, item eligibility, any restocking charges and who pays return shipping for the exact part you need.",
      ],
      [
        "Request a return or exchange",
        "Keep the packaging and contact us before sending anything back. We’ll check eligibility and confirm the return destination and next steps. For a damaged or incorrect part, include pictures of the part, its label and the packaging.",
      ],
      [
        "Checking a refund",
        "Approved online refunds are processed through the original PayPal transaction. If you need an update, send your order number and the date you requested the refund.",
      ],
    ],
  },
  warranty: {
    title: "Warranty",
    topic: "returns",
    sections: [
      [
        "Confirm coverage",
        "Contact us with the manufacturer and part number before you buy to confirm the coverage, duration and claim process for that item.",
      ],
      [
        "Report a problem",
        "Keep your purchase details and the product label. Describe the problem and when it occurred. Include the serial number or revision if available. Contact us for instructions before shipping the item.",
      ],
    ],
  },
}

type Props = { params: Promise<{ slug: string }> }
async function guideFor({ params }: Props) {
  const { slug } = await params
  if (!Object.hasOwn(guides, slug)) notFound()
  return guides[slug]
}
export async function generateMetadata(props: Props) {
  return { title: (await guideFor(props)).title + " | Stalux Automation" }
}
export default async function StoreGuide(props: Props) {
  const guide = await guideFor(props)
  return (
    <SupportPage title={guide.title}>
      {guide.sections.map(([title, body]) => (
        <section key={title} className="mb-6">
          <h2 className="mb-1 text-xl font-bold">{title}</h2>
          <p className="leading-7 text-gray-700">{body}</p>
        </section>
      ))}
      <EmailRequest topic={guide.topic} />
    </SupportPage>
  )
}
