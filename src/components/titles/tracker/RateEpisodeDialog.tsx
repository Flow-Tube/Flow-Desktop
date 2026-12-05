import type { TitleKind } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { starsOf } from "../../../lib/titles/diary";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { Button } from "../../ui/Button";
import { InfoDialog } from "../../ui/InfoDialog";
import { StarRating } from "../../ui/StarRating";

interface RateEpisodeDialogProps {
  kind: TitleKind;
  tmdb: number;
  mediaId: string;
  name: string;
  onClose: () => void;
}

/** One episode's own rating, saved as it changes. */
export function RateEpisodeDialog({ kind, tmdb, mediaId, name, onClose }: RateEpisodeDialogProps) {
  const rating = useTitlesStore((s) => s.progress[`${kind}:${tmdb}`]?.find((row) => row.mediaId === mediaId)?.rating ?? null);
  const rateProgress = useTitlesStore((s) => s.rateProgress);
  return (
    <InfoDialog title={getString("titles_rate_episode")} closeLabel={getString("close")} onClose={onClose} footer={<Button onClick={onClose}>{getString("close")}</Button>}>
      <div className="flex flex-col items-center gap-4 py-2">
        <p dir="auto" className="text-center font-medium text-chrome-neutral-100">{name}</p>
        <StarRating
          value={rating}
          onChange={(value) => void rateProgress(kind, tmdb, mediaId, value)}
          label={getString("titles_your_rating")}
          valueText={rating ? getString("titles_stars", starsOf(rating)) : getString("titles_not_rated")}
        />
      </div>
    </InfoDialog>
  );
}
