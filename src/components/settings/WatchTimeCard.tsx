import { useState } from "react";

import { APP_LOCALE, getString } from "../../lib/i18n/index";
import { localDate, spentTimeLabel } from "../../lib/recap/recapFormat";
import {
  combinedDays,
  useWatchTimeWeek,
  weekIsEstimated,
  weekSeries,
  weekTotals,
  type WeekSeries,
} from "../../lib/wellbeing/useWatchTimeWeek";
import { BarStrip } from "../recap/charts/BarStrip";
import { Button } from "../ui/Button";

/** This device, then each linked device: the same order as `weekSeries`. */
const SERIES_COLORS = [
  { fill: "fill-primary", swatch: "bg-primary" },
  { fill: "fill-primary/50", swatch: "bg-primary/50" },
  { fill: "fill-chrome-neutral-400", swatch: "bg-chrome-neutral-400" },
];

function dayName(day: string, days: string[]): string {
  const index = days.indexOf(day);
  if (index === days.length - 1) return getString("time_today");
  if (index === days.length - 2) return getString("time_yesterday");
  return localDate(day).toLocaleDateString(APP_LOCALE, { weekday: "long" });
}

function DeviceLegend({ series, day }: { series: WeekSeries[]; day: number }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
      {series.map((item, index) => (
        <li key={item.name} className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-sm ${SERIES_COLORS[index]?.swatch ?? ""}`} />
          <span className="text-on-surface-variant">{item.name}</span>
          <span className="tabular-nums text-on-surface">{spentTimeLabel(item.values[day] ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The daily average over the last week, above one bar per day. Today's bar stands out. Choosing a
 * bar shows that day's time instead of the average, and choosing it again goes back. With linked
 * devices, each bar is split by device and a legend gives each one's time on the day in view.
 */
export function WatchTimeCard() {
  const { week, failed, retry } = useWatchTimeWeek();
  const [selected, setSelected] = useState<number | null>(null);

  if (failed) {
    return (
      <div className="flex items-center justify-between px-5 py-4">
        <span className="text-sm text-on-surface-variant">{getString("watch_time_failed")}</span>
        <Button variant="secondary" size="sm" onClick={retry}>{getString("retry")}</Button>
      </div>
    );
  }
  if (!week) {
    return <div className="h-64 animate-pulse" />;
  }

  const series = weekSeries(week, getString("watch_time_this_device"), getString("watch_time_other_devices"));
  const linked = series.length > 1;
  const days = combinedDays(week, series);
  const dates = days.map(([day]) => day);
  const values = days.map(([, ms]) => ms);
  const { total, dailyAverage, empty } = weekTotals(days);
  const chosen = selected !== null ? days[selected] : undefined;
  const inView = selected ?? values.length - 1;
  const names = dates.map((day) => localDate(day).toLocaleDateString(APP_LOCALE, { weekday: "short" }));
  const spoken = (index: number) => {
    const day = `${dayName(dates[index]!, dates)} ${spentTimeLabel(values[index] ?? 0)}`;
    if (!linked) return day;
    return `${day} (${series.map((item) => `${item.name} ${spentTimeLabel(item.values[index] ?? 0)}`).join(", ")})`;
  };

  return (
    <div className="flex flex-col gap-1 px-5 py-4">
      <div className="text-sm text-on-surface-variant">
        {chosen ? dayName(chosen[0], dates) : getString("daily_average_label")}
      </div>
      <div className="text-3xl font-bold tabular-nums tracking-tight text-on-surface">
        {spentTimeLabel(chosen ? chosen[1] : dailyAverage)}
      </div>
      <div className="mb-3 text-sm tabular-nums text-on-surface-variant">
        {getString("settings_watch_time_week_total", spentTimeLabel(total))}
      </div>
      {empty ? (
        <div className="flex h-32 items-center justify-center text-sm text-on-surface-variant">{getString("no_watch_data")}</div>
      ) : (
        <>
          <BarStrip
            values={values}
            stacks={linked ? series.map((item, index) => ({ values: item.values, fill: SERIES_COLORS[index]?.fill ?? "" })) : undefined}
            labels={dates.map((day) => dayName(day, dates))}
            axis={names}
            highlight={inView}
            format={spentTimeLabel}
            ariaLabel={dates.map((_, index) => spoken(index)).join(", ")}
            onSelect={(index) => setSelected((current) => (current === index ? null : index))}
          />
          {linked && <DeviceLegend series={series} day={inView} />}
        </>
      )}
      {weekIsEstimated(week) && <p className="text-xs text-on-surface-variant">{getString("stats_disclaimer")}</p>}
    </div>
  );
}
