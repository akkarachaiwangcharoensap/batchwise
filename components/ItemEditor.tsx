"use client";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

const TABS = [
  { id: "price", label: "Price & size" },
  { id: "reference", label: "Comparison" },
  { id: "category", label: "Category" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const EDIT_HASHES = {
  price: "#edit-item",
  reference: "#edit-reference",
} as const;

export function itemEditorTab(hash: string) {
  if (hash === EDIT_HASHES.price) return "price";
  if (hash === EDIT_HASHES.reference) return "reference";
}

const EditorTab = createContext<Tab>("price");
const EditorOpen = createContext(true);

export function useItemEditorOpen() {
  return useContext(EditorOpen);
}

export function ItemEditLink({
  children = "Edit item",
  className = "btn",
  tab,
}: {
  children?: React.ReactNode;
  className?: string;
  tab?: keyof typeof EDIT_HASHES;
}) {
  const triggerId = useId();
  const hash = EDIT_HASHES[tab ?? "price"];
  return (
    <a
      id={triggerId}
      className={className}
      href={hash}
      aria-controls="edit-item"
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const editor = document.getElementById("edit-item");
        if (!(editor instanceof HTMLDetailsElement)) return;
        event.preventDefault();
        editor.dataset.triggerId = triggerId;
        const oldURL = location.href;
        history.replaceState(null, "", hash);
        window.dispatchEvent(
          new HashChangeEvent("hashchange", {
            oldURL,
            newURL: location.href,
          }),
        );
      }}
    >
      {children}
    </a>
  );
}

export function ItemEditorPanel({
  tab,
  children,
}: {
  tab: Tab;
  children: React.ReactNode;
}) {
  const active = useContext(EditorTab);
  return (
    <div
      id={`item-editor-panel-${tab}`}
      role="tabpanel"
      aria-labelledby={`item-editor-tab-${tab}`}
      hidden={active !== tab}
    >
      {children}
    </div>
  );
}

export default function ItemEditor({
  children,
}: {
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [tab, setTab] = useState<Tab>("price");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      const editor = ref.current;
      if (!editor) return;
      const selected = itemEditorTab(location.hash);
      editor.open = !!selected;
      if (!selected) return;
      setTab(selected);
      // The outer tab can be hidden until it has handled the same URL change.
      frame = requestAnimationFrame(() => {
        editor.scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
        });
        document.getElementById(`item-editor-tab-${selected}`)?.focus({
          preventScroll: true,
        });
      });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    window.addEventListener("popstate", reveal);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", reveal);
      window.removeEventListener("popstate", reveal);
    };
  }, []);
  function close() {
    const hash = location.hash;
    if (ref.current) ref.current.open = false;
    if (itemEditorTab(hash))
      history.replaceState(null, "", location.pathname + location.search);
    const trigger = ref.current?.dataset.triggerId;
    const target =
      (trigger && document.getElementById(trigger)) ||
      (itemEditorTab(hash) &&
        document.querySelector<HTMLElement>(`a[href="${hash}"]`)) ||
      document.querySelector<HTMLElement>('a[href="#edit-item"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <details
      id="edit-item"
      ref={ref}
      className="item-editor"
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          close();
        }
      }}
    >
      <summary>Edit item</summary>
      <div className="item-editor__header">
        <div>
          <h2>Edit item</h2>
        </div>
        <button
          type="button"
          className="btn"
          aria-label="Close editor"
          onClick={close}
        >
          Close
        </button>
      </div>
      <div
        className="item-editor__tabs"
        role="tablist"
        aria-label="Item settings"
      >
        {TABS.map((option, index) => (
          <button
            key={option.id}
            id={`item-editor-tab-${option.id}`}
            type="button"
            role="tab"
            aria-selected={tab === option.id}
            aria-controls={`item-editor-panel-${option.id}`}
            tabIndex={tab === option.id ? 0 : -1}
            onClick={() => setTab(option.id)}
            onKeyDown={(event) => {
              let next: number;
              if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
              else if (event.key === "ArrowLeft")
                next = (index + TABS.length - 1) % TABS.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = TABS.length - 1;
              else return;
              event.preventDefault();
              setTab(TABS[next].id);
              document
                .getElementById(`item-editor-tab-${TABS[next].id}`)
                ?.focus();
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      <EditorTab.Provider value={tab}>
        <EditorOpen.Provider value={open}>
          <div className="item-editor__fields">{children}</div>
        </EditorOpen.Provider>
      </EditorTab.Provider>
    </details>
  );
}
