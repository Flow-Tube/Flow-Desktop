import { SettingsGroup } from '../SettingsGroup';
import { SettingItem } from '../SettingItem';
import { ToggleSwitch } from '../../ui/ToggleSwitch';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { Slider } from '../../ui/Slider';
import { AmbientModeIcon } from '../../ui/AmbientModeIcon';
import { Button } from '../../ui/Button';
import { useWheelValue } from '../../../lib/useWheelValue';
import { useBoolPref, usePreference, useNumberPref } from '../../../lib/usePreference';
import { getPlural, getString } from '../../../lib/i18n/index';
import { SETTINGS } from '../../../lib/settings/schema';
import { VolumeBoostSetting } from './VolumeBoostSetting';
import { StreamClientSetting } from './StreamClientSetting';
import { isSettingDisabledUntilWired } from '../../../lib/settings/values';
import { SUBTITLE_FONT_SCALES } from '../../../store/usePlayerStore';
import { LONG_PRESS_OFF } from '../../../lib/pointerGesture';
import { PLAYER_BUTTON_ROWS, type PlayerButtonRow } from '../../../lib/playerButtons';
import { audioLanguageOptions } from '../../../lib/audioLanguages';
import { NO_PREFERRED_LANGUAGE, SAME_AS_VIDEOS, defaultSpeedChoices, shortsSpeedChoices } from '../../../lib/settings/playerRuntime';
import { APP_LOCALE } from '../../../lib/i18n/index';
import { useCanPinWindows } from '../../../lib/graphicsReport';
import { IS_LINUX_RUNTIME } from '../../../lib/platform';
import { clearHiddenEndScreenChannels, useHiddenEndScreenChannels } from '../../../lib/useEndScreen';

const AUTOPLAY_DELAY_OPTIONS = [0, 3, 5, 10, 15, 20, 30];

const subtitleLanguageOptions = [
  { value: NO_PREFERRED_LANGUAGE, label: getString('settings_language_none') },
  ...audioLanguageOptions(APP_LOCALE),
];

function PlayerButtonSwitch({ row }: { row: PlayerButtonRow }) {
  const [shown, setShown] = useBoolPref(row.setting);
  return (
    <SettingItem title={getString(row.title)} description={getString(row.summary)}>
      <ToggleSwitch checked={shown} onChange={setShown} />
    </SettingItem>
  );
}

