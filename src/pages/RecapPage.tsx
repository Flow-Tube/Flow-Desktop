import { BookOpen, ChartNoAxesColumn, Info } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { Button } from "../components/ui/Button";
import { RecapControls } from "../components/recap/RecapControls";
import { RecapStory } from "../components/recap/story/RecapStory";
import { TitlesRecapCards } from "../components/recap/TitlesRecapCards";
import {
  DiscoveriesCard,
  FormatsCard,
  HistoryCard,
  LibraryCard,
  MusicRankCards,
  PassedOnCard,
  SponsorCard,
  VideoRankCards,
} from "../components/recap/RecapListCards";
import {
  CalendarCard,
  ClockCard,
  InsightsCard,
  OverviewCard,
  TimeCard,
  WeekdayCard,
} from "../components/recap/RecapOverviewCards";
import { getString } from "../lib/i18n/index";
import { ALL_TIME, dateLabel, isEmptySummary, scopeOf } from "../lib/recap/recapFormat";
import { useRecap, type RecapState } from "../lib/recap/useRecap";
import { useRecapLinks } from "../lib/recap/useRecapLinks";
import { loadStoryFonts } from "../lib/recap/storyFonts";
import type { VideoSummary } from "../types/video";
import { useMusicEnabled } from "../lib/useMusicContent";
import { SETTINGS } from "../lib/settings/schema";
import { useBoolPref } from "../lib/usePreference";
import { useTitlesRecap } from "../lib/titles/useTitles";

function EmptyPanel({ title, body }: { title: string; body?: string }) {
  return (
    <div className="col-span-12 flex flex-col items-center gap-3 rounded-3xl surface-panel px-6 py-16 text-center">
      <ChartNoAxesColumn className="h-8 w-8 text-chrome-neutral-400" />
      <h2 className="text-base font-medium text-on-surface">{title}</h2>
      {body && <p className="max-w-md text-sm text-on-surface-variant">{body}</p>}
    </div>
  );
}

function LoadingCards() {
  const spans = ["col-span-12 h-36", "col-span-12 lg:col-span-8 h-64", "col-span-12 lg:col-span-4 h-64", "col-span-12 md:col-span-6 h-64", "col-span-12 md:col-span-6 h-64"];
  return (
    <>
      {spans.map((span, index) => (
        <div key={index} className={`${span} animate-pulse rounded-2xl surface-panel`} />
      ))}
    </>
  );
}

function RecapCards({ recap, onPlay }: { recap: RecapState; onPlay: (video: VideoSummary) => void }) {
  const open = useRecapLinks(onPlay);
  const musicEnabled = useMusicEnabled();
  const [storyOpen, setStoryOpen] = useState(false);
  const { summary, period, source, index } = recap;
  if (!summary || !index || source === "TITLES") return null;
  if (isEmptySummary(summary)) return <EmptyPanel title={getString("recap_period_empty")} />;

  const showVideo = source !== "MUSIC" && (summary.video.views > 0 || summary.video.activity.totalMs > 0);
  const showMusic = musicEnabled && source !== "VIDEO" && (summary.music.plays > 0 || summary.music.activity.totalMs > 0);
  const video = showVideo ? summary.video : null;
  const music = showMusic ? summary.music : null;
  const activity = summary.combined;
  const hasInsights = summary.insights.length > 0;
  const allTime = scopeOf(period) === "all";

  return (
    <>
      {summary.estimated && (
        <p className="col-span-12 flex items-start gap-2 text-sm text-on-surface-variant">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {getString("recap_estimate_note", dateLabel(index.startedAt))}
        </p>
      )}
      <OverviewCard
        summary={summary}
        activity={activity}
        source={source}
        action={
          !allTime && (
            <Button variant="primary" size="md" onClick={() => setStoryOpen(true)}>
              <BookOpen size={16} />
              {getString("recap_play_story")}
            </Button>
          )
        }
      />
      {storyOpen && <RecapStory summary={summary} period={period} onClose={() => setStoryOpen(false)} />}
      <TimeCard period={period} activity={activity} span={hasInsights ? "col-span-12 lg:col-span-8" : "col-span-12"} />
      {hasInsights && <InsightsCard summary={summary} />}
      <ClockCard activity={activity} />
      {scopeOf(period) === "month" && <CalendarCard month={period} activity={activity} />}
      <WeekdayCard activity={activity} />
      {video && <VideoRankCards video={video} onOpen={open} />}
      {music && <MusicRankCards music={music} onOpen={open} />}
      <FormatsCard video={video} music={music} />
      <DiscoveriesCard video={video} music={music} />
      <PassedOnCard video={video} music={music} onOpen={open} />
      {video && <LibraryCard video={video} />}
      {video && video.sponsorSavedMs > 0 && <SponsorCard video={video} />}
      {allTime && source !== "MUSIC" && index.historyChannels.length > 0 && (
        <HistoryCard channels={index.historyChannels} onOpen={open} />
      )}
    </>
  );
}

