import { HardDrive } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { getString } from "../../lib/i18n/index";
import { playLocalFiles } from "../../lib/localMedia/playback";
import { playsInTitlePlayer } from "../../lib/titles/localFileKinds";
import { useFileReachable } from "../../lib/titles/fileReachable";
import type { MatchedFile } from "../../lib/titles/useMatchedFiles";
import { Button } from "../ui/Button";

/**
 * Plays the movie's or episode's own file. A kind of file the Movies & TV player reads goes there
 * (`onPlay`, which prefers the file), with its skip marks and next episode; any other opens in the
 * local player. A file whose drive isn't connected says so instead.
 */
export function PlayFileButton({ matched, onPlay, compact = false }: { matched: MatchedFile; onPlay: () => void; compact?: boolean }) {
  const navigate = useNavigate();
  const { file, fileName } = matched;
  const reachable = useFileReachable(file?.id ?? null);
  const offline = file === null || reachable === false;
  const play = () => {
    if (!file) return;
    if (playsInTitlePlayer(file.fileName)) onPlay();
    else playLocalFiles([file], 0, navigate);
  };
  const label = offline ? getString("titles_local_file_not_connected") : getString("titles_play_from_files");
  if (compact) {
    return (
      <button
        type="button"
        aria-label={label}
        title={`${label} · ${fileName}`}
        disabled={offline}
        onClick={play}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <HardDrive className="h-5 w-5" />
      </button>
    );
  }
  return (
    <Button type="button" variant="tonal" title={fileName} disabled={offline} onClick={play}>
      <HardDrive size={16} />
      {label}
    </Button>
  );
}
