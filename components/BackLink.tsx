"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Icon from "./ui/Icon";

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
      <Icon name="chevronLeft" size="sm" />
      Browse
    </Link>
  );
}
