import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { TodayBlock } from "../trip/TodayBlock";
import { TicketSheet } from "../trip/TripTiles";
import { useMyNames } from "../../hooks/useUsers";
import { routes } from "../../config/routes";
import type { TodayPlan } from "../../utils/today";
import type { Trip } from "../../utils/trips";

/** The Hub on the day itself: what you need now, on the first screen, without opening the event. */
export function HubToday({ trip, plan }: { trip: Trip; plan: TodayPlan }) {
  const navigate = useNavigate();
  const { myNames } = useMyNames();
  const [ticketOpen, setTicketOpen] = useState(false);

  return (
    <>
      <TodayBlock
        trip={trip}
        plan={plan}
        myNames={myNames}
        onShowTicket={() => setTicketOpen(true)}
        onOpenTrip={() => navigate(routes.event.view(trip.days[0].ev.id))}
      />
      <TicketSheet open={ticketOpen} onClose={() => setTicketOpen(false)} trip={trip} mineOnly />
    </>
  );
}
