import type { ComponentProps } from "react";
import Icon, { type IconName } from "./Icon";

type ButtonProps = ComponentProps<"button"> & {
  variant?: "secondary" | "primary" | "danger";
  icon?: IconName;
};

/** Reserve the same space in both states; ARIA supplies the accessible state. */
function ToggleIndicator() {
  return (
    <span className="toggle-indicator" aria-hidden="true">
      <Icon name="check" size="sm" />
    </span>
  );
}

/** Native toggle behavior and custom layouts share one visible state cue. */
export function ToggleButton({
  className = "",
  type = "button",
  children,
  ...props
}: ComponentProps<"button"> & { "aria-pressed": boolean }) {
  return (
    <button
      {...props}
      type={type}
      className={`toggle-button ${className}`.trim()}
    >
      {children}
      <ToggleIndicator />
    </button>
  );
}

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
        props["aria-pressed"] !== undefined && "toggle-button",
        variant !== "secondary" && `btn--${variant}`,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {icon && <Icon name={icon} />}
      {children}
      {props["aria-pressed"] !== undefined && <ToggleIndicator />}
      {props["aria-expanded"] !== undefined && (
        <Icon name="chevronDown" size="sm" className="button-disclosure" />
      )}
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
