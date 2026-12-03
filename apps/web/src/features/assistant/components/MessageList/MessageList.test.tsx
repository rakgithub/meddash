import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ana, coughSyrupDetail, emptyCart, ibuprofenDetail } from "../../../../test/fixtures";
import { renderWithRouter } from "../../../../test/renderWithRouter";
import { AuthProvider } from "../../../auth";
import * as authApi from "../../../auth/api/authApi";
import { CartProvider } from "../../../cart";
import * as cartApi from "../../../cart/api/cartApi";
import type { Message, MessagePart } from "../../types";
import { MessageList } from "./MessageList";

const question: Message = {
  id: "u1",
  role: "user",
  parts: [{ kind: "text", text: "Hay fever" }],
  status: "done",
};

function answer(status: Message["status"], text = "Try an antihistamine.\n\nOr a spray."): Message {
  return { id: "a1", role: "assistant", parts: text ? [{ kind: "text", text }] : [], status };
}

vi.mock("../../../auth/api/authApi");
vi.mock("../../../cart/api/cartApi");

/** Product rows add to the signed-in user's cart, so replies with products need both providers. */
async function renderWithCart(ui: ReactElement) {
  vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(ana);
  vi.mocked(cartApi.getCart).mockResolvedValue(emptyCart);
  renderWithRouter(
    <AuthProvider>
      <CartProvider>{ui}</CartProvider>
    </AuthProvider>,
  );
  await act(async () => {});
}

afterEach(() => vi.restoreAllMocks());

