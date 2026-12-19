import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Buttery expand/collapse for whole cards and panels.
 *
 * Height morphs via the grid-template-rows 0fr -> 1fr technique (no JS
 * measuring, so siblings below glide with the layout), while the inner
 * content fades and rises. Children mount lazily on first open (so e.g.
 * video suggestions don't fetch for every collapsed card), stay mounted
 * through the closing exit, then hide with visibility + inert.
 * Reduced-motion users get an instant toggle via CSS.
 */
export function SmoothExpand({
  open,
  children,
  className = "",
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const frame = useRef(0);

  useEffect(() => {
    cancelAnimationFrame(frame.current);
    if (open) {
      setMounted(true);
      // Two frames: mount at 0fr first, then flip to 1fr so the
      // browser has a start value to transition from.
      frame.current = requestAnimationFrame(() => {
        frame.current = requestAnimationFrame(() => setExpanded(true));
      });
    } else {
      setExpanded(false);
    }
    return () => cancelAnimationFrame(frame.current);
  }, [open]);

  if (!mounted) return null;

  return (
    <div className={`smooth-expand ${className}`} data-open={expanded}>
      <div
        className="smooth-expand-inner"
        aria-hidden={!expanded}
        // inert keeps focus/AT out of collapsed content; React 19 types it.
        inert={!expanded}
      >
        {children}
      </div>
    </div>
  );
}
