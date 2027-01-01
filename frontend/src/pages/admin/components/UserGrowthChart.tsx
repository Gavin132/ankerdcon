import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";

function DarkTooltip({ active, payload, label }: {
  active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border-1.5 border-line bg-surface px-3 py-2.5 text-xs shadow-xl">
      {label && <p className="label-quiet mb-1.5">{label}</p>}
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
          <span className="font-mono font-semibold tabular-nums text-ink">{p.value}</span>
          {p.name && p.name !== "value" && <span className="text-ink-3">{p.name}</span>}
        </div>
      ))}
    </div>
  );
}

const AXIS = { fill: "rgb(var(--ink-3))", fontSize: 12, fontFamily: "Poppins, system-ui, sans-serif" };

export interface GrowthPoint {
  label: string;
  newUsers: number;
  cumulative: number;
}

/** The new-members bars with the running total, in its own file so recharts is only loaded when the dashboard draws it. */
export default function UserGrowthChart({ data }: { data: GrowthPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={160}>
      <ComposedChart data={data} margin={{ top: 4, right: 16, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip content={<DarkTooltip />} cursor={{ fill: "rgb(var(--sunken))" }} />
        <Bar dataKey="newUsers" name="Nieuw" fill="rgb(var(--cyan))" radius={[3, 3, 0, 0]} maxBarSize={32} />
        <Line dataKey="cumulative" name="Totaal" type="monotone" stroke="rgb(var(--ink-3))" strokeWidth={2} dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
