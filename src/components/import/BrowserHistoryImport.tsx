import { useEffect, useState } from 'react';
import { AlertCircle, FileText, Folder, Loader2 } from 'lucide-react';

import type { BrowserHistoryPreview, BrowserProfile } from '../../lib/api/browserHistory';
import { importReportSummary } from '../../lib/backup/otherAppImport';
import { useBrowserHistoryImport } from '../../lib/backup/useBrowserHistoryImport';
import { pickFile, pickFolder } from '../../lib/dialogs';
import { getPlural, getString } from '../../lib/i18n/index';
import { useUiStore } from '../../store/useUiStore';
import { SettingItem } from '../settings/SettingItem';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' });

function profileLabel({ browser, name }: BrowserProfile): string {
  return name ? `${browser}, ${name}` : browser;
}

function previewRows(preview: BrowserHistoryPreview): [string, string][] {
  const rows: [string, string][] = [
    [getString('browser_history_videos'), getString('browser_history_videos_value', preview.videos.toLocaleString(), preview.visits.toLocaleString())],
    [getString('browser_history_new'), preview.newVideos.toLocaleString()],
    [getString('browser_history_range'), `${day(preview.oldest)} – ${day(preview.newest)}`],
  ];
  if (preview.shorts > 0 || preview.songs > 0) {
    rows.push([getString('browser_history_kinds'), getString('browser_history_kinds_value', preview.shorts.toLocaleString(), preview.songs.toLocaleString())]);
  }
  return rows;
}

export interface BrowserHistoryImportProps {
  disabled: boolean;
  /** While a history is being read or saved, or waits for an answer. */
  onBusyChange: (busy: boolean) => void;
}

/** YouTube videos opened in a browser: pick its profile, see what is in it, then import. */
export function BrowserHistoryImport({ disabled, onBusyChange }: BrowserHistoryImportProps) {
  const showToast = useUiStore((state) => state.showToast);
  const { found, state, read, apply, skipLookups, cancel } = useBrowserHistoryImport((report) =>
    showToast({ message: importReportSummary(report), variant: 'success' }),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const busy = state.stage === 'reading' || state.stage === 'importing';

  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  if (state.stage === 'reading') {
    return (
      <p aria-live="polite" className="flex items-center gap-2 px-5 py-4 text-sm text-chrome-neutral-400">
        <Loader2 size={14} className="animate-spin" />
        {getString('browser_history_reading')}
      </p>
    );
  }

  if (state.stage === 'importing') {
    const { progress, stopping } = state;
    const lookingUp = !stopping && progress !== null && progress.done < progress.total;
    return (
      <div aria-live="polite" className="flex flex-col gap-3 px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-sm tabular-nums text-chrome-neutral-400">
            <Loader2 size={14} className="shrink-0 animate-spin" />
            {lookingUp ? getString('browser_history_looking_up', progress.done, progress.total) : getString('browser_history_saving')}
          </span>
          {lookingUp && (
            <Button variant="secondary" size="sm" onClick={skipLookups}>
              {getString('browser_history_skip')}
            </Button>
          )}
        </div>
        {lookingUp && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-container-highest">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
              style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
            />
          </div>
        )}
      </div>
    );
  }

  if (state.stage === 'preview') {
    const { preview } = state;
    return (
      <div className="flex flex-col gap-4 px-5 py-4">
        <dl className="flex flex-col gap-2 text-sm">
          {previewRows(preview).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-chrome-neutral-400">{label}</dt>
              <dd className="text-end tabular-nums text-chrome-neutral-100">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-chrome-neutral-400">{getString('browser_history_kept')}</p>
        {preview.lookUps > 0 && (
          <p className="text-xs text-chrome-neutral-400">{getPlural('browser_history_look_up', preview.lookUps)}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={cancel}>
            {getString('cancel')}
          </Button>
          <Button size="sm" disabled={disabled} onClick={() => void apply(preview.session)}>
            {getString('titles_import_apply')}
          </Button>
        </div>
      </div>
    );
  }

  const profiles = found?.profiles ?? [];
  const profile = profiles.find(({ path }) => path === picked) ?? profiles[0];
  const description = !found
    ? getString('browser_history_searching')
    : found.sandboxed
      ? getString('browser_history_sandboxed')
      : profile
        ? getString('browser_history_profile_desc')
        : getString('browser_history_none_found');

  const chooseFolder = async () => {
    const path = await pickFolder(getString('import_source_browser'));
    if (path) void read(path);
  };
  // No extension filter: Chromium's file has none.
  const chooseFile = async () => {
    const path = await pickFile(getString('import_source_browser'));
    if (path) void read(path);
  };

  return (
    <>
      {state.error && (
        <p role="alert" className="flex items-start gap-2 px-5 py-4 text-sm text-chrome-red-400">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          {state.error}
        </p>
      )}
      <SettingItem title={getString('browser_history_profile')} description={description} />
      {profile && (
        <div className="flex items-center justify-end gap-2 px-5 py-4">
          <Select
            value={profile.path}
            onChange={setPicked}
            options={profiles.map((option) => ({ value: option.path, label: profileLabel(option) }))}
          />
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void read(profile.path)}>
            {getString('browser_history_read')}
          </Button>
        </div>
      )}
      <SettingItem title={getString('browser_history_other')} description={getString('browser_history_other_desc')}>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void chooseFolder()}>
            <Folder size={14} />
            {getString('browser_history_folder')}
          </Button>
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void chooseFile()}>
            <FileText size={14} />
            {getString('browser_history_file')}
          </Button>
        </div>
      </SettingItem>
    </>
  );
}
