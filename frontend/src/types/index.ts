// Badges
export interface Badge {
  id: string;
  name: string;
  description: string;
  image_url: string;
  display_order: number;
}

export interface WhitelistEntry {
  id: string;
  discord_id: string | null;
  email: string | null;
  /** Whoever gets in through this entry gets a read-only account. */
  viewer?: boolean;
  created_at: string | null;
}

export type AnnouncementSeverity = "info" | "warning" | "urgent";

export interface Announcement {
  id: string;
  message: string;
  severity: AnnouncementSeverity;
  active: boolean;
  dismissible: boolean;
  notify_discord: boolean;
  created_at?: string;
  created_by?: string;
}

export type FeedbackKind = "bug" | "idea" | "other";
export type FeedbackStatus = "new" | "seen" | "done";

export interface Feedback {
  id: string;
  kind: FeedbackKind;
  message: string;
  /** Absent when the member sent it anonymously. */
  user_name?: string | null;
  app_version?: string | null;
  status: FeedbackStatus;
  created_at?: string;
}

export interface ChangelogEntry {
  id: string;
  title: string;
  items: string[];
  released_at: string;
  created_at?: string;
  created_by?: string;
}

// Users
export interface User {
  id?: string;
  name: string;
  phone_number: string;
  hotel_room: string;
  live_location_ping: string;
  color: string;
  font: string;
  bio: string;
  /** What their car is ("Zwarte Opel Corsa") and its colour; shown on their card and on the rides they drive. */
  car_description?: string | null;
  car_color?: string | null;
  banner_color: string;
  pronouns: string;
  avatar_url?: string;
  /** True once the avatar has been replaced by a manual upload — hides the
   * "via Discord" badge and stops it being overwritten by a later Discord/
   * Google resync (see app/dependencies.py, _finalize_returning_user). */
  avatar_custom?: boolean;
  banner_url?: string;
  banner_position?: string;
  discord_id?: string;
  discord_username?: string;
  is_admin?: boolean;
  /** Read-only: can look at everything, change nothing (see lib/viewerMode.ts). */
  is_viewer?: boolean;
  is_active?: boolean;
  is_first_login?: boolean;
  /** Made by an admin and never logged in to: a stand-in that can be merged into the real member (see utils/mergePreview.ts). */
  is_placeholder?: boolean;
  onboarding_completed?: boolean;
  allow_dm?: boolean;
  show_greeting?: boolean;
  aliases?: string[];
  badge_ids?: string[];
  notification_categories?: string[];
  /** Only hear about a trip's new activities and expenses when going on that trip (default on). */
  notify_own_trips_only?: boolean;
  /** No category notification by Discord DM or push from `start` up to `end` (hours 0-23, Dutch time); both null: off. */
  quiet_hours_start?: number | null;
  quiet_hours_end?: number | null;
  created_at?: string;
}

export type FontOption = "default" | "mono" | "serif" | "cursive" | "display";

export interface UpdateNameRequest {
  new_name: string;
}

export interface UpdatePreferencesRequest {
  color?: string;
  font?: FontOption;
  bio?: string;
  car_description?: string;
  car_color?: string;
  banner_color?: string;
  banner_position?: string;
  pronouns?: string;
  phone_number?: string;
  aliases?: string[];
  allow_dm?: boolean;
  show_greeting?: boolean;
  notify_own_trips_only?: boolean;
  notification_categories?: string[];
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  /** Switches the quiet hours off. */
  quiet_hours_off?: boolean;
}

export interface LocationPingRequest {
  user_name: string;
  zone: string;
  text: string;
  /** GPS fix from the browser, when the user shared it. */
  lat?: number;
  lng?: number;
  accuracy?: number;
}

// Rides
export type VehicleType = "Car" | "Public Transport";
export type Direction = "Inbound" | "Outbound" | "Restaurant";

/** Where an admin put a car on the planning map. */
export interface PlanPin {
  ride_id: string;
  lat: number;
  lng: number;
}

export interface Ride {
  id: string;
  direction: Direction;
  vehicle_type: VehicleType;
  driver: string;
  departure_time: string;
  /** False for a car registered before its time is known; departure_time then only says which day. */
  time_known?: boolean;
  start_location: string;
  total_seats: number;
  passengers: string[];
  parking_info: string;
  end_location: string | null;
  seats_left: number;
  is_full: boolean;
  is_public_transport: boolean;
  car_available: boolean;
  action_required: boolean;
  linked_event_id?: string;
  linked_meal_id?: string;
  restaurant_drivers?: RestaurantDriver[];
}

