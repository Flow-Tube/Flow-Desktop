import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PLAYLIST_NAME_MAX_LENGTH } from "../../lib/playlistNameLimit";
import { PlaylistFormDialog } from "./PlaylistFormDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("PlaylistFormDialog", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const show = (onSubmit: () => void | Promise<void>) =>
    act(async () => root.render(createElement(PlaylistFormDialog, {
      title: "Create", confirmLabel: "Create", initialName: "Mix", onSubmit, onCancel: () => undefined,
    })));
  const submit = () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  const createButton = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it("submits once for a double tap", async () => {
    let finish!: () => void;
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    await show(onSubmit);
    await act(async () => { submit(); submit(); });
    expect(createButton().disabled).toBe(true);
    await act(async () => submit());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it("can be submitted again when it stays open after an attempt, also one that finished at once", async () => {
    const onSubmit = vi.fn();
    await show(onSubmit);
    await act(async () => submit());
    expect(createButton().disabled).toBe(false);
    await act(async () => submit());
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("limits the length of a name", async () => {
    await show(() => undefined);
    expect(host.querySelector<HTMLInputElement>("#playlist-form-name")!.maxLength).toBe(PLAYLIST_NAME_MAX_LENGTH);
  });
});
