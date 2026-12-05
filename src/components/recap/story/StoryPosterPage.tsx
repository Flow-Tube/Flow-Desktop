import { Copy, Download } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import type { PosterHandle } from "../../../lib/recap/useRecapPoster";
import { Button } from "../../ui/Button";
import { Body, Column, Headline, Label, Reveal, Split } from "./StoryType";

interface StoryPosterPageProps {
  periodLabel: string;
  poster: PosterHandle;
  /** In place of "Your <period>, in one card". */
  headline?: string;
}

const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** The story's last page: the period in one card, to save or copy. */
export function StoryPosterPage({ periodLabel, poster, headline }: StoryPosterPageProps) {
  const { previewUrl, failed, save, copy } = poster;
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{periodLabel}</Label>
        <Headline delay={200}>{headline ?? getString("recap_story_summary", periodLabel)}</Headline>
        <Body delay={290}>{getString("recap_story_summary_body")}</Body>
        <Reveal delay={440}>
          {/* Its buttons act on their own without stepping or holding the story. */}
          <span className="flex gap-2 pt-2" onPointerDown={stop} onPointerUp={stop} onClick={stop}>
            <Button variant="primary" size="sm" disabled={!previewUrl} onClick={() => void save()}>
              <Download size={14} />
              {getString("recap_story_save")}
            </Button>
            <Button variant="secondary" size="sm" disabled={!previewUrl} onClick={() => void copy()}>
              <Copy size={14} />
              {getString("recap_story_copy")}
            </Button>
          </span>
        </Reveal>
      </Column>
      <Reveal delay={260} className="justify-self-center">
        <span className="flex h-[min(70vh,calc(100vh-12rem))] w-[calc(min(70vh,calc(100vh-12rem))*9/16)] items-center justify-center overflow-hidden rounded-2xl bg-surface-container-high">
          {previewUrl ? (
            <img src={previewUrl} alt={getString("recap_story_summary", periodLabel)} className="h-full w-full object-contain" />
          ) : (
            <span className="max-w-40 p-4 text-center text-sm text-on-surface-variant">
              {getString(failed ? "recap_story_poster_failed" : "recap_story_poster_loading")}
            </span>
          )}
        </span>
      </Reveal>
    </Split>
  );
}
