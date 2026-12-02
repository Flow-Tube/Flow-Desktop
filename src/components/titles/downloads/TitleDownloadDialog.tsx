import { useEffect, useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { BadgeCheck, Clapperboard, Loader2 } from "lucide-react";

import type { RankedStream } from "../../../lib/api/mediaExt";
import { pickFolder } from "../../../lib/dialogs";
import { formatBytes } from "../../../lib/downloadOptions";
import { getPlural, getString } from "../../../lib/i18n/index";
import { SETTINGS } from "../../../lib/settings/schema";
import { defaultAudioLang, defaultQuality, defaultSubtitleLangs, downloadRequest, type DownloadTarget } from "../../../lib/titles/titleDownloadRequest";
import { useDownloadSubtitleChoices, useTitleDownloadOptions } from "../../../lib/titles/useTitleDownloadOptions";
import { useSearchOptions } from "../../../lib/titles/useSearchOptions";
import { useTitleStreams } from "../../../lib/titles/useTitleStreams";
import { languageName } from "../../../lib/titles/mediaLanguage";
import { useBoolPref, usePreference } from "../../../lib/usePreference";
import { useTitleDownloadDialogStore } from "../../../store/useTitleDownloadDialogStore";
import { useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";
import { useUiStore } from "../../../store/useUiStore";
import { Checkbox } from "../../ui/Checkbox";
import { DialogFooter, DialogFrame, DialogHeader, SectionLabel, SkeletonRows } from "../../downloads/dialog/DownloadDialogShell";
import { streamDetails, streamOrigin } from "../watch/streamDetails";

const HEIGHTS = [2160, 1080, 720, 480];
/** OpenSubtitles languages offered beside the stream's own, the viewer's first. */
const MAX_EXTRA_SUBTITLES = 6;

function RadioRow({ selected, onSelect, label, detail, end }: { selected: boolean; onSelect: () => void; label: string; detail?: string | null; end?: string | null }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      className={`grid w-full grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-3 border-t border-outline-soft px-3 py-2.5 text-start text-sm transition-colors duration-200 ease-out first:border-t-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
        selected ? "bg-surface-container" : "hover:bg-surface-container-low"
      }`}
    >
      <span aria-hidden className={`h-4 w-4 rounded-full ${selected ? "border-[5px] border-[var(--color-primary)]" : "border-[1.5px] border-chrome-neutral-500"}`} />
      <span className="min-w-0">
        <bdi className="block truncate font-medium text-chrome-neutral-100">{label}</bdi>
        {detail ? <bdi className="block truncate text-xs text-chrome-neutral-400">{detail}</bdi> : null}
      </span>
      <span className="font-mono text-xs text-chrome-neutral-400">{end ?? ""}</span>
    </button>
  );
}

function ChoiceChip({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={`h-7 rounded-full px-3 text-xs font-medium transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        on ? "bg-chrome-neutral-100 text-chrome-neutral-950" : "bg-surface-container-high text-chrome-neutral-300 hover:bg-surface-container-highest"
      }`}
    >
      {children}
    </button>
  );
}

function languageLabel(lang: string | null): string {
  return languageName(lang) ?? getString("titles_download_language_unknown");
}

function useDownloadFolder(): [string | null, (folder: string) => void] {
  const [folder, setFolder] = usePreference(SETTINGS.TITLES_DOWNLOAD_LOCATION, "");
  return [folder || null, setFolder];
}

function useStart(): (run: () => Promise<void>) => Promise<boolean> {
  const showToast = useUiStore((s) => s.showToast);
  return async (run) => {
    try {
      await run();
      showToast({ variant: "success", message: getString("titles_download_started") });
      return true;
    } catch {
      showToast({ variant: "error", message: getString("titles_download_start_failed") });
      return false;
    }
  };
}

/** Downloads one movie or episode: the best match (or the stream the player has), its quality, audio and subtitles. */
function OneTitleDialog({ target, onClose }: { target: DownloadTarget; onClose: () => void }) {
  const search = useSearchOptions();
  const [wantedHeight] = usePreference(SETTINGS.TITLES_DOWNLOAD_HEIGHT, "1080");
  const [saveSubtitles] = useBoolPref(SETTINGS.TITLES_DOWNLOAD_SUBTITLES, true);
  const [openSubtitlesOn] = useBoolPref(SETTINGS.TITLES_OPENSUBTITLES, true);
  const [folder, setFolder] = useDownloadFolder();
  const fixed = target.pick ?? null;
  const streams = useTitleStreams(fixed ? null : target.mediaId, search);
  const found = useMemo(() => (streams.update?.streams ?? []).filter((s) => s.kind !== "dash"), [streams.update]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [changing, setChanging] = useState(false);
  const streamId = fixed ? fixed.streamId : (chosen ?? found[0]?.id ?? null);
  const resolveId = fixed ? fixed.resolveId : streams.resolveId;
  const pick = resolveId !== null && streamId !== null ? { resolveId, streamId } : null;
  const { options, loading, error } = useTitleDownloadOptions(pick, folder);
  const stream: RankedStream | null = found.find((s) => s.id === streamId) ?? null;
  const external = useDownloadSubtitleChoices(target.mediaId, openSubtitlesOn);

  const [height, setHeight] = useState<number | null>(null);
  const [audio, setAudio] = useState<string | null>(null);
  const [subtitles, setSubtitles] = useState<Set<string> | null>(null);
  const [externalIds, setExternalIds] = useState<Set<string>>(new Set());
  const [starting, setStarting] = useState(false);
  const start = useStart();
  const startTitle = useTitleDownloadsStore((s) => s.start);

  useEffect(() => {
    setHeight(null);
    setAudio(null);
    setSubtitles(null);
  }, [streamId]);

  const heights = options?.qualities.map((q) => q.height).filter((h) => h > 0) ?? [];
  const shownHeight = height ?? defaultQuality(heights, Number(wantedHeight) || 1080);
  const quality = options?.qualities.find((q) => q.height === shownHeight) ?? options?.qualities[0] ?? null;
  const audioLangs = [...new Set((options?.audio ?? []).map((a) => a.lang).filter((l): l is string => !!l))];
  const shownAudio = audio ?? defaultAudioLang(audioLangs, target.audio ?? null, streams.update?.preferredAudio ?? null);
  const separateAudio = options?.audio.some((a) => a.separate && a.lang === shownAudio) ?? false;
  const subtitleLangs = [...new Set((options?.subtitles ?? []).map((s) => s.lang).filter((l): l is string => !!l))];
  const wantedSubs = defaultSubtitleLangs(streams.update?.preferredSubtitles ?? null);
  const shownSubs = subtitles ?? new Set(saveSubtitles ? subtitleLangs.filter((l) => wantedSubs.includes(l)) : []);
  const extraSubs = external
    .filter((choice) => !subtitleLangs.includes(choice.lang))
    .sort((a, b) => Number(wantedSubs.includes(b.lang)) - Number(wantedSubs.includes(a.lang)))
    .slice(0, MAX_EXTRA_SUBTITLES);
  const size = quality?.bytes ?? options?.sizeBytes ?? null;
  const tooBig = size !== null && options?.freeBytes != null && options.freeBytes < size;

  const submit = async () => {
    if (!pick) return;
    setStarting(true);
    const ok = await start(() =>
      startTitle(
        downloadRequest(target, {
          search,
          maxHeight: shownHeight ?? (Number(wantedHeight) || 1080),
          pick,
          audioLangs: shownAudio ? [shownAudio] : null,
          subtitleLangs: [...shownSubs],
          externalSubtitles: external.filter((c) => externalIds.has(c.id)).map((c) => ({ id: c.id, lang: c.lang })),
          folder,
        }),
      ),
    );
    setStarting(false);
    if (ok) onClose();
  };

  const searching = !fixed && found.length === 0 && !streams.update?.done && !streams.error;
  const nothing = !fixed && found.length === 0 && (streams.update?.done || streams.error);

  return (
    <DialogFrame onClose={onClose}>
      <DialogHeader
        artwork={target.info.still ?? target.info.poster}
        shape="landscape"
        fallbackIcon={<Clapperboard size={22} />}
        title={getString("titles_download_title", target.info.title)}
        subtitle={target.detail}
        meta={target.info.year ? String(target.info.year) : null}
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-4">
        <div className="grid gap-1.5">
          <SectionLabel>{getString("titles_download_source")}</SectionLabel>
          {searching ? (
            <p className="flex items-center gap-2 text-sm text-chrome-neutral-400">
              <Loader2 size={15} className="animate-spin" />
              {getString("titles_sources_searching")}
            </p>
          ) : nothing ? (
            <p className="text-sm text-chrome-neutral-400">{getString("titles_download_no_stream")}</p>
          ) : changing && !fixed ? (
            <div role="radiogroup" aria-label={getString("titles_download_source")} className="max-h-56 overflow-y-auto rounded-xl border border-outline-soft">
              {found.map((s) => (
                <RadioRow
                  key={s.id}
                  selected={s.id === streamId}
                  onSelect={() => {
                    setChosen(s.id);
                    setChanging(false);
                  }}
                  label={s.label}
                  detail={streamOrigin(s)}
                  end={streamDetails(s)}
                />
              ))}
            </div>
          ) : (
            <div className="surface-panel flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5 text-sm">
              <BadgeCheck size={16} className="shrink-0 text-chrome-emerald-400" />
              <span className="min-w-0 flex-1 truncate text-chrome-neutral-200">
                {fixed ? getString("titles_download_this_stream") : stream ? <bdi>{`${chosen === null ? getString("titles_download_best_match") : stream.label} · ${streamOrigin(stream)}`}</bdi> : null}
              </span>
              {!fixed && found.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setChanging(true)}
                  className="rounded-full px-2 py-0.5 text-sm font-semibold text-primary transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {getString("titles_download_change")}
                </button>
              ) : null}
            </div>
          )}
        </div>

        {pick && loading ? <SkeletonRows count={3} /> : null}
        {pick && error && !loading ? <p className="text-sm text-chrome-red-300">{getString("titles_download_options_failed")}</p> : null}

        {options && !loading ? (
          <>
            {options.qualities.length > 0 ? (
              <div className="grid gap-1.5">
                <SectionLabel>{getString("download_resolution")}</SectionLabel>
                <div role="radiogroup" aria-label={getString("download_resolution")} className="overflow-hidden rounded-xl border border-outline-soft">
                  {options.qualities.map((q) => (
                    <RadioRow
                      key={q.height}
                      selected={q.height === shownHeight}
                      onSelect={() => setHeight(q.height)}
                      label={q.height ? getString("titles_quality_height", q.height) : getString("titles_download_quality_source")}
                      end={formatBytes(q.bytes) ? `≈ ${formatBytes(q.bytes)}` : null}
                    />
                  ))}
                </div>
              </div>
            ) : null}
            {audioLangs.length > 1 ? (
              <div className="grid gap-1.5">
                <SectionLabel>{getString("download_audio_label")}</SectionLabel>
                <div className="flex flex-wrap gap-1.5">
                  {audioLangs.map((lang) => (
                    <ChoiceChip key={lang} on={lang === shownAudio} onToggle={() => setAudio(lang)}>
                      {languageLabel(lang)}
                    </ChoiceChip>
                  ))}
                </div>
                {separateAudio ? <p className="text-xs text-chrome-neutral-400">{getString("titles_download_audio_separate")}</p> : null}
              </div>
            ) : null}
            {subtitleLangs.length > 0 || extraSubs.length > 0 ? (
              <div className="grid gap-1.5">
                <SectionLabel>{getString("download_subtitles_label")}</SectionLabel>
                <div className="flex flex-wrap gap-1.5">
                  {subtitleLangs.map((lang) => (
                    <ChoiceChip
                      key={lang}
                      on={shownSubs.has(lang)}
                      onToggle={() => {
                        const next = new Set(shownSubs);
                        if (next.has(lang)) next.delete(lang);
                        else next.add(lang);
                        setSubtitles(next);
                      }}
                    >
                      {languageLabel(lang)}
                    </ChoiceChip>
                  ))}
                  {extraSubs.map((choice) => (
                      <ChoiceChip
                        key={choice.id}
                        on={externalIds.has(choice.id)}
                        onToggle={() => {
                          const next = new Set(externalIds);
                          if (next.has(choice.id)) next.delete(choice.id);
                          else next.add(choice.id);
                          setExternalIds(next);
                        }}
                      >
                        {getString("titles_download_opensubtitles", languageLabel(choice.lang))}
                      </ChoiceChip>
                    ))}
                </div>
              </div>
            ) : null}
            {tooBig ? <p className="text-sm text-chrome-red-300">{getString("titles_download_no_room", formatBytes(options.freeBytes) ?? "0")}</p> : null}
          </>
        ) : null}
      </div>
      <DialogFooter
        fileName={target.detail ? `${target.info.title} · ${target.detail}` : target.info.title}
        folder={options?.folder ?? folder ?? getString("settings_system_default_videos")}
        onChangeFolder={() =>
          void pickFolder(getString("settings_titles_download_folder")).then((path) => {
            if (path) setFolder(path);
          })
        }
        sizeLabel={formatBytes(size)}
        starting={starting}
        disabled={!pick || !options || loading || tooBig}
        onCancel={onClose}
        onSubmit={() => void submit()}
      />
    </DialogFrame>
  );
}

