import { useNavigate } from "react-router-dom";

import { getString } from "../../../lib/i18n/index";
import { Chip } from "../../ui/Chip";

/** TMDB keywords; each opens the titles tagged with it. */
export function KeywordChips({ keywords }: { keywords: Array<{ id: number; name: string }> }) {
  const navigate = useNavigate();
  if (keywords.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-chrome-neutral-400">{getString("titles_keywords")}</h3>
      <div className="flex flex-wrap gap-2">
        {keywords.map((keyword) => (
          <Chip key={keyword.id} dir="auto" onClick={() => navigate(`/titles/browse/keyword:${keyword.id}`)}>
            {keyword.name}
          </Chip>
        ))}
      </div>
    </div>
  );
}
