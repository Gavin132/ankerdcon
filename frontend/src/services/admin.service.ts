import { apiClient, VIDEO_UPLOAD_TIMEOUT_MS } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import { filenameFromContentDisposition, triggerBlobDownload } from "../utils/downloadFile";
import type {
  PlanPin,
  ParkingSpot,
  AdminStats,
  CdnListing,
  Event,
  EventDay,
  EventType,
  CreateRideRequest,
  ExpenseShare,
  Meal,
  MealCategory,
  OpenPoint,
  Ride,
  User,
} from "../types";

// ── Stats ─────────────────────────────────────────────────────────────────────

export async function getAdminStats(): Promise<AdminStats> {
  const { data } = await apiClient.get<AdminStats>(apiRoutes.admin.stats);
  return data;
}

// ── CDN ───────────────────────────────────────────────────────────────────────

export async function getAdminCdn(params: { limit: number; offset: number; kind?: string; event?: string }): Promise<CdnListing> {
  const { data } = await apiClient.get<CdnListing>(apiRoutes.admin.cdn, { params });
  return data;
}

/** Everything of one feature and/or event as a zip, saved through the browser.
 * The server streams it while building it, so there is no timeout here — a big
 * selection legitimately takes a while. `onProgress` gets the bytes received. */
export async function downloadCdnZip(
  params: { kind?: string; event?: string },
  onProgress?: (bytes: number) => void,
): Promise<void> {
  const res = await apiClient.get<Blob>(apiRoutes.admin.cdnDownload, {
    params,
    responseType: "blob",
    timeout: 0,
    onDownloadProgress: (e) => onProgress?.(e.loaded),
  });
  triggerBlobDownload(res.data, filenameFromContentDisposition(res.headers["content-disposition"], "cdn.zip"));
}

/** Delete a file from the bucket, whoever uploaded it (admin only). */
export async function deleteCdnFile(key: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.cdn, { params: { key } });
}

export interface QuickUploadResult {
  url: string;
  key: string;
  media: "image" | "video";
  size: number;
}

/** Store an image or video in the bucket (admin only) and get its public URL. */
export async function quickUpload(file: File, onProgress?: (fraction: number) => void): Promise<QuickUploadResult> {
  const form = new FormData();
  form.append("file", file, file.name);
  const { data } = await apiClient.post<QuickUploadResult>(apiRoutes.admin.quickUpload, form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: VIDEO_UPLOAD_TIMEOUT_MS,
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(e.loaded / e.total);
    },
  });
  return data;
}

// ── Users ─────────────────────────────────────────────────────────────────────

export async function getAdminUsers(): Promise<User[]> {
  const { data } = await apiClient.get<User[]>(apiRoutes.admin.users.base);
  return data;
}

export interface AdminCreateUserPayload {
  aliases?: string[];
  name: string;
  discord_id?: string;
  is_admin?: boolean;
  is_viewer?: boolean;
}

export async function createAdminUser(payload: AdminCreateUserPayload): Promise<User> {
  const { data } = await apiClient.post<User>(apiRoutes.admin.users.base, payload);
  return data;
}

export interface AdminUpdateUserPayload {
  id: string;
  /** Placeholders only; "" takes it off. */
  discord_id?: string;
  hotel_room?: string;
  phone_number?: string;
  pronouns?: string;
  bio?: string;
  color?: string;
  is_admin?: boolean;
  is_viewer?: boolean;
  is_active?: boolean;
  aliases?: string[];
}

export async function updateAdminUser({ id, ...payload }: AdminUpdateUserPayload): Promise<void> {
  await apiClient.put(apiRoutes.admin.users.byId(id), payload);
}

export async function deleteAdminUser(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.users.byId(id));
}

export async function bulkDeleteAdminUsers(userIds: string[]): Promise<void> {
  await apiClient.post(apiRoutes.admin.users.bulkDelete, { user_ids: userIds });
}

export async function bulkDeactivateAdminUsers(userIds: string[]): Promise<void> {
  await apiClient.post(apiRoutes.admin.users.bulkDeactivate, { user_ids: userIds });
}

