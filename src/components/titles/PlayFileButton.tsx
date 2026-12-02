import { HardDrive } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { LocalMediaFile } from "../../lib/api/localMedia";
import { getString } from "../../lib/i18n/index";
import { playLocalFiles } from "../../lib/localMedia/playback";
import { Button } from "../ui/Button";

/** Plays the movie's or episode's own file in the local player, which moves the title on too. */
export function PlayFileButton({ file, compact = false }: { file: LocalMediaFile; compact?: boolean }) {
  const navigate = useNavigate();
  const play = () => playLocalFiles([file], 0, navigate);
  const label = getString("titles_play_from_files");
  if (compact) {
    return (
      <button
        type="button"
        aria-label={label}
        title={`${label} · ${file.fileName}`}
        onClick={play}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <HardDrive className="h-5 w-5" />
      </button>
    );
  }
  return (
    <Button type="button" variant="tonal" title={file.fileName} onClick={play}>
      <HardDrive size={16} />
      {label}
    </Button>
  );
}
