import { Clapperboard, PlaySquare } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { getString } from "../../../lib/i18n/index";
import { scopeSwitchPath } from "../../../lib/titles/searchScope";
import { SegmentedControl } from "../../ui/SegmentedControl";

export type SearchScope = "youtube" | "titles";

/** The same words searched on the other side, without typing them again. */
export function SearchScopeToggle({ scope, query }: { scope: SearchScope; query: string }) {
  const navigate = useNavigate();
  return (
    <SegmentedControl<SearchScope>
      iconOnly
      label={getString("titles_search_scope_label")}
      value={scope}
      options={[
        { value: "youtube", label: getString("titles_search_youtube"), icon: <PlaySquare className="h-4 w-4" aria-hidden="true" /> },
        { value: "titles", label: getString("titles_search_scope"), icon: <Clapperboard className="h-4 w-4" aria-hidden="true" /> },
      ]}
      onChange={(next) => navigate(scopeSwitchPath(query, next), { replace: true })}
    />
  );
}
