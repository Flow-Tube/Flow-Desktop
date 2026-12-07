import { ExternalLink, Tv } from "lucide-react";

import type { WatchProvider, WhereToWatch as Where } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { openExternalOrOfferCopy } from "../../../lib/openExternal";
import { mineFirst, useMyServices } from "../../../lib/titles/myServices";
import { useImageFallback } from "../../../lib/useImageFallback";
import { Button } from "../../ui/Button";

const TIERS = [
  ["stream", "titles_watch_stream"],
  ["free", "titles_watch_free"],
  ["ads", "titles_watch_ads"],
  ["rentOrBuy", "titles_watch_rent_buy"],
] as const;

function ProviderLogo({ provider, mine }: { provider: WatchProvider; mine: boolean }) {
  const { src, onError } = useImageFallback([provider.logo]);
  const label = mine ? `${provider.name} · ${getString("titles_services_yours")}` : provider.name;
  return (
    <li
      title={label}
      className={`grid h-11 w-11 place-items-center overflow-hidden rounded-xl bg-surface-container-high text-chrome-neutral-400 ${mine ? "ring-2 ring-primary" : ""}`}
    >
      {src ? <img src={src} alt={provider.name} loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" /> : <Tv size={18} aria-label={provider.name} />}
    </li>
  );
}

/** The services a title is on in the content country, by tier, with the JustWatch credit TMDB asks for. */
export function WhereToWatch({ watch }: { watch: Where }) {
  const { ids: mine } = useMyServices();
  const tiers = TIERS.filter(([key]) => watch[key].length > 0);
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-chrome-neutral-400">{getString("titles_where_to_watch")}</h3>
      {tiers.length === 0 ? (
        <p className="text-sm text-chrome-neutral-400">{getString("titles_watch_none")}</p>
      ) : (
        tiers.map(([key, label]) => (
          <div key={key} className="flex flex-col gap-2">
            <span className="text-xs font-medium text-chrome-neutral-500">{getString(label)}</span>
            <ul aria-label={getString(label)} className="flex flex-wrap gap-2">
              {mineFirst(watch[key], mine).map((provider) => (
                <ProviderLogo key={provider.id} provider={provider} mine={mine.has(provider.id)} />
              ))}
            </ul>
          </div>
        ))
      )}
      <div className="flex flex-wrap items-center gap-3">
        {watch.link && tiers.length > 0 ? (
          <Button type="button" variant="tonal" size="sm" onClick={() => void openExternalOrOfferCopy(watch.link!)} className="focus-visible:ring-2 focus-visible:ring-primary">
            <ExternalLink size={14} />
            {getString("titles_watch_open")}
          </Button>
        ) : null}
        <span className="text-xs text-chrome-neutral-500">{getString("titles_watch_credit")}</span>
      </div>
    </div>
  );
}
