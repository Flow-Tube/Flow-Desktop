import { useEffect, useState } from "react";

import { getTitleGenres, type TitleGenre } from "../api/titles";

/** TMDB's movie and show genres; empty until they load, or when they can't. */
export function useTitleGenres(): TitleGenre[] {
  const [genres, setGenres] = useState<TitleGenre[]>([]);
  useEffect(() => {
    let current = true;
    getTitleGenres().then(
      (list) => current && setGenres(list),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return genres;
}