/** Movies & TV for the period picked, with its own months to pick from. */
function TitlesView({ recap, period }: { recap: RecapState; period: string }) {
  const titles = useTitlesRecap(period);
  const months = titles.data?.months ?? [];
  const controls = (
    <RecapControls months={months} period={period} source="TITLES" titles onPeriod={recap.selectPeriod} onSource={recap.selectSource} />
  );
  if (titles.error && !titles.data) {
    return (
      <>
        {controls}
        <div className="col-span-12 flex flex-col items-center gap-3 rounded-3xl surface-panel px-6 py-16 text-center">
          <h2 className="text-base font-medium text-on-surface">{getString("recap_load_failed")}</h2>
          <Button variant="secondary" size="sm" onClick={titles.reload}>{getString("retry")}</Button>
        </div>
      </>
    );
  }
  if (!titles.data) return <LoadingCards />;
  if (months.length === 0) {
    return <EmptyPanel title={getString("titles_recap_empty_title")} body={getString("titles_recap_empty_body")} />;
  }
  return (
    <>
      {controls}
      {titles.data.activity.totalMs > 0 || titles.data.movies + titles.data.episodes > 0 ? (
        <TitlesRecapCards recap={titles.data} period={period} />
      ) : (
        <EmptyPanel title={getString("recap_period_empty")} />
      )}
    </>
  );
}

/** What was watched and listened to, month by month. Nothing here uses the network but portraits. */
export default function RecapPage({ onPlay }: { onPlay: (video: VideoSummary) => void }) {
  const [params] = useSearchParams();
  const [titlesOn] = useBoolPref(SETTINGS.TITLES_ENABLED, false);
  const recap = useRecap(params.get("period"), titlesOn);
  const months = recap.index?.months.map(([month]) => month) ?? [];
  const firstLoad = recap.loading && !recap.summary;
  // The story and its card use bundled faces; fetching them now means they're ready when it opens.
  useEffect(() => void loadStoryFonts(), []);

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6 px-6 pb-12 pt-8 md:px-8">
      <header>
        <h1 className="text-4xl font-bold tracking-tight text-chrome-neutral-100">{getString("recap_title")}</h1>
        <p className="mt-2 text-sm text-chrome-neutral-400">{getString("recap_summary")}</p>
      </header>
      <div className="grid grid-cols-12 gap-4">
        {recap.error ? (
          <div className="col-span-12 flex flex-col items-center gap-3 rounded-3xl surface-panel px-6 py-16 text-center">
            <h2 className="text-base font-medium text-on-surface">{getString("recap_load_failed")}</h2>
            <Button variant="secondary" size="sm" onClick={recap.retry}>{getString("retry")}</Button>
          </div>
        ) : !recap.index ? (
          <LoadingCards />
        ) : recap.source === "TITLES" ? (
          <TitlesView recap={recap} period={recap.period || ALL_TIME} />
        ) : firstLoad && months.length > 0 ? (
          <LoadingCards />
        ) : months.length === 0 ? (
          <>
            {titlesOn && (
              <RecapControls months={months} period={ALL_TIME} source={recap.source} titles onPeriod={recap.selectPeriod} onSource={recap.selectSource} />
            )}
            <EmptyPanel title={getString("recap_empty_title")} body={getString("recap_empty_body")} />
          </>
        ) : (
          <>
            <RecapControls
              months={months}
              period={recap.period}
              source={recap.source}
              titles={titlesOn}
              onPeriod={recap.selectPeriod}
              onSource={recap.selectSource}
            />
            <RecapCards recap={recap} onPlay={onPlay} />
          </>
        )}
      </div>
    </div>
  );
}
