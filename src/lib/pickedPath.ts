/**
 * The dialog plugin hands a picked file over as a `file://` URL on iOS (and Android), but the backend
 * reads plain paths. The iOS picker copies the file into the app's own temporary folder first, so the
 * path behind the URL is readable without asking for access.
 */
export function pickedPath(selected: string): string {
  if (!selected.startsWith("file://")) return selected;
  return decodeURIComponent(new URL(selected).pathname);
}
