import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useExitGhost } from "../../lib/useExitGhost";

export interface MenuAnchor {
  top: number;
  left?: number;
  right?: number;
  /** Where the menu's bottom edge goes when it does not fit below `top`, such as
   *  just above the button that opened it. */
  flipBottom?: number;
}

const VIEWPORT_MARGIN = 8;

interface AnchoredPortalMenuProps {
  anchor: MenuAnchor;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
  closeOnScroll?: boolean;
}

export function AnchoredPortalMenu({
  anchor,
  onClose,
  className,
  children,
  closeOnScroll = true,
}: AnchoredPortalMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const flippedRef = useRef(false);
  const [style, setStyle] = useState<React.CSSProperties>({
    position: "fixed",
    top: anchor.top,
    left: anchor.left ?? 0,
    visibility: "hidden",
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    flippedRef.current = false;

    const position = () => {
      const { width, height } = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      let left = anchor.right != null ? anchor.right - width : anchor.left ?? 0;
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - width - VIEWPORT_MARGIN));

      const flipped = flippedRef.current || anchor.top + height > vh - VIEWPORT_MARGIN;
      if (flipped) {
        flippedRef.current = true;
        const bottom = Math.max(VIEWPORT_MARGIN, vh - (anchor.flipBottom ?? anchor.top));
        const maxTop = vh - bottom - height;
        if (maxTop >= VIEWPORT_MARGIN) {
          const horizontal = anchor.right != null ? "right" : "left";
          setStyle((prev) =>
            prev.bottom === bottom && prev.left === left && prev.top === undefined && prev.visibility === "visible"
              ? prev
              : {
                  position: "fixed",
                  bottom,
                  left,
                  visibility: "visible",
                  transformOrigin: `bottom ${horizontal}`,
                },
          );
          return;
        }
      }

      const top = Math.max(VIEWPORT_MARGIN, Math.min(anchor.top, vh - height - VIEWPORT_MARGIN));
      const horizontal = anchor.right != null ? "right" : "left";
      setStyle((prev) =>
        prev.top === top && prev.left === left && prev.bottom === undefined && prev.visibility === "visible"
          ? prev
          : { position: "fixed", top, left, visibility: "visible", transformOrigin: `top ${horizontal}` },
      );
    };

    position();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(position);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchor.top, anchor.left, anchor.right, anchor.flipBottom]);

  useExitGhost(ref);

  // Closing by keyboard hands focus back to whatever opened the menu, not to the page body.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menu = ref.current;
    return () => {
      if (opener?.isConnected && menu?.contains(document.activeElement)) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      // Claimed here, so a player underneath doesn't also close on the same Escape.
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    // Scrolling the menu's own list keeps it open; scrolling what is under it closes it.
    const onScroll = (event: Event) => {
      if (ref.current && ref.current.contains(event.target as Node)) return;
      onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    if (closeOnScroll) window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      if (closeOnScroll) window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, closeOnScroll]);

  return createPortal(
    <div
      ref={ref}
      style={style}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
      className={className ? `animate-menu-in ${className}` : "animate-menu-in"}
    >
      {children}
    </div>,
    document.body,
  );
}

export default AnchoredPortalMenu;
