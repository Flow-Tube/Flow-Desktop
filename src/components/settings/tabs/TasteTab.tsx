import { useMemo, useState } from "react";
import { Ban, ChartNoAxesColumn, Heart, Loader2, RotateCw, UserSearch } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { TOPIC_CATEGORIES } from "../../onboarding/constants";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { useTastePreferences } from "../../../lib/useTastePreferences";
import { evidenceLabel, useTasteOverview } from "../../../lib/useTasteOverview";
import { useFeedActionsStore } from "../../../store/useFeedActionsStore";
import { useSettingsSearchStore } from "../../../store/useSettingsSearchStore";
import { AddTopicForm, RemovableChip, TopicChip, cx } from "../taste/TasteChips";
import { TasteGroups } from "../taste/TasteGroups";
import { TasteMusicData } from "../taste/TasteMusicData";
import { HiddenChannels } from "../taste/HiddenChannels";
import { RememberedChannels } from "../taste/RememberedChannels";
import { TasteSection } from "../taste/TasteSection";
import { SettingsGroup } from "../SettingsGroup";
import { SettingItem } from "../SettingItem";
import { Button } from "../../ui/Button";

type TasteView = "interests" | "blocked";

/** Search results that live on the Blocked view, which opens when one of them is picked. */
const BLOCKED_VIEW_ROWS: ReadonlySet<StringKey> = new Set(["taste_block_topic", "taste_current_blocked", "taste_quick_block"]);

const BLOCKED_SUGGESTIONS = [
  "asmr",
  "unboxing",
  "reaction",
  "vlogs",
  "news",
  "politics",
  "clickbait",
  "drama",
  "gossip",
  "challenge",
  "family vlog",
];

