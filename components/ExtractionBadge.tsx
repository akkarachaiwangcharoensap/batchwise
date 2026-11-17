import type { FlyerItem } from "@/lib/types";

export default function ExtractionBadge({ item }: { item: FlyerItem }) {
  const automatic = item.provenance?.automatic;
  const manual = item.provenance?.manual_fields ?? [
    ...(item.price_basis === "manual" ? ["price"] : []),
    ...(item.category_basis === "manual" ? ["category"] : []),
  ];
  const label = automatic
    ? {
        running: "OCR/LLM · Working",
        pending: "OCR/LLM · Not finished",
        skipped: "OCR/LLM · Skipped",
        cancelled: "OCR/LLM · Cancelled",
        failed: "OCR/LLM · Failed",
        needs_review: "OCR/LLM · Flagged",
        extracted: "OCR/LLM · Extracted",
      }[automatic.status]
    : null;
  return (
    <p className="tags extraction-badges" aria-label="Item data origin">
      <span
        className={`tag origin-badge ${manual.length ? "origin-badge--manual" : "origin-badge--source"}`}
        title={
          manual.length
            ? `Saved by hand: ${manual.join(" and ")}. Other fields retain their source values.`
            : "Imported flyer data with existing category rules. This does not mean OCR or LLM extraction was performed."
        }
      >
        {manual.length ? `Manual ${manual.join(" + ")}` : "Source data"}
      </span>
      {["name", "description"].includes(item.category_basis ?? "") && (
        <span
          className="tag origin-badge origin-badge--rules"
          title="Category assigned by existing product-name/description rules. It can be wrong and is distinct from OCR/LLM proposals."
        >
          Rule classified
        </span>
      )}
      {label && (
        <span
          className={`tag origin-badge origin-badge--automatic extraction-state extraction-state--${automatic!.status}`}
          title="OCR/LLM proposals can be inaccurate or wrong. Review the item history; proposals have not replaced the displayed source values."
        >
          {label}
        </span>
      )}
    </p>
  );
}
