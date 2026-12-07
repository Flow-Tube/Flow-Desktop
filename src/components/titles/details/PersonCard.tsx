import { Link } from "react-router-dom";
import { UserRound } from "lucide-react";

import { useImageFallback } from "../../../lib/useImageFallback";

interface PersonCardProps {
  name: string;
  /** Their character or job, under the name. */
  role: string | null;
  image: string | null;
  to: string | null;
}

/** A round photo with a name and a role: cast, crew, a character's voice. */
export function PersonCard({ name, role, image, to }: PersonCardProps) {
  const { src, onError } = useImageFallback([image]);
  const body = (
    <>
      <span className="mx-auto grid aspect-square w-24 place-items-center overflow-hidden rounded-full bg-surface-container-high text-chrome-neutral-500 sm:w-28">
        {src ? <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" /> : <UserRound className="h-10 w-10" />}
      </span>
      <span dir="auto" className="mt-2 line-clamp-2 text-sm font-medium text-chrome-neutral-100 transition-colors duration-200 ease-out group-hover:text-primary">{name}</span>
      {role ? <span dir="auto" className="line-clamp-2 text-xs text-chrome-neutral-400">{role}</span> : null}
    </>
  );
  const frame = "flex w-28 shrink-0 snap-start flex-col text-center sm:w-32";
  return to ? (
    <Link
      to={to}
      className={`${frame} group rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      {body}
    </Link>
  ) : (
    <div className={frame}>{body}</div>
  );
}
