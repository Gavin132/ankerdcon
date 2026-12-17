import { forwardRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, Plus, UserMinus, Users } from "lucide-react";
import { Button } from "../common/Button";
import { SomeoneElseSheet } from "../common/SomeoneElseSheet";
import { UserAvatar } from "../common/UserAvatar";
import { AvatarStack } from "../common/AvatarStack";
import { Collapse } from "../common/Collapse";
import { rideVehicleIcon } from "../../utils/rides";
import type { RestaurantDriver } from "../../types";
import { useUsers } from "../../hooks/useUsers";
import type { useRestaurantCars } from "../../hooks/useRestaurantCars";
import { whoText } from "../../utils/signup";

interface CarCardProps {
  driver: RestaurantDriver;
  canAct: boolean;
  /** Everyone who could step into this car. */
  userNames: string[];
  cars: ReturnType<typeof useRestaurantCars>;
}

/**
 * One car on a restaurant ride — laid out like a ride on the transport tab:
 * driver on top, riders as an avatar stack in the footer. Your own seat is one
 * tap; other people are picked in a sheet ("Iemand anders").
 */
// forwardRef: it sits directly inside AnimatePresence (mode="popLayout"), which measures its child to keep the
// others in place while a car leaves, and can only do that through a ref.
export const CarCard = forwardRef<HTMLDivElement, CarCardProps>(function CarCard({ driver, canAct, userNames, cars }, ref) {
  const { data: users = [] } = useUsers();
  const [othersOpen, setOthersOpen] = useState(false);
  const [namesOpen, setNamesOpen] = useState(false);

  const spotsLeft = Math.max(0, driver.seats - driver.passengers.length);
  const isFull = spotsLeft === 0;
  const { Icon: CarIcon } = rideVehicleIcon(driver.name, users);
  const available = userNames.filter((n) => n !== driver.name && !driver.passengers.includes(n));
  const isMyCar = cars.drivingName === driver.name;
  const inThisCar = cars.seatedIn === driver.name;
  const canJoinSelf = cars.canActSelf && !cars.drivingName && !inThisCar && !isFull;

  return (
    <motion.div
      ref={ref}
      layout
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="card-surface flex flex-col gap-2.5 p-3.5"
    >
      {/* ── Driver ── */}
      <div className="flex items-center gap-2.5">
        <UserAvatar name={driver.name} className="h-8 w-8 shrink-0 text-[12px]" />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-[14px] font-semibold text-ink">{driver.name}</span>
          <span className="flex items-center gap-1 text-[12px] text-ink-3">
            <CarIcon size={12} className="shrink-0" />
            Bestuurder · {driver.seats} plekken
          </span>
        </div>
      </div>

      {/* ── Footer: riders and how many seats are left, then the actions ── */}
      <div className="border-t border-dashed border-line pt-2.5">
        <div className="flex min-w-0 items-center gap-2 text-[12px] text-ink-2">
          {driver.passengers.length > 0 ? (
            <button
              type="button"
              onClick={() => setNamesOpen((v) => !v)}
              aria-expanded={namesOpen}
              title="Wie rijden er mee?"
              className="hit-area flex items-center gap-1 rounded-lg"
            >
              <AvatarStack names={driver.passengers} size="sm" max={5} />
              <ChevronDown size={12} className={`text-ink-3 transition-transform ${namesOpen ? "rotate-180" : ""}`} />
            </button>
          ) : (
            <span className="text-ink-3">Nog geen meerijders</span>
          )}
          <span className={isFull ? "font-semibold text-bad" : ""}>{isFull ? "Vol" : `${spotsLeft} vrij`}</span>
        </div>
      </div>

      {canAct && (
        <div className="flex flex-wrap gap-2">
          {canJoinSelf && (
            <Button size="sm" className="flex-1" loading={cars.isPending} onClick={() => cars.joinSelf(driver.name)}>
              <Plus size={14} />
              Instappen
            </Button>
          )}
          {inThisCar && (
            <Button size="sm" variant="soft" className="flex-1" loading={cars.isPending} onClick={() => cars.leaveSelf(driver.name)}>
              <UserMinus size={14} />
              Uitstappen
            </Button>
          )}
          {(!isFull || driver.passengers.length > 0) && (
            <Button size="sm" variant="soft" className="flex-1" onClick={() => setOthersOpen(true)}>
              <Users size={14} />
              {isMyCar ? "Iemand toevoegen" : "Voor iemand anders"}
            </Button>
          )}
        </div>
      )}

      <Collapse open={namesOpen && driver.passengers.length > 0}>
        <p className="text-[12.5px] leading-snug text-ink-2">{driver.passengers.join(", ")}</p>
      </Collapse>

      <SomeoneElseSheet
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        title="Voor iemand anders"
        subtitle={`Auto van ${driver.name}`}
        pending={cars.isPending}
        add={isFull ? undefined : {
          title: "Instappen",
          options: available,
          max: spotsLeft,
          run: (n) => cars.join(driver.name, n),
          label: (n) => (n.length === 1 ? `${n[0]} stapt in` : `${n.length} personen stappen in`),
        }}
        remove={{ title: "Uitstappen", options: driver.passengers, run: cars.unassign, label: (n) => `${whoText(n)} uitstappen` }}
      />
    </motion.div>
  );
});