/** What a merge moves (or, as a preview, would move), per kind. See backend/app/services/profile_merge.py. */
export interface MergeUserResult {
  dry_run: boolean;
  source_name: string;
  target_name: string;
  counts: Record<string, number>;
  /** Left out rather than moved: a duplicate, or a payment to oneself. */
  dropped: Record<string, number>;
  /** The placeholder's names that become aliases of the member. */
  alias_names: string[];
}

/** Folds a placeholder into a real member. With `dryRun` nothing changes and the result is the preview. */
export async function mergeAdminUser(sourceId: string, targetId: string, dryRun: boolean): Promise<MergeUserResult> {
  const { data } = await apiClient.post<MergeUserResult>(apiRoutes.admin.users.merge(sourceId), {
    target_id: targetId,
    dry_run: dryRun,
  });
  return data;
}

export interface ImpersonateResponse {
  access_token: string;
  name: string;
}

export async function impersonateAdminUser(id: string): Promise<ImpersonateResponse> {
  const { data } = await apiClient.post<ImpersonateResponse>(apiRoutes.admin.users.impersonate(id));
  return data;
}

/** One thing an admin did while logged in as a member. */
export interface ImpersonationLogEntry {
  id: number;
  at: string;
  admin_name: string;
  member_name: string;
  /** In words, from the server. */
  action: string;
}

export async function getImpersonationLog(): Promise<ImpersonationLogEntry[]> {
  const { data } = await apiClient.get<ImpersonationLogEntry[]>(apiRoutes.admin.users.impersonateLog);
  return data;
}

// ── Rides ─────────────────────────────────────────────────────────────────────

export async function getAdminParking(): Promise<ParkingSpot[]> {
  const { data } = await apiClient.get<ParkingSpot[]>(apiRoutes.admin.parking.base);
  return data;
}

export async function moveParkingSpot(id: string, lat: number, lng: number): Promise<ParkingSpot> {
  const { data } = await apiClient.put<ParkingSpot>(apiRoutes.admin.parking.byId(id), { lat, lng });
  return data;
}

export async function deleteAdminParkingSpot(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.parking.byId(id));
}

export async function getPlanPins(): Promise<PlanPin[]> {
  const { data } = await apiClient.get<PlanPin[]>(apiRoutes.admin.planningPins.base);
  return data;
}

export async function setPlanPin(rideId: string, lat: number, lng: number): Promise<PlanPin> {
  const { data } = await apiClient.put<PlanPin>(apiRoutes.admin.planningPins.byRide(rideId), { lat, lng });
  return data;
}

export async function deletePlanPin(rideId: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.planningPins.byRide(rideId));
}

export async function getAdminRides(): Promise<Ride[]> {
  const { data } = await apiClient.get<Ride[]>(apiRoutes.admin.rides.base);
  return data;
}

export async function createAdminRide(payload: CreateRideRequest): Promise<Ride> {
  const { data } = await apiClient.post<Ride>(apiRoutes.admin.rides.base, payload);
  return data;
}

export interface AdminUpdateRidePayload {
  id: string;
  direction?: string;
  vehicle_type?: string;
  driver?: string;
  departure_time?: string;
  start_location?: string;
  total_seats?: number;
  parking_info?: string;
  end_location?: string | null;
  car_available?: boolean;
  action_required?: boolean;
}

export async function updateAdminRide({ id, ...payload }: AdminUpdateRidePayload): Promise<void> {
  await apiClient.put(apiRoutes.admin.rides.byId(id), payload);
}

export async function deleteAdminRide(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.rides.byId(id));
}

export async function bulkDeleteAdminRides(rideIds: string[]): Promise<void> {
  await apiClient.post(apiRoutes.admin.rides.bulkDelete, { ride_ids: rideIds });
}

export async function removeAdminPassenger(rideId: string, passenger: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.rides.passenger(rideId, passenger));
}

// ── Meals ─────────────────────────────────────────────────────────────────────

export async function getAdminMeals(): Promise<Meal[]> {
  const { data } = await apiClient.get<Meal[]>(apiRoutes.admin.meals.base);
  return data;
}

