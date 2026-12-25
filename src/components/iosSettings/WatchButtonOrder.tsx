import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { usePreference } from "../../lib/usePreference";
import { WATCH_BUTTONS, parseWatchButtons, serializeWatchButtons, type WatchButton } from "../../lib/watchButtons";
import { SortableToggleList } from "../settings/SortableToggleList";

/** Which buttons stand under a video, and in what order. */
export function WatchButtonOrder() {
  const [value, setValue] = usePreference(SETTINGS.WATCH_BUTTONS);
  const places = parseWatchButtons(value);
  const isShown = (id: string) => places.some((place) => place.id === id && place.shown);
  return (
    <SortableToggleList
      order={places.map((place) => place.id)}
      label={getString("ios_page_watch_buttons")}
      labelOf={(id) => getString(WATCH_BUTTONS[id as WatchButton])}
      statusOf={(_, enabled) => getString(enabled ? "ios_watch_button_shown" : "ios_watch_button_hidden")}
      isEnabled={isShown}
      onReorder={(order) => setValue(serializeWatchButtons(order.map((id) => ({ id: id as WatchButton, shown: isShown(id) }))))}
      onToggle={(id, on) => setValue(serializeWatchButtons(places.map((place) => (place.id === id ? { ...place, shown: on } : place))))}
    />
  );
}
