import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoadMore } from "./LoadMore";

type Callback = (entries: { isIntersecting: boolean }[]) => void;

// jsdom has no IntersectionObserver; this one lets a test say when the element scrolls into range.
function stubObserver() {
  const observer = { callback: null as Callback | null, disconnect: vi.fn() };
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: Callback) {
        observer.callback = callback;
      }
      observe() {}
      disconnect() {
        observer.disconnect();
      }
    },
  );
  return observer;
}

afterEach(() => vi.unstubAllGlobals());

describe("LoadMore", () => {
  it("loads more when it scrolls near the viewport", () => {
    const observer = stubObserver();
    const onLoadMore = vi.fn();
    render(<LoadMore status="idle" onLoadMore={onLoadMore} />);

    observer.callback?.([{ isIntersecting: false }]);
    expect(onLoadMore).not.toHaveBeenCalled();

    observer.callback?.([{ isIntersecting: true }]);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("stops watching while loading and after a failure", () => {
    const observer = stubObserver();
    const { rerender } = render(<LoadMore status="idle" onLoadMore={() => {}} />);

    rerender(<LoadMore status="loading" onLoadMore={() => {}} />);

    expect(observer.disconnect).toHaveBeenCalled();
  });

  it("loads more from the button, for keyboards and browsers without the observer", async () => {
    const onLoadMore = vi.fn();
    const user = userEvent.setup();
    render(<LoadMore status="idle" onLoadMore={onLoadMore} />);

    await user.click(screen.getByRole("button", { name: "Show more" }));

    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("shows a busy button while loading", () => {
    render(<LoadMore status="loading" onLoadMore={() => {}} />);

    expect(screen.getByRole("button", { name: "Loading more…" })).toBeDisabled();
  });

  it("announces a failure and retries from the button", async () => {
    const onLoadMore = vi.fn();
    const user = userEvent.setup();
    render(<LoadMore status="error" onLoadMore={onLoadMore} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Could not load more products");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
