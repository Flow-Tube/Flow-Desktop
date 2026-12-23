import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Settings2, X } from "lucide-react";

import { getString, type StringKey } from "../../lib/i18n/index";
import { Button } from "../ui/Button";

/** Why there was no scan (src-tauri/src/ios_camera.rs). */
const PROBLEMS: Record<string, StringKey> = {
  denied: "ios_camera_denied",
  unavailable: "ios_camera_unavailable",
};

/** Scans with the iPhone's own full-screen camera page, and says what to do when it can't open. */
export function NativeCameraScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const handlers = useRef({ onResult, onClose });
  handlers.current = { onResult, onClose };

  // Once per opening: the parent's handlers can change while the camera is up.
  useEffect(() => {
    let gone = false;
    invoke<string | null>("ios_scan_qr_code", { hint: getString("ios_camera_hint"), closeLabel: getString("close") }).then(
      (text) => {
        if (gone) return;
        if (text) handlers.current.onResult(text);
        else handlers.current.onClose();
      },
      (reason) => {
        if (!gone) setProblem(String(reason));
      },
    );
    return () => {
      gone = true;
    };
  }, []);

  if (problem === null) return null;
  return (
    <div role="alert" className="mt-4 flex flex-col gap-3 rounded-2xl bg-surface-container-high p-4">
      <p className="text-sm leading-snug text-chrome-neutral-100">{getString(PROBLEMS[problem] ?? "sync_camera_error")}</p>
      <div className="flex flex-wrap gap-2">
        {problem === "denied" && (
          <Button onClick={() => void invoke("ios_open_app_settings").catch(() => {})}>
            <Settings2 className="h-4 w-4" /> {getString("ios_open_settings")}
          </Button>
        )}
        <Button variant="tonal" onClick={onClose}>
          <X className="h-4 w-4" /> {getString("close")}
        </Button>
      </div>
    </div>
  );
}
