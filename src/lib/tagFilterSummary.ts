import { joinIsolated } from "./direction";
import { getString } from "./i18n/index";
import { FILTER_ROLES, type TagFilter } from "./subscriptionTagFilter";

const ROLE_STRINGS = { any: "subscriptions_filter_any_of", all: "subscriptions_filter_all_of", none: "subscriptions_filter_none_of" } as const;

/** The filter in words, such as "Any of Physics, Maths · All of Research". Empty for no filter. */
export function filterSummary(filter: TagFilter): string {
  const parts = FILTER_ROLES.flatMap((role) =>
    filter[role].length > 0 ? [getString(ROLE_STRINGS[role], joinIsolated(filter[role].map((term) => term.name), ", "))] : [],
  );
  return joinIsolated(parts, " · ");
}
