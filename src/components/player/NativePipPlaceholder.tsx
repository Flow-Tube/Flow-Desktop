import { PictureInPicture2 } from "lucide-react";

/**
 * Covers the player while its video is in iOS's Picture in Picture window. The `<video>` has to stay
 * in the page (that is what the system window is attached to), and WebKit leaves it blank, so this
 * says where the picture went and brings it back with a tap.
 */
export function NativePipPlaceholder({ onReturn }: { onReturn: () => void }) {
  return (
    <button
      type="button"
      onClick={onReturn}
      className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 rounded-[inherit] bg-chrome-black text-sm font-medium text-chrome-zinc-300 transition-colors hover:text-chrome-white"
    >
      <PictureInPicture2 className="h-7 w-7" />
      Playing in Picture in Picture
      <span className="text-xs text-chrome-zinc-400">Tap to bring it back</span>
    </button>
  );
}
