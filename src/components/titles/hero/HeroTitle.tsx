import { useState } from "react";

import { useImageFallback } from "../../../lib/useImageFallback";

interface HeroTitleProps {
  title: string;
  logo: string | null;
  level: "h1" | "h2";
  logoClassName: string;
}

/**
 * A hero's title as text until its logo has loaded, then the logo. On a slow connection the logo
 * can take seconds, and a hero with no name in it reads as broken.
 */
export function HeroTitle({ title, logo, level: Heading, logoClassName }: HeroTitleProps) {
  const image = useImageFallback([logo]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const shown = image.src !== null && loaded === image.src;
  return (
    <>
      {image.src ? (
        <img
          src={image.src}
          alt=""
          aria-hidden="true"
          decoding="async"
          onLoad={() => setLoaded(image.src)}
          onError={image.onError}
          className={`${logoClassName} ${shown ? "" : "hidden"}`}
        />
      ) : null}
      <Heading dir="auto" className={shown ? "sr-only" : "text-4xl font-bold tracking-tight text-chrome-white lg:text-5xl"}>
        {title}
      </Heading>
    </>
  );
}
