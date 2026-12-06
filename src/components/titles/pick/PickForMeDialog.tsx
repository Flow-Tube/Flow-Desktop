import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getPlural, getString } from "../../../lib/i18n/index";
import { titlePath } from "../../../lib/titles/paths";
import { NO_PICK_FILTERS, decadesOf, fits, pickOne, type PickFilters } from "../../../lib/titles/pickForMe";
import { usePickForMe, type PickSource } from "../../../lib/titles/usePickForMe";
import { useMyServices, useServiceChoices } from "../../../lib/titles/myServices";
import { useTitleGenres } from "../../../lib/titles/useTitleGenres";
import { useTitleListsStore } from "../../../store/useTitleListsStore";
import { InfoDialog } from "../../ui/InfoDialog";
import { Select } from "../../ui/Select";
import { ServicesPicker } from "../services/ServicesPicker";
import { PickFilterBar } from "./PickFilterBar";
import { PickResult } from "./PickResult";

/** Picks a title to watch from Plan to watch or a list, never the same one twice in a session (Q11). */
export function PickForMeDialog({ initial, onClose }: { initial: PickSource; onClose: () => void }) {
  const navigate = useNavigate();
  const [source, setSource] = useState<PickSource>(initial);
  const [filters, setFilters] = useState<PickFilters>(NO_PICK_FILTERS);
  const [picked, setPicked] = useState<string[]>([]);
  const [choosingServices, setChoosingServices] = useState(false);
  const lists = useTitleListsStore((s) => s.lists);
  const { candidates, facts, failed } = usePickForMe(source);
  const genres = useTitleGenres();
  const mine = useMyServices();
  const services = useServiceChoices(mine.chosen);

  const fitting = useMemo(
    () => (candidates && facts ? candidates.filter((c) => fits(c, facts[c.id], filters, mine.ids)) : null),
    [candidates, facts, filters, mine.ids],
  );
  // The newest pick that still fits; changed filters that drop it pick afresh.
  const current = useMemo(() => {
    const last = picked[picked.length - 1];
    return fitting?.find((c) => c.id === last) ?? null;
  }, [fitting, picked]);
  const [cycled, setCycled] = useState(false);

  useEffect(() => {
    if (!fitting || current) return;
    const next = pickOne(fitting, new Set(picked));
    if (next) setPicked((all) => [...all, next.id]);
  }, [fitting, current, picked]);

  const again = () => {
    if (!fitting) return;
    const next = pickOne(fitting, new Set(picked));
    // Every fitting title has come up once: start a new round.
    setCycled(!next);
    setPicked(next ? [...picked, next.id] : []);
  };

  const toggleServices = () => {
    if (!mine.chosen) setChoosingServices(true);
    else setFilters({ ...filters, myServices: !filters.myServices });
  };
  const sourceOptions = [
    { value: "plan", label: getString("titles_pick_plan") },
    ...lists.map((list) => ({ value: String(list.id), label: list.name })),
  ];
  const on = current && facts && services.status === "ready" ? services.services.filter((s) => mine.ids.has(s.id) && facts[current.id]?.providers.includes(s.id)) : [];

  return (
    <InfoDialog title={getString("titles_pick_title")} closeLabel={getString("close")} onClose={onClose} wide>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-chrome-neutral-400">{getString("titles_pick_from")}</span>
          <Select
            value={String(source)}
            onChange={(value) => {
              setSource(value === "plan" ? "plan" : Number(value));
              setPicked([]);
            }}
            options={sourceOptions}
            className="w-56"
          />
        </div>
        <PickFilterBar filters={filters} onChange={setFilters} genres={genres} decades={decadesOf(candidates ?? [])} onMyServices={toggleServices} />
        {failed ? (
          <p className="py-8 text-center text-sm text-chrome-neutral-400">{getString("titles_pick_failed")}</p>
        ) : fitting === null ? (
          <p className="py-8 text-center text-sm text-chrome-neutral-400">{getString("loading")}</p>
        ) : candidates?.length === 0 ? (
          <p className="py-8 text-center text-sm text-chrome-neutral-400">{getString("titles_pick_empty")}</p>
        ) : fitting.length === 0 ? (
          <p className="py-8 text-center text-sm text-chrome-neutral-400">{getString("titles_pick_none_fit")}</p>
        ) : current ? (
          <PickResult
            pick={current}
            facts={facts?.[current.id]}
            genres={genres}
            on={on}
            onOpen={() => {
              onClose();
              navigate(titlePath(current.kind, current.tmdb));
            }}
            onAgain={again}
          />
        ) : null}
        {cycled && <p className="text-xs text-chrome-neutral-400">{getString("titles_pick_all_seen")}</p>}
        {fitting && fitting.length > 0 && <p className="text-xs tabular-nums text-chrome-neutral-500">{getPlural("titles_pick_fit_count", fitting.length)}</p>}
      </div>
      {choosingServices && (
        <ServicesPicker
          onClose={() => setChoosingServices(false)}
        />
      )}
    </InfoDialog>
  );
}
