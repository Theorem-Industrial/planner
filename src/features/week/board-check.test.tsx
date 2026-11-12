import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { createMemoryStore } from "@/store/memory-store";
import { describeError } from "./messages";
import { BOARD_QUESTION, BoardCheckCard } from "./board-check";

vi.mock("./actions", () => ({ setBoardCheckAction: vi.fn() }));

const MONDAY = "2026-11-09";

describe("BoardCheckCard", () => {
  it("saves pass/fail with notes through the store", async () => {
    const store = createMemoryStore();
    await store.startWeek(MONDAY);
    const onSave = vi.fn(async (input: { monday: string; passed: boolean; notes: string }) => {
      const r = await store.setBoardCheck(input.monday, { passed: input.passed, notes: input.notes });
      return r.ok ? { ok: true as const, boardCheck: r.value } : { ok: false as const, message: describeError(r.error) };
    });
    const user = userEvent.setup();
    render(<BoardCheckCard monday={MONDAY} boardCheck={null} onSave={onSave} />);
    expect(screen.getByText(BOARD_QUESTION)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Fail" }));
    await user.type(screen.getByLabelText("Notes"), "Too many C's");
    await user.click(screen.getByRole("button", { name: "Save check" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved: fail"));
    expect(onSave).toHaveBeenCalledWith({ monday: MONDAY, passed: false, notes: "Too many C's" });
    const week = await store.getWeek(MONDAY);
    expect(week?.week.board_check).toMatchObject({ passed: false, notes: "Too many C's" });
  });

  it("requires an answer before saving", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<BoardCheckCard monday={MONDAY} boardCheck={null} onSave={onSave} />);
    await user.click(screen.getByRole("button", { name: "Save check" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose pass or fail");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows an existing answer and lets Nick change it", async () => {
    const onSave = vi.fn(async (i: { monday: string; passed: boolean; notes: string }) => ({
      ok: true as const,
      boardCheck: { ...i, answered_at: "2026-11-10T09:00:00.000Z" },
    }));
    const user = userEvent.setup();
    render(
      <BoardCheckCard
        monday={MONDAY}
        boardCheck={{ passed: true, notes: "Good", answered_at: "2026-11-09T09:00:00.000Z" }}
        onSave={onSave}
      />,
    );
    expect(screen.getByRole("button", { name: "Pass" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Notes")).toHaveValue("Good");
    await user.click(screen.getByRole("button", { name: "Fail" }));
    await user.click(screen.getByRole("button", { name: "Save check" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved: fail"));
  });

  it("shows the error when saving is rejected", async () => {
    const onSave = vi.fn(async () => ({ ok: false as const, message: "Week not started" }));
    const user = userEvent.setup();
    render(<BoardCheckCard monday={MONDAY} boardCheck={null} onSave={onSave} />);
    await user.click(screen.getByRole("button", { name: "Pass" }));
    await user.click(screen.getByRole("button", { name: "Save check" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Week not started");
  });
});
