import { categoryArtSrc } from "@/lib/category-art";

/** The surrounding label or placeholder supplies meaning; the art is decorative. */
export default function CategoryIllustration({
  category,
  className = "",
  loading = "lazy",
}: {
  category: string;
  className?: string;
  loading?: "eager" | "lazy";
}) {
  return (
    <img
      className={`category-art ${className}`.trim()}
      src={categoryArtSrc(category)}
      width={96}
      height={96}
      alt=""
      aria-hidden="true"
      loading={loading}
      decoding="async"
    />
  );
}
