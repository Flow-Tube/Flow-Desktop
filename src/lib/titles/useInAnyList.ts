import { useEffect, useState } from "react";

import { getListMemberships } from "../api/titleLists";
import { useTitleListsStore } from "../../store/useTitleListsStore";

/** Whether the title is in any of the viewer's lists; false until known or when the read fails. */
export function useInAnyList(id: string): boolean {
  // The store reloads its lists after every add or remove, which asks again.
  const lists = useTitleListsStore((s) => s.lists);
  const [inAny, setInAny] = useState(false);
  useEffect(() => {
    let live = true;
    getListMemberships(id)
      .then((ids) => live && setInAny(ids.length > 0))
      .catch(() => live && setInAny(false));
    return () => {
      live = false;
    };
  }, [id, lists]);
  return inAny;
}
