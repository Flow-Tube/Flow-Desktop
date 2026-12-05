import { useParams } from "react-router-dom";

import { BrowseView } from "../components/titles/browse/BrowseView";
import { rowTitle } from "../components/titles/rowTitles";
import { getString } from "../lib/i18n/index";

/** The full list behind a Movies & TV row's See all, page by page. */
export default function TitlesBrowse() {
  const key = useParams().key ?? "";
  return (
    <BrowseView
      browseKey={key}
      header={(label, loaded) => (
        <header className="border-b border-outline-soft pb-5">
          <h1 dir="auto" className="min-h-10 text-3xl font-bold tracking-tight text-chrome-neutral-100 lg:text-4xl">
            {rowTitle(key, label) ?? (loaded ? getString("titles_nav") : "")}
          </h1>
        </header>
      )}
    />
  );
}
