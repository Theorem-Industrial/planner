import { render, screen, within } from "@testing-library/react";
import HomePage from "../../app/page";
import { AppShell, TABS } from "./app-shell";

describe("AppShell", () => {
  it("renders the home page inside the shell", () => {
    render(<HomePage />);
    expect(screen.getByRole("main")).toHaveTextContent("Today");
  });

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
      expect(within(nav).getByRole("link", { name: "Week" })).toHaveAttribute("aria-current", "page");
      expect(within(nav).getByRole("link", { name: "Day" })).not.toHaveAttribute("aria-current");
    }
    expect(screen.getByText("content")).toBeInTheDocument();
  });
});
