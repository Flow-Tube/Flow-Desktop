import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { copyText } from "../../lib/clipboard";
import { getString } from "../../lib/i18n/index";

/** A terminal command to copy, shown as text too since WebKitGTK may refuse the copy. */
export function CommandLine({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const label = copied ? getString("sync_copied") : getString("sync_copy_command");
  return (
    <div className="flex items-center gap-2 rounded-lg border border-chrome-neutral-800 bg-surface-container px-3 py-2">
      <code dir="ltr" className="min-w-0 flex-1 select-text break-all text-start font-mono text-xs text-chrome-neutral-200">
        {command}
      </code>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => void copyText(command).then(setCopied)}
        className="shrink-0 rounded-full p-1.5 text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  );
}
