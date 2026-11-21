"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

export const FROM_LIST_FLAG = "flyer:from-list";

/**
 * Goes back in history when you arrived from the list (so scroll position and filters are exactly
 * as you left them); otherwise links to the list, which restores your saved filters.
 */
export default function BackLink() {
  const router = useRouter();
  return (
    <Link
      href="/"
      className="nav__back"
      onClick={(e) => {
        let fromList = false;
        try {
          fromList =
            sessionStorage.getItem(FROM_LIST_FLAG) === "1" &&
            window.history.length > 1;
        } catch {
          /* storage blocked: fall through to the plain link */
        }
        if (fromList) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
        <path
          d="M8.5 1.5 2 8l6.5 6.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Browse
    </Link>
  );
}
