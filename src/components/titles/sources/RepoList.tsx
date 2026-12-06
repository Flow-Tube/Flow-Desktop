import { useState } from "react";
import { Library, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";

import type { RepoSummary } from "../../../lib/api/mediaExt";
import { normalizeBackendError } from "../../../lib/api/errors";
import { previewRepo } from "../../../lib/api/mediaExt";
import { getString } from "../../../lib/i18n/index";
import { formatTimeAgo } from "../../../lib/timeAgo";
import { useConfirmStore } from "../../../store/useConfirmStore";
import { useMediaSourcesStore } from "../../../store/useMediaSourcesStore";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";
import { TextInput } from "../../ui/TextInput";
import { sourceListError } from "./sourceErrors";

const ROW_BUTTON =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Paste a list's address, see its name and key, then trust it. */
export function AddRepoRow() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = useMediaSourcesStore((s) => s.add);
  const ask = useConfirmStore((s) => s.ask);
  const showToast = useUiStore((s) => s.showToast);

  const submit = async () => {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const preview = await previewRepo(url.trim());
      const trusted = await ask({
        icon: ShieldCheck,
        title: getString("media_sources_trust_title"),
        message: getString("media_sources_trust_body", preview.providers, preview.extractors),
        item: { title: preview.name, subtitle: getString("media_sources_key_words", preview.fingerprint.join(" ")) },
        confirmLabel: getString("media_sources_trust_confirm"),
      });
      if (!trusted) return;
      const report = await add(preview);
      setUrl("");
      showToast({
        variant: "success",
        message:
          report.skipped.length > 0
            ? getString("media_sources_added_skipped", report.installed, report.skipped.length)
            : getString("media_sources_added", report.installed),
      });
    } catch (caught) {
      setError(getString(sourceListError(normalizeBackendError(caught).kind)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-5 py-4">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextInput
          type="url"
          value={url}
          onChange={setUrl}
          spellCheck={false}
          autoComplete="off"
          dir="ltr"
          placeholder={getString("media_sources_add_placeholder")}
          aria-label={getString("media_sources_add_label")}
          className="min-w-0 flex-1 focus-visible:ring-2 focus-visible:ring-primary"
        />
        <Button type="submit" disabled={busy || !url.trim()}>
          {busy ? getString("media_sources_checking") : getString("media_sources_add")}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-chrome-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function RepoRow({ repo }: { repo: RepoSummary }) {
  const remove = useMediaSourcesStore((s) => s.remove);
  const ask = useConfirmStore((s) => s.ask);
  const showToast = useUiStore((s) => s.showToast);

  const onRemove = async () => {
    const confirmed = await ask({
      title: getString("media_sources_remove_title"),
      message: getString("media_sources_remove_body"),
      item: { title: repo.name, subtitle: repo.url },
      confirmLabel: getString("media_sources_remove"),
      destructive: true,
    });
    if (!confirmed) return;
    await remove(repo.url).catch(() => showToast({ variant: "error", message: getString("media_sources_save_failed") }));
  };

  return (
    <div className="flex items-start gap-3 px-5 py-4">
      <Library className="mt-0.5 h-4 w-4 shrink-0 text-chrome-neutral-400" />
      <div className="min-w-0 flex-1">
        <p dir="auto" className="text-sm font-medium text-chrome-neutral-200">{repo.name}</p>
        <p dir="ltr" className="break-all text-start text-xs text-chrome-neutral-500">{repo.url}</p>
        <p className="mt-1 text-xs text-chrome-neutral-400">{getString("media_sources_key_words", repo.fingerprint.join(" "))}</p>
        {repo.lastErrorKind ? (
          <p className="mt-1 text-xs text-chrome-red-400">{getString(sourceListError(repo.lastErrorKind))}</p>
        ) : repo.lastChecked ? (
          <p className="mt-1 text-xs text-chrome-neutral-500">
            {getString("media_sources_checked", formatTimeAgo(repo.lastChecked, Date.now()))}
          </p>
        ) : null}
      </div>
      <button type="button" onClick={() => void onRemove()} aria-label={getString("media_sources_remove_named", repo.name)} title={getString("media_sources_remove")} className={ROW_BUTTON}>
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

export function RepoList() {
  const repos = useMediaSourcesStore((s) => s.repos);
  const checking = useMediaSourcesStore((s) => s.checking);
  const update = useMediaSourcesStore((s) => s.update);
  const showToast = useUiStore((s) => s.showToast);

  if (repos.length === 0) {
    return <p className="px-5 pb-4 text-xs text-chrome-neutral-500">{getString("media_sources_empty")}</p>;
  }
  return (
    <>
      {repos.map((repo) => (
        <RepoRow key={repo.url} repo={repo} />
      ))}
      <div className="flex items-center justify-between gap-4 px-5 py-4">
        <p className="text-xs text-chrome-neutral-400">{getString("media_sources_update_desc")}</p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={checking}
          onClick={async () => {
            const error = await update(true);
            showToast(
              error
                ? { variant: "error", message: getString(sourceListError(error.kind)) }
                : { variant: "success", message: getString("media_sources_updated") },
            );
          }}
        >
          <RefreshCw size={14} className={checking ? "animate-spin" : undefined} />
          {checking ? getString("media_sources_checking") : getString("media_sources_update_now")}
        </Button>
      </div>
    </>
  );
}
