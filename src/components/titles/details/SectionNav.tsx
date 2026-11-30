import { getString } from "../../../lib/i18n/index";

export interface DetailsSection {
  id: string;
  label: string;
}

function jump(id: string) {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Links that scroll to each part of the page; everything stays on the one page. */
export function SectionNav({ sections }: { sections: DetailsSection[] }) {
  if (sections.length < 2) return null;
  return (
    <nav aria-label={getString("titles_sections")} className="sticky top-0 z-20 border-b border-outline-soft bg-background">
      <div className="hide-scrollbar mx-auto flex w-full max-w-[1600px] gap-1 overflow-x-auto px-4 py-2 sm:px-6 lg:px-8">
        {sections.map((section) => (
          <button
            key={section.id}
            type="button"
            onClick={() => jump(section.id)}
            className="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {section.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
