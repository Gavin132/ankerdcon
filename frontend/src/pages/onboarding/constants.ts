import {
  LayoutDashboard,
  Ticket,
  CalendarDays,
  Wallet,
  Users,
} from "lucide-react";

export const TOTAL_STEPS = 4; // features(1) + profile(2) + notifications(3) + done(4); dialogue is step 0

export const FEATURES = [
  {
    icon: LayoutDashboard,
    color: "bg-sunken text-ink",
    title: "Hub",
    desc: "Je volgende evenement en alles wat jij nog moet regelen, op één plek.",
  },
  {
    icon: Ticket,
    color: "bg-sunken text-ink",
    title: "Event",
    desc: "Alles voor één evenement: vervoer, eten, hotelkamers, cosplays, foto's en je ticket.",
  },
  {
    icon: CalendarDays,
    color: "bg-sunken text-ink",
    title: "Agenda",
    desc: "Bekijk alle evenementen en meld je aan voor de dagen dat je meegaat.",
  },
  {
    icon: Wallet,
    color: "bg-sunken text-ink",
    title: "Financiën",
    desc: "Houd gedeelde kosten bij en verdeel uitgaven eerlijk met de groep.",
  },
  {
    icon: Users,
    color: "bg-sunken text-ink",
    title: "Crew",
    desc: "Iedereen in de groep, hun profielen en waar ze nu zijn.",
  },
];
