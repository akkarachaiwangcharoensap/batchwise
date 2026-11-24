import type { ReactNode } from "react";
import Icon, { type IconName } from "./Icon";

/** One heading hierarchy for utility pages; body copy and actions stay composable. */
export default function PageHeader({
  title,
  description,
  icon,
  eyebrow,
  children,
}: {
  title: string;
  description: string;
  icon: IconName;
  eyebrow?: string;
  children?: ReactNode;
}) {
  return (
    <header className="hero page-header">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <div className="page-header__title">
        <span className="page-header__icon">
          <Icon name={icon} size="lg" />
        </span>
        <h1>{title}</h1>
      </div>
      <p>{description}</p>
      {children}
    </header>
  );
}
