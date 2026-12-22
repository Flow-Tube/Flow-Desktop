import { useMemo, useState, type ReactNode } from "react";
import { ChartNoAxesColumn, Loader2, UserSearch } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { getString, type StringKey } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { usePreference } from "../../lib/usePreference";
import { evidenceLabel, useTasteOverview } from "../../lib/useTasteOverview";
import { useTastePreferences } from "../../lib/useTastePreferences";
import { useFeedActionsStore } from "../../store/useFeedActionsStore";
import { TOPIC_CATEGORIES } from "../onboarding/constants";
import { SettingItem } from "../settings/SettingItem";
import { SettingsGroup } from "../settings/SettingsGroup";
import { HiddenChannels } from "../settings/taste/HiddenChannels";
import { RememberedChannels } from "../settings/taste/RememberedChannels";
import { AddTopicForm, RemovableChip, TopicChip } from "../settings/taste/TasteChips";
import { TasteGroups } from "../settings/taste/TasteGroups";
import { TasteMusicData } from "../settings/taste/TasteMusicData";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";

const DISCOVERY_DESCRIPTIONS: Record<string, StringKey> = {
  focused: "ios_discovery_appetite_focused_desc",
  balanced: "ios_discovery_appetite_balanced_desc",
  exploratory: "ios_discovery_appetite_exploratory_desc",
};

const BLOCK_SUGGESTIONS = [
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

const sameTopic = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase();

/** A titled card with a line about it, for contents that aren't rows. */
function TopicCard({ title, description, children }: { title: StringKey; description?: string; children: ReactNode }) {
  return (
    <SettingsGroup title={getString(title)}>
      <div className="space-y-4 px-5 py-4" data-setting-title={getString(title)}>
        {description && <p className="text-xs text-chrome-neutral-400">{description}</p>}
        {children}
      </div>
    </SettingsGroup>
  );
}

function LoadingLine() {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-chrome-neutral-400">
      <Loader2 size={16} className="animate-spin" />
      {getString("taste_loading")}
    </span>
  );
}

function TasteError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-2xl bg-surface-row px-5 py-4 text-sm text-[var(--color-error)]">
      {getString(error === "load" ? "taste_load_failed" : "taste_save_failed")}
    </p>
  );
}

/** Your taste: what Flow has learned, and what can be done about it. */
export function TastePage() {
  const navigate = useNavigate();
  const { addInterest, blockTopic, error, savingTopic } = useTastePreferences();
  const [appetite, setAppetite] = usePreference(SETTINGS.DISCOVERY_APPETITE);
  const taste = useTasteOverview();
  const unblockChannel = useFeedActionsStore((state) => state.unblockChannel);
  const [unblocking, setUnblocking] = useState<string | null>(null);
  const { groups, rememberedChannels, hiddenChannels } = taste.overview;

  const unblock = (channelId: string) => {
    setUnblocking(channelId);
    unblockChannel(channelId)
      .then(() => taste.refresh())
      .catch(() => undefined)
      .finally(() => setUnblocking(null));
  };

  return (
    <>
      <TasteError error={error} />
      <TopicCard title="taste_groups_title" description={getString("taste_groups_desc")}>
        {taste.loading && groups.length === 0 ? (
          <LoadingLine />
        ) : (
          <TasteGroups
            groups={groups}
            busy={Boolean(savingTopic)}
            // A learned topic added or blocked leaves its group, so the groups are read again.
            onAdd={(label) => void addInterest(label).then(() => taste.refresh())}
            onBlock={(label) => void blockTopic(label).then(() => taste.refresh())}
          />
        )}
      </TopicCard>
      <SettingsGroup title={getString("ios_section_tune")}>
        <SettingItem
          rowId="ios_discovery_appetite"
          title={getString("ios_discovery_appetite")}
          description={getString(DISCOVERY_DESCRIPTIONS[appetite] ?? "ios_discovery_appetite_summary")}
        >
          <Select
            value={appetite}
            onChange={setAppetite}
            options={[
              { value: "focused", label: getString("ios_discovery_appetite_focused") },
              { value: "balanced", label: getString("ios_discovery_appetite_balanced") },
              { value: "exploratory", label: getString("ios_discovery_appetite_exploratory") },
            ]}
          />
        </SettingItem>
        <SettingItem
          title={getString("recap_title")}
          description={getString("recap_summary")}
          icon={<ChartNoAxesColumn className="h-5 w-5" />}
          onSelect={() => navigate("/recap")}
        />
        <SettingItem
          title={getString("discover_channels_title")}
          description={getString("discover_channels_summary")}
          icon={<UserSearch className="h-5 w-5" />}
          onSelect={() => navigate("/settings/discover-channels")}
        />
      </SettingsGroup>
      {rememberedChannels.length > 0 && (
        <TopicCard title="taste_remembered_title" description={getString("taste_remembered_desc")}>
          <RememberedChannels
            channels={rememberedChannels}
            forgetting={taste.forgetting}
            onForget={(channelId) => void taste.forget(channelId)}
          />
          <Button variant="secondary" size="sm" disabled={taste.forgetting !== null} onClick={() => void taste.forget("all")}>
            {getString("taste_remembered_forget_all")}
          </Button>
        </TopicCard>
      )}
      {hiddenChannels.length > 0 && (
        <TopicCard title="taste_hidden_channels" description={getString("taste_hidden_channels_desc")}>
          <HiddenChannels
            channels={hiddenChannels}
            resolvingNames={taste.resolvingNames}
            unblocking={unblocking}
            onUnblock={unblock}
          />
        </TopicCard>
      )}
      <TasteMusicData />
    </>
  );
}