export interface AdminCreateMealPayload {
  meal_name: string;
  time: string;
  location?: string;
  maps_url?: string | null;
  cost?: number;
  transport_needed?: boolean;
  category_id?: string;
}

export async function createAdminMeal(payload: AdminCreateMealPayload): Promise<Meal> {
  const { data } = await apiClient.post<Meal>(apiRoutes.admin.meals.base, payload);
  return data;
}

export interface AdminUpdateMealPayload {
  id: string;
  meal_name?: string;
  time?: string;
  location?: string;
  maps_url?: string | null;
  cost?: number;
  transport_needed?: boolean;
  category_id?: string;
}

export async function updateAdminMeal({ id, ...payload }: AdminUpdateMealPayload): Promise<void> {
  await apiClient.put(apiRoutes.admin.meals.byId(id), payload);
}

export async function deleteAdminMeal(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.meals.byId(id));
}

export async function bulkDeleteAdminMeals(mealIds: string[]): Promise<void> {
  await apiClient.post(apiRoutes.admin.meals.bulkDelete, { meal_ids: mealIds });
}

export async function removeAdminMealParticipant(mealId: string, participant: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.meals.participant(mealId, participant));
}

// ── Events ────────────────────────────────────────────────────────────────────
// One `Event` row per trip/convention owning every shared field; one
// `EventDay` per day of that trip owning only the date, whether there's a
// con happening, and RSVP.

export async function getAdminEvents(): Promise<Event[]> {
  const { data } = await apiClient.get<Event[]>(apiRoutes.admin.events.base);
  return data;
}

export async function getAdminEventDays(): Promise<EventDay[]> {
  const { data } = await apiClient.get<EventDay[]>(apiRoutes.admin.events.allDays);
  return data;
}

export interface AdminCreateEventPayload {
  event_name: string;
  event_group_id?: string | null;
  is_hotel?: boolean;
  event_type?: EventType | null;
  hotel_location?: string | null;
  hotel_location_maps_url?: string | null;
  hotel_info?: string | null;
  hotel_booking_name?: string | null;
  image_url?: string | null;
  description?: string | null;
  location?: string | null;
  location_maps_url?: string | null;
  website?: string | null;
  ticket_url?: string | null;
  ticket_sale_start?: string | null;
  ticket_types?: { title: string; price: number }[];
  locker_info?: string | null;
  parking_info?: string | null;
  special_instructions?: string | null;
  what_to_bring?: string | null;
}

export async function createAdminEvent(payload: AdminCreateEventPayload): Promise<Event> {
  const { data } = await apiClient.post<Event>(apiRoutes.admin.events.base, payload);
  return data;
}

export interface AdminUpdateEventPayload extends Partial<AdminCreateEventPayload> {
  id: string;
}

export async function updateAdminEvent({ id, ...payload }: AdminUpdateEventPayload): Promise<void> {
  await apiClient.put(apiRoutes.admin.events.byId(id), payload);
}

export async function deleteAdminEvent(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.events.byId(id));
}

export async function bulkDeleteAdminEvents(eventIds: string[]): Promise<void> {
  await apiClient.post(apiRoutes.admin.events.bulkDelete, { event_ids: eventIds });
}

export async function bulkSetAdminEventGroup(
  eventIds: string[],
  groupId: string | null,
): Promise<void> {
  await apiClient.post(apiRoutes.admin.events.bulkSetGroup, {
    event_ids: eventIds,
    group_id: groupId,
  });
}

export interface AdminCreateEventDayPayload {
  date: string;
  has_con?: boolean;
}

export async function createAdminEventDay(
  eventId: string,
  payload: AdminCreateEventDayPayload,
): Promise<EventDay> {
  const { data } = await apiClient.post<EventDay>(apiRoutes.admin.events.days(eventId), payload);
  return data;
}

export async function updateAdminEventDay(
  dayId: string,
  payload: { date?: string; has_con?: boolean },
): Promise<void> {
  await apiClient.put(apiRoutes.admin.events.dayById(dayId), payload);
}

