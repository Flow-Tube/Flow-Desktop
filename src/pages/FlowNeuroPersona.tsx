import {
  unblockTopic,
  resetBrain,
  importBrain,
  type UserBrain,
} from "../lib/api/recommendation";
import { usePersonaData } from "../lib/usePersonaData";
import { leaveGroupFirst } from "../lib/linked/leaveFirst";
import { clearHomeFeed } from "../lib/api/homeFeed";
import { useFeedActionsStore } from "../store/useFeedActionsStore";
import { useUiStore } from "../store/useUiStore";

import { SkeletonLoader } from "../components/persona/SkeletonLoader";
import { PersonaOverview } from "../components/persona/PersonaOverview";
import { LearningStats } from "../components/persona/LearningStats";
import { TasteShape } from "../components/persona/TasteShape";
import { InterestWeights } from "../components/persona/InterestWeights";
import { TimePatterns } from "../components/persona/TimePatterns";
import { ChannelMemory } from "../components/persona/ChannelMemory";
import { BlockedContent } from "../components/persona/BlockedContent";
import { MusicTasteOverview } from "../components/persona/MusicTasteOverview";
import { MusicTopArtists } from "../components/persona/MusicTopArtists";
import { MusicGenreAffinity } from "../components/persona/MusicGenreAffinity";
import { MusicListeningPatterns } from "../components/persona/MusicListeningPatterns";
import { MusicBlockedArtists } from "../components/persona/MusicBlockedArtists";
import { useMusicEnabled } from "../lib/useMusicContent";
import { LearningActivity } from "../components/persona/LearningActivity";
import { ProfileData } from "../components/persona/ProfileData";

import { RefreshCw, BrainCog  } from "lucide-react";
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { getString } from "../lib/i18n/index";
import { interestChoices } from "../lib/linked/interestChoices";
import { useLinkedProfiles } from "../lib/linked/useLinkedProfiles";
import { profileDisplayName } from "../lib/profiles/display";
import { useProfilesStore } from "../store/useProfilesStore";
import { Select } from "../components/ui/Select";
import { IOS_GLASS_PILL, IosSubpageShell } from "../components/iosSettings/IosSubpageShell";
import { IS_ADAPTIVE_LAYOUT } from "../lib/adaptive/runtime";

/** Which profile's interests to show: `?profile=` names a synced profile other than the running one. */
function useViewedProfile() {
  const [params, setParams] = useSearchParams();
  const view = useProfilesStore((state) => state.view);
  const loadProfiles = useProfilesStore((state) => state.load);
  const { profiles: linked } = useLinkedProfiles();
  useEffect(() => {
    if (!view) void loadProfiles();
  }, [view, loadProfiles]);
  const choices = view && linked ? interestChoices(view, linked.local) : [];
  const requested = params.get("profile");
  const viewing = choices.find((profile) => profile.id === requested && profile.id !== view?.activeId) ?? null;
  const choose = (id: string) => setParams(id === view?.activeId ? {} : { profile: id });
  return { choices, viewing, choose, activeId: view?.activeId ?? "" };
}