export function PlayerTab() {
  const [autoplay, setAutoplay] = useBoolPref(SETTINGS.AUTOPLAY_ENABLED, true);
  const [queueAutoplay, setQueueAutoplay] = useBoolPref(SETTINGS.QUEUE_AUTOPLAY_ENABLED, true);
  const [startPaused, setStartPaused] = useBoolPref(SETTINGS.START_VIDEOS_PAUSED);
  const [autoplayDelay, setAutoplayDelay] = useNumberPref(SETTINGS.AUTOPLAY_COUNTDOWN_SECONDS, 0);
  const [loop, setLoop] = useBoolPref(SETTINGS.VIDEO_LOOP_ENABLED, false);
  const [stableVolume, setStableVolume] = useBoolPref(SETTINGS.STABLE_VOLUME_ENABLED, false);
  const [videoLoudness, setVideoLoudness] = useBoolPref(SETTINGS.VIDEO_LOUDNESS_NORMALIZATION, false);
  const [severalWindows, setSeveralWindows] = useBoolPref(SETTINGS.PLAY_IN_SEVERAL_WINDOWS, false);

  const [rememberSpeed, setRememberSpeed] = useBoolPref(SETTINGS.REMEMBER_PLAYBACK_SPEED, false);
  const [speedPerChannel, setSpeedPerChannel] = useBoolPref(SETTINGS.SPEED_PER_CHANNEL);
  const [musicNormalSpeed, setMusicNormalSpeed] = useBoolPref(SETTINGS.MUSIC_AT_NORMAL_SPEED);
  const [playbackSpeed, setPlaybackSpeed] = usePreference(SETTINGS.PLAYBACK_SPEED, '1.0');
  const [shortsSpeed, setShortsSpeed] = usePreference(SETTINGS.SHORTS_PLAYBACK_SPEED);
  const [customSpeeds, setCustomSpeeds] = useBoolPref(SETTINGS.CUSTOM_SPEEDS_ENABLED, false);
  const [customPresets, setCustomPresets] = usePreference(SETTINGS.CUSTOM_SPEED_PRESETS, '');
  const [longPressSpeed, setLongPressSpeed] = usePreference(SETTINGS.LONG_PRESS_PLAYBACK_SPEED, '2.0');
  const [speedSlider, setSpeedSlider] = useBoolPref(SETTINGS.SPEED_SLIDER_ENABLED, false);

  const [doubleTapSeek, setDoubleTapSeek] = useNumberPref(SETTINGS.DOUBLE_TAP_SEEK_SECONDS, 10);
  const [doubleClickSeek, setDoubleClickSeek] = useBoolPref(SETTINGS.DOUBLE_CLICK_SEEK_ENABLED, true);
  const [seekFrameHold, setSeekFrameHold] = useBoolPref(SETTINGS.SEEK_FRAME_HOLD_ENABLED, true);
  const [wheelAction, setWheelAction] = usePreference(SETTINGS.PLAYER_WHEEL_ACTION, 'scroll');
  const [controlsShade, setControlsShade] = usePreference(SETTINGS.PLAYER_CONTROLS_SHADE, 'standard');
  const [feedbackAnimations, setFeedbackAnimations] = useBoolPref(SETTINGS.PLAYER_FEEDBACK_ANIMATIONS, true);
  const [qualityNames, setQualityNames] = useBoolPref(SETTINGS.PLAYER_QUALITY_NAMES, true);
  const [hideDelay, setHideDelay] = usePreference(SETTINGS.PLAYER_CONTROLS_HIDE_DELAY, 'standard');

  const [subtitles, setSubtitles] = useBoolPref(SETTINGS.SUBTITLES_ENABLED, false);
  const [subtitlesVideos, setSubtitlesVideos] = useBoolPref(SETTINGS.SUBTITLES_VIDEOS_ENABLED, true);
  const [subtitlesShorts, setSubtitlesShorts] = useBoolPref(SETTINGS.SUBTITLES_SHORTS_ENABLED, true);
  const [subtitleLang, setSubtitleLang] = usePreference(SETTINGS.PREFERRED_SUBTITLE_LANGUAGE, 'en');
  const [subtitleScale, setSubtitleScale] = usePreference(SETTINGS.SUBTITLE_FONT_SCALE, '100');
  const [subtitleBold, setSubtitleBold] = useBoolPref(SETTINGS.SUBTITLE_BOLD, true);

  const [miniSkip, setMiniSkip] = useBoolPref(SETTINGS.MINI_PLAYER_SHOW_SKIP_CONTROLS, true);
  const [miniNextPrev, setMiniNextPrev] = useBoolPref(SETTINGS.MINI_PLAYER_SHOW_NEXT_PREV_CONTROLS, true);

  const [miniContinueWatching, setMiniContinueWatching] = useBoolPref(SETTINGS.MINI_PLAYER_CONTINUE_WATCHING_ENABLED);
  const [miniPlayerSize, setMiniPlayerSize] = usePreference(SETTINGS.MINI_PLAYER_SIZE);
  const [paidPromotion, setPaidPromotion] = useBoolPref(SETTINGS.PAID_PROMOTION_LABEL);
  const [endScreens, setEndScreens] = useBoolPref(SETTINGS.SHOW_END_SCREENS);
  const hiddenEndScreenChannels = useHiddenEndScreenChannels().length;
  const [descriptionTint, setDescriptionTint] = useBoolPref(SETTINGS.DESCRIPTION_TINT_ENABLED);
  const [aiSummaries, setAiSummaries] = useBoolPref(SETTINGS.AI_SUMMARIES_ENABLED);
  const [idleProgress, setIdleProgress] = useBoolPref(SETTINGS.IDLE_PROGRESS_STRIP_ENABLED);
  const [frameStep, setFrameStep] = useBoolPref(SETTINGS.FRAME_STEP_BUTTONS_ENABLED);

  const [fullscreenTitle, setFullscreenTitle] = useBoolPref(SETTINGS.SHOW_FULLSCREEN_TITLE);
  const [ambientMode, setAmbientMode] = useBoolPref(SETTINGS.AMBIENT_MODE_ENABLED);
  const [ambientGlow, setAmbientGlow] = useBoolPref(SETTINGS.AMBIENT_GLOW_ENABLED);
  const [ambientIntensity, setAmbientIntensity] = useNumberPref(SETTINGS.AMBIENT_MODE_INTENSITY);
  const ambientIntensityWheelRef = useWheelValue<HTMLDivElement>({
    value: ambientIntensity,
    min: 10,
    max: 100,
    step: 5,
    disabled: !ambientMode,
    onChange: setAmbientIntensity,
  });
  const [adaptiveSize, setAdaptiveSize] = useBoolPref(SETTINGS.ADAPTIVE_PLAYER_SIZE_ENABLED, true);

  const [autoPip, setAutoPip] = useBoolPref(SETTINGS.AUTO_PIP_ENABLED, false);
  const [pipButton, setPipButton] = useBoolPref(SETTINGS.MANUAL_PIP_BUTTON_ENABLED, true);
  const [pipSeparateWindow, setPipSeparateWindow] = useBoolPref(SETTINGS.PIP_SEPARATE_WINDOW, true);
  const [pipAlwaysOnTop, setPipAlwaysOnTop] = useBoolPref(SETTINGS.PIP_ALWAYS_ON_TOP, true);
  const canPinWindows = useCanPinWindows();
  const [pipOnMinimize, setPipOnMinimize] = useBoolPref(SETTINGS.PIP_ON_MINIMIZE, true);

  return (
    <div className="space-y-6 pb-8">
      <SettingsGroup title={getString('settings_group_playback')}>
        <SettingItem title={getString('settings_autoplay')} description={getString('settings_autoplay_desc')}>
          <ToggleSwitch checked={autoplay} onChange={setAutoplay} />
        </SettingItem>
        <SettingItem title={getString('settings_queue_autoplay')} description={getString('settings_queue_autoplay_desc')}>
          <ToggleSwitch checked={queueAutoplay} onChange={setQueueAutoplay} />
        </SettingItem>
        <SettingItem title={getString('settings_autoplay_delay')} description={getString('settings_autoplay_delay_desc')}>
          <Select value={String(autoplayDelay)} onChange={(v) => setAutoplayDelay(Number(v))} options={AUTOPLAY_DELAY_OPTIONS.map((seconds) => (
            { value: String(seconds), label: seconds === 0 ? getString('settings_autoplay_delay_none') : getPlural('settings_autoplay_delay_seconds', seconds) }
          ))} />
        </SettingItem>
        <SettingItem title={getString('settings_start_paused')} description={getString('settings_start_paused_desc')}>
          <ToggleSwitch checked={startPaused} onChange={setStartPaused} />
        </SettingItem>
        <SettingItem title={getString('settings_loop_every_video')} description={getString('settings_loop_every_video_desc')}>
          <ToggleSwitch checked={loop} onChange={setLoop} />
        </SettingItem>
        <SettingItem title={getString('settings_stable_volume')} description={getString('settings_stable_volume_desc')}>
          <ToggleSwitch checked={stableVolume} onChange={setStableVolume} />
        </SettingItem>
        <SettingItem title={getString('settings_video_loudness')} description={getString('settings_video_loudness_desc')}>
          <ToggleSwitch checked={videoLoudness} onChange={setVideoLoudness} />
        </SettingItem>
        <VolumeBoostSetting />
        <SettingItem title={getString('settings_play_several_windows')} description={getString('settings_play_several_windows_desc')}>
          <ToggleSwitch checked={severalWindows} onChange={setSeveralWindows} />
        </SettingItem>
        <StreamClientSetting />
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_speed')}>
        <SettingItem title={getString('settings_remember_speed')} description={getString('settings_remember_speed_desc')}>
          <ToggleSwitch checked={rememberSpeed} onChange={setRememberSpeed} />
        </SettingItem>
        <SettingItem title={getString('settings_speed_per_channel')} description={getString('settings_speed_per_channel_desc')}>
          <ToggleSwitch checked={speedPerChannel} onChange={setSpeedPerChannel} />
        </SettingItem>
        <SettingItem title={getString('settings_music_normal_speed')} description={getString('settings_music_normal_speed_desc')}>
          <ToggleSwitch checked={musicNormalSpeed} onChange={setMusicNormalSpeed} />
        </SettingItem>
        <SettingItem title={getString('settings_default_speed')}>
          <Select value={playbackSpeed} onChange={setPlaybackSpeed} options={defaultSpeedChoices(playbackSpeed).map((speed) => (
            { value: speed, label: `${speed}x` }
          ))} />
        </SettingItem>
        <SettingItem title={getString('settings_shorts_speed')} description={getString('settings_shorts_speed_desc')}>
          <Select value={shortsSpeed} onChange={setShortsSpeed} options={shortsSpeedChoices(shortsSpeed).map((speed) => (
            { value: speed, label: speed === SAME_AS_VIDEOS ? getString('settings_shorts_speed_same') : `${speed}x` }
          ))} />
        </SettingItem>
        <SettingItem title={getString('settings_custom_speed_presets')} description={getString('settings_custom_speed_presets_desc')}>
          <ToggleSwitch checked={customSpeeds} onChange={setCustomSpeeds} />
        </SettingItem>
        <SettingItem title={getString('settings_speed_values')} description={getString('settings_speed_values_desc')} disabled={!customSpeeds}>
          <TextInput value={customPresets} onChange={setCustomPresets} placeholder="0.5,1.0,1.5,2.0" className="w-48" disabled={!customSpeeds} />
        </SettingItem>
        <SettingItem title={getString('settings_long_press_speed')} description={getString('settings_long_press_speed_desc')}>
          <Select value={longPressSpeed} onChange={setLongPressSpeed} options={[
            { value: '1.5', label: '1.5x' }, { value: '2.0', label: '2.0x' },
            { value: '2.5', label: '2.5x' }, { value: '3.0', label: '3.0x' }, { value: '4.0', label: '4.0x' },
            { value: LONG_PRESS_OFF, label: getString('settings_long_press_speed_off') },
          ]} />
        </SettingItem>
        <SettingItem title={getString('settings_speed_slider')} description={getString('settings_speed_slider_desc')}>
          <ToggleSwitch checked={speedSlider} onChange={setSpeedSlider} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_seek')}>
        <SettingItem title={getString('settings_seek_interval')} description={getString('settings_seek_interval_desc')}>
          <Select value={String(doubleTapSeek)} onChange={(v) => setDoubleTapSeek(Number(v))} options={[
            { value: '5', label: '5s' }, { value: '10', label: '10s' }, { value: '15', label: '15s' },
            { value: '20', label: '20s' }, { value: '30', label: '30s' },
          ]} />
        </SettingItem>
        <SettingItem title={getString('settings_double_click_seek')} description={getString('settings_double_click_seek_desc')}>
          <ToggleSwitch checked={doubleClickSeek} onChange={setDoubleClickSeek} />
        </SettingItem>
        <SettingItem title={getString('settings_player_wheel')} description={getString('settings_player_wheel_desc')}>
          <Select value={wheelAction} onChange={setWheelAction} options={[
            { value: 'scroll', label: getString('settings_player_wheel_scroll') },
            { value: 'volume', label: getString('settings_player_wheel_volume') },
            { value: 'zoom', label: getString('settings_player_wheel_zoom') },
          ]} />
        </SettingItem>
        {IS_LINUX_RUNTIME && (
          <SettingItem title={getString('settings_seek_frame_hold')} description={getString('settings_seek_frame_hold_desc')}>
            <ToggleSwitch checked={seekFrameHold} onChange={setSeekFrameHold} />
          </SettingItem>
        )}
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_subtitles')}>
        <SettingItem title={getString('settings_closed_captions')} description={getString('settings_closed_captions_desc')}>
          <ToggleSwitch checked={subtitles} onChange={setSubtitles} />
        </SettingItem>
        <SettingItem title={getString('settings_subtitles_videos')} description={getString('settings_subtitles_videos_desc')} disabled={!subtitles}>
          <ToggleSwitch checked={subtitlesVideos} onChange={setSubtitlesVideos} disabled={!subtitles} />
        </SettingItem>
        <SettingItem title={getString('settings_subtitles_shorts')} description={getString('settings_subtitles_shorts_desc')} disabled={!subtitles}>
          <ToggleSwitch checked={subtitlesShorts} onChange={setSubtitlesShorts} disabled={!subtitles} />
        </SettingItem>
        <SettingItem title={getString('settings_preferred_language')}>
          <Select value={subtitleLang} onChange={setSubtitleLang} options={subtitleLanguageOptions} />
        </SettingItem>
        <SettingItem title={getString('settings_font_size')}>
          <Select value={subtitleScale} onChange={setSubtitleScale} options={SUBTITLE_FONT_SCALES.map((scale) => (
            { value: String(scale), label: `${scale}%` }
          ))} />
        </SettingItem>
        <SettingItem title={getString('settings_bold_subtitles')}>
          <ToggleSwitch checked={subtitleBold} onChange={setSubtitleBold} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_mini_player')}>
        <SettingItem title={getString('settings_skip_controls')} description={getString('settings_skip_controls_desc')} disabled={isSettingDisabledUntilWired(SETTINGS.MINI_PLAYER_SHOW_SKIP_CONTROLS)}>
          <ToggleSwitch checked={miniSkip} onChange={setMiniSkip} disabled={isSettingDisabledUntilWired(SETTINGS.MINI_PLAYER_SHOW_SKIP_CONTROLS)} />
        </SettingItem>
        <SettingItem title={getString('settings_next_previous')} description={getString('settings_next_previous_desc')} disabled={isSettingDisabledUntilWired(SETTINGS.MINI_PLAYER_SHOW_NEXT_PREV_CONTROLS)}>
          <ToggleSwitch checked={miniNextPrev} onChange={setMiniNextPrev} disabled={isSettingDisabledUntilWired(SETTINGS.MINI_PLAYER_SHOW_NEXT_PREV_CONTROLS)} />
        </SettingItem>
        <SettingItem title={getString('settings_mini_continue_watching')} description={getString('settings_mini_continue_watching_desc')}>
          <ToggleSwitch checked={miniContinueWatching} onChange={setMiniContinueWatching} />
        </SettingItem>
        <SettingItem title={getString('settings_mini_player_size')}>
          <Select value={miniPlayerSize} onChange={setMiniPlayerSize} options={[
            { value: 'small', label: getString('settings_mini_player_size_small') },
            { value: 'medium', label: getString('settings_mini_player_size_medium') },
            { value: 'large', label: getString('settings_mini_player_size_large') },
          ]} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_pip')}>
        <SettingItem title={getString('settings_auto_pip')} description={getString('settings_auto_pip_desc')}>
          <ToggleSwitch checked={autoPip} onChange={setAutoPip} />
        </SettingItem>
        <SettingItem title={getString('settings_pip_toggle')} description={getString('settings_pip_toggle_desc')}>
          <ToggleSwitch checked={pipButton} onChange={setPipButton} />
        </SettingItem>
        <SettingItem title={getString('settings_pip_separate_window')} description={getString('settings_pip_separate_window_desc')}>
          <ToggleSwitch checked={pipSeparateWindow} onChange={setPipSeparateWindow} />
        </SettingItem>
        {canPinWindows && (
          <SettingItem title={getString('settings_pip_always_on_top')} description={getString('settings_pip_always_on_top_desc')} disabled={!pipSeparateWindow}>
            <ToggleSwitch checked={pipAlwaysOnTop} onChange={setPipAlwaysOnTop} disabled={!pipSeparateWindow} />
          </SettingItem>
        )}
        <SettingItem title={getString('settings_pip_on_minimize')} description={getString('settings_pip_on_minimize_desc')} disabled={!pipSeparateWindow}>
          <ToggleSwitch checked={pipOnMinimize} onChange={setPipOnMinimize} disabled={!pipSeparateWindow} />
        </SettingItem>
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_player_buttons')}>
        {PLAYER_BUTTON_ROWS.map((row) => <PlayerButtonSwitch key={row.id} row={row} />)}
      </SettingsGroup>

      <SettingsGroup title={getString('settings_group_player_appearance')}>
        <SettingItem title={getString('settings_fullscreen_title')} description={getString('settings_fullscreen_title_desc')}>
          <ToggleSwitch checked={fullscreenTitle} onChange={setFullscreenTitle} />
        </SettingItem>
        <SettingItem title={getString('settings_controls_shade')} description={getString('settings_controls_shade_desc')}>
          <Select value={controlsShade} onChange={setControlsShade} options={[
            { value: 'standard', label: getString('settings_controls_shade_standard') },
            { value: 'light', label: getString('settings_controls_shade_light') },
            { value: 'off', label: getString('settings_controls_shade_off') },
          ]} />
        </SettingItem>
        <SettingItem title={getString('settings_feedback_animations')} description={getString('settings_feedback_animations_desc')}>
          <ToggleSwitch checked={feedbackAnimations} onChange={setFeedbackAnimations} />
        </SettingItem>
        <SettingItem title={getString('settings_quality_names')} description={getString('settings_quality_names_desc')}>
          <ToggleSwitch checked={qualityNames} onChange={setQualityNames} />
        </SettingItem>
        <SettingItem title={getString('settings_controls_hide_delay')} description={getString('settings_controls_hide_delay_desc')}>
          <Select value={hideDelay} onChange={setHideDelay} options={[
            { value: 'quick', label: getString('settings_controls_hide_quick') },
            { value: 'standard', label: getString('settings_controls_hide_standard') },
            { value: 'relaxed', label: getString('settings_controls_hide_relaxed') },
          ]} />
        </SettingItem>
        <SettingItem title={getString('settings_ambient_mode')} description={getString('settings_ambient_mode_desc')}>
          <div className="flex items-center gap-2.5">
            <AmbientModeIcon className={ambientMode ? 'text-primary' : 'text-chrome-neutral-500'} />
            <div ref={ambientIntensityWheelRef} className="flex items-center gap-2.5">
              <div className="w-24 sm:w-32">
                <Slider
                  aria-label={getString('settings_ambient_intensity')}
                  min={10}
                  max={100}
                  step={5}
                  value={ambientIntensity}
                  onChange={setAmbientIntensity}
                  disabled={!ambientMode}
                />
              </div>
              <span className="w-9 text-end font-mono text-xs text-chrome-neutral-400">{ambientIntensity}%</span>
            </div>
            <ToggleSwitch checked={ambientMode} onChange={setAmbientMode} />
          </div>
        </SettingItem>
        <SettingItem title={getString('settings_ambient_glow')} description={getString('settings_ambient_glow_desc')} disabled={!ambientMode}>
          <ToggleSwitch checked={ambientMode && ambientGlow} onChange={setAmbientGlow} disabled={!ambientMode} />
        </SettingItem>
        <SettingItem title={getString('settings_adaptive_player')} description={getString('settings_adaptive_player_desc')}>
          <ToggleSwitch checked={adaptiveSize} onChange={setAdaptiveSize} />
        </SettingItem>
        <SettingItem title={getString('settings_paid_promotion')} description={getString('settings_paid_promotion_desc')}>
          <ToggleSwitch checked={paidPromotion} onChange={setPaidPromotion} />
        </SettingItem>
        <SettingItem title={getString('settings_end_screens')} description={getString('settings_end_screens_desc')}>
          <ToggleSwitch checked={endScreens} onChange={setEndScreens} />
        </SettingItem>
        {hiddenEndScreenChannels > 0 && (
          <SettingItem
            title={getString('settings_end_screens_hidden')}
            description={getPlural('settings_end_screens_hidden_count', hiddenEndScreenChannels)}
            disabled={!endScreens}
          >
            <Button variant="secondary" size="sm" onClick={() => void clearHiddenEndScreenChannels()} disabled={!endScreens}>
              {getString('clear')}
            </Button>
          </SettingItem>
        )}
        <SettingItem title={getString('settings_description_tint')} description={getString('settings_description_tint_desc')}>
          <ToggleSwitch checked={descriptionTint} onChange={setDescriptionTint} />
        </SettingItem>
        <SettingItem title={getString('settings_ai_summaries')} description={getString('settings_ai_summaries_desc')}>
          <ToggleSwitch checked={aiSummaries} onChange={setAiSummaries} />
        </SettingItem>
        <SettingItem title={getString('settings_idle_progress')} description={getString('settings_idle_progress_desc')}>
          <ToggleSwitch checked={idleProgress} onChange={setIdleProgress} />
        </SettingItem>
        <SettingItem title={getString('settings_frame_step')} description={getString('settings_frame_step_desc')}>
          <ToggleSwitch checked={frameStep} onChange={setFrameStep} />
        </SettingItem>
      </SettingsGroup>

    </div>
  );
}
