import type { ComponentProps } from "react";
import Icon, { type IconName } from "./Icon";

type ButtonProps = ComponentProps<"button"> & {
  variant?: "secondary" | "primary" | "danger";
  icon?: IconName;
};

/** Native button props, including type, ref and form behavior, pass through. */
export default function Button({
  variant = "secondary",
  icon,
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      className={[
        "btn",
        variant !== "secondary" && `btn--${variant}`,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/** A required label keeps icon-only actions named for assistive technology. */
export function IconButton({
  label,
  icon,
  className = "",
  title = label,
  type = "button",
  ...props
}: Omit<ComponentProps<"button">, "children" | "aria-label"> & {
  label: string;
  icon: IconName;
}) {
  return (
    <button
      {...props}
      type={type}
      title={title}
      aria-label={label}
      className={`icon-button ${className}`.trim()}
    >
      <Icon name={icon} />
    </button>
  );
}
