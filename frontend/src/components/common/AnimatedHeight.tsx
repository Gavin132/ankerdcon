import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Glides to the height of what is inside whenever that changes, so what stands below moves along instead of jumping.
 * CSS cannot transition to `height: auto`, so the content is measured.
 */
export function AnimatedHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div style={{ height }} className="overflow-hidden transition-[height] duration-300 ease-out motion-reduce:transition-none">
      {/* flow-root: a margin at the top or bottom counts in the height, instead of being cut off. */}
      <div ref={inner} className="flow-root pt-px">{children}</div>
    </div>
  );
}
