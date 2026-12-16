/** A member's car as one line: a dot in the car's colour and what it is ("Zwarte Opel Corsa"). The dot has a
 * ring because a black car on a dark page, or a white one on a light page, would vanish without it. */
export function CarLabel({ description, color, className = "" }: { description?: string | null; color?: string | null; className?: string }) {
  if (!description && !color) return null;
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      {color && <i aria-hidden className="h-3 w-3 shrink-0 rounded-full border-1.5 border-line" style={{ backgroundColor: color }} />}
      <span className="min-w-0 break-words">{description || "Auto"}</span>
    </span>
  );
}
