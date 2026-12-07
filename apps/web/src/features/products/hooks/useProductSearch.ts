import { useEffect, useRef, useState } from "react";
import { searchProducts } from "../api/searchProducts";
import type { Pagination, Product } from "../types";
import { parseSearchParams } from "../utils/parseSearchParams";
import { buildSearchParams } from "../utils/buildSearchParams";
import { useSearchQuery } from "./useSearchQuery";

type Status = "loading" | "error" | "success";
export type MoreStatus = "idle" | "loading" | "error";

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

/**
 * Loads the first page for the filters in the URL, again on every new search, and appends the
 * next page on `loadMore`.
 */
export function useProductSearch() {
  const { filters, navigationKey, search } = useSearchQuery();
  const [products, setProducts] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [moreStatus, setMoreStatus] = useState<MoreStatus>("idle");
  // The next-page request in flight. A ref, not state, so two calls in one render can't both start one.
  const moreRequest = useRef<AbortController | null>(null);

  // A string, so the effect doesn't re-run for each render's freshly parsed filters object.
  const query = buildSearchParams(filters).toString();

  useEffect(() => {
    const controller = new AbortController();
    const current = parseSearchParams(new URLSearchParams(query)).filters;
    // Intentional: reset to loading when a new query starts, before the fetch below.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus("loading");
    setMoreStatus("idle");
    searchProducts(current, 1, controller.signal)
      .then((data) => {
        setProducts(data.items);
        setPagination(data.pagination);
        setStatus("success");
      })
      .catch((err: unknown) => {
        if (isAbort(err)) return;
        setStatus("error");
      });
    return () => {
      controller.abort();
      // A next page of the old search must not land in the new one.
      moreRequest.current?.abort();
      moreRequest.current = null;
    };
  }, [query, navigationKey]);

  const hasMore =
    status === "success" && pagination !== null && pagination.page < pagination.totalPages;

  function loadMore() {
    if (!hasMore || !pagination || moreRequest.current) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setMoreStatus("loading");
    searchProducts(filters, pagination.page + 1, controller.signal)
      .then((data) => {
        setProducts((loaded) => [...loaded, ...data.items]);
        setPagination(data.pagination);
        setMoreStatus("idle");
      })
      .catch((err: unknown) => {
        if (isAbort(err)) return;
        setMoreStatus("error");
      })
      .finally(() => {
        if (moreRequest.current === controller) moreRequest.current = null;
      });
  }

  return { products, pagination, status, hasMore, moreStatus, filters, search, loadMore };
}
