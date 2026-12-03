import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThinkingSteps } from "./ThinkingSteps";

const steps = [
  { label: "Understanding symptoms", done: true },
  { label: "Checking catalogue", done: false },
  { label: "3 matches", done: false },
];

describe("ThinkingSteps", () => {
  it("shows the dots with the step being worked on", () => {
    render(<ThinkingSteps steps={steps} active />);

    expect(screen.getByText("Checking catalogue")).toBeInTheDocument();
    expect(screen.queryByText("Understanding symptoms")).not.toBeInTheDocument();
  });

  it("rotates friendly lines while no step is named, and starts over after the last", () => {
    vi.useFakeTimers();
    render(<ThinkingSteps steps={[]} active />);

    expect(screen.getByText("Reading what you told me…")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2500));
    expect(screen.getByText("Checking for warning signs…")).toBeInTheDocument();
    // Five lines in all: four more steps come back round to the first.
    act(() => vi.advanceTimersByTime(2500 * 4));
    expect(screen.getByText("Reading what you told me…")).toBeInTheDocument();

    vi.useRealTimers();
  });

  it("never says it is just thinking", () => {
    render(<ThinkingSteps steps={[]} active />);

    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument();
  });

  it("is gone once every step is done", () => {
    const { container } = render(
      <ThinkingSteps steps={steps.map((step) => ({ ...step, done: true }))} active />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("is gone once the reply stopped", () => {
    const { container } = render(<ThinkingSteps steps={steps} active={false} />);

    expect(container).toBeEmptyDOMElement();
  });
});
