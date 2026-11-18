import type { FlyerItem } from "@/lib/types";

export default function ExtractionBadge({ item }: { item: FlyerItem }) {
  const automatic = item.provenance?.automatic;
  if (!automatic || !["extracted", "needs_review"].includes(automatic.status))
    return null;
  return (
    <p className="tags extraction-badges" aria-label="Item data origin">
      <span
        className="tag origin-badge origin-badge--automatic"
        title="AI extracted suggested details. Review them against the original flyer; they have not replaced your displayed price or category."
      >
        AI extracted
      </span>
    </p>
  );
}