describe("MessageList", () => {
  it("shows who said what, with the reply split into paragraphs", () => {
    render(<MessageList messages={[question, answer("done")]} onRetry={() => {}} />);

    const [mine, theirs] = screen.getAllByRole("listitem");
    expect(mine).toHaveTextContent("You said:Hay fever");
    expect(theirs).toHaveTextContent("Assistant:");
    expect(screen.getByText("Try an antihistamine.")).toBeInTheDocument();
    expect(screen.getByText("Or a spray.")).toBeInTheDocument();
  });

  it("announces a reply only once it is complete", () => {
    const { rerender } = render(
      <MessageList messages={[question, answer("streaming", "Try an")]} onRetry={() => {}} />,
    );
    const live = screen.getByRole("status");
    expect(live).toHaveTextContent("Assistant is replying…");

    rerender(<MessageList messages={[question, answer("done")]} onRetry={() => {}} />);

    expect(live).toHaveTextContent("Try an antihistamine. Or a spray.");
  });

  it("announces a question with its options and the suggestions by name", async () => {
    const reply: Message = {
      id: "a1",
      role: "assistant",
      status: "done",
      parts: [
        { kind: "text", text: "Here is what I'd try." },
        {
          kind: "products",
          items: [
            { product: ibuprofenDetail, reason: "Eases pain", fit: "best" },
            { product: { ...ibuprofenDetail, id: "rx" }, reason: "Rx", fit: "locked" },
          ],
        },
        {
          kind: "quickReplies",
          question: "Who is it for?",
          field: "forWhom",
          options: [
            { label: "Me", value: "me" },
            { label: "A child", value: "child" },
          ],
        },
      ],
    };
    await renderWithCart(<MessageList messages={[question, reply]} onRetry={() => {}} />);

    // Prescription-only products are not offered, so they are not announced either.
    const live = screen.getByText(
      `Here is what I'd try. 1 suggestion: ${ibuprofenDetail.name}. Who is it for? Options: Me, A child.`,
    );
    expect(live).toHaveAttribute("role", "status");
  });

  it("announces a stopped reply, keeping what was said", () => {
    render(<MessageList messages={[question, answer("stopped", "Try an")]} onRetry={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("Try an Reply stopped.");
  });

  it("shows the thinking steps of a reply", () => {
    const thinking: Message = {
      ...answer("streaming", ""),
      parts: [{ kind: "thinking", steps: [{ label: "Checking catalogue", done: false }] }],
    };
    render(<MessageList messages={[question, thinking]} onRetry={() => {}} />);

    expect(screen.getByText("Checking catalogue")).toBeInTheDocument();
  });

  it("shows a waiting line before the first part arrives", () => {
    render(<MessageList messages={[question, answer("streaming", "")]} onRetry={() => {}} />);

    expect(screen.getByText("Reading what you told me…")).toBeInTheDocument();
  });

  describe("keeps showing it is working until something else does", () => {
    const streaming = (parts: Message["parts"]): Message => ({ ...answer("streaming", ""), parts });
    const warningChecked: Message["parts"][number] = {
      kind: "thinking",
      steps: [{ label: "Checking for warning signs", done: true }],
    };

    it("after the first step is done but before any words", () => {
      render(<MessageList messages={[question, streaming([warningChecked])]} onRetry={() => {}} />);

      expect(screen.getByText("Reading what you told me…")).toBeInTheDocument();
    });

    it("after a part that shows nothing, like the noted symptoms", () => {
      const parts: Message["parts"] = [warningChecked, { kind: "symptoms", symptoms: ["cough"] }];
      render(<MessageList messages={[question, streaming(parts)]} onRetry={() => {}} />);

      expect(screen.getByText("Reading what you told me…")).toBeInTheDocument();
    });

    it("but not while a step is in progress, which shows its own label", () => {
      const parts: Message["parts"] = [
        { kind: "thinking", steps: [{ label: "Searching the catalogue", done: false }] },
      ];
      render(<MessageList messages={[question, streaming(parts)]} onRetry={() => {}} />);

      expect(screen.getByText("Searching the catalogue")).toBeInTheDocument();
      expect(screen.queryByText("Reading what you told me…")).not.toBeInTheDocument();
    });

    it("but not while words are appearing", () => {
      const parts: Message["parts"] = [warningChecked, { kind: "text", text: "Try honey" }];
      render(<MessageList messages={[question, streaming(parts)]} onRetry={() => {}} />);

      expect(screen.queryByText("Reading what you told me…")).not.toBeInTheDocument();
    });

    it("but not while product cards load", () => {
      const parts: Message["parts"] = [warningChecked, { kind: "products", items: [], loading: 2 }];
      render(<MessageList messages={[question, streaming(parts)]} onRetry={() => {}} />);

      expect(screen.queryByText("Reading what you told me…")).not.toBeInTheDocument();
    });

    it("and not once the reply is done", () => {
      const done: Message = { ...answer("done", ""), parts: [warningChecked] };
      render(<MessageList messages={[question, done]} onRetry={() => {}} />);

      expect(screen.queryByText("Reading what you told me…")).not.toBeInTheDocument();
    });
  });

  it("notes a stopped reply", () => {
    render(<MessageList messages={[question, answer("stopped", "Try")]} onRetry={() => {}} />);

    expect(screen.getByText("Stopped")).toBeInTheDocument();
  });

  it("shows an error with Retry on a failed last reply", async () => {
    const onRetry = vi.fn();
    render(<MessageList messages={[question, answer("error", "")]} onRetry={onRetry} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("says why a reply failed when it knows", () => {
    const failed: Message = { ...answer("error", ""), error: "Please try again in a few minutes." };
    render(<MessageList messages={[question, failed]} onRetry={() => {}} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Please try again in a few minutes.");
  });

  it("offers no Retry on an older failed reply", () => {
    const later: Message[] = [
      { ...question, id: "u2" },
      { ...answer("done"), id: "a2" },
    ];
    render(<MessageList messages={[question, answer("error", ""), ...later]} onRetry={() => {}} />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("follows new text, but not after the user scrolls up, until the next turn", () => {
    const scrollTo = vi.spyOn(window, "scrollTo");
    const { rerender } = render(
      <MessageList messages={[question, answer("streaming", "Try")]} onRetry={() => {}} />,
    );
    scrollTo.mockClear();

    rerender(
      <MessageList messages={[question, answer("streaming", "Try an")]} onRetry={() => {}} />,
    );
    expect(scrollTo).toHaveBeenCalledOnce();

    // Scrolled far from the bottom of a long page.
    // Spied on the prototype that owns the getter: restoring an instance spy of an inherited getter recurses.
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(5000);
    window.dispatchEvent(new Event("scroll"));
    scrollTo.mockClear();
    rerender(
      <MessageList messages={[question, answer("streaming", "Try an anti")]} onRetry={() => {}} />,
    );
    expect(scrollTo).not.toHaveBeenCalled();

    rerender(
      <MessageList
        messages={[question, answer("done"), { ...question, id: "u2" }]}
        onRetry={() => {}}
      />,
    );
    expect(scrollTo).toHaveBeenCalledOnce();
  });

  describe("structured parts", () => {
    const reply = (
      id: string,
      parts: MessagePart[],
      status: Message["status"] = "done",
    ): Message => ({
      id,
      role: "assistant",
      parts,
      status,
    });
    const said = (id: string, text: string): Message => ({
      id,
      role: "user",
      parts: [{ kind: "text", text }],
      status: "done",
    });
    const durationQuestion: MessagePart = {
      kind: "quickReplies",
      question: "How long?",
      field: "duration",
      options: [
        { label: "Since today", value: "today" },
        { label: "Longer", value: "longer" },
      ],
    };

    it("doesn't list the symptoms it noted; they only feed the case file", () => {
      render(
        <MessageList
          messages={[question, reply("a1", [{ kind: "symptoms", symptoms: ["Sneezing"] }])]}
          onRetry={() => {}}
        />,
      );

      expect(screen.queryByText("Sneezing")).not.toBeInTheDocument();
    });

    const products: MessagePart = {
      kind: "products",
      items: [{ product: ibuprofenDetail, reason: "Brings fever down", fit: "best" }],
    };

    it("lists the suggestions as rows, prescription-only ones last, then More in their aisle and the pharmacist", async () => {
      await renderWithCart(
        <MessageList
          messages={[
            question,
            reply("a1", [
              {
                kind: "products",
                items: [
                  { product: coughSyrupDetail, reason: "Loosens a cough", fit: "locked" },
                  ...(products.kind === "products" ? products.items : []),
                ],
                unavailable: 1,
              },
            ]),
          ]}
          onRetry={() => {}}
        />,
      );

      const rows = within(screen.getByRole("list", { name: "Suggested products" })).getAllByRole(
        "article",
      );
      expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
        "Ibuprofen 400mg",
        "Cough Syrup",
      ]);
      expect(screen.getByText("1 suggestion unavailable")).toBeInTheDocument();
      // The aisle of the top suggestion the user can buy, not of the prescription-only one.
      expect(screen.getByRole("link", { name: "More in Pain relief" })).toHaveAttribute(
        "href",
        "/shop?category=pain-relief",
      );
      expect(screen.getByText("Talk to a pharmacist")).toBeInTheDocument();
    });

    it("shows placeholders while the suggestions load", () => {
      render(
        <MessageList
          messages={[question, reply("a1", [{ kind: "products", items: [], loading: 2 }])]}
          onRetry={() => {}}
        />,
      );

      expect(screen.getByRole("status", { name: "Loading suggestions" })).toBeInTheDocument();
      expect(screen.queryByText("Talk to a pharmacist")).not.toBeInTheDocument();
    });

    it("lets the user answer the last question", async () => {
      const onAnswer = vi.fn();
      render(
        <MessageList
          messages={[question, reply("a1", [durationQuestion])]}
          onAnswer={onAnswer}
          onRetry={() => {}}
        />,
      );

      await userEvent.click(screen.getByRole("button", { name: "Longer" }));

      expect(onAnswer).toHaveBeenCalledWith("duration", { label: "Longer", value: "longer" });
    });

    it("folds an answered question into one line with the answer, and hides the echoed answer", () => {
      render(
        <MessageList
          messages={[
            question,
            reply("a1", [durationQuestion]),
            said("u2", "Longer"),
            reply("a2", [], "streaming"),
          ]}
          onAnswer={() => {}}
          onRetry={() => {}}
        />,
      );

      expect(screen.queryByRole("button", { name: "Longer" })).not.toBeInTheDocument();
      expect(screen.getByText("How long?").closest("p")).toHaveTextContent("How long?Longer");
      // The tapped answer is already on the question, so its own bubble is only for screen readers.
      const [, , echoed] = within(screen.getByRole("list", { name: "Conversation" })).getAllByRole(
        "listitem",
      );
      expect(echoed).toHaveClass("visually-hidden");
      expect(echoed).toHaveTextContent("You said:Longer");
    });

    it("sets the advice on when to see a doctor apart from the rest of the reply", () => {
      render(
        <MessageList
          messages={[
            question,
            reply("a1", [
              { kind: "text", text: "Rest helps.\n\nSee a doctor if it lasts more than a week." },
            ]),
          ]}
          onRetry={() => {}}
        />,
      );

      expect(screen.getByText(/When to see a doctor/).closest("p")).toHaveTextContent(
        "When to see a doctor: See a doctor if it lasts more than a week.",
      );
    });
  });
});
