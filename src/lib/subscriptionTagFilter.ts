import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import type { ChannelTag } from "./subscriptionTags";
import { branchOf, groupTree } from "./subscriptionGroupTree";

/** A tag, or a group with every group inside it, that a filter asks about. */
export interface FilterTerm {
  kind: "tag" | "group";
  name: string;
}

/** What a term asks of a channel: to be in it, or in at least one Any term (any), in every All term (all), or in none of them (none). */
export type FilterRole = "any" | "all" | "none";

export const FILTER_ROLES: readonly FilterRole[] = ["any", "all", "none"];

/** Which channels Subscriptions shows: each term in at most one role. Empty shows them all. */
export type TagFilter = Record<FilterRole, FilterTerm[]>;

export const EMPTY_FILTER: TagFilter = { any: [], all: [], none: [] };

const sameTerm = (a: FilterTerm, b: FilterTerm) => a.kind === b.kind && a.name === b.name;

const readTerms = (value: unknown): FilterTerm[] =>
  Array.isArray(value)
    ? value.filter(
      (term): term is FilterTerm =>
        typeof term === "object" && term !== null
        && (term.kind === "tag" || term.kind === "group")
        && typeof term.name === "string" && term.name !== "",
    ).map(({ kind, name }) => ({ kind, name }))
    : [];

/** A filter read back from storage. Anything unreadable is left out, and a term in two roles keeps the first. */
export function parseTagFilter(raw: string | undefined): TagFilter {
  if (!raw) return EMPTY_FILTER;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_FILTER;
  }
  if (typeof parsed !== "object" || parsed === null) return EMPTY_FILTER;
  const record = parsed as Record<string, unknown>;
  return FILTER_ROLES.reduce<TagFilter>(
    (filter, role) => readTerms(record[role]).reduce((next, term) => (roleOf(next, term) ? next : withRole(next, term, role)), filter),
    EMPTY_FILTER,
  );
}

export const isEmptyFilter = (filter: TagFilter): boolean => FILTER_ROLES.every((role) => filter[role].length === 0);

export const filterToStorage = (filter: TagFilter): string => (isEmptyFilter(filter) ? "" : JSON.stringify(filter));

export function roleOf(filter: TagFilter, term: FilterTerm): FilterRole | null {
  return FILTER_ROLES.find((role) => filter[role].some((other) => sameTerm(other, term))) ?? null;
}

/** The filter with `term` in `role`, or out of it with null. */
export function withRole(filter: TagFilter, term: FilterTerm, role: FilterRole | null): TagFilter {
  const without = FILTER_ROLES.reduce<TagFilter>(
    (next, each) => ({ ...next, [each]: filter[each].filter((other) => !sameTerm(other, term)) }),
    EMPTY_FILTER,
  );
  return role ? { ...without, [role]: [...without[role], { kind: term.kind, name: term.name }] } : without;
}

/** The filter after a tag or group was renamed, or removed when `name` is null. */
export function renameTerm(filter: TagFilter, kind: FilterTerm["kind"], oldName: string, name: string | null): TagFilter {
  const old: FilterTerm = { kind, name: oldName };
  const role = roleOf(filter, old);
  if (!role) return filter;
  const without = withRole(filter, old, null);
  return name === null ? without : withRole(without, { kind, name }, role);
}

/** The terms of a filter, in role order. */
export const filterTerms = (filter: TagFilter): FilterTerm[] => FILTER_ROLES.flatMap((role) => filter[role]);

export interface FilterSources {
  tags: readonly ChannelTag[];
  groups: readonly SubscriptionGroup[];
}

/** The channels of each term that still exists. A term whose tag or group is gone asks nothing. */
function termChannels(filter: TagFilter, { tags, groups }: FilterSources): (term: FilterTerm) => ReadonlySet<string> | null {
  const tagChannels = new Map(tags.map((tag) => [tag.name, new Set(tag.channelIds)]));
  const usesGroups = filterTerms(filter).some((term) => term.kind === "group");
  const rows = usesGroups ? groupTree(groups) : [];
  const groupChannels = new Map<string, ReadonlySet<string> | null>();
  return (term) => {
    if (term.kind === "tag") return tagChannels.get(term.name) ?? null;
    if (!groupChannels.has(term.name)) {
      const branch = branchOf(rows, term.name);
      groupChannels.set(term.name, branch.length > 0 ? new Set(branch.flatMap((row) => row.group.channelIds)) : null);
    }
    return groupChannels.get(term.name) ?? null;
  };
}

/** The channels in `scope` that the filter keeps, in `scope`'s order. */
export function filterChannels(filter: TagFilter, sources: FilterSources, scope: readonly string[]): string[] {
  const channelsOf = termChannels(filter, sources);
  const present = (role: FilterRole) =>
    filter[role].map(channelsOf).filter((channels): channels is ReadonlySet<string> => channels !== null);
  const any = present("any");
  const all = present("all");
  const none = present("none");
  return scope.filter(
    (id) =>
      (any.length === 0 || any.some((channels) => channels.has(id)))
      && all.every((channels) => channels.has(id))
      && !none.some((channels) => channels.has(id)),
  );
}
