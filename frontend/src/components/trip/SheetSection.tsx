import type { ReactNode } from "react";

/** One group in a sheet. Groups are told apart by space, not by a line or a box: lines are for equal rows (SheetRows). */
export function SheetSection({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mt-8 first:mt-0 ${className}`}>{children}</div>;
}
