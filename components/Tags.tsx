import { storageLabel } from "@/lib/format";
import type { FlyerItem } from "@/lib/types";
import InfoTip from "./InfoTip";
import CategoryLabel from "./CategoryLabel";

export function CategoryTag({ item }: { item: FlyerItem }) {
  const manual = item.category_basis === "manual";
  const uncertain = !manual && item.category_confidence === "low";
  return (
    <span
      className={`tag tag--category${manual ? " tag--manual" : ""}${uncertain ? " tag--guess" : ""}`}
      title={uncertain ? "We're not sure about this category" : undefined}
    >
      <CategoryLabel category={item.category}>
        {manual ? " (manual)" : uncertain ? " (uncertain)" : ""}
      </CategoryLabel>
    </span>
  );
}

/** Category and freshness labels. A dashed outline always means "our best guess, not the flyer's words". */
export default function Tags({
  item,
  showInfo = true,
}: {
  item: FlyerItem;
  showInfo?: boolean;
}) {
  const storage = storageLabel(item);
  return (
    <div className="tags">
      <CategoryTag item={item} />
      <span
        className={`tag tag--${item.storage}${storage.certain ? "" : " tag--guess"}`}
      >
        {storage.text}
      </span>
      {showInfo && !storage.certain && item.storage === "fresh" && (
        <InfoTip label="About freshness">
          Freshness is inferred from the product type. The flyer does not state
          it.
        </InfoTip>
      )}
    </div>
  );
}
