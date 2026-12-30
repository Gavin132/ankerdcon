import { Link } from "react-router-dom";
import { BedDouble, Car, ChevronRight, Ticket } from "lucide-react";
import { routes } from "../../config/routes";
import type { TripTodo } from "../../utils/tripTodos";

const ICON = { ticket: Ticket, ride: Car, room: BedDouble };

/** On top of the event page: what you still have to arrange yourself. The only place on it with a warning colour. */
export function TripTodos({ tripId, todos, onTicket }: { tripId: string; todos: TripTodo[]; onTicket: () => void }) {
  if (todos.length === 0) return null;
  const row = "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sunken";
  return (
    <section aria-label="Nog doen">
      <h2 className="lg:flex lg:min-h-9 lg:items-center mb-2 text-[15px] font-semibold text-ink">Nog doen</h2>
      <ul className="card-surface divide-y divide-line overflow-hidden">
        {todos.map((todo) => {
          const Icon = ICON[todo.id];
          const body = (
            <>
              <Icon size={20} className="shrink-0 text-warn" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-ink">{todo.title}</span>
                <span className="block text-[12.5px] text-ink-3">{todo.hint}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-ink-3" />
            </>
          );
          return (
            <li key={todo.id}>
              {todo.id === "ticket"
                ? <button type="button" onClick={onTicket} className={row}>{body}</button>
                : <Link to={routes.trip.view(tripId, todo.id === "ride" ? "transport" : "rooms")} className={row}>{body}</Link>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
