import { invoke } from "@tauri-apps/api/core";

import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

export const TRANSLATION_PROVIDERS = ["off", "google", "mymemory", "lingva", "simplytranslate", "libretranslate"] as const;
export type TranslationProvider = (typeof TRANSLATION_PROVIDERS)[number];

export interface TranslatedText {
  translated: string;
  detectedLang?: string | null;
  provider: string;
}

const cache = new Map<string, TranslatedText>();

const PRESERVED_REGIONS = new Set(["zh-CN", "zh-TW", "pt-BR"]);

/** Resolves `"app"` to Flow's chosen UI language (or browser locale when on `"system"`). */
export function resolveTargetLanguage(targetSetting: string | undefined, appLanguage: string | undefined): string {
  const raw = !targetSetting || targetSetting === "app"
    ? (!appLanguage || appLanguage === "system" ? (typeof navigator !== "undefined" ? navigator.language : "en") : appLanguage)
    : targetSetting;
  const cleaned = raw.trim().replace("_", "-");
  if (!cleaned) return "en";
  const [base = "en", region] = cleaned.split("-");
  const candidate = region ? `${base.toLowerCase()}-${region.toUpperCase()}` : base.toLowerCase();
  if (PRESERVED_REGIONS.has(candidate)) return candidate;
  return base.toLowerCase();
}

export function readTranslationProvider(raw: string | undefined): TranslationProvider {
  return TRANSLATION_PROVIDERS.find((item) => item === raw) ?? "off";
}

export function useTranslationConfig() {
  const provider = useAppSettingsStore((state) => readTranslationProvider(state.values[SETTINGS.TRANSLATION_PROVIDER]));
  const targetSetting = useAppSettingsStore((state) => state.values[SETTINGS.TRANSLATION_TARGET_LANGUAGE] ?? "app");
  const appLanguage = useAppSettingsStore((state) => state.values[SETTINGS.APP_LANGUAGE] ?? "system");
  const targetLang = resolveTargetLanguage(targetSetting, appLanguage);
  return { enabled: provider !== "off", provider, targetLang };
}

export async function translateText(text: string, targetLang: string, provider: TranslationProvider): Promise<TranslatedText> {
  if (provider === "off") throw new Error("Translation is turned off");
  const key = `${provider}\0${targetLang}\0${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = await invoke<TranslatedText>("translate_text", { text, targetLang, provider });
  if (cache.size > 200) cache.clear();
  cache.set(key, result);
  return result;
}

export function clearTranslationCache() {
  cache.clear();
}
