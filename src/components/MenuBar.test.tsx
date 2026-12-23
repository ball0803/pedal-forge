import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    openProject: vi.fn(),
    saveSettings: vi.fn(),
  },
}));

import { MenuBar } from "@/components/MenuBar";
import { ipc } from "@/lib/ipc";
import { createInitialData, useAppStore } from "@/state/store";

const mocked = vi.mocked(ipc);

beforeEach(() => {
  cleanup();
  mocked.openProject.mockReset().mockResolvedValue(null);
  mocked.saveSettings.mockReset();
  const data = createInitialData();
  useAppStore.setState({
    ...data,
    isDesktop: true,
    settings: {
      ...data.settings,
      recent_projects: ["/tmp/screamer.pedalforge.json", "/tmp/long/path/overdrive.json"],
    },
  });
});

describe("MenuBar recent projects", () => {
  it("lists recent projects in the File menu and opens the chosen file", async () => {
    render(<MenuBar />);
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));

    expect(screen.getByText("Recent projects")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "screamer.pedalforge.json" }));
    await waitFor(() =>
      expect(mocked.openProject).toHaveBeenCalledWith("/tmp/screamer.pedalforge.json"),
    );
  });

  it("clears recent projects from the File menu", async () => {
    render(<MenuBar />);
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear recent projects" }));
    expect(useAppStore.getState().settings.recent_projects).toEqual([]);
  });

  it("hides recent projects in the browser preview", () => {
    useAppStore.setState({ isDesktop: false });
    render(<MenuBar />);
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
    expect(screen.queryByText("Recent projects")).toBeNull();
  });
});
