import glyphs from "./icon-glyphs.json";

export type IconName = keyof typeof glyphs;

/** Decorative only: the containing control supplies its text or accessible name. */
export default function Icon({
  name,
  size = "md",
  className = "",
}: {
  name: IconName;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={`ui-icon ui-icon--${size} ${className}`.trim()}
      data-icon={name}
      data-glyph={String.fromCodePoint(parseInt(glyphs[name], 16))}
      aria-hidden="true"
    />
  );
}
