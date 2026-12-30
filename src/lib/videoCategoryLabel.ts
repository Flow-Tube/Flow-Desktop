import { getString, type StringKey } from "./i18n/index";

/** YouTube names a video's category in English whatever language it is asked in. */
const LABELS: Readonly<Record<string, StringKey>> = {
  "Autos & Vehicles": "video_category_autos",
  Comedy: "video_category_comedy",
  Education: "video_category_education",
  Entertainment: "video_category_entertainment",
  "Film & Animation": "video_category_film",
  Gaming: "explore_category_gaming",
  "Howto & Style": "video_category_howto",
  Music: "explore_category_music",
  "News & Politics": "video_category_news",
  "Nonprofits & Activism": "video_category_nonprofits",
  "People & Blogs": "video_category_people",
  "Pets & Animals": "video_category_pets",
  "Science & Technology": "video_category_science",
  Sports: "explore_category_sports",
  "Travel & Events": "video_category_travel",
};

/** The category in the app's language; one Flow doesn't know shows as YouTube sent it. */
export function videoCategoryLabel(category: string): string {
  const key = LABELS[category];
  return key ? getString(key) : category;
}
