import { useEffect, useState } from "react";

import { getTitlesStatus } from "../api/titles";

/** Whether a TMDB key is in use (the user's or the built-in one); `null` until known. */
export function useTitlesKeyStatus(userKey: string): boolean | null {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    getTitlesStatus().then(
      (status) => current && setHasKey(status.hasKey),
      () => current && setHasKey(null),
    );
    return () => {
      current = false;
    };
  }, [userKey]);
  return hasKey;
}