export function TasteTab() {
  const navigate = useNavigate();
  const [view, setView] = useState<TasteView>(() => {
    const opening = useSettingsSearchStore.getState().opening;
    return opening && BLOCKED_VIEW_ROWS.has(opening) ? "blocked" : "interests";
  });
  const [interestInput, setInterestInput] = useState("");
  const [blockedInput, setBlockedInput] = useState("");
  const {
    addInterest,
    blockedSet,
    blockedTopics,
    blockTopic,
    error,
    loading,
    preferredSet,
    preferredTopics,
    refresh,
    removeInterest,
    savingTopic,
    toggleInterest,
    unblockBlockedTopic,
  } = useTastePreferences();
  const taste = useTasteOverview();
  const unblockChannel = useFeedActionsStore((state) => state.unblockChannel);
  const [unblocking, setUnblocking] = useState<string | null>(null);
  const pickEvidence = useMemo(
    () => new Map(taste.overview.picks.map((pick) => [pick.key.toLowerCase(), pick.evidence])),
    [taste.overview.picks],
  );

  const refreshAll = () => {
    void refresh();
    void taste.refresh();
  };

  // A learned topic added or blocked leaves its group, so the groups are read again.
  const addLearned = (label: string) => {
    void addInterest(label).then(() => taste.refresh());
  };
  const blockLearned = (label: string) => {
    void blockTopic(label).then(() => taste.refresh());
  };
  const handleUnblockChannel = (channelId: string) => {
    setUnblocking(channelId);
    unblockChannel(channelId)
      .then(() => taste.refresh())
      .catch(() => undefined)
      .finally(() => setUnblocking(null));
  };

  const availableBlockedSuggestions = useMemo(
    () => BLOCKED_SUGGESTIONS.filter((topic) => !blockedSet.has(topic.toLowerCase())),
    [blockedSet],
  );

  const submitInterest = () => {
    const topic = interestInput.trim();
    if (!topic) return;
    void addInterest(topic);
    setInterestInput("");
  };

  const submitBlocked = () => {
    const topic = blockedInput.trim();
    if (!topic) return;
    void blockTopic(topic);
    setBlockedInput("");
  };

  return (
    <div className="grid grid-cols-12 gap-6 pb-8">
      <header className="col-span-12 flex flex-col gap-4 border-b border-outline-soft pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">
            {getString("taste_title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-chrome-neutral-400">
            {getString("taste_subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-chrome-neutral-800 bg-surface-container-low p-1">
            {(["interests", "blocked"] as TasteView[]).map((item) => {
              const active = view === item;
              const Icon = item === "interests" ? Heart : Ban;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setView(item)}
                  className={cx(
                    "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200 ease-out",
                    active
                      ? "bg-surface-container-high text-[var(--color-primary)]"
                      : "text-chrome-neutral-400 hover:bg-chrome-neutral-800 hover:text-chrome-neutral-100",
                  )}
                >
                  <Icon size={16} />
                  {getString(item === "interests" ? "taste_interests_tab" : "taste_blocked_tab")}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={refreshAll}
            disabled={loading}
            className="grid h-10 w-10 place-items-center rounded-full border border-chrome-neutral-800 bg-surface-container-low text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-chrome-neutral-800 hover:text-chrome-neutral-100 disabled:cursor-wait disabled:opacity-60"
            title={getString("taste_refresh")}
          >
            <RotateCw size={16} className={loading ? "animate-spin" : undefined} />
          </button>
        </div>
      </header>

      <div className="col-span-12">
        <SettingsGroup>
          <SettingItem
            title={getString("recap_title")}
            description={getString("recap_summary")}
            icon={<ChartNoAxesColumn className="h-5 w-5" />}
          >
            <Button variant="secondary" size="sm" onClick={() => navigate("/recap")}>
              {getString("settings_open")}
            </Button>
          </SettingItem>
        </SettingsGroup>
      </div>

      {error && (
        <div className="col-span-12 rounded-2xl border border-chrome-red-900/50 bg-chrome-red-950/30 px-4 py-3 text-sm text-chrome-red-300">
          {getString(error === "load" ? "taste_load_failed" : "taste_save_failed")}
        </div>
      )}

      {view === "interests" ? (
        <>
          <section className="col-span-12 rounded-2xl surface-panel p-5 xl:col-span-5" data-setting-title={getString("taste_add_interest")}>
            <div className="mb-4">
              <h2 className="text-base font-medium text-chrome-neutral-200">
                {getString("taste_add_interest")}
              </h2>
              <p className="mt-1 text-sm text-chrome-neutral-400">
                {getString("taste_add_interest_desc")}
              </p>
            </div>
            <AddTopicForm
              value={interestInput}
              onChange={setInterestInput}
              onSubmit={submitInterest}
              placeholder={getString("taste_interest_placeholder")}
              buttonLabel={getString("taste_add")}
              disabled={Boolean(savingTopic)}
            />
          </section>

          {(loading || preferredTopics.length > 0) && (
            <section className="col-span-12 rounded-2xl surface-panel p-5 xl:col-span-7">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-medium text-chrome-neutral-200">
                    {getString("taste_current_interests")}
                  </h2>
                  <p className="mt-1 text-sm text-chrome-neutral-400">
                    {getString("taste_topics_count", preferredTopics.length)}
                  </p>
                </div>
              </div>
              <div className="flex h-40 flex-wrap content-start gap-2 overflow-y-auto pe-1">
                {loading ? (
                  <span className="inline-flex items-center gap-2 text-sm text-chrome-neutral-400">
                    <Loader2 size={16} className="animate-spin" />
                    {getString("taste_loading")}
                  </span>
                ) : (
                  preferredTopics.map((topic) => (
                    <RemovableChip
                      key={topic}
                      topic={topic}
                      detail={
                        pickEvidence.has(topic.toLowerCase())
                          ? getString(evidenceLabel(pickEvidence.get(topic.toLowerCase()) ?? 0))
                          : undefined
                      }
                      tone="interest"
                      saving={savingTopic?.toLowerCase() === topic.toLowerCase()}
                      onRemove={() => void removeInterest(topic)}
                    />
                  ))
                )}
              </div>
            </section>
          )}

          <TasteSection title={getString("taste_groups_title")} description={getString("taste_groups_desc")}>
            {taste.loading && taste.overview.groups.length === 0 ? (
              <span className="inline-flex items-center gap-2 text-sm text-chrome-neutral-400">
                <Loader2 size={16} className="animate-spin" />
                {getString("taste_loading")}
              </span>
            ) : (
              <TasteGroups
                groups={taste.overview.groups}
                busy={Boolean(savingTopic)}
                onAdd={addLearned}
                onBlock={blockLearned}
              />
            )}
          </TasteSection>

          <TasteSection
            title={getString("discover_channels_title")}
            description={getString("discover_channels_summary")}
            action={
              <Link
                to="/settings/discover-channels"
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-surface-container-high px-4 text-sm font-medium text-chrome-neutral-100 transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <UserSearch size={16} />
                {getString("discover_channels_open")}
              </Link>
            }
          >
            <p className="text-sm text-chrome-neutral-500">{getString("discover_channels_like_yours_footer")}</p>
          </TasteSection>

          {taste.overview.rememberedChannels.length > 0 && (
            <TasteSection
              title={getString("taste_remembered_title")}
              description={getString("taste_remembered_desc")}
              action={
                taste.overview.rememberedChannels.length > 0 && (
                  <button
                    type="button"
                    disabled={taste.forgetting !== null}
                    onClick={() => void taste.forget("all")}
                    className="inline-flex h-8 shrink-0 items-center gap-2 rounded-full border border-chrome-neutral-700 px-3 text-sm text-chrome-neutral-300 transition-colors duration-200 ease-out hover:bg-chrome-neutral-800 disabled:cursor-wait disabled:opacity-60"
                  >
                    {taste.forgetting === "all" && <Loader2 size={14} className="animate-spin" />}
                    {getString("taste_remembered_forget_all")}
                  </button>
                )
              }
            >
              <div className="h-48 overflow-y-auto pe-1">
                <RememberedChannels
                  channels={taste.overview.rememberedChannels}
                  forgetting={taste.forgetting}
                  onForget={(channelId) => void taste.forget(channelId)}
                />
              </div>
            </TasteSection>
          )}

          <TasteMusicData />

          <section className="col-span-12 space-y-10" data-setting-title={getString("taste_browse_interests")}>
            <div>
              <h2 className="text-base font-medium text-chrome-neutral-200">
                {getString("taste_browse_interests")}
              </h2>
              <p className="mt-1 text-sm text-chrome-neutral-400">
                {getString("taste_browse_interests_desc")}
              </p>
            </div>

            {TOPIC_CATEGORIES.map((category) => (
              <section key={category.name}>
                <h3 className="mb-4 px-1 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                  {category.name}
                </h3>
                <div className="flex flex-wrap gap-3">
                  {category.topics.map((topic) => {
                    const active = preferredSet.has(topic.toLowerCase());
                    const blocked = blockedSet.has(topic.toLowerCase());
                    return (
                      <TopicChip
                        key={topic}
                        topic={topic}
                        active={active}
                        blocked={blocked}
                        saving={savingTopic?.toLowerCase() === topic.toLowerCase()}
                        onClick={() => void toggleInterest(topic)}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </section>
        </>
      ) : (
        <>
          <section className="col-span-12 rounded-2xl surface-panel p-5 xl:col-span-5" data-setting-title={getString("taste_block_topic")}>
            <div className="mb-4">
              <h2 className="text-base font-medium text-chrome-neutral-200">
                {getString("taste_block_topic")}
              </h2>
              <p className="mt-1 text-sm text-chrome-neutral-400">
                {getString("taste_block_topic_desc")}
              </p>
            </div>
            <AddTopicForm
              value={blockedInput}
              onChange={setBlockedInput}
              onSubmit={submitBlocked}
              placeholder={getString("taste_block_placeholder")}
              buttonLabel={getString("taste_block")}
              disabled={Boolean(savingTopic)}
            />
          </section>

          {(loading || blockedTopics.length > 0) && (
            <section className="col-span-12 rounded-2xl surface-panel p-5 xl:col-span-7" data-setting-title={getString("taste_current_blocked")}>
              <div className="mb-4">
                <h2 className="text-base font-medium text-chrome-neutral-200">
                  {getString("taste_current_blocked")}
                </h2>
                <p className="mt-1 text-sm text-chrome-neutral-400">
                  {getString("taste_blocked_count", blockedTopics.length)}
                </p>
              </div>
              <div className="flex h-40 flex-wrap content-start gap-2 overflow-y-auto pe-1">
                {loading ? (
                  <span className="inline-flex items-center gap-2 text-sm text-chrome-neutral-400">
                    <Loader2 size={16} className="animate-spin" />
                    {getString("taste_loading")}
                  </span>
                ) : (
                  blockedTopics.map((topic) => (
                    <RemovableChip
                      key={topic}
                      topic={topic}
                      tone="blocked"
                      saving={savingTopic?.toLowerCase() === topic.toLowerCase()}
                      onRemove={() => void unblockBlockedTopic(topic)}
                    />
                  ))
                )}
              </div>
            </section>
          )}

          {taste.overview.hiddenChannels.length > 0 && (
            <TasteSection
              title={getString("taste_hidden_channels")}
              description={getString("taste_hidden_channels_desc")}
            >
              <div className="h-72 overflow-y-auto pe-1">
                <HiddenChannels
                  channels={taste.overview.hiddenChannels}
                  resolvingNames={taste.resolvingNames}
                  unblocking={unblocking}
                  onUnblock={handleUnblockChannel}
                />
              </div>
            </TasteSection>
          )}

          <section className="col-span-12 rounded-2xl surface-panel p-5" data-setting-title={getString("taste_quick_block")}>
            <div className="mb-4">
              <h2 className="text-base font-medium text-chrome-neutral-200">
                {getString("taste_quick_block")}
              </h2>
              <p className="mt-1 text-sm text-chrome-neutral-400">
                {getString("taste_quick_block_desc")}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              {availableBlockedSuggestions.length > 0 ? (
                availableBlockedSuggestions.map((topic) => (
                  <TopicChip
                    key={topic}
                    topic={topic}
                    blocked={false}
                    saving={savingTopic?.toLowerCase() === topic.toLowerCase()}
                    onClick={() => void blockTopic(topic)}
                  />
                ))
              ) : (
                <span className="text-sm text-chrome-neutral-500">{getString("taste_no_block_suggestions")}</span>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
