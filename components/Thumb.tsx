"use client";

import { useState } from "react";
import { categoryColor, categoryLabel } from "@/lib/categories";

interface Props {
  src: string | null;
  category: string;
  name: string;
  /** Pass the product name on pages where the image isn't next to its caption. */
  alt?: string;
}

/**
 * Product image with a quiet fallback. Flyer images come straight from the source's CDN, so
 * some will be missing or fail to load; the placeholder keeps the layout steady either way.
 */
export default function Thumb({ src, category, name, alt = "" }: Props) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className="thumb thumb--empty"
        style={{ "--tint": categoryColor(category) } as React.CSSProperties}
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
      >
        <span>
          {(name || categoryLabel(category)).trim().charAt(0).toUpperCase()}
        </span>
      </div>
    );
  }
  return (
    // A plain <img>: these are third-party CDN images, so no image-optimiser config is needed.
    <img
      className="thumb"
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
