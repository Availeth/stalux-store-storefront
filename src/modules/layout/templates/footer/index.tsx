import { BadgeCheck, CogSixTooth, GlobeEurope } from "@medusajs/icons"

import LocalizedClientLink from "@modules/common/components/localized-client-link"

const footerSections = [
  {
    heading: "Customer service",
    links: [
      { label: "Help and tracking", href: "/customer-service" },
      { label: "Contact us", href: "/contact" },
      { label: "Request a quote", href: "/contact?topic=quote" },
      { label: "Shipping and delivery", href: "/content/shipping" },
      { label: "Returns and refunds", href: "/content/returns" },
      { label: "Warranty", href: "/content/warranty" },
    ],
  },
  {
    heading: "Store policies",
    links: [
      { label: "Privacy policy", href: "/content/privacy-policy" },
      { label: "Terms of sale and use", href: "/content/terms-of-use" },
    ],
  },
  {
    heading: "Shop",
    links: [
      { label: "All products", href: "/store" },
      { label: "Featured components", href: "/#featured-products" },
    ],
  },
  {
    heading: "Your account",
    links: [
      { label: "My account", href: "/account" },
      { label: "Shopping cart", href: "/cart" },
    ],
  },
]

const trustBadges = [
  {
    label: "Global operations",
    Icon: GlobeEurope,
  },
  {
    label: "Precision engineering",
    Icon: CogSixTooth,
  },
  {
    label: "Certified quality",
    Icon: BadgeCheck,
  },
]

export default function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="w-full bg-[#f4f6f8] px-3 pb-4 pt-10 small:px-5 small:pb-6 small:pt-14">
      <div className="mx-auto w-full max-w-[2000px] rounded-[20px] border border-[#202f44] bg-[#0b111a] px-6 py-10 small:px-10 small:py-12 medium:px-14 medium:py-14">
        <div className="grid gap-x-8 gap-y-10 small:grid-cols-[1fr_2fr]">
          <section>
            <LocalizedClientLink
              href="/"
              className="inline-block text-[clamp(1.8rem,2.6vw,2.5rem)] font-semibold uppercase tracking-[-0.015em] text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              Stalux Automation
            </LocalizedClientLink>
            <p className="mt-6 max-w-[26ch] text-[0.93rem] font-medium uppercase leading-[1.8] tracking-[0.18em] text-[#a3b3c9]">
              © {currentYear} Stalux Automation. Engineered for precision.
              Globally certified.
            </p>
            <ul className="mt-10 flex items-center gap-5 text-[#7288a7]">
              {trustBadges.map(({ label, Icon }) => (
                <li key={label}>
                  <span
                    className="inline-flex text-[#7288a7] transition-colors duration-200 hover:text-[#dce8fb]"
                    aria-label={label}
                  >
                    <Icon className="h-7 w-7" />
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <nav
            aria-label="Footer"
            className="grid gap-8 xsmall:grid-cols-2 large:grid-cols-4"
          >
            {footerSections.map((section) => (
              <section key={section.heading}>
                <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#f6fbff]">
                  {section.heading}
                </h2>
                <ul className="mt-2">
                  {section.links.map((link) => (
                    <li key={link.label}>
                      <LocalizedClientLink
                        href={link.href}
                        className="inline-flex min-h-11 items-center text-sm font-medium text-[#b6c3d6] hover:text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {link.label}
                      </LocalizedClientLink>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  )
}
