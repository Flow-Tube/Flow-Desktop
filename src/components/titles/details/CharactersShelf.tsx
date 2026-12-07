import type { AnimeCharacter } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { anilistStaffPath } from "../../../lib/titles/paths";
import { ShelfScroller } from "../../ui/ShelfScroller";
import { PersonCard } from "./PersonCard";

/** An anime's characters from AniList; each opens its Japanese voice actor's page. */
export function CharactersShelf({ characters }: { characters: AnimeCharacter[] }) {
  if (characters.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_characters_voices")}</h2>
      <ShelfScroller className="hide-scrollbar -mx-3 flex snap-x scroll-px-3 gap-4 px-3 pb-2">
        {characters.map((character, index) => (
          <PersonCard
            key={`${character.name}:${index}`}
            name={character.name}
            role={character.voice?.name ?? null}
            image={character.image}
            to={character.voice ? anilistStaffPath(character.voice.id) : null}
          />
        ))}
      </ShelfScroller>
    </section>
  );
}
