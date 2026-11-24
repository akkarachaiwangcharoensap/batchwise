"use client";
import Button from "./ui/Button";
import { useState } from "react";

const PAGE_SIZE = 3;

export function useDataPage<T>(entries: T[]) {
  const [requested, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const page = Math.min(requested, pages - 1);
  if (requested !== page) setPage(page);
  return {
    entries: entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    page,
    pages,
    total: entries.length,
    setPage,
  };
}

export default function DataPagination({
  label,
  paging,
  onChange,
  disabled,
}: {
  label: string;
  paging: { page: number; pages: number; total: number };
  onChange: (page: number) => void;
  disabled: boolean;
}) {
  if (paging.pages <= 1) return null;
  const { page, pages, total } = paging;
  return (
    <nav className="data-pagination" aria-label={`${label} pages`}>
      <span role="status">
        {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{" "}
        {total}
      </span>
      <div>
        <Button
          type="button"
          icon="chevronLeft"
          disabled={disabled || page === 0}
          onClick={() => onChange(page - 1)}
        >
          Previous
        </Button>
        <span>
          Page {page + 1} of {pages}
        </span>
        <Button
          type="button"
          icon="chevronRight"
          disabled={disabled || page + 1 >= pages}
          onClick={() => onChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  );
}
