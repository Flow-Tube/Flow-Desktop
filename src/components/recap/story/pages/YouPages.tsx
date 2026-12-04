import type { RecapSummary } from "../../../../lib/api/recap";
import { getPlural, getString } from "../../../../lib/i18n/index";
import { dayLabel, INSIGHT_LABELS, scopeOf, spentTimeLabel } from "../../../../lib/recap/recapFormat";
import { useCountUp } from "../../../../lib/recap/useCountUp";
import { CalendarChart } from "../../charts/CalendarChart";
import { ClockChart } from "../../charts/ClockChart";
import { at, Body, Column, Figure, Headline, Label, Reveal, Rule, Split, StoryTile } from "../StoryType";

/** A length of time that counts up as its page lands. */
function HeroTime({ delay, ms }: { delay: number; ms: number }) {
  return (
    <Figure delay={delay} size="hero">
      {spentTimeLabel(useCountUp(ms))}
    </Figure>
  );
}

export function IntroPage({ summary, periodLabel }: { summary: RecapSummary; periodLabel: string }) {
  const { video, music, combined } = summary;
  return (
    <Column centered>
      <Label delay={140}>{getString("recap_title")}</Label>
      <Headline delay={200}>{getString("recap_story_intro", periodLabel)}</Headline>
      <HeroTime delay={320} ms={combined.totalMs} />
      <Label delay={520}>{getPlural("recap_story_intro_body", combined.activeDays)}</Label>
      <div className="mt-2 flex flex-wrap justify-center gap-4">
        {video.views > 0 && <StoryTile delay={640} value={video.views} label={getString("recap_views")} />}
        {music.plays > 0 && <StoryTile delay={710} value={music.plays} label={getString("recap_plays")} />}
        <StoryTile delay={780} value={combined.longestStreak} label={getString("recap_streak")} />
      </div>
    </Column>
  );
}

export function ClockPage({ summary }: { summary: RecapSummary }) {
  const insight = summary.insights[0];
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("recap_story_clock")}</Label>
        {insight && (
          <>
            <Headline delay={200} size="xl">{getString(INSIGHT_LABELS[insight][0])}</Headline>
            <Body delay={290}>{getString(INSIGHT_LABELS[insight][1])}</Body>
          </>
        )}
        <Rule delay={360} className="w-full max-w-md" />
      </Column>
      <div className="story-dial w-[min(54vmin,480px)] justify-self-center [&_svg]:max-w-none">
        <ClockChart hourCounts={summary.combined.hourCounts} ariaLabel={getString("recap_clock_subtitle")} />
      </div>
    </Split>
  );
}

export function StreakPage({ summary, period }: { summary: RecapSummary; period: string }) {
  const { combined } = summary;
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("recap_story_streak")}</Label>
        <Figure delay={220}>{getPlural("recap_days", combined.longestStreak)}</Figure>
        {combined.busiestDay && (
          <Body delay={320}>{getString("recap_story_streak_body", dayLabel(combined.busiestDay[0]), spentTimeLabel(combined.busiestDay[1]))}</Body>
        )}
      </Column>
      {scopeOf(period) === "month" && (
        <Reveal delay={400} className="w-[min(46vmin,360px)] justify-self-center">
          <CalendarChart month={period} dayMs={combined.dayMs} ariaLabel={getString("recap_calendar_title")} />
        </Reveal>
      )}
    </Split>
  );
}

interface Format {
  label: string;
  ms: number;
  /** Background for the bar and its swatch. */
  fill: string;
}

function formats(summary: RecapSummary): Format[] {
  const { formatMs } = summary.video;
  return [
    { label: getString("recap_format_long"), ms: formatMs.LONG ?? 0, fill: "bg-primary" },
    { label: getString("recap_format_shorts"), ms: formatMs.SHORT ?? 0, fill: "bg-primary/65" },
    { label: getString("recap_format_live"), ms: formatMs.LIVE ?? 0, fill: "bg-primary/35" },
    { label: getString("recap_format_music"), ms: summary.music.activity.totalMs, fill: "bg-on-surface-variant" },
  ].filter((format) => format.ms > 0);
}

/** Where the time went, as one bar split by format, each part drawn in turn. */
export function FormatsPage({ summary }: { summary: RecapSummary }) {
  const parts = formats(summary);
  return (
    <Column>
      <Label delay={140}>{getString("recap_story_formats")}</Label>
      <div
        role="img"
        aria-label={parts.map((part) => `${part.label} ${spentTimeLabel(part.ms)}`).join(", ")}
        className="mt-2 flex h-[clamp(3rem,11vmin,6rem)] w-full gap-1.5"
      >
        {parts.map((part, index) => (
          <i key={part.label} className={`story-draw block min-w-2 rounded-2xl ${part.fill}`} style={{ flexGrow: part.ms, ...at(360 + index * 90) }} />
        ))}
      </div>
      <div className="grid w-full grid-cols-2 gap-5 md:grid-cols-4">
        {parts.map((part, index) => (
          <div key={part.label} className="flex flex-col gap-1.5">
            <Label delay={600 + index * 70}>
              <span className={`me-2 inline-block h-3 w-3 rounded ${part.fill}`} />
              {part.label}
            </Label>
            <Figure delay={640 + index * 70} size="m">{spentTimeLabel(part.ms)}</Figure>
          </div>
        ))}
      </div>
    </Column>
  );
}
