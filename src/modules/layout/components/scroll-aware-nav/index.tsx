"use client"

import { useEffect, useState, type ReactNode } from "react"

const SCROLL_THRESHOLD = 8

export default function ScrollAwareNav({ children }: { children: ReactNode }) {
  const [isHidden, setIsHidden] = useState(false)

  useEffect(() => {
    let previousScrollY = Math.max(0, window.scrollY)

    const handleScroll = () => {
      const maxScrollY =
        document.documentElement.scrollHeight - window.innerHeight
      const scrollY = Math.max(0, Math.min(window.scrollY, maxScrollY))
      const delta = scrollY - previousScrollY

      if (scrollY > 0 && Math.abs(delta) < SCROLL_THRESHOLD) return

      previousScrollY = scrollY
      setIsHidden(scrollY > 0 && delta > 0)
    }

    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  return (
    <div
      className={`sticky inset-x-0 top-0 z-50 border-b border-[#d8dfe8] bg-[#f4f6f8] transition-opacity duration-200 ease-out motion-reduce:transition-none ${
        isHidden
          ? "pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100"
          : ""
      }`}
    >
      {children}
    </div>
  )
}