/** Moves the whole event, so that its first day falls on `firstDate`. Sign-ups, rides, activities and rooms go along. */
export async function moveAdminEvent(eventId: string, firstDate: string): Promise<void> {
  await apiClient.post(apiRoutes.admin.events.move(eventId), { first_date: firstDate });
}

export async function deleteAdminEventDay(dayId: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.events.dayById(dayId));
}

export async function removeAdminEventParticipant(
  dayId: string,
  participant: string,
): Promise<void> {
  await apiClient.delete(apiRoutes.admin.events.dayParticipant(dayId, participant));
}

export async function bulkRsvpAdminEvent(
  dayId: string,
  userNames: string[],
): Promise<void> {
  await apiClient.post(apiRoutes.admin.events.dayBulkRsvp(dayId), { user_names: userNames });
}

// ── Hotel Rooms (admin) ───────────────────────────────────────────────────────

export async function adminDeleteHotelRoom(eventId: string, roomId: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.events.hotelRoomById(eventId, roomId));
}

// ── Meal categories ───────────────────────────────────────────────────────────

export type MealCategoryFlags = Pick<MealCategory, "has_signup" | "has_cost" | "has_transport" | "is_meal">;

export async function getAdminMealCategories(): Promise<MealCategory[]> {
  const { data } = await apiClient.get<MealCategory[]>(apiRoutes.admin.mealCategories.base);
  return data;
}

export async function createAdminMealCategory(payload: { name: string } & MealCategoryFlags): Promise<MealCategory> {
  const { data } = await apiClient.post<MealCategory>(apiRoutes.admin.mealCategories.base, payload);
  return data;
}

export async function updateAdminMealCategory(
  id: string,
  payload: Partial<MealCategoryFlags> & { name?: string; sort_order?: number },
): Promise<void> {
  await apiClient.put(apiRoutes.admin.mealCategories.byId(id), payload);
}

export async function deleteAdminMealCategory(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.mealCategories.byId(id));
}

// ── Event groups ──────────────────────────────────────────────────────────────

export interface EventGroup {
  id: string;
  name: string;
  created_at: string;
}

export async function getAdminEventGroups(): Promise<EventGroup[]> {
  const { data } = await apiClient.get<EventGroup[]>(apiRoutes.admin.eventGroups.base);
  return data;
}

export async function createAdminEventGroup(name: string): Promise<EventGroup> {
  const { data } = await apiClient.post<EventGroup>(apiRoutes.admin.eventGroups.base, { name });
  return data;
}

export async function updateAdminEventGroup(id: string, name: string): Promise<void> {
  await apiClient.put(apiRoutes.admin.eventGroups.byId(id), { name });
}

export async function deleteAdminEventGroup(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.eventGroups.byId(id));
}

export async function bulkDeleteAdminEventGroups(groupIds: string[]): Promise<void> {
  await apiClient.post(apiRoutes.admin.eventGroups.bulkDelete, { group_ids: groupIds });
}

// ── Expenses ──────────────────────────────────────────────────────────────────

export async function updateAdminExpense(id: string, linkedEventId: string | null): Promise<void> {
  await apiClient.put(apiRoutes.admin.expenses.byId(id), { linked_event_id: linkedEventId });
}

export async function assignAdminReceiptItem(id: string, itemId: string, participant: string | null): Promise<void> {
  await apiClient.put(apiRoutes.admin.expenses.item(id, itemId), { participant });
}

export async function deleteAdminExpense(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.admin.expenses.byId(id));
}

export async function setAdminShareStatus(shareId: string, status: ExpenseShare["status"]): Promise<void> {
  await apiClient.put(apiRoutes.admin.expenseShares.byId(shareId), { status });
}

/** A personal Discord message to each of these people about what they still have to arrange for an event. */
/** `unreachable`: no Discord known or messages off. `refused`: Discord did not pass it on. `problem`: it is the bot, not them. */
export interface RemindResult { sent: number; unreachable: string[]; refused: string[]; problem: string | null }

export async function remindPeople(tripId: string, people: { name: string; items: (OpenPoint | "vote")[] }[]): Promise<RemindResult> {
  const { data } = await apiClient.post<RemindResult>(apiRoutes.admin.remind(tripId), { people });
  return data;
}
