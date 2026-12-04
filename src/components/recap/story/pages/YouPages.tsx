import type { RecapSummary } from "../../../../lib/api/recap";
import { APP_LOCALE, getPlural, getString } from "../../../../lib/i18n/index";
import { dayLabel, deltaLabel, INSIGHT_LABELS, scopeOf, spentTimeLabel } from "../../../../lib/recap/recapFormat";
import { CalendarChart } from "../../charts/CalendarChart";
import { ClockChart } from "../../charts/ClockChart";
import { at, Body, Column, Figure, Headline, Label, Reveal, Rule, Split, StoryTile } from "../StoryType";

/** Insights the closing tiles show. */
const STANDOUT = 3;

export function IntroPage({ summary, periodLabel }: { summary: RecapSummary; periodLabel: string }) {
  const { video, music, combined } = summary;
  return (
    <Column centered>
      <Label delay={140}>{getString("recap_title")}</Label>
      <Headline delay={200}>{getString("recap_story_intro", periodLabel)}</Headline>
      <Figure delay={320} size="hero">{spentTimeLabel(combined.totalMs)}</Figure>
      {summary.previousTotalMs !== null && summary.previousTotalMs > 0 && (
        <Reveal delay={480} className="story-figure story-size-m text-primary">
          {deltaLabel(combined.totalMs, summary.previousTotalMs)}
        </Reveal>
      )}
      <Label delay={540}>{getPlural("recap_story_intro_body", combined.activeDays)}</Label>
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

/** Weekday names, Monday first, as the backend counts them. */
const weekdayNames = () =>
  Array.from({ length: 7 }, (_, index) => new Date(2026, 5, 1 + index).toLocaleDateString(APP_LOCALE, { weekday: "short" }));

/** The longest streak and the busiest day, with how the week and the month spread out. */
export function WeekPage({ summary, period }: { summary: RecapSummary; period: string }) {
  const { combined } = summary;
  const peak = Math.max(...combined.weekdayCounts, 0);
  const names = weekdayNames();
  return (
    <Split media="end">
      <Column>
        <Label delay={140}>{getString("recap_story_week")}</Label>
        <Figure delay={220}>{getPlural("recap_days", combined.longestStreak)}</Figure>
        <Label delay={300}>{getString("recap_story_streak")}</Label>
        {combined.busiestDay && (
          <Body delay={340}>{getString("recap_story_streak_body", dayLabel(combined.busiestDay[0]), spentTimeLabel(combined.busiestDay[1]))}</Body>
        )}
        <Rule delay={380} className="w-full max-w-lg" />
        {peak > 0 && (
          <div role="img" aria-label={getString("recap_weekdays_title")} className="flex h-[clamp(6rem,22vmin,12rem)] items-end gap-3">
            {combined.weekdayCounts.map((count, index) => (
              <div key={index} className="flex h-full flex-col items-center justify-end gap-2.5">
                <i
                  className={`story-grow block w-[clamp(1.5rem,4.5vmin,2.75rem)] rounded-t-xl rounded-b ${count === peak ? "bg-primary" : "bg-primary/40"}`}
                  style={{ height: `${Math.max((count / peak) * 100, 2)}%`, ...at(460 + index * 50) }}
                />
                <span className="story-label text-on-surface-variant">{names[index]}</span>
              </div>
            ))}
          </div>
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

/** Every insight after the first as a tile of its own. */
export function StandoutPage({ summary }: { summary: RecapSummary }) {
  const insights = summary.insights.slice(0, STANDOUT);
  return (
    <Column>
      <Label delay={140}>{getString("recap_insights_title")}</Label>
      <Rule delay={220} className="w-full" />
      <div className="grid w-full gap-4 md:grid-cols-3">
        {insights.map((insight, index) => (
          <Reveal key={insight} delay={360 + index * 110}>
            <span className="flex h-full min-h-[clamp(9rem,26vmin,15rem)] flex-col gap-3 rounded-3xl bg-surface-container-high p-7 text-start">
              <span className="story-label text-on-surface-variant">{String(index + 1).padStart(2, "0")}</span>
              <span className="story-headline story-size-m text-on-surface">{getString(INSIGHT_LABELS[insight][0])}</span>
              <span className="text-lg text-on-surface-variant">{getString(INSIGHT_LABELS[insight][1])}</span>
            </span>
          </Reveal>
        ))}
      </div>
    </Column>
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
