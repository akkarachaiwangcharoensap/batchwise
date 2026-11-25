import type { ReactNode } from "react";
import { categoryLabel } from "@/lib/categories";
import CategoryIllustration from "./CategoryIllustration";

/** Keep the category readable; its matching artwork is decorative. */
export default function CategoryLabel({
  category,
  children,
}: {
  category: string;
  children?: ReactNode;
}) {
  return (
    <span className="category-label">
      <CategoryIllustration category={category} />
      <span>
        {categoryLabel(category)}
        {children}
      </span>
    </span>
  );
}
