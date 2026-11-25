import CategoryIllustration from "./CategoryIllustration";

/** Decorative cues accompany the existing, explicit freshness labels. */
export default function StorageIllustration({ storage }: { storage: string }) {
  if (storage === "fresh" || storage === "shelf_stable")
    return (
      <CategoryIllustration
        category={storage === "fresh" ? "produce" : "canned_jarred"}
      />
    );
  return (
    <svg
      className="storage-art"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        fill={storage === "frozen" ? "#E6F1FA" : "#F0F1F5"}
      />
      {storage === "frozen" ? (
        <g
          stroke="#3B6590"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M16 6v20M7.3 11l17.4 10M7.3 21l17.4-10M12.5 8.5 16 12l3.5-3.5M12.5 23.5 16 20l3.5 3.5M7.7 15l4.8-1.3-1.3-4.8M20.8 23.1l-1.3-4.8 4.8-1.3M11.2 23.1l1.3-4.8L7.7 17M24.3 15l-4.8-1.3 1.3-4.8" />
        </g>
      ) : (
        <g
          stroke="#596778"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 7h9l5 5v13H8V9a2 2 0 0 1 2-2ZM18 7v6h6M13 17h6M13 21h3" />
        </g>
      )}
    </svg>
  );
}
