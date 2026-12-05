import { useState } from "react";
import { Dices } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import type { PickSource } from "../../../lib/titles/usePickForMe";
import { Button } from "../../ui/Button";
import { PickForMeDialog } from "./PickForMeDialog";

/** Opens Pick for me on Plan to watch or a list. */
export function PickForMeButton({ source }: { source: PickSource }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)} className="shrink-0 gap-1.5 px-4 focus-visible:ring-2 focus-visible:ring-primary">
        <Dices size={16} />
        {getString("titles_pick_title")}
      </Button>
      {open && <PickForMeDialog initial={source} onClose={() => setOpen(false)} />}
    </>
  );
}