/** Downloads a season: one quality for all, each episode finding its own best match when its turn comes. */
function SeasonDialog({ label, artwork, targets, onClose }: { label: string; artwork: string | null; targets: DownloadTarget[]; onClose: () => void }) {
  const search = useSearchOptions();
  const [wantedHeight] = usePreference(SETTINGS.TITLES_DOWNLOAD_HEIGHT, "1080");
  const [saveSubtitlesPref] = useBoolPref(SETTINGS.TITLES_DOWNLOAD_SUBTITLES, true);
  const [folder, setFolder] = useDownloadFolder();
  const [height, setHeight] = useState(Number(wantedHeight) || 1080);
  const [subtitles, setSubtitles] = useState(saveSubtitlesPref);
  const [starting, setStarting] = useState(false);
  const start = useStart();
  const startTitle = useTitleDownloadsStore((s) => s.start);

  const submit = async () => {
    setStarting(true);
    const ok = await start(async () => {
      for (const target of targets) {
        await startTitle(downloadRequest(target, { search, maxHeight: height, subtitleLangs: subtitles ? null : [], folder }));
      }
    });
    setStarting(false);
    if (ok) onClose();
  };

  return (
    <DialogFrame onClose={onClose}>
      <DialogHeader
        artwork={artwork}
        shape="landscape"
        fallbackIcon={<Clapperboard size={22} />}
        title={getString("titles_download_title", label)}
        subtitle={getPlural("titles_episodes_count", targets.length)}
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-4">
        <div className="grid gap-1.5">
          <SectionLabel>{getString("download_resolution")}</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {HEIGHTS.map((h) => (
              <ChoiceChip key={h} on={h === height} onToggle={() => setHeight(h)}>
                {getString("titles_quality_height", h)}
              </ChoiceChip>
            ))}
          </div>
          <p className="text-xs text-chrome-neutral-400">{getString("titles_download_season_note")}</p>
        </div>
        <Checkbox checked={subtitles} onChange={setSubtitles}>
          <span className="text-sm text-chrome-neutral-200">{getString("settings_titles_download_subtitles")}</span>
        </Checkbox>
      </div>
      <DialogFooter
        fileName={label}
        folder={folder ?? getString("settings_system_default_videos")}
        onChangeFolder={() =>
          void pickFolder(getString("settings_titles_download_folder")).then((path) => {
            if (path) setFolder(path);
          })
        }
        primaryLabel={getString("titles_download_season_start", targets.length)}
        starting={starting}
        disabled={targets.length === 0}
        onCancel={onClose}
        onSubmit={() => void submit()}
      />
    </DialogFrame>
  );
}

/** The Movies & TV download dialog, opened from a title page, an episode, a season or the player. */
export function TitleDownloadDialogHost() {
  const dialog = useTitleDownloadDialogStore((s) => s.dialog);
  const close = useTitleDownloadDialogStore((s) => s.close);
  return (
    <AnimatePresence>
      {dialog?.kind === "one" ? (
        <OneTitleDialog key={dialog.target.mediaId} target={dialog.target} onClose={close} />
      ) : dialog?.kind === "season" ? (
        <SeasonDialog key={dialog.label} label={dialog.label} artwork={dialog.artwork} targets={dialog.targets} onClose={close} />
      ) : null}
    </AnimatePresence>
  );
}
