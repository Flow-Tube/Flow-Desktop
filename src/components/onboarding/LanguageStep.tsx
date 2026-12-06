import type { ReactNode } from "react";
import { Globe, Languages, MessageSquareText } from "lucide-react";
import { Select } from "../ui/Select";
import { CONTENT_LANGUAGE_OPTIONS } from "../../lib/contentLanguages";
import { appLanguageOptions } from "../../lib/i18n/appLanguageOptions";
import { getString } from "../../lib/i18n/index";
import { useAppLanguage } from "../../lib/i18n/useAppLanguage";
import { REGION_OPTIONS } from "../../lib/regionOptions";
import { SETTINGS } from "../../lib/settings/schema";
import { usePreference } from "../../lib/usePreference";
import { useLanguageRegionDefaults, type CountrySource } from "../../lib/useLanguageRegionDefaults";

const COUNTRY_NOTE: Partial<Record<CountrySource, Parameters<typeof getString>[0]>> = {
  detecting: "onboarding_country_detecting",
  connection: "onboarding_country_detected",
};

function Row({ icon, title, summary, children }: { icon: ReactNode; title: string; summary: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span className="shrink-0 text-chrome-neutral-400">{icon}</span>
        <div className="min-w-0">
          <div className="text-base font-medium text-chrome-neutral-100">{title}</div>
          <div className="text-sm text-chrome-neutral-400">{summary}</div>
        </div>
      </div>
      <div className="w-full sm:w-60 sm:shrink-0">{children}</div>
    </div>
  );
}

/** App language, content country and content language, the same choices Settings > Language has. */
export function LanguageStep() {
  const source = useLanguageRegionDefaults();
  const [appLanguage, setAppLanguage] = useAppLanguage();
  const [country, setCountry] = usePreference(SETTINGS.TRENDING_REGION, "US");
  const [contentLanguage, setContentLanguage] = usePreference(SETTINGS.CONTENT_LANGUAGE, "");
  const countryNote = COUNTRY_NOTE[source];

  return (
    <div className="flex w-full flex-col gap-8 pb-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="mb-3 text-5xl font-semibold tracking-tight text-chrome-neutral-100">
          {getString("onboarding_language_title")}
        </h1>
        <p className="text-lg text-chrome-neutral-400">{getString("onboarding_language_subtitle")}</p>
      </div>
      <div className="flex flex-col divide-y divide-outline-soft rounded-2xl surface-panel">
        <Row icon={<Languages size={20} />} title={getString("settings_app_language")} summary={getString("settings_app_language_desc")}>
          <Select value={appLanguage} onChange={setAppLanguage} options={appLanguageOptions()} />
        </Row>
        <Row
          icon={<Globe size={20} />}
          title={getString("settings_trending_region")}
          summary={countryNote ? getString(countryNote) : getString("settings_content_country_desc")}
        >
          <Select value={country} onChange={setCountry} options={REGION_OPTIONS} disabled={source === "detecting"} />
        </Row>
        <Row
          icon={<MessageSquareText size={20} />}
          title={getString("settings_content_language")}
          summary={getString("settings_content_language_desc")}
        >
          <Select
            value={contentLanguage}
            onChange={setContentLanguage}
            options={[{ value: "", label: getString("settings_content_language_default") }, ...CONTENT_LANGUAGE_OPTIONS]}
          />
        </Row>
      </div>
      <p className="text-sm text-chrome-neutral-500">{getString("onboarding_language_footnote")}</p>
    </div>
  );
}
