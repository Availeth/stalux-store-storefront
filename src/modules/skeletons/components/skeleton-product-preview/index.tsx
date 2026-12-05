import { Container } from "@medusajs/ui"

const SkeletonProductPreview = ({
  variant = "default",
}: {
  variant?: "default" | "collection"
}) => {
  if (variant === "collection") {
    return (
      <div className="animate-pulse border border-[#dde3eb] bg-white">
        <div className="aspect-square bg-[#f4f6fa]" />
        <div className="space-y-4 p-5">
          <div className="h-4 w-1/3 bg-[#eef2f7]" />
          <div className="h-8 w-3/4 bg-[#eef2f7]" />
          <div className="h-6 w-1/4 bg-[#eef2f7]" />
        </div>
      </div>
    )
  }

  return (
    <div className="animate-pulse">
      <Container className="aspect-[9/16] w-full bg-gray-100 bg-ui-bg-subtle" />
      <div className="flex justify-between text-base-regular mt-2">
        <div className="w-2/5 h-6 bg-gray-100"></div>
        <div className="w-1/5 h-6 bg-gray-100"></div>
      </div>
    </div>
  )
}

export default SkeletonProductPreview
