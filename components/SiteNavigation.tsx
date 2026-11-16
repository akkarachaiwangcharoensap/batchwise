"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { loadPrefs } from "@/lib/prefs";
import AppLogo from "./AppLogo";
import FlyerItemSearch from "./FlyerItemSearch";
import { FROM_LIST_FLAG } from "./BackLink";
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
        <Link href="/welcome" className="nav__brand" aria-label="Flyers home">
          <AppLogo />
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
            href="/welcome"
            aria-current={pathname === "/welcome" ? "page" : undefined}
          >
            How it works
          </Link>
          <Link
            href={browseTo}
            aria-current={pathname === "/" ? "page" : undefined}
          >
            Browse
          </Link>
          <PlannerLink active={pathname === "/plan"} />
          <Link
            href="/trends"
            aria-current={pathname === "/trends" ? "page" : undefined}
          >
            Price trends
          </Link>
          <Link
            href={`/settings?from=${encodeURIComponent(browseTo)}`}
            aria-current={
              ["/settings", "/data", "/references"].includes(pathname)
                ? "page"
                : undefined
            }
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
  useEffect(() => {
    const nav = document.querySelector(".site-nav");
    if (!nav) return;
    const updateHeight = () =>
      document.documentElement.style.setProperty(
        "--site-nav-height",
        `${nav.getBoundingClientRect().height}px`,
      );
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);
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
  const lastQuery = useRef(q);
  useEffect(() => {
    if (lastQuery.current !== q) {
      lastQuery.current = q;
      setText(q);
    }
  }, [q]);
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
    <FlyerItemSearch
      label="Search products"
      placeholder="Search products"
      value={text}
      onChange={setText}
      context={browseTo.split("?")[1] ?? ""}
      className="site-nav__search"
      inputRef={input}
      onSubmit={(value) => search(value, pathname === "/")}
      onSelect={(item) => {
        const context = new URLSearchParams(browseTo.split("?")[1] ?? ""),
          params = new URLSearchParams();
        for (const key of ["postal", "province"]) {
          const value = context.get(key);
          if (value) params.set(key, value);
        }
        try {
          sessionStorage.setItem(FROM_LIST_FLAG, "1");
        } catch {
          /* browser back still works */
        }
        navigate(
          `/item/${item.item_id}${params.size ? `?${params}` : ""}`,
          false,
        );
      }}
    />
  );
}
