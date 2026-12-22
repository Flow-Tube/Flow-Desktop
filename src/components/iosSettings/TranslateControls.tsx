import { useEffect, useState } from "react";
import { Languages, Loader2 } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { translateText, useTranslationConfig } from "../../lib/iosTranslate";
import { useUiStore } from "../../store/useUiStore";

/** Holds one piece of text's translated copy and toggles between it and the original. */
export function useTextTranslation(text: string | null | undefined) {
  const { enabled, provider, targetLang } = useTranslationConfig();
  const [translated, setTranslated] = useState<string | null>(null);
  const [showing, setShowing] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setTranslated(null);
    setShowing(false);
    setLoading(false);
  }, [text, provider, targetLang]);

  const toggle = async () => {
    if (!text?.trim() || !enabled || loading) return;
    if (translated !== null) {
      setShowing((value) => !value);
      return;
    }
    setLoading(true);
    try {
      const result = await translateText(text, targetLang, provider);
      setTranslated(result.translated);
      setShowing(true);
    } catch {
      useUiStore.getState().showToast({ variant: "error", message: getString("ios_translate_failed") });
    } finally {
      setLoading(false);
    }
  };

  return {
    enabled: enabled && Boolean(text?.trim()),
    showing: showing && translated !== null,
    translated,
    loading,
    toggle,
  };
}

/** Compact inline toggle placed under a video title or comment when translation is turned on. */
export function TranslateAction({
  showing,
  loading,
  onToggle,
  compact = false,
}: {
  showing: boolean;
  loading: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={loading}
      onClick={onToggle}
      className={`inline-flex items-center gap-1 rounded-full font-medium text-chrome-neutral-400 transition-colors hover:text-chrome-neutral-100 disabled:opacity-60 ${
        compact ? "text-[11px]" : "text-xs"
      }`}
    >
      {loading ? <Loader2 size={compact ? 11 : 13} className="animate-spin" /> : <Languages size={compact ? 11 : 13} />}
      <span>{getString(showing ? "ios_translate_original" : "ios_translate_action")}</span>
    </button>
  );
}

/** Renders a translated video title line and its inline toggle under the original heading. */
export function TitleTranslation({ title }: { title: string }) {
  const state = useTextTranslation(title);
  if (!state.enabled) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      {state.showing && state.translated && (
        <p dir="auto" className="select-text text-base font-semibold leading-snug text-chrome-neutral-200">
          {state.translated}
        </p>
      )}
      <TranslateAction showing={state.showing} loading={state.loading} onToggle={() => void state.toggle()} />
    </div>
  );
}

/** Inline translate button and translated body for a comment or reply. */
export function CommentTranslation({ text, reply = false }: { text: string; reply?: boolean }) {
  const state = useTextTranslation(text);
  if (!state.enabled) return null;
  return (
    <div className="mt-1.5 space-y-1">
      {state.showing && state.translated && (
        <p
          dir="auto"
          className={`select-text whitespace-pre-wrap rounded-xl bg-surface-container-low px-3 py-2 text-chrome-neutral-100 ${
            reply ? "text-xs" : "text-sm"
          }`}
        >
          {state.translated}
        </p>
      )}
      <TranslateAction showing={state.showing} loading={state.loading} onToggle={() => void state.toggle()} compact={reply} />
    </div>
  );
}
