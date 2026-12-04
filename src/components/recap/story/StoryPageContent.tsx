import type { RecapSummary } from "../../../lib/api/recap";
import type { StoryPage } from "../../../lib/recap/storyPages";
import type { useRecapPoster } from "../../../lib/recap/useRecapPoster";
import { SongsPage, TopArtistPage } from "./pages/MusicPages";
import { NewToYouPage, OnRepeatPage, PassedOnPage, SponsorPage, TopChannelPage, TopicsPage } from "./pages/WatchPages";
import { ClockPage, FormatsPage, IntroPage, StreakPage } from "./pages/YouPages";
import { StoryPosterPage } from "./StoryPosterPage";

const MIN_REPEAT = 2;
const MORE_REPEATS = 2;

interface StoryPageContentProps {
  page: StoryPage;
  summary: RecapSummary;
  period: string;
  periodLabel: string;
  poster: ReturnType<typeof useRecapPoster>;
}

/** The words, figures and pictures of one story page. */
export function StoryPageContent({ page, summary, period, periodLabel, poster }: StoryPageContentProps) {
  switch (page.kind) {
    case "intro":
      return <IntroPage summary={summary} periodLabel={periodLabel} />;
    case "topChannel":
      return <TopChannelPage channel={page.channel} runnersUp={page.runnersUp} />;
    case "onRepeat": {
      const more = summary.video.topVideos.slice(1, 1 + MORE_REPEATS).filter((video) => video.count >= MIN_REPEAT);
      return <OnRepeatPage video={page.video} more={more} />;
    }
    case "topics":
      return <TopicsPage summary={summary} />;
    case "clock":
      return <ClockPage summary={summary} />;
    case "streak":
      return <StreakPage summary={summary} period={period} />;
    case "topArtist":
      return <TopArtistPage artist={page.artist} sharePercent={page.sharePercent} />;
    case "songs":
      return <SongsPage summary={summary} />;
    case "newToYou":
      return <NewToYouPage summary={summary} />;
    case "passedOn":
      return <PassedOnPage summary={summary} />;
    case "formats":
      return <FormatsPage summary={summary} />;
    case "sponsor":
      return <SponsorPage summary={summary} />;
    case "summary":
      return <StoryPosterPage periodLabel={periodLabel} poster={poster} />;
  }
}
