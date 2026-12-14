import { useState } from "react";
import { TodayBlock } from "../trip/TodayBlock";
import { TicketSheet } from "../trip/TripTiles";
import { useMyNames } from "../../hooks/useUsers";
import type { TodayPlan } from "../../utils/today";
import type { Trip } from "../../utils/trips";

/** The Hub on the day itself: what you need now, on the first screen, without opening the event. */
export function HubToday({ trip, plan }: { trip: Trip; plan: TodayPlan }) {
  const { myNames } = useMyNames();
  const [ticketOpen, setTicketOpen] = useState(false);

  return (
    <>
      <TodayBlock
        trip={trip}
        plan={plan}
        myNames={myNames}
        onShowTicket={() => setTicketOpen(true)}
        actionsFirst
      />
      <TicketSheet open={ticketOpen} onClose={() => setTicketOpen(false)} trip={trip} mineOnly />
    </>
  );
}
