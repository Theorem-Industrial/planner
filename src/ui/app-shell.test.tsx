import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import HomePage from "../../app/page";
import { AppShell, TABS } from "./app-shell";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

describe("AppShell", () => {
  it("redirects home to the current week", () => {
    HomePage();
    expect(redirect).toHaveBeenCalledWith(expect.stringMatching(/^\/week\/\d{4}-\d{2}-\d{2}$/));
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