/** A passenger of a car that is taken away, and the ride they go in instead. */
export interface SeatMove {
  name: string;
  ride_id: string;
}

export interface UpdateRideRequest {
  departure_time: string;
  start_location: string;
  /** The driver included; left out, the car keeps its seats. */
  total_seats?: number;
  /** Left out, they stay as they are; empty clears them. */
  end_location?: string;
  parking_info?: string;
  /** False: the time still follows, only the rest is saved. */
  time_known?: false;
}

export interface CreateRideRequest {
  time_known?: boolean;
  direction: Direction;
  vehicle_type: VehicleType;
  driver: string;
  departure_time: string;
  start_location: string;
  total_seats: number;
  parking_info?: string;
  end_location?: string;
  car_available?: boolean;
  action_required?: boolean;
  linked_event_id?: string;
  linked_meal_id?: string;
}

/** One person or several, in one request. */
export type OneOrMoreNames = { user_name: string; user_names?: never } | { user_name?: never; user_names: string[] };

/** What a member says about getting somewhere when they are in no car. */
/** What somebody can still have to arrange for an event (`utils/openPoints.ts`, `app/models/reminder.py`). */
export type OpenPoint = "ticket" | "ride_there" | "ride_back" | "room" | "payment";

export interface TransportAnswer {
  user_name: string;
  direction: "Inbound" | "Outbound";
  answer: "lift" | "self";
}

/** `switch`: get out of the car they already sit in that way that day, instead of being refused. */
export type ClaimSeatRequest = OneOrMoreNames & { switch?: boolean };

export interface RestaurantDriver {
  name: string;
  seats: number;
  passengers: string[];
}

export interface RestaurantDriverRequest {
  user_name: string;
  seats: number;
}

export interface LeaveRestaurantDriverRequest {
  user_name: string;
}

/** Where a driver's car is parked, for the crew map — keyed by the driver's
 * name, not a specific ride: see utils/parking.ts for how the map resolves
 * which of that driver's rides (if any) is the relevant one to show. */
export interface ParkingSpot {
  id: string;
  trip_id: string;
  driver: string;
  lat: number;
  lng: number;
  placed_by: string;
  created_at?: string;
}

/** "15:00 at the main entrance", with who is coming and who is later. */
export interface Meeting {
  id: string;
  trip_id: string;
  day_id?: string | null;
  /** "YYYY-MM-DD HH:MM", Dutch time. */
  meet_at: string;
  place: string;
  /** What it is for ("groepsfoto"); empty when not said. */
  purpose?: string | null;
  created_by: string;
  answers: MeetingAnswer[];
}

export interface MeetingAnswer {
  user_name: string;
  answer: "coming" | "late";
}

export interface CreateMeetingRequest {
  day_id: string;
  /** "YYYY-MM-DDTHH:MM" */
  meet_at: string;
  place: string;
  purpose?: string;
}

export interface SetParkingSpotRequest {
  driver: string;
  lat: number;
  lng: number;
}

export type RestaurantAssignRequest = OneOrMoreNames & { driver_name: string };

export type RestaurantUnassignRequest = OneOrMoreNames;

// Meals
// Ride costs: what passengers owe a driver for a trip (an overview, nothing is booked).
// Everyone pays the driver of the first ride they took to the trip; the amount is shared equally.
export interface RidePassengerCost {
  name: string;
  amount: number;
  /** The driver ticked that this one paid. */
  paid?: boolean;
}

export interface DriverCostSheet {
  trip_id: string;
  driver: string;
  /** Everything the trip cost the driver; null while nothing is entered. */
  amount?: number | null;
  /** Who shares it with the driver (the driver not included), also before an amount is entered. */
  group: string[];
  passengers: RidePassengerCost[];
  own_share?: number | null;
  /** How many rides the driver drove in this trip. */
  rides: number;
  /** The date of the last of them (YYYY-MM-DD). */
  last_ride: string;
  /** The link everybody pays with. */
  payment_url?: string | null;
  /** When the driver last asked for the money. */
  asked_at?: string | null;
}

export interface PassengerCostLine {
  trip_id: string;
  driver: string;
  amount: number;
  /** The driver ticked that you paid. */
  paid?: boolean;
  payment_url?: string | null;
}

