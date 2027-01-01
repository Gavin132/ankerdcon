import { errorText } from "../../utils/errorText";
import { useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import type { Event, EventDay } from "../../types";
import {
  useAdminBulkDeleteEvents,
  useAdminBulkSetEventGroup,
  useAdminDeleteEvent,
  useAdminEventDays,
  useAdminEventGroups,
  useAdminEvents,
} from "../../hooks/useAdmin";
import { useRouteAction } from "../../hooks/useRouteAction";
import { routes } from "../../config/routes";
import { getNow } from "../../store/time.store";
import { toast } from "../../store/toast.store";
import { countOf, formatDateRangeShort } from "../../utils/format";
import { parseEventDate } from "../../utils/date";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { EVENT_TYPE_LABEL } from "./constants";
import { AdminDrawer } from "./AdminDrawer";
import { EventEditDrawer } from "./EventEditDrawer";
import { AdminFilter, AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";

type Period = "ahead" | "past" | "all";

interface Row {
  ev: Event;
  days: EventDay[];
  first: Date | null;
  last: Date | null;
}

/** Every event, also the ones that are over. A tap opens its page; one without days yet opens its form. */
export function AdminEventsPage() {
  const { data: events = [], isLoading: eventsLoading } = useAdminEvents();
  const { data: days = [], isLoading: daysLoading } = useAdminEventDays();
  const { data: groups = [] } = useAdminEventGroups();
  const deleteMany = useAdminBulkDeleteEvents();
  const remove = useAdminDeleteEvent();
  const setGroup = useAdminBulkSetEventGroup();
  const [period, setPeriod] = useState<Period>("ahead");
  const [group, setGroupFilter] = useState("");
  const [drawerId, setDrawerId] = useState<string | "new" | null>(null);
  // The event the create call returned: the form goes on with it before the list has been fetched again.
  const [justCreated, setJustCreated] = useState<Event | null>(null);
  const [grouping, setGrouping] = useState<{ ids: string[]; done: () => void } | null>(null);
  // "Nieuw" on the start page of Beheer.
  useRouteAction("addEvent", () => setDrawerId("new"));

  const rows = useMemo<Row[]>(() => events.map((ev) => {
    const own = days.filter((d) => d.event_id === ev.id);
    const dates = own.map((d) => parseEventDate(d.date)).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime());
    return { ev, days: own, first: dates[0] ?? null, last: dates[dates.length - 1] ?? null };
  }), [events, days]);

  const today = new Date(getNow());
  today.setHours(0, 0, 0, 0);
  const isPast = (r: Row) => !!r.last && r.last < today;
  const time = (r: Row) => r.first?.getTime() ?? Infinity;
  // What is coming, the soonest first (without a date last); then what is over, the latest first.
  const shown = rows
    .filter((r) => (period === "all" || (period === "past") === isPast(r)) && (!group || r.ev.event_group_id === group))
    .sort((a, b) => Number(isPast(a)) - Number(isPast(b)) || (isPast(a) ? time(b) - time(a) : time(a) === time(b) ? 0 : time(a) - time(b)));

  const drawerEvent = drawerId === "new" ? "new" : drawerId ? (events.find((e) => e.id === drawerId) ?? (justCreated?.id === drawerId ? justCreated : null)) : null;

  async function deleteSelected(ids: string[]) {
    try {
      await deleteMany.mutateAsync(ids);
      toast("success", `${countOf(ids.length, "evenement", "evenementen")} verwijderd.`);
    } catch (e) {
      toast("error", errorText(e, "Kon de evenementen niet verwijderen. Probeer het opnieuw."));
      throw e;
    }
  }

  async function removeOne(ev: Event) {
    try {
      await remove.mutateAsync(ev.id);
      toast("success", `${ev.event_name} verwijderd.`);
      setDrawerId(null);
    } catch (e) {
      toast("error", errorText(e, "Kon het evenement niet verwijderen. Probeer het opnieuw."));
    }
  }

  async function putInGroup(name: string | null) {
    if (!grouping) return;
    try {
      await setGroup.mutateAsync({ eventIds: grouping.ids, groupId: name });
      toast("success", `${countOf(grouping.ids.length, "evenement", "evenementen")} ${name ? `in ${name} gezet` : "uit de groep gehaald"}.`);
      grouping.done();
      setGrouping(null);
    } catch (e) {
      toast("error", errorText(e, "Kon de groep niet instellen. Probeer het opnieuw."));
    }
  }

  const filterText = [period === "past" ? "Geweest" : period === "all" ? "Alle evenementen" : null, group || null].filter(Boolean).join(" · ");

  return (
    <AdminPage>
      <AdminList
        title="Evenementen"
        items={shown}
        noun={["evenement", "evenementen"]}
        isLoading={eventsLoading || daysLoading}
        idOf={(r) => r.ev.id}
        row={(r) => ({
          title: r.ev.event_name,
          sub: [
            r.first && r.last ? formatDateRangeShort(r.first, r.last) : "Nog geen dagen",
            r.ev.event_type && EVENT_TYPE_LABEL[r.ev.event_type],
            r.ev.is_hotel && "hotel",
          ].filter(Boolean).join(" · "),
          right: r.ev.event_group_id || undefined,
        })}
        linkOf={(r) => (r.days.length === 0 ? undefined : routes.admin.trip.view(r.days.length > 1 ? r.ev.id : r.days[0].id))}
        onOpen={(r) => setDrawerId(r.ev.id)}
        matches={(r, q) => `${r.ev.event_name} ${r.ev.event_group_id ?? ""}`.toLowerCase().includes(q)}
        onNew={() => setDrawerId("new")}
        newLabel="Nieuw evenement"
        filters={
          <>
            <AdminFilter label="Periode" value={period} onChange={(v) => setPeriod(v as Period)} options={[{ value: "ahead", label: "Aankomend" }, { value: "past", label: "Geweest" }, { value: "all", label: "Alles" }]} />
            {groups.length > 0 && (
              <AdminFilter label="Groep" value={group} onChange={setGroupFilter} options={[{ value: "", label: "Alle" }, ...groups.map((g) => ({ value: g.name, label: g.name }))]} />
            )}
          </>
        }
        filterText={filterText || null}
        onClearFilter={() => { setPeriod("ahead"); setGroupFilter(""); }}
        onDeleteMany={deleteSelected}
        bulkActions={(ids, done) => <button type="button" className="btn-soft flex-1 px-3" onClick={() => setGrouping({ ids, done })}>Groep</button>}
        emptyIcon={<CalendarDays size={22} />}
        emptyTitle="Geen aankomende evenementen"
      />

      <AdminDrawer open={grouping !== null} onClose={() => setGrouping(null)} title="In welke groep?">
        <SheetRows label="Groepen">
          {groups.map((g) => <SheetRow key={g.id} title={g.name} onClick={() => void putInGroup(g.name)} disabled={setGroup.isPending} />)}
          <SheetRow title="Geen groep" onClick={() => void putInGroup(null)} disabled={setGroup.isPending} />
        </SheetRows>
      </AdminDrawer>

      <EventEditDrawer
        key={drawerId ?? "none"}
        event={drawerEvent}
        days={rows.find((r) => r.ev.id === drawerId)?.days ?? []}
        onClose={() => { setDrawerId(null); setJustCreated(null); }}
        onCreated={(ev) => { setJustCreated(ev); setDrawerId(ev.id); }}
        onRemove={(ev) => void removeOne(ev)}
      />
    </AdminPage>
  );
}
