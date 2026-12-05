import { useEffect, useState } from "react";

import { getCertifications, type Certification } from "../api/titles";

/** The content country's movie ratings for the age limit setting; empty while off, loading or failed. */
export function useCertifications(enabled: boolean): Certification[] {
  const [ratings, setRatings] = useState<Certification[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    getCertifications().then(
      (list) => current && setRatings(list),
      (error: unknown) => {
        console.error("Failed to load age ratings", error);
        if (current) setRatings([]);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled]);
  return ratings;
}
