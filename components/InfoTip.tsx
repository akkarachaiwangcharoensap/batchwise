"use client";

import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./ui/Button";

/** Hover previews help; clicking pins it open for touch and keyboard users. */
export default function InfoTip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLSpanElement>(null);
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || pinned;
  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      if (!root.current || !body.current) return;
      const anchor = root.current.getBoundingClientRect();
      const bounds = body.current.getBoundingClientRect();
      const left = Math.max(
        16,
        Math.min(anchor.left, window.innerWidth - bounds.width - 16),
      );
      const below = anchor.bottom + 8;
      const top =
        below + bounds.height <= window.innerHeight - 16
          ? below
          : Math.max(16, anchor.top - bounds.height - 8);
      body.current.style.left = `${left}px`;
      body.current.style.top = `${top}px`;
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (
        !root.current?.contains(event.target as Node) &&
        !body.current?.contains(event.target as Node)
      ) {
        setHover(false);
        setPinned(false);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  return (
    <span
      ref={root}
      className="info-tip"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          !body.current?.contains(event.relatedTarget)
        ) {
          setPinned(false);
          setHover(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setPinned(false);
          setHover(false);
        }
      }}
    >
      <IconButton
        icon="info"
        label={label}
        title=""
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setPinned(!pinned);
          setHover(false);
        }}
      />
      {open &&
        createPortal(
          <span ref={body} id={id} className="info-tip__body" role="note">
            {children}
          </span>,
          document.body,
        )}
    </span>
  );
}
