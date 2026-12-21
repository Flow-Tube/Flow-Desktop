import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getString } from "../../lib/i18n/index";
import { useSubscriptionStore, type SubscriptionGroup } from "../../store/useSubscriptionStore";
import { GroupsDialog } from "./GroupsDialog";

vi.mock("../../lib/api/db", () => ({ getSetting: vi.fn(async () => null), setSetting: vi.fn(async () => {}) }));

let root: Root;
let host: HTMLDivElement;

function Harness() {
  const store = useSubscriptionStore();
  const [editing, setEditing] = useState<SubscriptionGroup | null>(null);
  return createElement(GroupsDialog, {
    groups: store.subscriptionGroups,
    channels: [],
    editingGroup: editing,
    onEdit: setEditing,
    onClose: () => {},
    onCreate: store.createSubscriptionGroup,
    onUpdate: store.updateSubscriptionGroup,
    onDelete: (name) => void store.deleteSubscriptionGroup(name),
    onPlace: store.placeSubscriptionGroup,
  });
}

const buttons = () => [...document.querySelectorAll("button")];
const button = (label: string) => {
  const found = buttons().find((el) => (el.getAttribute("aria-label") ?? el.textContent)?.trim() === label);
  if (!found) throw new Error(`no button ${label}`);
  return found;
};
const click = (label: string) => act(async () => button(label).click());
const typeName = (value: string) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>(`input[placeholder="${getString("subscriptions_groups_name")}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const places = () => useSubscriptionStore.getState().subscriptionGroups.map((group) => [group.name, group.parent ?? null]);

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useSubscriptionStore.setState({ subscriptionGroups: [] });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(Harness)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("GroupsDialog", () => {
  it("tells screen readers it is the Manage Groups dialog", () => {
    const dialog = host.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.getAttribute("aria-label")).toBe(getString("subscriptions_groups_manage"));
  });

  it("makes a group without channels, then one inside it from its menu", async () => {
    await typeName("Science");
    await click(getString("subscriptions_groups_create"));
    await click(getString("more_options"));
    await click(getString("subscriptions_groups_new_subgroup"));
    await typeName("Physics");
    await click(getString("subscriptions_groups_create"));
    expect(places()).toEqual([["Science", null], ["Physics", "Science"]]);

    await click(getString("subscriptions_groups_hide_subgroups", "Science"));
    expect(host.textContent).not.toContain("Physics");
    await click(getString("subscriptions_groups_show_subgroups", "Science"));
    expect(host.textContent).toContain("Physics");
  });

  it("won't save a name another group has", async () => {
    await typeName("Science");
    await click(getString("subscriptions_groups_create"));
    await typeName("Science ");
    expect(button(getString("subscriptions_groups_create")).disabled).toBe(true);
    expect(host.querySelector("[role=alert]")?.textContent).toBe(getString("subscriptions_groups_name_taken"));
  });
});
