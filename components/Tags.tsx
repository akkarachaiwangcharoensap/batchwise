import { categoryLabel } from "@/lib/categories";
import { storageLabel } from "@/lib/format";
import type { FlyerItem } from "@/lib/types";

/** Category and freshness labels. A dashed outline always means "our best guess, not the flyer's words". */
export default function Tags({ item }: { item: FlyerItem }) {
  const storage = storageLabel(item);
  const manual = item.category_basis === "manual";
  const uncertain = !manual && item.category_confidence === "low";
  return (
    <p className="tags">
      <span
        className={`tag${manual ? " tag--manual" : ""}${uncertain ? " tag--guess" : ""}`}
        title={uncertain ? "We're not sure about this category" : undefined}
      >
        {categoryLabel(item.category)}
        {manual ? " (manual)" : uncertain ? " (uncertain)" : ""}
      </span>
      <span
        className={`tag tag--${item.storage}${storage.certain ? "" : " tag--guess"}`}
      >
        {storage.text}
      </span>
    </p>
  );
}
