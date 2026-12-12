import { FolderOpen } from 'lucide-react';
import { LocalMediaSettings } from '../LocalMediaSettings';
import { TitlesDownloadSettingsGroup } from '../TitlesDownloadSettingsGroup';
import { SettingsGroup } from '../SettingsGroup';
import { SettingItem } from '../SettingItem';
import { ToggleSwitch } from '../../ui/ToggleSwitch';
import { Select } from '../../ui/Select';
import { useBoolPref, usePreference, useNumberPref } from '../../../lib/usePreference';
import { pickFolder } from '../../../lib/dialogs';
import { getString } from '../../../lib/i18n/index';
import { SETTINGS } from '../../../lib/settings/schema';
import { isSettingDisabledUntilWired } from '../../../lib/settings/values';
import { autoCodec } from '../../../lib/downloadOptions';
import { useDownloadRecovery } from '../../../lib/useDownloadRecovery';
import { Button } from '../../ui/Button';
import { IS_MACOS_RUNTIME } from '../../../lib/platform';
import { qualityTier } from '../../../lib/qualityTier';

const DOWNLOAD_QUALITY_OPTIONS = [
  { value: 'Auto', label: getString('quality_auto') },
  ...[2160, 1440, 1080, 720, 480, 360].map((height) => {
    const tier = qualityTier(height);
    return { value: `${height}p`, label: tier ? `${height}p (${tier})` : `${height}p` };
  }),
];

