import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { AppShell, Button, Card, Checkbox, Chip, Sheet, TabBar, TABS, type TabId } from "./index";

describe("Button", () => {
  it("renders, fires onClick, has a 44px target and honours disabled", async () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Save</Button>);
    const btn = screen.getByRole("button", { name: "Save" });
    expect(btn).toHaveClass("min-h-11", "min-w-11");
    expect(btn).toHaveAttribute("type", "button");
    await userEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Chip", () => {
  it("renders text and defaults the label to the org name", () => {
    render(
      <>
        <Chip>Fri</Chip>
        <Chip org="truda" data-testid="org" />
        <Chip tone="danger">Overdue</Chip>
      </>,
    );
    expect(screen.getByText("Fri")).toBeInTheDocument();
    expect(screen.getByTestId("org")).toHaveTextContent("Truda");
    expect(screen.getByTestId("org")).toHaveClass("bg-org-truda-soft");
    expect(screen.getByText("Overdue")).toHaveClass("text-danger");
  });

  it("has a distinct colour for every org", () => {
    const classes = (["truda", "theorem", "arena", "personal"] as const).map((org) => {
      const { unmount } = render(<Chip org={org} data-testid="c" />);
      const cls = screen.getByTestId("c").className;
      unmount();
      return cls;
    });
    expect(new Set(classes).size).toBe(4);
  });
});

describe("Card", () => {
  it("renders children", () => {
    render(<Card>Hello</Card>);
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });
});

describe("Checkbox", () => {
  it("toggles by clicking its label", async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Ship it" onChange={onChange} />);
    const box = screen.getByRole("checkbox", { name: "Ship it" });
    expect(box).not.toBeChecked();
    await userEvent.click(screen.getByText("Ship it"));
    expect(box).toBeChecked();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("Sheet", () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open</Button>
        <Sheet open={open} onClose={() => setOpen(false)} title="Move to…">
          <p>Body</p>
        </Sheet>
      </>
    );
  }

  it("is hidden until opened, then closes on Escape and on backdrop click", async () => {
    render(<Harness />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Move to…" })).toHaveTextContent("Body");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.click(screen.getByTestId("sheet-backdrop"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("TabBar", () => {
  it("renders all four tabs in both orientations and marks the active one", () => {
    render(
      <>
        <TabBar active="items" orientation="rail" />
        <TabBar active="items" orientation="bottom" />
      </>,
    );
    expect(TABS.map((t) => t.label)).toEqual(["Summary", "Calendar", "Weekly Focus", "All Tasks"]);
    for (const name of ["Primary", "Tabs"]) {
      const nav = screen.getByRole("navigation", { name });
      expect(within(nav).getAllByRole("link").filter((l) => l.textContent !== "Settings")).toHaveLength(4);
      expect(within(nav).getByRole("link", { name: "All Tasks" })).toHaveAttribute("aria-current", "page");
      expect(within(nav).getByRole("link", { name: "All Tasks" })).toHaveClass("min-h-11");
    }
  });

  it("switches tabs", async () => {
    function Harness() {
      const [active, setActive] = useState<TabId>("summary");
      return (
        <>
          <TabBar active={active} orientation="bottom" onSelect={setActive} />
          <p data-testid="current">{active}</p>
        </>
      );
    }
    render(<Harness />);
    const nav = screen.getByRole("navigation", { name: "Tabs" });
    for (const tab of TABS) {
      await userEvent.click(within(nav).getByRole("link", { name: tab.label }));
      expect(screen.getByTestId("current")).toHaveTextContent(tab.id);
      expect(within(nav).getByRole("link", { name: tab.label })).toHaveAttribute("aria-current", "page");
    }
  });
});

describe("AppShell", () => {
  it("lays out rail, bottom bar and content", () => {
    render(
      <AppShell active="items">
        <p>content</p>
      </AppShell>,
    );
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Tabs" }).className).toContain("safe-area-inset-bottom");
    expect(screen.getByRole("main")).toHaveTextContent("content");
  });
});
