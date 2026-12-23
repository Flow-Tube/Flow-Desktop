import { describe, expect, it, beforeEach } from "vitest";
import { useWatchSheetStore } from "./useWatchSheetStore";

describe("useWatchSheetStore", () => {
  beforeEach(() => {
    useWatchSheetStore.getState().closeSheet();
  });

  it("replaces description with settings and closing settings closes both", () => {
    const store = useWatchSheetStore.getState();
    store.openSheet("description");
    expect(useWatchSheetStore.getState().activeSheet).toBe("description");

    store.openSheet("settings", "root");
    expect(useWatchSheetStore.getState().activeSheet).toBe("settings");

    store.closeSheet();
    expect(useWatchSheetStore.getState().activeSheet).toBe("none");
  });

  it("replaces settings with description and closing description closes both", () => {
    const store = useWatchSheetStore.getState();
    store.openSheet("settings", "quality");
    expect(useWatchSheetStore.getState().activeSheet).toBe("settings");
    expect(useWatchSheetStore.getState().settingsPane).toBe("quality");

    store.openSheet("description");
    expect(useWatchSheetStore.getState().activeSheet).toBe("description");

    store.closeSheet();
    expect(useWatchSheetStore.getState().activeSheet).toBe("none");
    expect(useWatchSheetStore.getState().settingsPane).toBe("root");
  });

  it("toggles sleep timer and playon sheets cleanly", () => {
    const store = useWatchSheetStore.getState();
    store.toggleSheet("sleep");
    expect(useWatchSheetStore.getState().activeSheet).toBe("sleep");
    store.toggleSheet("sleep");
    expect(useWatchSheetStore.getState().activeSheet).toBe("none");

    store.openSheet("description");
    store.toggleSheet("playon");
    expect(useWatchSheetStore.getState().activeSheet).toBe("playon");
    store.closeSheet();
    expect(useWatchSheetStore.getState().activeSheet).toBe("none");
  });

  it("moves between the description, the transcript and the chapters without stacking them", () => {
    const store = useWatchSheetStore.getState();
    store.openSheet("description");
    store.openSheet("transcript");
    expect(useWatchSheetStore.getState().activeSheet).toBe("transcript");
    store.openSheet("chapters");
    expect(useWatchSheetStore.getState().activeSheet).toBe("chapters");
    store.closeSheet();
    expect(useWatchSheetStore.getState().activeSheet).toBe("none");
  });
});
