import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearResetProfileStorage } from "./bootReset";

describe("clearResetProfileStorage", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("flow_search_history", "default");
    localStorage.setItem("flow_app_language", "de");
    localStorage.setItem("video_decode_failures", "{}");
    localStorage.setItem("p:study:flow_search_history", "study");
    localStorage.setItem("p:gaming:flow_search_history", "gaming");
  });

  afterEach(() => {
    delete window.__FLOW_PROFILE__;
  });

  it("does nothing without a reset", () => {
    window.__FLOW_PROFILE__ = { id: "default", isDefault: true };
    expect(clearResetProfileStorage()).toBe(false);
    expect(localStorage.getItem("flow_search_history")).toBe("default");
  });

  it("clears Default's own keys and keeps device keys and other profiles", () => {
    window.__FLOW_PROFILE__ = { id: "default", isDefault: true, resetToken: "t1" };
    expect(clearResetProfileStorage()).toBe(true);
    expect(localStorage.getItem("flow_search_history")).toBeNull();
    expect(localStorage.getItem("flow_app_language")).toBe("de");
    expect(localStorage.getItem("video_decode_failures")).toBe("{}");
    expect(localStorage.getItem("p:study:flow_search_history")).toBe("study");
    expect(localStorage.getItem("p:gaming:flow_search_history")).toBe("gaming");
  });

  it("clears every key after an app reset, then records the reset", () => {
    window.__FLOW_PROFILE__ = { id: "default", isDefault: true, resetToken: "t1", resetScope: "app" };
    expect(clearResetProfileStorage()).toBe(true);
    expect(localStorage.getItem("flow_search_history")).toBeNull();
    expect(localStorage.getItem("flow_app_language")).toBeNull();
    expect(localStorage.getItem("video_decode_failures")).toBeNull();
    expect(localStorage.getItem("p:study:flow_search_history")).toBeNull();
    expect(localStorage.getItem("flow_reset_done")).toBe("t1");
    expect(clearResetProfileStorage()).toBe(false);
  });

  it("clears only its own prefix for another profile", () => {
    window.__FLOW_PROFILE__ = { id: "study", isDefault: false, resetToken: "t1" };
    clearResetProfileStorage();
    expect(localStorage.getItem("p:study:flow_search_history")).toBeNull();
    expect(localStorage.getItem("p:gaming:flow_search_history")).toBe("gaming");
    expect(localStorage.getItem("flow_search_history")).toBe("default");
  });

  it("runs once per reset, so a later window keeps what this start saved", () => {
    window.__FLOW_PROFILE__ = { id: "default", isDefault: true, resetToken: "t1" };
    clearResetProfileStorage();
    localStorage.setItem("flow_search_history", "new");
    expect(clearResetProfileStorage()).toBe(false);
    expect(localStorage.getItem("flow_search_history")).toBe("new");

    window.__FLOW_PROFILE__ = { id: "default", isDefault: true, resetToken: "t2" };
    expect(clearResetProfileStorage()).toBe(true);
    expect(localStorage.getItem("flow_search_history")).toBeNull();
  });
});