/** Subtitle languages offered for downloads that skip the dialog. */
const SUBTITLE_LANGUAGES = ['en', 'es', 'fr', 'de', 'pt', 'it', 'nl', 'ru', 'ar', 'hi', 'ja', 'ko', 'zh-Hans', 'tr'];

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([navigator.language], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function DownloadsTab() {
  const [downloadQuality, setDownloadQuality] = usePreference(SETTINGS.DEFAULT_DOWNLOAD_QUALITY, '1080p');
  const [videoCodec, setVideoCodec] = usePreference(SETTINGS.DOWNLOAD_VIDEO_CODEC, 'Auto');
  const [musicQuality, setMusicQuality] = usePreference(SETTINGS.DOWNLOAD_MUSIC_QUALITY, 'High');
  const [subtitleLanguage, setSubtitleLanguage] = usePreference(SETTINGS.DOWNLOAD_SUBTITLE_LANGUAGE, '');
  const [concurrency, setConcurrency] = useNumberPref(SETTINGS.DOWNLOAD_CONCURRENCY, 3);
  const [notifications, setNotifications] = useBoolPref(SETTINGS.DOWNLOAD_NOTIFICATIONS, true);
  const [parallelDownload, setParallelDownload] = useBoolPref(SETTINGS.PARALLEL_DOWNLOAD_ENABLED, true);
  const [threads, setThreads] = useNumberPref(SETTINGS.DOWNLOAD_THREADS, 3);
  const [downloadPath, setDownloadPath] = usePreference(SETTINGS.DOWNLOAD_LOCATION, '');
  const [musicPath, setMusicPath] = usePreference(SETTINGS.MUSIC_DOWNLOAD_LOCATION, '');
  const [thumbnailPath, setThumbnailPath] = usePreference(SETTINGS.THUMBNAIL_DOWNLOAD_LOCATION, '');
  const [posterSidecar, setPosterSidecar] = useBoolPref(SETTINGS.DOWNLOAD_POSTER_SIDECAR, false);
  const [lyricsFile, setLyricsFile] = useBoolPref(SETTINGS.DOWNLOAD_LYRICS_FILE, true);
  const [autoOpened, setAutoOpened] = useBoolPref(SETTINGS.AUTO_DOWNLOAD_OPENED_VIDEOS, false);
  const [autoLiked, setAutoLiked] = useBoolPref(SETTINGS.AUTO_DOWNLOAD_LIKED_MUSIC, false);
  const recovery = useDownloadRecovery();

  const downloadLocationDisabled = isSettingDisabledUntilWired(SETTINGS.DOWNLOAD_LOCATION);
  const musicDownloadLocationDisabled = isSettingDisabledUntilWired(SETTINGS.MUSIC_DOWNLOAD_LOCATION);

  const browseVideoFolder = async () => {
    const path = await pickFolder(getString('settings_video_download_folder'));
    if (path) setDownloadPath(path);
  };

  const browseMusicFolder = async () => {
    const path = await pickFolder(getString('settings_music_download_folder'));
    if (path) setMusicPath(path);
  };

  const browseThumbnailFolder = async () => {
    const path = await pickFolder(getString('settings_thumbnail_download_folder'));
    if (path) setThumbnailPath(path);
  };

  return (
    <div className="space-y-6 pb-8">
      <SettingsGroup title={getString('settings_group_download_quality')}>
        <SettingItem title={getString('settings_download_quality')} description={getString('settings_download_quality_desc')} disabled={isSettingDisabledUntilWired(SETTINGS.DEFAULT_DOWNLOAD_QUALITY)}>
          <Select value={downloadQuality} onChange={setDownloadQuality} disabled={isSettingDisabledUntilWired(SETTINGS.DEFAULT_DOWNLOAD_QUALITY)} options={DOWNLOAD_QUALITY_OPTIONS} />
        </SettingItem>
        <SettingItem title={getString('settings_download_codec')} description={getString('settings_download_codec_desc')}>
          <Select value={videoCodec} onChange={setVideoCodec} options={[
            { value: 'Auto', label: getString('settings_download_codec_auto', autoCodec(IS_MACOS_RUNTIME)) },
            { value: 'H.264', label: 'H.264' }, { value: 'VP9', label: 'VP9' }, { value: 'AV1', label: 'AV1' },
          ]} />
        </SettingItem>
        <SettingItem title={getString('settings_download_music_quality')} description={getString('settings_download_music_quality_desc')}>
          <Select value={musicQuality} onChange={setMusicQuality} options={[
            { value: 'High', label: getString('download_quality_high') },
            { value: 'Low', label: getString('download_quality_data_saver') },
          ]} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_performance')}>
        <SettingItem title={getString('settings_download_concurrency')} description={getString('settings_download_concurrency_desc')}>
          <Select value={String(concurrency)} onChange={(v) => setConcurrency(Number(v))} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))} />
        </SettingItem>
        <SettingItem title={getString('settings_download_notifications')} description={getString('settings_download_notifications_desc')}>
          <ToggleSwitch checked={notifications} onChange={setNotifications} />
        </SettingItem>
        <SettingItem title={getString('settings_parallel_fragments')} description={getString('settings_parallel_fragments_desc')} disabled={isSettingDisabledUntilWired(SETTINGS.PARALLEL_DOWNLOAD_ENABLED)}>
          <ToggleSwitch checked={parallelDownload} onChange={setParallelDownload} disabled={isSettingDisabledUntilWired(SETTINGS.PARALLEL_DOWNLOAD_ENABLED)} />
        </SettingItem>
        <SettingItem title={getString('settings_concurrent_threads')} description={getString('settings_concurrent_threads_desc')} disabled={isSettingDisabledUntilWired(SETTINGS.DOWNLOAD_THREADS)}>
          <Select value={String(threads)} onChange={(v) => setThreads(Number(v))} disabled={isSettingDisabledUntilWired(SETTINGS.DOWNLOAD_THREADS)} options={[
            { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' },
            { value: '4', label: '4' }, { value: '6', label: '6' }, { value: '8', label: '8' },
          ]} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_artwork')}>
        <SettingItem title={getString('settings_download_poster_sidecar')} description={getString('settings_download_poster_sidecar_desc')}>
          <ToggleSwitch checked={posterSidecar} onChange={setPosterSidecar} />
        </SettingItem>
        <SettingItem title={getString('settings_download_lyrics_file')} description={getString('settings_download_lyrics_file_desc')}>
          <ToggleSwitch checked={lyricsFile} onChange={setLyricsFile} />
        </SettingItem>
        <SettingItem title={getString('settings_download_subtitles')} description={getString('settings_download_subtitles_desc')}>
          <Select value={subtitleLanguage} onChange={setSubtitleLanguage} options={[
            { value: '', label: getString('download_subtitles_off') },
            ...SUBTITLE_LANGUAGES.map((code) => ({ value: code, label: languageName(code) })),
          ]} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_automatic_downloads')}>
        <SettingItem title={getString('settings_auto_download_opened')} description={getString('settings_auto_download_opened_desc')}>
          <ToggleSwitch checked={autoOpened} onChange={setAutoOpened} />
        </SettingItem>
        <SettingItem title={getString('settings_auto_download_likes')} description={getString('settings_auto_download_likes_desc')}>
          <ToggleSwitch checked={autoLiked} onChange={setAutoLiked} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_your_downloads')}>
        <SettingItem title={getString('settings_find_earlier_downloads')} description={getString('settings_find_earlier_downloads_desc')}>
          <Button type="button" variant="secondary" size="sm" disabled={recovery.running !== null} onClick={() => void recovery.findEarlier()}>
            {getString(recovery.running === 'find' ? 'downloads_find_earlier_running' : 'settings_run_action')}
          </Button>
        </SettingItem>
        <SettingItem title={getString('settings_retag_downloads')} description={getString('settings_retag_downloads_desc')}>
          <Button type="button" variant="secondary" size="sm" disabled={recovery.running !== null} onClick={() => void recovery.retag()}>
            {getString(recovery.running === 'retag' ? 'downloads_retag_running' : 'settings_run_action')}
          </Button>
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_storage_paths')}>
        <SettingItem title={getString('settings_video_download_folder')} description={downloadPath || getString('settings_system_default_videos')} disabled={downloadLocationDisabled}>
          <Button type="button" variant="secondary" size="sm" onClick={browseVideoFolder} disabled={downloadLocationDisabled}>
            <FolderOpen size={14} />
            {getString('settings_browse')}
          </Button>
        </SettingItem>
        <SettingItem title={getString('settings_music_download_folder')} description={musicPath || getString('settings_system_default_music')} disabled={musicDownloadLocationDisabled}>
          <Button type="button" variant="secondary" size="sm" onClick={browseMusicFolder} disabled={musicDownloadLocationDisabled}>
            <FolderOpen size={14} />
            {getString('settings_browse')}
          </Button>
        </SettingItem>
        <SettingItem title={getString('settings_thumbnail_download_folder')} description={thumbnailPath || getString('settings_system_default_pictures')}>
          <Button type="button" variant="secondary" size="sm" onClick={browseThumbnailFolder}>
            <FolderOpen size={14} />
            {getString('settings_browse')}
          </Button>
        </SettingItem>
      </SettingsGroup>

      <TitlesDownloadSettingsGroup />

      <LocalMediaSettings />
    </div>
  );
}
