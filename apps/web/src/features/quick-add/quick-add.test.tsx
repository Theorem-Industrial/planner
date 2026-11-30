import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { defaultOrgForPath, QuickAdd } from "./quick-add";
import type { QuickAddOutcome } from "./submit";

vi.mock("./actions", () => ({ quickAddAction: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: () => {} }) }));

const TODAY = "2026-11-12"; // a Thursday

function setup(onSave = vi.fn<() => Promise<QuickAddOutcome>>().mockResolvedValue({ ok: true, itemId: "i1" })) {
  const user = userEvent.setup();
  render(<QuickAdd defaultOrg="theorem" onSave={onSave} today={TODAY} />);
  return { user, onSave };
}

describe("QuickAdd", () => {
  it("opens with n, previews parsed chips while typing, and saves", async () => {
    const { user, onSave } = setup();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.keyboard("n");
    const dialog = screen.getByRole("dialog");
    const input = screen.getByRole("textbox", { name: "Quick add" });
    expect(input).toHaveFocus();

    await user.type(input, "Call Sam #truda !a1 +3d");
    const preview = screen.getByLabelText("Preview");
    expect(preview).toHaveTextContent("Call Sam");
    expect(preview).toHaveTextContent("Truda");
    expect(preview).toHaveTextContent("A1");
    expect(preview).toHaveTextContent("2026-11-15");

    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(onSave).toHaveBeenCalledWith({ input: "Call Sam #truda !a1 +3d", defaultOrg: "theorem" });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("falls back to the default org in the preview", async () => {
    const { user } = setup();
    await user.keyboard("n");
    await user.type(screen.getByRole("textbox", { name: "Quick add" }), "Write memo");
    expect(screen.getByLabelText("Preview")).toHaveTextContent("Theorem");
  });

  it("shows parse errors inline and blocks saving", async () => {
    const { user, onSave } = setup();
    await user.click(screen.getByRole("button", { name: "Quick add" }));
    await user.type(screen.getByRole("textbox", { name: "Quick add" }), "Pay rent #acme");

    expect(screen.getByRole("alert")).toHaveTextContent('Unknown org "#acme"');
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows a slot/org mismatch error", async () => {
    const { user } = setup();
    await user.keyboard("n");
    await user.type(screen.getByRole("textbox", { name: "Quick add" }), "Gym #personal !a1");
    expect(screen.getByRole("alert")).toHaveTextContent("A1 needs a business org");
  });

  it("keeps the sheet open and shows the error when saving is refused", async () => {
    const onSave = vi
      .fn<() => Promise<QuickAddOutcome>>()
      .mockResolvedValue({ ok: false, errors: [], storeError: { code: "week_not_found", start_date: "x" } });
    const { user } = setup(onSave);
    await user.keyboard("n");
    await user.type(screen.getByRole("textbox", { name: "Quick add" }), "Thing");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("ignores n while typing in another field and closes on Escape", async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="other" />
        <QuickAdd defaultOrg="personal" today={TODAY} />
      </>,
    );
    await user.type(screen.getByLabelText("other"), "n");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(document.body);
    await user.keyboard("n");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("defaultOrgForPath", () => {
  it.each([
    ["/items/truda", "truda"],
    ["/items/arena/", "arena"],
    ["/items/nope", "personal"],
    ["/items", "personal"],
    ["/week/2026-11-09", "personal"],
    [null, "personal"],
  ])("%s → %s", (path, org) => {
    expect(defaultOrgForPath(path)).toBe(org);
  });
});
