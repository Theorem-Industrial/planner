import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { getStore } from "@/store";
import SettingsPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings", useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/settings/actions", () => ({ addCategoryAction: vi.fn(), renameCategoryAction: vi.fn(), retireCategoryAction: vi.fn() }));

describe("Settings page", () => {
  const saved = { s: process.env.PLANNER_STORE, f: process.env.PLANNER_DATA_FILE };
  beforeEach(() => {
    process.env.PLANNER_STORE = "file";
    process.env.PLANNER_DATA_FILE = join(mkdtempSync(join(tmpdir(), "settings-page-")), "planner.json");
  });
  afterEach(() => {
    for (const [k, v] of [["PLANNER_STORE", saved.s], ["PLANNER_DATA_FILE", saved.f]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("lists the seeded subcategories with how many items use each, and no tab is marked active", async () => {
    const store = getStore();
    await store.createItem({ title: "a", org: "truda", category: "sales" });
    await store.createItem({ title: "b", org: "truda", category: "sales" });
    render(await SettingsPage());
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Subcategories" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(7);
    expect(within(list).getByText("2 items")).toBeInTheDocument();
    for (const link of within(screen.getByRole("navigation", { name: "Primary" })).getAllByRole("link")) {
      expect(link).not.toHaveAttribute("aria-current");
    }
  });

  it("every page links to Settings", async () => {
    render(await SettingsPage());
    expect(screen.getAllByRole("link", { name: "Settings" })[0]).toHaveAttribute("href", "/settings");
  });
});
