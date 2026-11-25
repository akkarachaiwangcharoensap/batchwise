"use client";

import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./ui/Button";

/** Help stays outside layout flow and remains readable by mouse, keyboard or touch. */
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
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = !dismissed && (hover || focused || pinned);

  function clearTimer() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }
  function leave() {
    clearTimer();
    closeTimer.current = setTimeout(() => setHover(false), 180);
  }
  function dismiss() {
    clearTimer();
    setHover(false);
    setPinned(false);
    setDismissed(true);
  }

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      if (!root.current || !body.current) return;
      const anchor = root.current.getBoundingClientRect();
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      body.current.style.maxWidth = `${Math.max(0, width - 24)}px`;
      body.current.style.maxHeight = `${Math.max(0, height - 24)}px`;
      const bounds = body.current.getBoundingClientRect();
      const left = Math.max(
        x + 12,
        Math.min(anchor.left, x + width - bounds.width - 12),
      );
      const below = anchor.bottom + 6;
      const preferredTop =
        below + bounds.height <= y + height - 12
          ? below
          : anchor.top - bounds.height - 6;
      const top = Math.max(
        y + 12,
        Math.min(preferredTop, y + height - bounds.height - 12),
      );
      body.current.style.left = `${left}px`;
      body.current.style.top = `${top}px`;
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (
        !root.current?.contains(event.target as Node) &&
        !body.current?.contains(event.target as Node)
      )
        dismiss();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
    document.addEventListener("pointerdown", outside);
    // Close help first; another Escape can then close the surrounding filter sheet.
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return (
    <span
      ref={root}
      className="info-tip"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        clearTimer();
        setDismissed(false);
        setHover(true);
      }}
      onPointerLeave={leave}
      onFocus={() => {
        setDismissed(false);
        setFocused(true);
      }}
      onBlur={(event) => {
        if (
          event.currentTarget.contains(event.relatedTarget) ||
          body.current?.contains(event.relatedTarget)
        )
          return;
        setFocused(false);
        setPinned(false);
      }}
    >
      <IconButton
        icon="info"
        label={label}
        title=""
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-describedby={open ? id : undefined}
        onClick={() => {
          if (pinned) dismiss();
          else {
            clearTimer();
            setDismissed(false);
            setPinned(true);
          }
        }}
      />
      {open &&
        createPortal(
          <span
            ref={body}
            id={id}
            className="info-tip__body"
            role="tooltip"
            onPointerEnter={() => {
              clearTimer();
              setHover(true);
            }}
            onPointerLeave={leave}
          >
            {children}
          </span>,
          document.body,
        )}
    </span>
  );
}
