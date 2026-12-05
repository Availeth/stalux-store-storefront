import repeat from "@lib/util/repeat"
import SkeletonProductPreview from "@modules/skeletons/components/skeleton-product-preview"

const SkeletonProductGrid = ({
  numberOfProducts = 8,
  variant = "default",
}: {
  numberOfProducts?: number
  variant?: "default" | "collection"
}) => {
  return (
    <ul
      className={
        variant === "collection"
          ? "grid w-full grid-cols-1 gap-x-6 gap-y-8 xsmall:grid-cols-2 medium:grid-cols-3 large:grid-cols-4"
          : "grid grid-cols-2 small:grid-cols-3 medium:grid-cols-4 gap-x-6 gap-y-8 flex-1"
      }
      data-testid="products-list-loader"
    >
      {repeat(numberOfProducts).map((index) => (
        <li key={index}>
          <SkeletonProductPreview variant={variant} />
        </li>
      ))}
    </ul>
  )
}

export default SkeletonProductGrid
