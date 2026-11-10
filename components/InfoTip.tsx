"use client";

/** Native disclosure works with keyboard, mouse and touch. */
export default function InfoTip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <details className="info-tip">
      <summary aria-label={label} title={label}>
        i
      </summary>
      <div className="info-tip__body">{children}</div>
    </details>
  );
}
