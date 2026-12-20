"use client";

import Icon from "./ui/Icon";
import Button from "./ui/Button";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { loadPrefs } from "@/lib/prefs";
import AppLogo from "./AppLogo";
import SaveStatus from "./SaveStatus";
import FlyerItemSearch from "./FlyerItemSearch";
import { FROM_LIST_FLAG } from "./BackLink";
import { PlannerLink } from "./PlannerActions";
import { isBrowseHref, utilityHref } from "@/lib/navigation";
import {
  appendProductDraft,
  normalizeProducts,
  productSearch,
} from "@/lib/product-search";
import { setLimit } from "@/lib/cache";

const BROWSE_KEY = "flyer:navigation-browse";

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
        <div className="site-nav__identity">
          <Link
            href={browseTo}
            className="nav__brand"
            aria-label="Batchwise home"
          >
            <AppLogo />
          </Link>
          <SaveStatus />
        </div>
        {search ?? (
          <form action="/" role="search" className="site-nav__search">
            <label className="nav__search">
              <span className="sr-only">Search products</span>
              <Icon name="search" />
              <input
                type="search"
                name="q"
                placeholder="Search products"
                maxLength={100}
              />
            </label>
            <Button type="submit" className="flyer-item-search__submit">
              <span>Search</span>
              <Icon name="search" className="flyer-item-search__submit-icon" />
            </Button>
          </form>
        )}
        <div className="site-nav__links">
          <Link
            className="site-nav__workflow"
            href={browseTo}
            aria-current={pathname === "/" ? "page" : undefined}
            data-section={pathname.startsWith("/item/") ? "true" : undefined}
          >
            <Icon name="browse" />
            Browse
          </Link>
          <Link
            className="site-nav__workflow"
            href={utilityHref("/data", browseTo)}
            aria-current={pathname === "/data" ? "page" : undefined}
          >
            <Icon name="refresh" />
            Flyers &amp; analysis
          </Link>
          <PlannerLink
            key={`${pathname}:${browseTo}`}
            active={pathname === "/plan"}
          />
          <NavigationMore pathname={pathname} browseTo={browseTo} />
        </div>
      </nav>
    </header>
  );
}

function NavigationMore({
  pathname,
  browseTo,
}: {
  pathname: string;
  browseTo: string;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const active = [
    "/trends",
    "/personal-data",
    "/references",
    "/settings",
    "/welcome",
  ].includes(pathname);
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname, browseTo]);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target)
      ) {
        if (menu.current) menu.current.open = false;
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  return (
    <details
      ref={menu}
      className="nav-menu"
      onKeyDown={(event) => {
        if (event.key === "Escape" && menu.current?.open) {
          menu.current.open = false;
          menu.current.querySelector("summary")?.focus();
          event.preventDefault();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false;
      }}
    >
      <summary data-active={active}>
        More <Icon name="chevronDown" size="sm" />
      </summary>
      <div
        className="nav-menu__items"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a") && menu.current)
            menu.current.open = false;
        }}
      >
        <Link
          href="/trends"
          aria-current={pathname === "/trends" ? "page" : undefined}
        >
          <Icon name="trends" />
          Price trends
        </Link>
        <Link
          href={utilityHref("/personal-data", browseTo)}
          aria-current={
            ["/personal-data", "/references"].includes(pathname)
              ? "page"
              : undefined
          }
        >
          <Icon name="personal" />
          Your data
        </Link>
        <Link
          href={utilityHref("/settings", browseTo)}
          aria-current={pathname === "/settings" ? "page" : undefined}
        >
          <Icon name="settings" />
          Settings
        </Link>
        <Link
          href="/welcome"
          aria-current={pathname === "/welcome" ? "page" : undefined}
        >
          <Icon name="info" />
          How it works
        </Link>
      </div>
    </details>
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
      : isBrowseHref(from)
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
        if (isBrowseHref(saved)) setSavedBrowse(saved);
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
  const [error, setError] = useState("");
  const tagTarget = useRef<string | null>(null);
  const localTagQuery = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const lastQuery = useRef(q);
  useEffect(() => {
    tagTarget.current = null;
    setError("");
  }, [browseTo]);
  useEffect(() => {
    if (lastQuery.current !== q) {
      lastQuery.current = q;
      if (!localTagQuery.current || q !== "") setText(q);
      localTagQuery.current = false;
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
    try {
      value = normalizeProducts([value])[0] ?? "";
    } catch (error) {
      setError((error as Error).message);
      return;
    }
    const params = new URLSearchParams(browseTo.split("?")[1] ?? "");
    if (value.trim()) params.set("q", value.trim());
    else params.delete("q");
    params.delete("offset");
    params.delete("limit");
    params.delete("product");
    params.delete("product_focus");
    // An explicit empty query prevents bare-route preference restoration from reviving the old search.
    if (!params.size) params.set("q", "");
    navigate(`/?${params}`, replace);
  }
  function currentSearch() {
    return window.location.pathname === "/"
      ? window.location.search
      : (tagTarget.current ?? browseTo.split("?")[1] ?? "");
  }
  function create(draft: string) {
    try {
      if (normalizeProducts(draft.split(/[,\r\n]+/)).length) {
        const next = appendProductDraft(currentSearch(), draft);
        localTagQuery.current = true;
        setLimit(next.toString(), 48);
        tagTarget.current = next.toString();
        if (window.location.pathname === "/")
          window.history.replaceState(null, "", `/?${next}`);
        else navigate(`/?${next}`, false);
      }
      setText("");
      setError("");
      input.current?.focus();
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    }
  }
  return (
    <div className="navigation-product-search">
      <FlyerItemSearch
        label="Search products"
        placeholder="Products, separated by commas"
        value={text}
        onChange={(value) => {
          setText(value);
          if (!/[,\r\n]/.test(value)) setError("");
        }}
        onCreateTag={create}
        submitHint="Separate products with commas, or choose Create tag. Select an offer to view it."
        context={browseTo.split("?")[1] ?? ""}
        className="site-nav__search"
        inputRef={input}
        onSubmit={(value) => {
          try {
            if (
              productSearch(new URLSearchParams(currentSearch())).terms
                .length ||
              /[,\r\n]/.test(value)
            ) {
              if (value) create(value);
            } else search(value, pathname === "/");
          } catch (error) {
            setError((error as Error).message);
          }
        }}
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
      {error && (
        <p role="alert" className="grocery-search__error">
          {error}
        </p>
      )}
    </div>
  );
}
