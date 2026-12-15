import { EmailRequest, SupportPage, topics, type Topic } from "@modules/support"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export const metadata = { title: "Contact Stalux Automation" }

export default async function Contact({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string; part?: string }>
}) {
  const { topic, part } = await searchParams
  const selected =
    typeof topic === "string" && Object.hasOwn(topics, topic)
      ? (topic as Topic)
      : "order"
  return (
    <SupportPage title={topic ? topics[selected].title : "Contact Stalux"}>
      <nav
        className="flex flex-wrap gap-2"
        aria-label="Reason for contacting us"
      >
        {Object.entries(topics).map(([key, item]) => (
          <LocalizedClientLink
            key={key}
            href={"/contact?topic=" + key}
            aria-current={key === selected ? "page" : undefined}
            className={
              "rounded-md border px-4 py-3 text-sm font-semibold hover:underline " +
              (key === selected ? "bg-[#0b111a] text-white" : "border-gray-300")
            }
          >
            {item.title}
          </LocalizedClientLink>
        ))}
      </nav>
      <EmailRequest
        topic={selected}
        part={
          selected === "quote" && typeof part === "string"
            ? part
                .replace(/[\r\n]/g, " ")
                .trim()
                .slice(0, 120)
            : undefined
        }
      />
    </SupportPage>
  )
}
