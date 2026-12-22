import type { SectionItem } from "../../lib/api/mediaExt";
import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { useSourceSections } from "../../lib/titles/useSourceSections";
import { useMediaSourcesStore } from "../../store/useMediaSourcesStore";
import type { PosterItem } from "./TitlePosterCard";
import { TitleSectionHeading } from "./TitleSectionHeading";
import { TitleShelf } from "./TitleShelf";

const langs = (codes: string[]) => codes.map((c) => c.toUpperCase()).join(", ");

/**
 * "Ep 9 · Dub IT" or "Sub IT": which episode and which version a source's row is about. A subbed
 * version also names its (original) audio, so subtitles decide first; audio alone is a dub.
 */
export function sectionBadge(item: SectionItem): string | null {
  const version =
    item.subLangs.length > 0
      ? getString("titles_badge_sub", langs(item.subLangs))
      : item.audioLangs.length > 0
        ? getString("titles_badge_dub", langs(item.audioLangs))
        : null;
  return joinIsolated([item.episode ? getString("titles_badge_episode", item.episode) : null, version], " · ") || null;
}

/** Rows from the enabled sources themselves, under each source's name, after TMDB's own rows. */
export function SourceRows({ id, savedIds, idOf }: { id: string; savedIds: ReadonlySet<string>; idOf: (item: PosterItem) => string }) {
  const anyProvider = useMediaSourcesStore((s) => s.extensions.some((e) => e.kind === "provider" && e.enabled));
  const update = useSourceSections(anyProvider);
  if (!update || update.sections.length === 0) return null;
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-8">
      <TitleSectionHeading title={getString("titles_section_sources")} />
      {update.sections.map((section) => (
        <TitleShelf
          key={`${section.providerId}/${section.id}`}
          title={getString("titles_source_row", section.providerName, section.title)}
          items={section.items.map((item) => ({ ...item, badge: sectionBadge(item) }))}
          savedIds={savedIds}
          idOf={idOf}
          browsing
          lazy
        />
      ))}
    </section>
  );
}