export interface RideCostOverview {
  as_driver: DriverCostSheet[];
  as_passenger: PassengerCostLine[];
}

/** A kind of activity (Eten, Activiteit, Groepsfoto, ...), managed by admins. The flags
 * say which parts of the form and the page its items have. */
export interface MealCategory {
  id: string;
  name: string;
  sort_order: number;
  /** People can sign up ("Aanmelden"). */
  has_signup: boolean;
  /** A price per person. */
  has_cost: boolean;
  /** A car can be arranged to it (Vervoer). */
  has_transport: boolean;
  /** Counts as a meal: menu and dietary fields, and "nergens bij". */
  is_meal: boolean;
}

/** An activity. Still called Meal in code and API: it started as the etentje. */
export interface Meal {
  id: string;
  meal_name: string;
  time: string;
  location: string;
  location_lat?: number | null;
  location_lng?: number | null;
  /** A member-supplied exact Google Maps link — used for this meal's crew-map
   * pin instead of the geocoded coordinates when present. */
  maps_url?: string | null;
  cost: number;
  transport_needed: boolean;
  participants: string[];
  linked_event_id?: string;
  website?: string;
  menu_url?: string;
  description?: string;
  dietary_options?: string;
  parking_info?: string;
  extra_notes?: string;
  created_by?: string | null;
  category_id?: string | null;
  /** Sent along by the backend; missing on old rows and before the migration. */
  category?: MealCategory | null;
}

// Event-day photo stories
export interface StoryPhoto {
  id: string;
  event_day_id: string;
  seq: number;
  uploaded_by: string;
  /** A photo, or the video file itself. */
  image_url: string;
  /** The still frame of a video; null for photos. */
  poster_url?: string | null;
  /** A small copy for grids; null for what was added before they existed (use `image_url`). */
  thumb_url?: string | null;
  /** A 1280 px copy for the story viewer, only for a photo bigger than that (see `utils/storyMedia`). */
  preview_url?: string | null;
  /** The short clip of a motion photo, played on request. */
  motion_url?: string | null;
  media_type: "image" | "video";
  created_at: string;
  /** Set for a photo of the day just before or after the event, which has no event day of its own. */
  taken_on?: string | null;
}

/** A photo on someone's profile, with the event it was taken at. */
export interface UserStoryPhoto {
  id: string;
  image_url: string;
  poster_url?: string | null;
  thumb_url?: string | null;
  preview_url?: string | null;
  media_type: "image" | "video";
  created_at: string;
  event_day_id: string;
  event_id?: string | null;
  event_name?: string | null;
  date?: string | null;
}

/** One file in the photo bucket (admin CDN view). */
export interface CdnObject {
  key: string;
  url: string;
  size: number;
  last_modified: string;
  kind: string;
  owner?: string | null;
}

export interface CdnListing {
  total: number;
  total_size: number;
  capped: boolean;
  counts: Record<string, number>;
  /** The most one zip download may hold, in bytes. */
  download_limit_bytes: number;
  items: CdnObject[];
}

export interface StorySeenState {
  event_day_id: string;
  last_seen_seq: number;
}

/** A day just before or after an event that only has photos: no ring, no seen marker. */
export interface StoryExtraDay {
  date: string;
  photo_count: number;
  preview_url: string;
}

export interface StoryDaySummary {
  /** The event day itself; the photos of the days around it are in `extra_days`. */
  photo_count: number;
  latest_seq: number;
  has_unseen: boolean;
  preview_url: string;
  extra_days?: StoryExtraDay[];
}

// Cosplays
export interface Cosplay {
  id: string;
  user_name: string;
  character_name: string;
  series?: string;
  notes?: string;
  inspo_images: string[];
  linked_event_ids: string[];
  created_at: string;
}

export interface CreateCosplayRequest {
  user_name: string;
  character_name: string;
  series?: string;
  notes?: string;
  inspo_images: string[];
  linked_event_ids: string[];
}

export type UpdateCosplayRequest = Omit<CreateCosplayRequest, "user_name">;

export interface CreateMealRequest {
  meal_name: string;
  time: string;
  location?: string;
  maps_url?: string;
  cost?: string;
  transport_needed?: boolean;
  linked_event_id?: string;
  website?: string;
  menu_url?: string;
  description?: string;
  dietary_options?: string;
  parking_info?: string;
  extra_notes?: string;
  category_id?: string;
}

