interface Props {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
  /** Part of an event's page, which has its own title: only the buttons are left. */
  embedded?: boolean;
}

export function AdminPageHeader({ title, subtitle, action, embedded }: Props) {
  // On a phone the buttons share the full width, two to a row, instead of hugging the left edge.
  const buttons = action && <div className="flex w-full shrink-0 flex-wrap items-center gap-2 max-sm:[&>*]:flex-1 sm:w-auto">{action}</div>;
  if (embedded) return buttons || null;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-[34px] font-extrabold uppercase leading-[0.95] text-ink md:text-[42px]">
          {title}
        </h1>
        <p className="mt-1.5 text-sm text-ink-2">
          {subtitle}
        </p>
      </div>
      {buttons}
    </div>
  );
}
