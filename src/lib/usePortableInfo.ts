import { useEffect, useState } from "react";

import { getPortableInfo, type PortableInfo } from "./api/portable";

/** The portable copy's folder, or null for an installed app or while it loads. */
export function usePortableInfo(): PortableInfo | null {
  const [info, setInfo] = useState<PortableInfo | null>(null);
  useEffect(() => {
    let current = true;
    // A failed read leaves the section hidden, as for an installed app.
    getPortableInfo().then((value) => current && setInfo(value), () => undefined);
    return () => {
      current = false;
    };
  }, []);
  return info;
}
