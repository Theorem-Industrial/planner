import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ShortcutSheet } from "./shortcut-sheet";
import { SHORTCUTS } from "./shortcuts";

describe("ShortcutSheet", () => {
  it("opens on ? and lists every shortcut, then closes on Escape", async () => {
    const user = userEvent.setup();
    render(<ShortcutSheet />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.keyboard("?");
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    for (const s of SHORTCUTS) {
      expect(within(dialog).getByText(s.action)).toBeInTheDocument();
    }
    for (const key of ["n", "?", "j", "k", "x"]) {
      expect(within(dialog).getByText(key, { selector: "kbd" })).toBeInTheDocument();
    }

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ignores ? while typing in a field", async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="field" />
        <ShortcutSheet />
      </>,
    );
    await user.click(screen.getByLabelText("field"));
    await user.keyboard("?");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
