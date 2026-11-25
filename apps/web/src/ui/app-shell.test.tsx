import { render, screen, within } from "@testing-library/react";
import { AppShell, TABS } from "./app-shell";

describe("AppShell", () => {
  it("shows every tab in both the rail and the bottom bar", () => {
    render(
      <AppShell active="week">
        <p>content</p>
      </AppShell>,
    );
    for (const name of ["Primary", "Tabs"]) {
      const nav = screen.getByRole("navigation", { name });
      for (const tab of TABS) {
        expect(within(nav).getByRole("link", { name: tab.label })).toHaveAttribute("href", tab.href);
      }
      expect(within(nav).getByRole("link", { name: "Weekly Focus" })).toHaveAttribute("aria-current", "page");
      expect(within(nav).getByRole("link", { name: "All Tasks" })).not.toHaveAttribute("aria-current");
    }
    expect(screen.getByText("content")).toBeInTheDocument();
  });
});