/** The topics to seek out, and the ones to keep away. */
export function TopicsPage() {
  const preferences = useTastePreferences();
  const taste = useTasteOverview();
  const [interest, setInterest] = useState("");
  const [blocked, setBlocked] = useState("");
  const { blockedSet, blockedTopics, loading, preferredSet, preferredTopics, savingTopic } = preferences;
  const evidence = useMemo(
    () => new Map(taste.overview.picks.map((pick) => [pick.key.toLowerCase(), pick.evidence])),
    [taste.overview.picks],
  );
  const suggestions = BLOCK_SUGGESTIONS.filter((topic) => !blockedSet.has(topic));

  const submit = (text: string, clear: (value: string) => void, save: (topic: string) => Promise<unknown>) => {
    const topic = text.trim();
    if (!topic) return;
    void save(topic);
    clear("");
  };

  return (
    <>
      <TasteError error={preferences.error} />
      <TopicCard title="taste_add_interest" description={getString("taste_add_interest_desc")}>
        <AddTopicForm
          value={interest}
          onChange={setInterest}
          onSubmit={() => submit(interest, setInterest, preferences.addInterest)}
          placeholder={getString("taste_interest_placeholder")}
          buttonLabel={getString("taste_add")}
          disabled={Boolean(savingTopic)}
        />
      </TopicCard>
      {(loading || preferredTopics.length > 0) && (
        <TopicCard title="taste_current_interests" description={getString("taste_topics_count", preferredTopics.length)}>
          {loading ? (
            <LoadingLine />
          ) : (
            <div className="flex flex-wrap gap-2">
              {preferredTopics.map((topic) => {
                const seen = evidence.get(topic.toLowerCase());
                return (
                  <RemovableChip
                    key={topic}
                    topic={topic}
                    detail={seen === undefined ? undefined : getString(evidenceLabel(seen))}
                    tone="interest"
                    saving={sameTopic(savingTopic, topic)}
                    onRemove={() => void preferences.removeInterest(topic)}
                  />
                );
              })}
            </div>
          )}
        </TopicCard>
      )}
      <TopicCard title="taste_block_topic" description={getString("taste_block_topic_desc")}>
        <AddTopicForm
          value={blocked}
          onChange={setBlocked}
          onSubmit={() => submit(blocked, setBlocked, preferences.blockTopic)}
          placeholder={getString("taste_block_placeholder")}
          buttonLabel={getString("taste_block")}
          disabled={Boolean(savingTopic)}
        />
      </TopicCard>
      {blockedTopics.length > 0 && (
        <TopicCard title="taste_current_blocked" description={getString("taste_blocked_count", blockedTopics.length)}>
          <div className="flex flex-wrap gap-2">
            {blockedTopics.map((topic) => (
              <RemovableChip
                key={topic}
                topic={topic}
                tone="blocked"
                saving={sameTopic(savingTopic, topic)}
                onRemove={() => void preferences.unblockBlockedTopic(topic)}
              />
            ))}
          </div>
        </TopicCard>
      )}
      <TopicCard title="taste_quick_block" description={getString("taste_quick_block_desc")}>
        {suggestions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {suggestions.map((topic) => (
              <TopicChip
                key={topic}
                topic={topic}
                blocked={false}
                saving={sameTopic(savingTopic, topic)}
                onClick={() => void preferences.blockTopic(topic)}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm text-chrome-neutral-500">{getString("taste_no_block_suggestions")}</p>
        )}
      </TopicCard>
      <TopicCard title="taste_browse_interests" description={getString("taste_browse_interests_desc")}>
        {TOPIC_CATEGORIES.map((category) => (
          <section key={category.name} className="space-y-2">
            <h4 className="text-xs font-medium text-chrome-neutral-400">{category.name}</h4>
            <div className="flex flex-wrap gap-2">
              {category.topics.map((topic) => (
                <TopicChip
                  key={topic}
                  topic={topic}
                  active={preferredSet.has(topic.toLowerCase())}
                  blocked={blockedSet.has(topic.toLowerCase())}
                  saving={sameTopic(savingTopic, topic)}
                  onClick={() => void preferences.toggleInterest(topic)}
                />
              ))}
            </div>
          </section>
        ))}
      </TopicCard>
    </>
  );
}
