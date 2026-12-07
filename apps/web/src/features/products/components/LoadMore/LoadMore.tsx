import { useEffect, useRef } from "react";
import { Button, Notice } from "@meddash/design-system/components";
import type { MoreStatus } from "../../hooks/useProductSearch";
import styles from "./LoadMore.module.css";

interface LoadMoreProps {
  status: MoreStatus;
  onLoadMore: () => void;
}

/**
 * Loads the next page when it scrolls near the viewport. The button is there for keyboard users,
 * browsers without IntersectionObserver, and to retry after a failure.
 */
export function LoadMore({ status, onLoadMore }: LoadMoreProps) {
  const ref = useRef<HTMLDivElement>(null);
  const idle = status === "idle";

  useEffect(() => {
    const root = ref.current;
    // Stops after a failure so a broken API isn't hit on every scroll; the button retries.
    if (!root || !idle || typeof IntersectionObserver === "undefined") return;
    // Starts well before the end, so the next page is usually there by the time it's reached.
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && onLoadMore(), {
      rootMargin: "0px 0px 600px 0px",
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [idle, onLoadMore]);

  return (
    <div ref={ref} className={styles.more}>
      {status === "error" && (
        <Notice tone="danger" role="alert">
          Could not load more products
        </Notice>
      )}
      <Button variant="secondary" busy={status === "loading"} onClick={onLoadMore}>
        {status === "loading" ? "Loading more…" : status === "error" ? "Try again" : "Show more"}
      </Button>
    </div>
  );
}
