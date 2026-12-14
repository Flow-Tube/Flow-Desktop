/** Tags the site and this list spell apart from the system's (`he` is `iw` there, and so on). */
const ALIASES: Record<string, string> = { he: "iw", nb: "no", nn: "no", tl: "fil", in: "id" };

/** The forms of one system tag to look for, most specific first. */
function candidates(tag: string): string[] {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag);
  } catch {
    return [];
  }
  const language = ALIASES[locale.language] ?? locale.language;
  const region = locale.region ?? "";
  const script = locale.script ?? "";
  if (language === "zh") {
    const traditional = script === "Hant" || ["TW", "HK", "MO"].includes(region);
    return traditional ? [region === "HK" ? "zh-HK" : "zh-TW", "zh-TW", "yue-Hant"] : ["zh-CN"];
  }
  if (language === "yue") return ["yue-Hant", "zh-HK", "zh-TW"];
  if (language === "pt") return region === "BR" ? ["pt-BR", "pt"] : ["pt", "pt-BR"];
  return [region ? `${language}-${region}` : "", language].filter(Boolean);
}

/**
 * The first of the system's languages, best first, that `available` offers. English stops the
 * search with `null`, as does finding nothing: English is what Flow uses when nothing is chosen.
 */
export function matchLanguage(systemTags: readonly string[], available: readonly string[]): string | null {
  const offered = new Map(available.map((tag) => [tag.toLowerCase(), tag]));
  for (const tag of systemTags) {
    const forms = candidates(tag);
    if (forms[forms.length - 1] === "en") return null;
    const found = forms.map((form) => offered.get(form.toLowerCase())).find(Boolean);
    if (found) return found;
  }
  return null;
}

/** The country the system's languages name first, such as `DE` for `de-DE`, if any. */
export function systemRegion(systemTags: readonly string[]): string | null {
  for (const tag of systemTags) {
    try {
      const region = new Intl.Locale(tag).region;
      if (region && /^[A-Z]{2}$/.test(region)) return region;
    } catch {
      // An unreadable tag names no region; try the next.
    }
  }
  return null;
}
