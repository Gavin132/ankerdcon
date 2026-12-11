import type { ReactNode } from "react";

/**
 * One block of a form sheet. The blocks are told apart by a line across the whole sheet, edge to edge, instead of by
 * boxes: the first has none above it. Put them directly in the sheet; the body's side padding is cancelled here.
 */
export function SheetSection({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`-mx-5 border-t-1.5 border-line px-5 py-5 first:border-t-0 first:pt-0 last:pb-0 ${className}`}>
      {children}
    </div>
  );
}
