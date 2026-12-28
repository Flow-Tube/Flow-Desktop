import { useRef, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useNavigate, useNavigationType } from "react-router-dom";

import { canGoBack } from "../../lib/appHistory";
import { getString } from "../../lib/i18n/index";
import { usePageEnterMotion } from "../../lib/usePageEnterMotion";

const SCROLLER = "absolute inset-0 overflow-y-auto overscroll-contain px-3 pt-[calc(env(safe-area-inset-top,0px)+4.5rem)] pb-app-chrome";
export const IOS_GLASS_PILL =
  "border border-chrome-white/15 bg-chrome-white/12 shadow-[inset_0_1px_0_rgb(255_255_255/0.16)] backdrop-blur-xl";

export interface IosSubpageShellProps {
  id: string;
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}

/**
 * Full-height iOS Settings-style page frame: content scrolls behind a translucent glass top bar
 * with a floating Back pill, matching `IosSettings`.
 */
export function IosSubpageShell({ id, title, trailing, children }: IosSubpageShellProps) {
  const navigate = useNavigate();
  const returning = useNavigationType() === "POP";
  const scroller = useRef<HTMLDivElement>(null);
  usePageEnterMotion(scroller, id, true, returning ? -1 : 0);

  const goBack = () => {
    if (canGoBack()) navigate(-1);
    else navigate("/", { replace: true });
  };

  return (
    <div className="relative min-h-0 flex-1 bg-background" data-ios-settings-surface={id}>
      <div ref={scroller} className={SCROLLER}>
        <div className="mx-auto max-w-2xl space-y-6">{children}</div>
      </div>

      <header className="absolute inset-x-0 top-0 z-20 border-b border-chrome-white/12 bg-surface-container-low/60 pt-[env(safe-area-inset-top,0px)] backdrop-blur-[9px] backdrop-saturate-150">
        <div className="relative grid h-14 place-items-center px-16">
          <button
            type="button"
            aria-label={getString("topbar_back")}
            onClick={goBack}
            className={`absolute start-3 top-1.5 grid h-11 w-11 place-items-center rounded-full text-chrome-neutral-100 active:scale-95 ${IOS_GLASS_PILL}`}
          >
            <ChevronLeft className="h-6 w-6 rtl:-scale-x-100" strokeWidth={2.2} />
          </button>
          <h1 className="max-w-full truncate text-[17px] font-bold text-chrome-neutral-100">{title}</h1>
          {trailing && <div className="absolute end-3 top-1.5 flex items-center gap-1.5">{trailing}</div>}
        </div>
      </header>
    </div>
  );
}
