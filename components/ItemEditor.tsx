"use client";
import { useEffect, useRef } from "react";

export function ItemEditLink({
  children = "Edit item",
  className = "btn",
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <a
      className={className}
      href="#edit-item"
      onClick={() => {
        const editor = document.getElementById("edit-item");
        if (editor instanceof HTMLDetailsElement) editor.open = true;
      }}
    >
      {children}
    </a>
  );
}
export default function ItemEditor({
  children,
}: {
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const reveal = () => {
      if (location.hash === "#edit-item" && ref.current)
        ref.current.open = true;
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return (
    <details id="edit-item" ref={ref} className="item-editor">
      <summary>Edit item</summary>
      <p className="item-editor__intro">
        Price and category changes apply to this flyer listing for everyone.
        Quantity and comparison choices stay on this device.
      </p>
      <div className="item-editor__fields">{children}</div>
    </details>
  );
}
