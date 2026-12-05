import { ExternalLink } from "lucide-react";

import { openExternalOrOfferCopy } from "../../lib/openExternal";
import { Button } from "../ui/Button";

export interface ExternalLinkItem {
  label: string;
  url: string;
}

/** A row of buttons that open pages about a title, person or studio in the browser. */
export function ExternalLinkButtons({ links }: { links: ExternalLinkItem[] }) {
  if (links.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((link) => (
        <Button key={link.url} type="button" variant="tonal" size="sm" onClick={() => void openExternalOrOfferCopy(link.url)} className="focus-visible:ring-2 focus-visible:ring-primary">
          <ExternalLink size={14} />
          {link.label}
        </Button>
      ))}
    </div>
  );
}
