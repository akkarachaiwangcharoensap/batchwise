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
const EditorTab = createContext<Tab>("price");

export function ItemEditLink({
  children = "Edit item",
  className = "btn",
  tab,
}: {
  children?: React.ReactNode;
  className?: string;
  tab?: Tab;
}) {
  const triggerId = useId();
  return (
    <a
      id={triggerId}
      className={className}
      href="#edit-item"
      aria-controls="edit-item"
      onClick={(event) => {
        event.preventDefault();
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search + "#edit-item",
        );
        const editor = document.getElementById("edit-item");
        if (editor instanceof HTMLDetailsElement) {
          editor.dataset.triggerId = triggerId;
          editor.open = true;
        }
        editor?.scrollIntoView({ block: "start" });
        requestAnimationFrame(() => {
          const target = tab
            ? document.getElementById(`item-editor-tab-${tab}`)
            : editor?.querySelector<HTMLButtonElement>(
                '[role="tab"][aria-selected="true"]',
              );
          if (tab) target?.click();
          target?.focus({ preventScroll: true });
        });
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
      tabIndex={0}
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
  useEffect(() => {
    const reveal = () => {
      if (
        ["#edit-item", "#edit-reference"].includes(location.hash) &&
        ref.current
      ) {
        ref.current.open = true;
        if (location.hash === "#edit-reference") setTab("reference");
      }
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  function close() {
    if (ref.current) ref.current.open = false;
    if (["#edit-item", "#edit-reference"].includes(location.hash))
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
    const trigger = ref.current?.dataset.triggerId;
    const target = trigger
      ? document.getElementById(trigger)
      : document.querySelector<HTMLElement>('a[href="#edit-item"]');
    target?.focus();
  }
  return (
    <details
      id="edit-item"
      ref={ref}
      className="item-editor"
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
          <p>Correct the flyer details or adjust your comparison.</p>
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
        <div className="item-editor__fields">{children}</div>
      </EditorTab.Provider>
    </details>
  );
}
