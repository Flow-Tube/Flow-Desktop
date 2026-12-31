import { invokeBackend } from "./errors";

/** Part of the window, in fractions of its size. */
export interface PageArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A small JPEG of `area` of this window's page, or null when the system can't draw one. */
export async function takePageSnapshot(area: PageArea): Promise<Blob | null> {
  const bytes = await invokeBackend<ArrayBuffer>("page_snapshot", { area });
  return bytes.byteLength > 0 ? new Blob([bytes], { type: "image/jpeg" }) : null;
}
