import { useState, type ReactNode } from "react";
import { Building2, UserRound } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { useImageFallback } from "../../../lib/useImageFallback";

interface PersonHeaderProps {
  name: string;
  /** Their name in their own script, when it differs. */
  native?: string | null;
  photo: string | null;
  /** Short facts under the name: what they do, born, from. */
  lines: Array<string | null>;
  biography: string;
  links?: ReactNode;
  /** The image is a studio's or network's logo: shown whole on a light field. */
  logo?: boolean;
}

const BIO_CLAMP = 600;

/** A person's photo, name, facts and biography; a studio's or network's logo and description. */
export function PersonHeader({ name, native, photo, lines, biography, links, logo = false }: PersonHeaderProps) {
  const image = useImageFallback([photo]);
  const [expanded, setExpanded] = useState(false);
  const long = biography.length > BIO_CLAMP;
  return (
    <header className="grid grid-cols-12 gap-6">
      <div className="col-span-5 sm:col-span-4 md:col-span-3 xl:col-span-2">
        {logo ? (
          // TMDB's logos are drawn for light backgrounds, often dark on transparent, so the shape is
          // painted in the theme's text colour; the hidden image only reports a failed load.
          <div className="grid aspect-[3/2] w-full place-items-center overflow-hidden rounded-3xl bg-surface-container-high p-6 text-chrome-neutral-500">
            {image.src ? (
              <>
                <img src={image.src} alt="" decoding="async" onError={image.onError} className="hidden" />
                <span
                  aria-hidden
                  className="h-full w-full bg-chrome-neutral-100"
                  style={{ maskImage: `url("${image.src}")`, maskSize: "contain", maskRepeat: "no-repeat", maskPosition: "center", WebkitMaskImage: `url("${image.src}")`, WebkitMaskSize: "contain", WebkitMaskRepeat: "no-repeat", WebkitMaskPosition: "center" }}
                />
              </>
            ) : (
              <Building2 className="h-14 w-14" />
            )}
          </div>
        ) : (
          <div className="grid aspect-[2/3] w-full place-items-center overflow-hidden rounded-3xl bg-surface-container-high text-chrome-neutral-500">
            {image.src ? <img src={image.src} alt="" decoding="async" onError={image.onError} className="h-full w-full object-cover" /> : <UserRound className="h-14 w-14" />}
          </div>
        )}
      </div>
      <div className="col-span-12 flex min-w-0 flex-col gap-3 sm:col-span-8 md:col-span-9 xl:col-span-10">
        <div>
          <h1 dir="auto" className="text-3xl font-bold tracking-tight text-chrome-neutral-100 lg:text-4xl">{name}</h1>
          {native ? <p dir="auto" className="mt-1 text-sm text-chrome-neutral-400">{native}</p> : null}
        </div>
        {lines.filter(Boolean).map((line) => (
          <p key={line} dir="auto" className="text-sm tabular-nums text-chrome-neutral-300">{line}</p>
        ))}
        {biography ? (
          <div className="max-w-4xl">
            <p dir="auto" className={`whitespace-pre-line text-sm leading-6 text-chrome-neutral-300 ${expanded ? "" : "line-clamp-6"}`}>{biography}</p>
            {long ? (
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                aria-expanded={expanded}
                className="mt-1 rounded text-sm font-semibold text-chrome-neutral-100 transition-colors duration-200 ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {getString(expanded ? "titles_show_less" : "titles_show_more")}
              </button>
            ) : null}
          </div>
        ) : null}
        {links}
      </div>
    </header>
  );
}