export interface UpdateMealRequest {
  meal_name?: string;
  time?: string;
  location?: string;
  maps_url?: string | null;
  cost?: number;
  transport_needed?: boolean;
  linked_event_id?: string | null;
  website?: string | null;
  menu_url?: string | null;
  description?: string | null;
  dietary_options?: string | null;
  parking_info?: string | null;
  extra_notes?: string | null;
  category_id?: string;
}

export type RsvpRequest = OneOrMoreNames;

// Ticket vote on a trip (Kaartverkoop)
export interface TicketPollOption {
  id: string;
  label: string;
  price: number;
}

export interface TicketPollVote {
  voter: string;
  /** An option id, or "unsure". */
  choice: string;
}

/** What an admin said by hand about one person's ticket. */
export interface TicketMark {
  user_name: string;
  has_ticket: boolean;
}

export interface TicketPoll {
  id: string;
  event_id: string;
  /** `closed`: everybody can look, only an admin still changes a choice. */
  status: "open" | "closed" | "bought";
  options: TicketPollOption[];
  votes: TicketPollVote[];
  buyer: string | null;
  chosen_option: string | null;
}

// Payments
export interface TicketType {
  title: string;
  price: number;
}

export interface HotelRoom {
  id: string;
  event_id: string;
  name?: string | null;
  room_number: string | null;
  floor?: string;
  instructions?: string;
  capacity: number | null;
  occupants: string[];
  created_at?: string;
}

/** Somebody who was taken out of another room because they were put in this one (a person sleeps in one room). */
export interface RoomMove {
  name: string;
  room_id: string;
  room_number: string | null;
}

/** What a write to a room moved: who left which other room. Empty when nobody did. */
export interface HotelRoomMoves {
  moved: RoomMove[];
}

export type HotelRoomCreated = HotelRoom & HotelRoomMoves;

export interface CreateHotelRoomRequest {
  name?: string;
  room_number?: string;
  floor?: string;
  instructions?: string;
  capacity?: number;
  occupants?: string[];
}

/** Editing a room: `null` clears a field, leaving it out keeps it; `occupants` replaces the whole list. */
export interface UpdateHotelRoomRequest {
  name?: string | null;
  room_number?: string | null;
  floor?: string | null;
  instructions?: string | null;
  capacity?: number | null;
  occupants?: string[];
}

export interface HotelRoomBatch {
  count: number;
  capacity?: number;
}

export interface BulkCreateHotelRoomsRequest {
  batches: HotelRoomBatch[];
}

/** What kind of trip this is, shown at the top of its ticket card. `null`/absent
 * means a plain trip (the "Reis" fallback) — not every event needs one. */
export type EventType = "con" | "gathering" | "concert";

export interface CalendarEvent {
  id: string;
  event_group_id?: string;
  /** The event this day belongs to, also when it is its only day. */
  event_id?: string;
  multi_day_id?: string;
  event_name: string;
  date: string;
  has_con: boolean;
  is_hotel: boolean;
  event_type: EventType | null;
  hotel_location?: string;
  hotel_location_lat?: number | null;
  hotel_location_lng?: number | null;
  /** An exact Google Maps link, admin-set, used for the hotel pin's route
   * instead of the geocoded coordinates when given — e.g. a hotel chain
   * whose name geocodes to the wrong city. */
  hotel_location_maps_url?: string | null;
  hotel_info?: string;
  /** The name the hotel is booked under. */
  hotel_booking_name?: string | null;
  participants: string[];
  image_url?: string;
  description?: string;
  location?: string;
  location_lat?: number | null;
  location_lng?: number | null;
  /** Same idea as hotel_location_maps_url, for the con location's pin. */
  location_maps_url?: string | null;
  website?: string;
  ticket_url?: string;
  ticket_sale_start?: string;
  ticket_types?: TicketType[];
  locker_info?: string;
  parking_info?: string;
  special_instructions?: string;
  what_to_bring?: string;
}

