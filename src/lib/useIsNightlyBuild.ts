import { useEffect, useState } from "react";
import { getAppMetadata } from "./appMetadata";

export const isNightlyIdentifier = (identifier: string): boolean => identifier.endsWith(".nightly");

/** Whether this is a nightly build; false until the app's identifier is known. */
export function useIsNightlyBuild(): boolean {
  const [nightly, setNightly] = useState(false);
  useEffect(() => {
    let active = true;
    void getAppMetadata().then((metadata) => {
      if (active) setNightly(isNightlyIdentifier(metadata.identifier));
    });
    return () => {
      active = false;
    };
  }, []);
  return nightly;
}
