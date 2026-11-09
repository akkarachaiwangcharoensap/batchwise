"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { loadPrefs } from "@/lib/prefs";
import { PlannerLink } from "./PlannerActions";

const BROWSE_KEY = "flyer:navigation-browse";
const isBrowse = (value: string | null): value is string =>
  value === "/" || !!value?.startsWith("/?");

export function NavigationBar({
  pathname = "",
  browseTo = "/",
  search,
}: {
  pathname?: string;
  browseTo?: string;
  search?: React.ReactNode;
}) {
  return (
    <header className="site-nav">
      <nav className="site-nav__inner" aria-label="Main navigation">
        <Link href={browseTo} className="nav__brand">
          Flyers
        </Link>
        {search ?? (
          <form action="/" role="search" className="site-nav__search">
            <label className="nav__search">
              <span className="sr-only">Search products</span>
              <input
                type="search"
                name="q"
                placeholder="Search products"
                maxLength={100}
              />
            </label>
            <button className="btn" type="submit">
              Search
            </button>
          </form>
        )}
        <div className="site-nav__links">
          <Link
            href={browseTo}
            aria-current={pathname === "/" ? "page" : undefined}
          >
            Browse
          </Link>
          <PlannerLink active={pathname === "/plan"} />
          <Link
            href={`/settings?from=${encodeURIComponent(browseTo)}`}
            aria-current={pathname === "/settings" ? "page" : undefined}
          >
            Settings
          </Link>
        </div>
      </nav>
    </header>
  );
}

export default function SiteNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const query = params.toString();
  const from = params.get("from");
  const [savedBrowse, setSavedBrowse] = useState("/");
  const browseTo =
    pathname === "/"
      ? query
        ? `/?${query}`
        : "/"
      : isBrowse(from)
        ? from
        : savedBrowse;
  useEffect(() => {
    try {
      if (pathname === "/") {
        const value = query ? `/?${query}` : "/";
        sessionStorage.setItem(BROWSE_KEY, value);
        setSavedBrowse(value);
      } else {
        const saved = sessionStorage.getItem(BROWSE_KEY);
        if (isBrowse(saved)) setSavedBrowse(saved);
        else {
          const prefs = loadPrefs();
          if (prefs) setSavedBrowse(`/?${prefs}`);
        }
      }
    } catch {
      // Ordinary links still work when browser storage is unavailable.
    }
  }, [pathname, query]);
  return (
    <NavigationBar
      pathname={pathname}
      browseTo={browseTo}
      search={
        <ProductSearch
          pathname={pathname}
          browseTo={browseTo}
          navigate={(href, replace) =>
            replace
              ? router.replace(href, { scroll: false })
              : router.push(href)
          }
        />
      }
    />
  );
}

function ProductSearch({
  pathname,
  browseTo,
  navigate,
}: {
  pathname: string;
  browseTo: string;
  navigate: (href: string, replace: boolean) => void;
}) {
  const q = new URLSearchParams(browseTo.split("?")[1] ?? "").get("q") ?? "";
  const [text, setText] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setText(q);
  }, [q]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [pathname, browseTo],
  );
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !(
          target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.closest("input, textarea, select"))
        )
      ) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  function search(value: string, replace: boolean) {
    const params = new URLSearchParams(browseTo.split("?")[1] ?? "");
    if (value.trim()) params.set("q", value.trim());
    else params.delete("q");
    params.delete("offset");
    params.delete("limit");
    // An explicit empty query prevents bare-route preference restoration from reviving the old search.
    if (!params.size) params.set("q", "");
    navigate(`/?${params}`, replace);
  }
  return (
    <form
      role="search"
      className="site-nav__search"
      onSubmit={(event) => {
        event.preventDefault();
        if (timer.current) clearTimeout(timer.current);
        search(text, pathname === "/");
      }}
    >
      <label className="nav__search">
        <span className="sr-only">Search products</span>
        <input
          ref={input}
          type="search"
          name="q"
          placeholder="Search products"
          maxLength={100}
          value={text}
          onChange={(event) => {
            const value = event.target.value;
            setText(value);
            if (timer.current) clearTimeout(timer.current);
            if (pathname === "/")
              timer.current = setTimeout(() => search(value, true), 250);
          }}
        />
        {!text ? (
          <kbd className="nav__kbd" aria-hidden="true">
            /
          </kbd>
        ) : null}
      </label>
      <button className="btn" type="submit">
        Search
      </button>
    </form>
  );
}
