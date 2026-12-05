import { useTitleDownloadEvents } from "../../../lib/titles/useTitleDownloadEvents";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { AddToListHost } from "../lists/AddToListDialog";
import { PosterPickerHost } from "../posters/PosterPicker";
import { TitleDownloadDialogHost } from "./TitleDownloadDialog";

/** Follows Movies & TV downloads while Movies & TV is on, and shows their dialog, the add-to-list one and the poster picker. */
export function TitleDownloadsHost() {
  const enabled = useTitlesEnabled();
  useTitleDownloadEvents(enabled);
  return enabled ? (
    <>
      <TitleDownloadDialogHost />
      <AddToListHost />
      <PosterPickerHost />
    </>
  ) : null;
}
