"use client"

import { useId, useState, type ReactNode } from "react"

export default function CategoryPanel({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()

  return (
    <aside className="lg:col-start-1 lg:row-span-4 lg:row-start-1">
      <div className="rounded-xl border border-[#e8e8ea] bg-white lg:sticky lg:top-[13rem]">
        <h2 className="hidden px-5 pb-2 pt-5 text-xs font-bold uppercase tracking-[0.18em] text-[#9e0027] lg:block">
          Categories
        </h2>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => setExpanded((open) => !open)}
          className="flex min-h-11 w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm font-semibold text-[#9e0027] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#9e0027] lg:hidden"
        >
          Categories
          <span aria-hidden="true">{expanded ? "−" : "+"}</span>
        </button>
        <nav
          id={panelId}
          aria-label="Shop categories"
          className={`${
            expanded ? "block" : "hidden"
          } max-h-[min(24rem,60dvh)] overflow-y-auto px-2 pb-2 lg:block lg:max-h-[calc(100dvh-16rem)]`}
        >
          {children}
        </nav>
      </div>
    </aside>
  )
}
