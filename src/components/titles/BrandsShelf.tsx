import { Link } from "react-router-dom";

import type { Brand } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";
import { useBrands } from "../../lib/titles/useTitles";
import { useImageFallback } from "../../lib/useImageFallback";
import { ShelfScroller } from "../ui/ShelfScroller";

const CARD =
  "group relative grid aspect-video w-[220px] shrink-0 snap-start place-items-center overflow-hidden rounded-2xl transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-[260px]";

function BrandCard({ brand }: { brand: Brand }) {
  const { src, onError } = useImageFallback([brand.logo ?? brand.backdrop]);
  const to = `/titles/${brand.kind}/${brand.id}`;
  if (brand.kind === "collection") {
    return (
      <Link to={to} aria-label={brand.name} className={`${CARD} bg-surface-container-high`}>
        {src ? <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105" /> : null}
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-chrome-black/80 via-chrome-black/30 to-transparent px-4 pb-3 pt-10">
          <span dir="auto" className="line-clamp-2 text-start text-sm font-semibold text-chrome-white">
            {brand.name}
          </span>
        </span>
      </Link>
    );
  }
  // A tall logo overflowed: with an auto row, a percentage height has nothing to resolve against.
  return (
    <Link to={to} aria-label={brand.name} title={brand.name} className={`${CARD} surface-panel grid-rows-[minmax(0,1fr)] p-8 hover:bg-surface-row-hover`}>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="logo-ink h-full w-full object-contain" />
      ) : (
        <span dir="auto" className="text-lg font-bold text-chrome-neutral-100">
          {brand.name}
        </span>
      )}
    </Link>
  );
}

/** Hand-picked studios and franchises on the Movies & TV home (Q9); hidden until they load. */
export function BrandsShelf() {
  const brands = useBrands().data ?? [];
  if (brands.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_brands")}</h2>
      <ShelfScroller className="hide-scrollbar -mx-3 -mt-2 flex snap-x scroll-px-3 gap-4 px-3 pb-3 pt-3">
        {brands.map((brand) => (
          <BrandCard key={`${brand.kind}:${brand.id}`} brand={brand} />
        ))}
      </ShelfScroller>
    </section>
  );
}
