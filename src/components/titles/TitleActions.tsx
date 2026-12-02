import { Check, CircleCheck } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { Button } from "../ui/Button";

interface WatchedButtonProps {
  watched: boolean;
  onToggle: () => void;
  label?: { on: string; off: string };
}

export function WatchedButton({ watched, onToggle, label }: WatchedButtonProps) {
  return (
    <Button
      type="button"
      variant="tonal"
      aria-pressed={watched}
      onClick={onToggle}
      className="focus-visible:ring-2 focus-visible:ring-primary"
    >
      {watched ? <CircleCheck size={16} className="text-primary" /> : <Check size={16} />}
      {watched ? (label?.on ?? getString("titles_watched")) : (label?.off ?? getString("titles_mark_watched"))}
    </Button>
  );
}
