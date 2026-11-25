const scenes = {
  watchlist: "/illustrations/scenes/watchlist.svg",
  search: "/illustrations/scenes/search.svg",
  flyers: "/illustrations/scenes/flyers.svg",
  compare: "/illustrations/scenes/compare.svg",
} as const;

/** Static guidance art; nearby headings, instructions and actions remain text. */
export default function Illustration({
  name,
  className = "",
  loading = "lazy",
}: {
  name: keyof typeof scenes;
  className?: string;
  loading?: "eager" | "lazy";
}) {
  return (
    <img
      className={`scene-art ${className}`.trim()}
      src={scenes[name]}
      width={240}
      height={180}
      alt=""
      aria-hidden="true"
      loading={loading}
      decoding="async"
    />
  );
}
