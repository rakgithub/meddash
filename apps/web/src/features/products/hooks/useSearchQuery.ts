import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { ProductFilters } from "../types";
import { buildSearchParams } from "../utils/buildSearchParams";
import { parseSearchParams } from "../utils/parseSearchParams";

export const SHOP_PATH = "/shop";

/**
 * The product search lives in the URL of `/shop`, so any page can start a search (the product
 * page's category links do), browser Back restores the results, and a search can be shared as a link.
 * Only the filters do: the results scroll in page after page, so a `page` in an old link is ignored.
 */
export function useSearchQuery() {
  const [searchParams] = useSearchParams();
  const { key } = useLocation();
  const navigate = useNavigate();
  const { filters } = parseSearchParams(searchParams);

  function search(nextFilters: ProductFilters) {
    const query = buildSearchParams(nextFilters).toString();
    navigate({ pathname: SHOP_PATH, search: query ? `?${query}` : "" });
  }

  return {
    filters,
    /** Changes on every navigation, even to the same URL, so a repeated search re-fetches. */
    navigationKey: key,
    search,
  };
}
