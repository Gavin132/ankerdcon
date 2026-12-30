interface Props {
  /** `narrow` for a page that is one short form. The rest takes the screen on a computer, where Beheer is for planning. */
  width?: "wide" | "narrow";
  /** Shown inside another admin page (a tab of an event): that one has the frame already. */
  embedded?: boolean;
  children: React.ReactNode;
}

/** The frame of every admin page: the same padding and rhythm (`space-y-5`) on all of them. */
export function AdminPage({ width = "wide", embedded, children }: Props) {
  if (embedded) return <div className="space-y-5">{children}</div>;
  return (
    <div
      className={`mx-auto space-y-5 px-4 py-5 sm:px-6 sm:py-8 lg:px-10 ${width === "wide" ? "max-w-3xl xl:max-w-[1440px]" : "max-w-3xl"}`}
    >
      {children}
    </div>
  );
}
