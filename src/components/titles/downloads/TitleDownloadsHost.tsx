import { useTitleDownloadEvents } from "../../../lib/titles/useTitleDownloadEvents";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { AddToListHost } from "../lists/AddToListDialog";
import { TitleDownloadDialogHost } from "./TitleDownloadDialog";

/** Follows Movies & TV downloads while Movies & TV is on, and shows their dialog and the add-to-list one. */
export function TitleDownloadsHost() {
  const enabled = useTitlesEnabled();
  useTitleDownloadEvents(enabled);
  return enabled ? (
    <>
      <TitleDownloadDialogHost />
      <AddToListHost />
    </>
  ) : null;
}
