import { useTitleDownloadEvents } from "../../../lib/titles/useTitleDownloadEvents";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { TitleDownloadDialogHost } from "./TitleDownloadDialog";

/** Follows Movies & TV downloads while Movies & TV is on, and shows their dialog. */
export function TitleDownloadsHost() {
  const enabled = useTitlesEnabled();
  useTitleDownloadEvents(enabled);
  return enabled ? <TitleDownloadDialogHost /> : null;
}
