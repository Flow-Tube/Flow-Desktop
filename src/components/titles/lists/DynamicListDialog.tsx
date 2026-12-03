import { useState, type FormEvent } from "react";

import type { ListRules, RulesScope } from "../../../lib/api/titleLists";
import type { TitleKind } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { browseStateFilters, rulesBrowseState } from "../../../lib/titles/dynamicRules";
import { useMyServices } from "../../../lib/titles/myServices";
import { useTitleGenres } from "../../../lib/titles/useTitleGenres";
import { BrowseFilterBar } from "../browse/BrowseFilterBar";
import { ServicesPicker } from "../services/ServicesPicker";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { InfoDialog } from "../../ui/InfoDialog";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { TextInput } from "../../ui/TextInput";
import { ToggleSwitch } from "../../ui/ToggleSwitch";

const MAX_NAME_CHARS = 100;

interface DynamicListDialogProps {
  title: string;
  name: string;
  rules: ListRules;
  onSave: (name: string, rules: ListRules) => Promise<boolean>;
  onClose: () => void;
}

/** A dynamic list's name and rules: where it looks, kind, filters, services, finished titles (Q12). */
export function DynamicListDialog({ title, name: initialName, rules: initial, onSave, onClose }: DynamicListDialogProps) {
  const [name, setName] = useState(initialName);
  const [rules, setRules] = useState<ListRules>(initial);
  const [saving, setSaving] = useState(false);
  const [choosingServices, setChoosingServices] = useState(false);
  const genres = useTitleGenres();
  const mine = useMyServices();
  const set = (patch: Partial<ListRules>) => setRules((current) => ({ ...current, ...patch }));
  const kinds: TitleKind[] = rules.kind ? [rules.kind] : ["movie", "tv"];
  // Genres the new kind doesn't have would stay picked but out of sight, so they go.
  const offeredGenres = (kind: TitleKind | null, picked: number[]) => {
    if (genres.length === 0) return picked;
    const offered = new Set(genres.filter((g) => kind === null || (kind === "movie" ? g.movie : g.tv)).map((g) => g.id));
    return picked.filter((id) => offered.has(id));
  };
  const pickKind = (kind: TitleKind | null) => set({ kind, filters: { ...rules.filters, genres: offeredGenres(kind, rules.filters.genres) } });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    const saved = { ...rules, filters: { ...rules.filters, genres: offeredGenres(rules.kind, rules.filters.genres) } };
    if (await onSave(name.trim(), saved)) onClose();
    else setSaving(false);
  };

  return (
    <InfoDialog title={title} closeLabel={getString("close")} onClose={onClose} wide>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <TextInput
          autoFocus
          value={name}
          maxLength={MAX_NAME_CHARS}
          onChange={setName}
          placeholder={getString("titles_dynamic_name_placeholder")}
          aria-label={getString("titles_list_name")}
          className="py-2"
        />
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-chrome-neutral-300">{getString("titles_dynamic_look_in")}</span>
          {/* Its own row, so the control keeps to its buttons' width. */}
          <div>
            <SegmentedControl<RulesScope>
            label={getString("titles_dynamic_look_in")}
            value={rules.scope}
            onChange={(scope) => set({ scope })}
            options={[
              { value: "tmdb", label: getString("titles_dynamic_scope_tmdb") },
                { value: "mine", label: getString("titles_dynamic_scope_mine") },
              ]}
            />
          </div>
          <p className="text-xs text-chrome-neutral-500">{getString(rules.scope === "tmdb" ? "titles_dynamic_scope_tmdb_desc" : "titles_dynamic_scope_mine_desc")}</p>
        </div>
        <div className="flex flex-col gap-3">
          <span className="text-sm font-medium text-chrome-neutral-300">{getString("titles_dynamic_filters")}</span>
          <div className="flex flex-wrap gap-2">
            {(["movie", "tv"] as const).map((kind) => (
              <Chip key={kind} type="button" active={rules.kind === kind} aria-pressed={rules.kind === kind} onClick={() => pickKind(rules.kind === kind ? null : kind)}>
                {getString(kind === "movie" ? "titles_pick_movies" : "titles_pick_shows")}
              </Chip>
            ))}
            <Chip
              type="button"
              active={rules.myServices}
              aria-pressed={rules.myServices}
              onClick={() => (mine.chosen ? set({ myServices: !rules.myServices }) : setChoosingServices(true))}
            >
              {getString("titles_services_title")}
            </Chip>
          </div>
          <BrowseFilterBar
            state={rulesBrowseState(rules.filters)}
            onChange={(state) => set({ filters: browseStateFilters(state) })}
            filtering="discover"
            kinds={kinds}
            genres={genres}
            panelHint={getString("titles_dynamic_filters_hint")}
          />
          <label className="flex items-center justify-between gap-4 text-sm text-chrome-neutral-200">
            {getString("titles_dynamic_hide_finished")}
            <ToggleSwitch checked={rules.hideFinished} onChange={(hideFinished) => set({ hideFinished })} />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {getString("cancel")}
          </Button>
          <Button type="submit" disabled={!name.trim() || saving}>
            {getString("titles_dynamic_save")}
          </Button>
        </div>
      </form>
      {choosingServices && <ServicesPicker onClose={() => setChoosingServices(false)} />}
    </InfoDialog>
  );
}