// The real parent/child shape admin manages directly (CalendarEvent above
// is the read-only per-day adapter shape everything user-facing consumes).
export interface Event {
  id: string;
  event_group_id?: string;
  event_name: string;
  is_hotel: boolean;
  event_type: EventType | null;
  hotel_location?: string;
  hotel_location_lat?: number | null;
  hotel_location_lng?: number | null;
  hotel_location_maps_url?: string | null;
  hotel_info?: string;
  /** The name the hotel is booked under. */
  hotel_booking_name?: string | null;
  image_url?: string;
  description?: string;
  location?: string;
  location_lat?: number | null;
  location_lng?: number | null;
  location_maps_url?: string | null;
  website?: string;
  ticket_url?: string;
  ticket_sale_start?: string;
  ticket_types?: TicketType[];
  locker_info?: string;
  parking_info?: string;
  special_instructions?: string;
  what_to_bring?: string;
  created_at?: string;
}

export interface EventDay {
  id: string;
  event_id: string;
  date: string;
  has_con: boolean;
  participants: string[];
  created_at?: string;
}

export interface AdminStats {
  users: number;
  rides: number;
  meals: number;
  events: number;
}

// UI helpers
export type TabId = "hub" | "trip" | "calendar" | "finance" | "crew";

export type BaseProps = {
  options: string[];
  placeholder?: string;
  color?: "sky" | "rose" | "green";
  /** Put the cursor in the field as it appears, so typing finds a name straight away. */
  autoFocus?: boolean;
  /** The field is required and empty: it is shown red. */
  invalid?: boolean;
  /** A line under a name in the list ("Slaapt in kamer 12"), for what you want to know before you pick them. */
  note?: (name: string) => string | undefined;
};

export type SingleProps = BaseProps & {
  /** For a field without a visible label. */
  ariaLabel?: string;
  multiple?: false;
  value: string;
  onChange: (name: string) => void;
  maxSelect?: never;
};

export type MultiProps = BaseProps & {
  multiple: true;
  value: string[];
  onChange: (names: string[]) => void;
  maxSelect?: number;
};

export type NamePickerProps = SingleProps | MultiProps;

// Expenses
export interface ExpenseShare {
  id: string;
  expense_id: string;
  participant: string;
  amount: number;
  status: "pending" | "claimed" | "confirmed";
  claimed_at?: string;
  confirmed_at?: string;
  /** Set while (or since) the share is covered by a settle-up payment. */
  settlement_id?: string | null;
}

export interface Expense {
  id: string;
  paid_by: string;
  amount: number;
  currency: string;
  description: string;
  date: string;
  created_at?: string;
  linked_event_id?: string;
  shares: ExpenseShare[];
  /** Everyone fills in their own amount. */
  open_split?: boolean;
  /** Where to pay this bill. */
  payment_url?: string | null;
  receipt_url?: string | null;
  /** The lines of the receipt, each claimed by one member at most. */
  receipt_items?: ReceiptItem[] | null;
}

export interface ReceiptItem {
  id: string;
  label: string;
  amount: number;
  claimed_by?: string | null;
}

/** One payment settling everything open between two members (see Afrekenen). */
export interface Settlement {
  id: string;
  from_user_id: string;
  to_user_id: string;
  from_user: string;
  to_user: string;
  amount: number;
  currency: string;
  status: "requested" | "claimed" | "confirmed";
  /** How to pay — only on an open request, cleared once confirmed. */
  request_url?: string | null;
  iban?: string | null;
  account_name?: string | null;
  created_at?: string;
  claimed_at?: string | null;
  confirmed_at?: string | null;
}

/** What's open between you and one other member, netted over all expenses. */
export interface SettleUpItem {
  counterparty_id: string;
  counterparty: string;
  direction: "i_owe" | "owes_me" | "even";
  amount: number;
  currency: string;
  share_count: number;
  blocked_by_settlement: boolean;
}

export interface SettleUpOverview {
  items: SettleUpItem[];
  settlements: Settlement[];
}

export interface CreateSettlementRequest {
  counterparty_id: string;
  currency?: string;
  action: "paid" | "request" | "received";
  request_url?: string;
  iban?: string;
  account_name?: string;
}

export interface CreateExpenseShareInput {
  participant: string;
  amount: number;
}

export interface CreateExpenseRequest {
  paid_by: string;
  amount: number;
  currency?: string;
  description: string;
  date: string;
  /** Any day of the trip this expense belongs to. */
  linked_event_id?: string;
  shares: CreateExpenseShareInput[];
  open_split?: boolean;
  payment_url?: string;
  receipt_url?: string;
  receipt_items?: Pick<ReceiptItem, "id" | "label" | "amount">[];
}

export interface RestaurantGap {
  id: string;
  location: string;
  departureTime: string;
  unassigned: string[];
  linkedMealId?: string;
}
