"use client"

import PlaceholderImage from "@modules/common/icons/placeholder-image"
import Image from "next/image"
import { useState } from "react"

export default function ProductImage({
  sources,
  title,
}: {
  sources: string[]
  title: string
}) {
  const [sourceIndex, setSourceIndex] = useState(0)
  const source = sources[sourceIndex]

  if (!source) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#5b6474]">
        <PlaceholderImage size={24} aria-hidden="true" />
        <span className="text-xs">Image unavailable</span>
      </div>
    )
  }

  return (
    <Image
      key={source}
      src={source}
      alt={title}
      width={520}
      height={520}
      sizes="(max-width: 511px) 100vw, (max-width: 1279px) 50vw, (max-width: 1439px) 33vw, 25vw"
      className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-110"
      onError={() => setSourceIndex(sourceIndex + 1)}
    />
  )
}
