"use client";

import { useState } from "react";
import CategoryIllustration from "./CategoryIllustration";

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
export default function Thumb({ src, category, alt = "" }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div
        className={`thumb thumb--empty${alt ? " thumb--labelled" : ""}`}
        role={alt ? "img" : undefined}
        aria-label={
          alt
            ? `Product image unavailable for ${alt}. Category illustration.`
            : undefined
        }
        aria-hidden={alt ? undefined : true}
      >
        <CategoryIllustration
          category={category}
          className="thumb__illustration"
        />
        {alt && (
          <span className="thumb__missing-label" aria-hidden="true">
            Product image unavailable
          </span>
        )}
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
      onError={() => setFailedSrc(src)}
    />
  );
}