export function FlowNeuroPersona() {
  const { choices, viewing, choose, activeId } = useViewedProfile();
  const readOnly = viewing !== null;
  const { brain, persona, musicProfile, loading, refreshing, failed, refresh } = usePersonaData(viewing?.id ?? null);
  const musicEnabled = useMusicEnabled();

  const handleUnblockTopic = async (topic: string) => {
    try {
      await unblockTopic(topic);
      await refresh(true);
    } catch (e) {
      console.error("Failed to unblock topic:", e);
    }
  };

  const handleUnblockChannel = async (channelId: string) => {
    try {
      await useFeedActionsStore.getState().unblockChannel(channelId);
      await refresh(true);
    } catch (e) {
      console.error("Failed to unblock channel:", e);
    }
  };

  const handleBlockChannel = async (channelId: string, channelName: string) => {
    try {
      await useFeedActionsStore.getState().blockChannel({ channelId, channelName });
      await refresh(true);
    } catch (e) {
      console.error("Failed to block channel:", e);
      useUiStore.getState().showToast({ variant: "error", message: getString("persona_channel_block_failed") });
    }
  };

  const handleImportBrain = async (importedBrain: UserBrain) => {
    try {
      await importBrain(importedBrain);
      await refresh(true);
    } catch (e) {
      console.error("Failed to import brain:", e);
      throw e;
    }
  };

  const handleResetBrain = async () => {
    try {
      if (!(await leaveGroupFirst())) return;
      await resetBrain();
      await clearHomeFeed();
      await refresh(true);
    } catch (e) {
      console.error("Failed to reset brain:", e);
      throw e;
    }
  };

  const refreshGlassButton = (
    <button
      type="button"
      onClick={() => refresh(true)}
      disabled={refreshing}
      aria-label={getString(refreshing ? "persona_refreshing" : "persona_sync")}
      title={getString(refreshing ? "persona_refreshing" : "persona_sync")}
      className={`grid h-11 w-11 place-items-center rounded-full text-chrome-neutral-100 active:scale-95 disabled:opacity-50 ${IOS_GLASS_PILL}`}
    >
      <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin text-primary" : ""}`} />
    </button>
  );

  if (loading && !brain) {
    if (IS_ADAPTIVE_LAYOUT) {
      return (
        <IosSubpageShell id="taste" title={getString("persona_title")} trailing={refreshGlassButton}>
          <SkeletonLoader />
        </IosSubpageShell>
      );
    }
    return (
      <div className="flex-grow h-full overflow-y-auto bg-[var(--color-background)]">
        <div className="grid grid-cols-12 gap-6 mx-auto p-8">
          <div className="col-span-12 flex items-center justify-between">
            <h1 className="text-3xl font-semibold tracking-tight text-[var(--color-on-surface)] flex items-center gap-3">
              <BrainCog className="h-7 w-7 text-[var(--color-primary)] animate-pulse" />
               {getString("persona_title")}
            </h1>
          </div>
          <div className="col-span-12">
            <SkeletonLoader />
          </div>
        </div>
      </div>
    );
  }

  if (!brain) {
    const emptyBody = (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 p-8 pt-20 text-center">
        <BrainCog className="h-8 w-8 text-[var(--color-on-surface-variant)]" />
        <h2 className="text-lg font-semibold text-[var(--color-on-surface)]">
          {getString("persona_load_failed_title")}
        </h2>
        <p className="text-sm text-[var(--color-on-surface-variant)]">
          {getString(failed ? "persona_load_failed_body" : "persona_load_empty_body")}
        </p>
        <button
          onClick={() => refresh(true)}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-full border border-[var(--color-outline-variant)] bg-[var(--color-surface-container-high)] px-4 py-2.5 text-xs font-semibold text-[var(--color-on-surface)] transition-colors hover:bg-[var(--color-surface-container-highest)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {getString("persona_load_retry")}
        </button>
      </div>
    );
    if (IS_ADAPTIVE_LAYOUT) {
      return (
        <IosSubpageShell id="taste" title={getString("persona_title")} trailing={refreshGlassButton}>
          {emptyBody}
        </IosSubpageShell>
      );
    }
    return <div className="flex-grow h-full overflow-y-auto bg-[var(--color-background)]">{emptyBody}</div>;
  }

  const activeBrain = brain;

  if (IS_ADAPTIVE_LAYOUT) {
    return (
      <IosSubpageShell id="taste" title={getString("persona_title")} trailing={refreshGlassButton}>
        <div className="space-y-3">
          <p className="px-3 text-xs leading-relaxed text-chrome-neutral-400">
            {viewing ? getString("persona_read_only", profileDisplayName(viewing)) : getString("persona_subtitle")}
          </p>
          {choices.length > 1 && (
            <div className="flex items-center justify-between gap-3 rounded-3xl bg-surface-row px-5 py-3.5">
              <span className="text-sm font-medium text-chrome-neutral-200">
                {getString("persona_profile_label")}
              </span>
              <Select
                value={viewing?.id ?? activeId}
                onChange={choose}
                options={choices.map((profile) => ({ value: profile.id, label: profileDisplayName(profile) }))}
              />
            </div>
          )}
        </div>

        <PersonaOverview brain={activeBrain} persona={persona} />
        <LearningStats brain={activeBrain} />
        <TasteShape brain={activeBrain} />
        <InterestWeights brain={activeBrain} />
        <TimePatterns brain={activeBrain} />
        <ChannelMemory brain={activeBrain} onBlockChannel={readOnly ? undefined : (id, name) => void handleBlockChannel(id, name)} />
        {(activeBrain.blocked_topics?.length > 0 || activeBrain.blocked_channels?.length > 0) && (
          <BlockedContent
            brain={activeBrain}
            onUnblockTopic={readOnly ? undefined : handleUnblockTopic}
            onUnblockChannel={readOnly ? undefined : handleUnblockChannel}
          />
        )}
        {musicEnabled && musicProfile && (
          <>
            <MusicTasteOverview profile={musicProfile} />
            <MusicTopArtists profile={musicProfile} />
            <MusicGenreAffinity profile={musicProfile} />
            <MusicListeningPatterns profile={musicProfile} />
          </>
        )}
        {!readOnly && (
          <>
            <MusicBlockedArtists />
            <LearningActivity />
            <ProfileData brain={activeBrain} onImport={handleImportBrain} onReset={handleResetBrain} />
          </>
        )}
      </IosSubpageShell>
    );
  }

  return (
    <div className="flex-grow h-full overflow-y-auto">
      <div className="grid grid-cols-12 gap-6 mx-auto p-8 animate-pane-in">
        {/* Page Header */}
        <div className="col-span-12 flex items-center justify-between gap-4 border-b border-outline-soft pb-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-[var(--color-on-surface)] flex items-center gap-3">
              {getString("persona_title")}
            </h1>
            <p className="text-sm text-[var(--color-on-surface-variant)] mt-1">
              {viewing ? getString("persona_read_only", profileDisplayName(viewing)) : getString("persona_subtitle")}
            </p>
          </div>

          {choices.length > 1 && (
            <div className="ms-auto flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--color-on-surface-variant)]">
                {getString("persona_profile_label")}
              </span>
              <Select
                value={viewing?.id ?? activeId}
                onChange={choose}
                options={choices.map((profile) => ({ value: profile.id, label: profileDisplayName(profile) }))}
              />
            </div>
          )}

          <button
            onClick={() => refresh(true)}
            disabled={refreshing}
            className="flex items-center gap-2 bg-[var(--color-surface-container-high)] hover:bg-[var(--color-surface-container-highest)] disabled:opacity-50 text-[var(--color-on-surface)] py-2.5 px-4 rounded-full text-xs font-semibold border border-[var(--color-outline-variant)] transition-colors active:scale-95 cursor-pointer shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-[var(--color-primary)]" : ""}`} />
            {getString(refreshing ? "persona_refreshing" : "persona_sync")}
          </button>
        </div>

        {/* Top Overview Card */}
        <div className="col-span-12">
          <PersonaOverview brain={activeBrain} persona={persona} />
        </div>

        {/* Counter Telemetry Grid */}
        <div className="col-span-12">
          <LearningStats brain={activeBrain} />
        </div>

        {/* Two Columns for Complex Analytics Charts */}
        <div className="col-span-12 md:col-span-5">
          <TasteShape brain={activeBrain} />
        </div>
        <div className="col-span-12 md:col-span-7">
          <InterestWeights brain={activeBrain} />
        </div>

        {/* Hourly Context Patterns */}
        <div className="col-span-12">
          <TimePatterns brain={activeBrain} />
        </div>

        {/* Creator Memories & Blocked Filters */}
        <div className="col-span-12 lg:col-span-6">
          <ChannelMemory brain={activeBrain} onBlockChannel={readOnly ? undefined : (id, name) => void handleBlockChannel(id, name)} />
        </div>

        {/* Blocked Filters Section (rendered conditionally if blocks exist) */}
        {(activeBrain.blocked_topics?.length > 0 || activeBrain.blocked_channels?.length > 0) && (
          <div className="col-span-12 lg:col-span-6">
            <BlockedContent
              brain={activeBrain}
              onUnblockTopic={readOnly ? undefined : handleUnblockTopic}
              onUnblockChannel={readOnly ? undefined : handleUnblockChannel}
            />
          </div>
        )}

        {/* Music taste profile — learned locally by the dedicated music engine */}
        {musicEnabled && musicProfile && (
          <>
            <div className="col-span-12">
              <MusicTasteOverview profile={musicProfile} />
            </div>
            <div className="col-span-12 lg:col-span-7">
              <MusicTopArtists profile={musicProfile} />
            </div>
            <div className="col-span-12 lg:col-span-5">
              <MusicGenreAffinity profile={musicProfile} />
            </div>
            <div className="col-span-12">
              <MusicListeningPatterns profile={musicProfile} />
            </div>
          </>
        )}

        {/* The running profile's own lists and actions; another profile's view is read only. */}
        {!readOnly && (
          <>
            <div className="col-span-12 gap-6 flex flex-col">
              <MusicBlockedArtists />
              <LearningActivity />
            </div>
            <div className="col-span-12">
              <ProfileData brain={activeBrain} onImport={handleImportBrain} onReset={handleResetBrain} />
            </div>
          </>
        )}

      </div>
    </div>
  );
}

export default FlowNeuroPersona;
