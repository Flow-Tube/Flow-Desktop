/** ISO 639-2 audio codes streams use, as the ISO 639-1 codes Flow compares. */
const THREE_LETTER: Record<string, string> = {
  eng: "en", kor: "ko", jpn: "ja", spa: "es", fra: "fr", fre: "fr", deu: "de", ger: "de", ita: "it",
  por: "pt", rus: "ru", zho: "zh", chi: "zh", ara: "ar", hin: "hi", tur: "tr", pol: "pl", nld: "nl", dut: "nl",
};

/** The primary language of a tag such as `en-US`, `kor` or `pt_BR`, in two letters when known. */
export function primaryLanguage(tag: string | null | undefined): string {
  const primary = (tag ?? "").toLowerCase().replace(/^forced-/, "").split(/[-_]/)[0] ?? "";
  return THREE_LETTER[primary] ?? primary;
}

/** A language's name in the interface language, or its code when the system doesn't know it. */
export function languageName(lang: string | null | undefined): string | null {
  if (!lang) return null;
  try {
    return new Intl.DisplayNames(undefined, { type: "language" }).of(lang) ?? lang.toUpperCase();
  } catch {
    return lang.toUpperCase();
  }
}

/** The index of the first track in `wanted`'s language, or -1. */
export function trackFor(tracks: ReadonlyArray<{ lang?: string | null }>, wanted: string | null): number {
  if (!wanted) return -1;
  const target = primaryLanguage(wanted);
  return tracks.findIndex((track) => primaryLanguage(track.lang) === target);
}

/** What this device's player can decode beyond H.264, so the backend drops streams it can't play. */
export interface TitleDecoders {
  hevc: boolean;
  av1: boolean;
  /** Dolby Digital and Dolby Digital Plus, which many MKV files carry. */
  ac3: boolean;
  eac3: boolean;
}

export function titleDecoders(): TitleDecoders {
  const source = globalThis.MediaSource;
  if (!source?.isTypeSupported) return { hevc: false, av1: false, ac3: false, eac3: false };
  return {
    hevc: source.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"'),
    av1: source.isTypeSupported('video/mp4; codecs="av01.0.08M.08"'),
    ac3: source.isTypeSupported('audio/mp4; codecs="ac-3"'),
    eac3: source.isTypeSupported('audio/mp4; codecs="ec-3"'),
  };
}
