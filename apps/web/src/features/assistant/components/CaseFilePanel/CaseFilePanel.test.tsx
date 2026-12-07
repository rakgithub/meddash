import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { emptyCaseFile } from "../../utils/caseFile";
import { CaseFilePanel } from "./CaseFilePanel";

const panel = () => screen.getByRole("complementary", { name: "Your case file" });

describe("CaseFilePanel", () => {
  it("says what it will ask before anything is known", () => {
    render(<CaseFilePanel caseFile={emptyCaseFile} />);

    expect(within(panel()).getByText("0 of 3 answered")).toBeInTheDocument();
    expect(within(panel()).getByText("From your first message")).toBeInTheDocument();
    expect(within(panel()).getAllByText("I’ll ask")).toHaveLength(2);
  });

  it("shows each answer with its quick-reply wording", () => {
    render(
      <CaseFilePanel
        caseFile={{
          ...emptyCaseFile,
          symptoms: ["Sore throat", "Fever"],
          duration: "2-3 days",
          forWhom: "senior",
        }}
      />,
    );

    expect(within(panel()).getByText("Sore throat")).toBeInTheDocument();
    expect(within(panel()).getByText("Fever")).toBeInTheDocument();
    expect(within(panel()).getByText("2–3 days")).toBeInTheDocument();
    expect(within(panel()).getByText("Someone over 65")).toBeInTheDocument();
    expect(within(panel()).getByText("All three answered")).toBeInTheDocument();
  });

  it("shows a duration the user typed in their own words as it is", () => {
    render(<CaseFilePanel caseFile={{ ...emptyCaseFile, duration: "since Monday" }} />);

    expect(within(panel()).getByText("since Monday")).toBeInTheDocument();
    expect(within(panel()).getByText("1 of 3 answered")).toBeInTheDocument();
  });
});
