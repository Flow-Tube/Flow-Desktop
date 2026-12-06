import { useEffect, useState } from "react";
import { getSetting } from "./api/db";
import { detectContentCountry } from "./api/youtube";
import { CONTENT_LANGUAGE_OPTIONS } from "./contentLanguages";
import { APP_LANGUAGES } from "./i18n/index";
import { matchLanguage, systemRegion } from "./i18n/languageMatch";
import { chooseAppLanguage } from "./i18n/useAppLanguage";
import { REGION_OPTIONS } from "./regionOptions";
import { SETTINGS } from "./settings/schema";
import { setSettingValue } from "../store/useAppSettingsStore";

/** Where the content country on screen came from. */
export type CountrySource = "saved" | "detecting" | "connection" | "fallback";

const DETECT_TIMEOUT_MS = 4000;

/**
 * The country to preselect: where YouTube places the connection, then the region the system's
 * language names, then the United States. Only countries the picker lists count.
 */
export function pickCountry(detected: string | null, systemTags: readonly string[]): { country: string; fromConnection: boolean } {
  const listed = (code: string | null) => (code && REGION_OPTIONS.some((option) => option.value === code) ? code : null);
  const connection = listed(detected);
  return { country: connection ?? listed(systemRegion(systemTags)) ?? "US", fromConnection: connection !== null };
}

function systemLanguages(): string[] {
  return navigator.languages?.length ? [...navigator.languages] : [navigator.language].filter(Boolean);
}

function detectWithin(ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), ms);
    detectContentCountry()
      .catch(() => null)
      .then((country) => {
        window.clearTimeout(timer);
        resolve(country);
      });
  });
}

let status: CountrySource = "saved";
const listeners = new Set<(next: CountrySource) => void>();
let filling: Promise<void> | null = null;

function report(next: CountrySource) {
  status = next;
  listeners.forEach((listener) => listener(next));
}

/**
 * Fills each of the three settings that was never saved. App language goes first, since choosing
 * one reloads the window, and the reloaded page carries on with the other two.
 */
async function fill(): Promise<void> {
  const tags = systemLanguages();
  const saved = await Promise.all([
    getSetting(SETTINGS.APP_LANGUAGE),
    getSetting(SETTINGS.CONTENT_LANGUAGE),
    getSetting(SETTINGS.TRENDING_REGION),
  ]).catch(() => null);
  if (!saved) return;
  const [appLanguage, contentLanguage, country] = saved;
  if (appLanguage === null) {
    const tag = matchLanguage(tags, APP_LANGUAGES);
    if (tag) {
      chooseAppLanguage(tag);
      return;
    }
    await setSettingValue(SETTINGS.APP_LANGUAGE, "");
  }
  if (contentLanguage === null) {
    const values = CONTENT_LANGUAGE_OPTIONS.map((option) => option.value);
    await setSettingValue(SETTINGS.CONTENT_LANGUAGE, matchLanguage(tags, values) ?? "");
  }
  if (country === null) {
    report("detecting");
    const pick = pickCountry(await detectWithin(DETECT_TIMEOUT_MS), tags);
    await setSettingValue(SETTINGS.TRENDING_REGION, pick.country);
    report(pick.fromConnection ? "connection" : "fallback");
  }
}

/** Suggests language and region the first time setup runs; values already saved stay as they are. */
export function useLanguageRegionDefaults(): CountrySource {
  const [source, setSource] = useState<CountrySource>(status);
  useEffect(() => {
    listeners.add(setSource);
    setSource(status);
    filling ??= fill().catch((error) => {
      console.warn("Failed to suggest language and region", error);
    });
    return () => {
      listeners.delete(setSource);
    };
  }, []);
  return source;
}
