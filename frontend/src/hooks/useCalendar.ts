import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getCalendar,
  getCalendarFeedPath,
  rsvpCalendarEvent,
  leaveCalendarEvent,
  rsvpCalendarEventBulk,
  leaveCalendarEventBulk,
  getHotelRooms,
  createHotelRoom,
  updateHotelRoom,
  bulkCreateHotelRooms,
  assignHotelRoom,
  leaveHotelRoom,
} from "../services/calendar.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import type { BulkCreateHotelRoomsRequest, CalendarEvent, CreateHotelRoomRequest, HotelRoom, UpdateHotelRoomRequest } from "../types";

export function useCalendar() {
  return useQuery({
    queryKey: QUERY_KEYS.calendar,
    queryFn: getCalendar,
    staleTime: STALE_TIME,
  });
}

/** Only fetched once someone opens "Abonneren": the link carries a secret. */
export function useCalendarFeedPath(enabled: boolean) {
  return useQuery({
    queryKey: ["calendarFeedPath"],
    queryFn: getCalendarFeedPath,
    staleTime: Infinity,
    enabled,
  });
}

export function useRsvpCalendarEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, userName }: { id: string; userName: string }) =>
      rsvpCalendarEvent(id, userName),
    onMutate: async ({ id, userName }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.calendar });
      const previous = qc.getQueryData<CalendarEvent[]>(QUERY_KEYS.calendar);
      qc.setQueryData<CalendarEvent[]>(QUERY_KEYS.calendar, (old) =>
        old?.map((ev) =>
          ev.id === id && !ev.participants.includes(userName)
            ? { ...ev, participants: [...ev.participants, userName] }
            : ev,
        ),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(QUERY_KEYS.calendar, ctx.previous);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.calendar }),
  });
}

/** Signs several people up for one day in a single request — the optimistic
 * update adds every name at once, instead of one mutation (and one request)
 * per person. */
export function useRsvpCalendarEventBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, userNames }: { id: string; userNames: string[] }) =>
      rsvpCalendarEventBulk(id, userNames),
    onMutate: async ({ id, userNames }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.calendar });
      const previous = qc.getQueryData<CalendarEvent[]>(QUERY_KEYS.calendar);
      qc.setQueryData<CalendarEvent[]>(QUERY_KEYS.calendar, (old) =>
        old?.map((ev) =>
          ev.id === id
            ? { ...ev, participants: [...ev.participants, ...userNames.filter((n) => !ev.participants.includes(n))] }
            : ev,
        ),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(QUERY_KEYS.calendar, ctx.previous);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.calendar }),
  });
}

export function useLeaveCalendarEventBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, userNames }: { id: string; userNames: string[] }) =>
      leaveCalendarEventBulk(id, userNames),
    onMutate: async ({ id, userNames }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.calendar });
      const previous = qc.getQueryData<CalendarEvent[]>(QUERY_KEYS.calendar);
      qc.setQueryData<CalendarEvent[]>(QUERY_KEYS.calendar, (old) =>
        old?.map((ev) =>
          ev.id === id
            ? { ...ev, participants: ev.participants.filter((p) => !userNames.includes(p)) }
            : ev,
        ),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(QUERY_KEYS.calendar, ctx.previous);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.calendar }),
  });
}

export function useHotelRooms(eventId: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: QUERY_KEYS.hotelRooms(eventId),
    queryFn: () => getHotelRooms(eventId),
    staleTime: STALE_TIME,
    enabled: (options?.enabled ?? true) && !!eventId,
  });
}

export function useCreateHotelRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, payload }: { eventId: string; payload: CreateHotelRoomRequest }) =>
      createHotelRoom(eventId, payload),
    onSuccess: (_data, { eventId }) => {
      qc.invalidateQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) });
    },
  });
}

/** Any member may edit a room, including who sleeps in it (the backend decides; a read-only member is refused). */
export function useUpdateHotelRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, roomId, payload }: { eventId: string; roomId: string; payload: UpdateHotelRoomRequest }) =>
      updateHotelRoom(eventId, roomId, payload),
    onSuccess: (_data, { eventId }) => {
      qc.invalidateQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) });
    },
  });
}

export function useBulkCreateHotelRooms() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, payload }: { eventId: string; payload: BulkCreateHotelRoomsRequest }) =>
      bulkCreateHotelRooms(eventId, payload),
    onSuccess: (_data, { eventId }) => {
      qc.invalidateQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) });
    },
  });
}

/**
 * A bed in a room. A person sleeps in one room, so the backend moves them out of the others and says who it moved
 * (`moved`, in the result). Optimistically the same happens here for `userNames` and `alsoNames` (the other names the
 * same people go by, e.g. `useMyNames()`), and the rooms are fetched again afterwards, which is the truth.
 */
export function useAssignHotelRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, roomId, userNames }: { eventId: string; roomId: string; userNames: string[]; alsoNames?: string[] }) =>
      assignHotelRoom(eventId, roomId, userNames),
    onMutate: async ({ eventId, roomId, userNames, alsoNames = [] }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) });
      const previous = qc.getQueryData<HotelRoom[]>(QUERY_KEYS.hotelRooms(eventId));
      const leaving = new Set([...userNames, ...alsoNames]);
      qc.setQueryData<HotelRoom[]>(QUERY_KEYS.hotelRooms(eventId), (old = []) =>
        old.map((r) =>
          r.id === roomId
            ? { ...r, occupants: [...new Set([...r.occupants, ...userNames])] }
            : { ...r, occupants: r.occupants.filter((o) => !leaving.has(o)) },
        ),
      );
      return { previous };
    },
    onError: (_e, { eventId }, ctx) => {
      if (ctx?.previous) qc.setQueryData(QUERY_KEYS.hotelRooms(eventId), ctx.previous);
    },
    onSettled: (_d, _e, { eventId }) => qc.invalidateQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) }),
  });
}

export function useLeaveHotelRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, roomId, userName }: { eventId: string; roomId: string; userName: string }) =>
      leaveHotelRoom(eventId, roomId, userName),
    onMutate: async ({ eventId, roomId, userName }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) });
      const previous = qc.getQueryData<HotelRoom[]>(QUERY_KEYS.hotelRooms(eventId));
      qc.setQueryData<HotelRoom[]>(QUERY_KEYS.hotelRooms(eventId), (old = []) =>
        old.map((r) =>
          r.id === roomId ? { ...r, occupants: r.occupants.filter((o) => o !== userName) } : r,
        ),
      );
      return { previous };
    },
    onError: (_e, { eventId }, ctx) => {
      if (ctx?.previous) qc.setQueryData(QUERY_KEYS.hotelRooms(eventId), ctx.previous);
    },
    onSettled: (_d, _e, { eventId }) => qc.invalidateQueries({ queryKey: QUERY_KEYS.hotelRooms(eventId) }),
  });
}

export function useLeaveCalendarEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, userName }: { id: string; userName: string }) =>
      leaveCalendarEvent(id, userName),
    onMutate: async ({ id, userName }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.calendar });
      const previous = qc.getQueryData<CalendarEvent[]>(QUERY_KEYS.calendar);
      qc.setQueryData<CalendarEvent[]>(QUERY_KEYS.calendar, (old) =>
        old?.map((ev) =>
          ev.id === id
            ? { ...ev, participants: ev.participants.filter((p) => p !== userName) }
            : ev,
        ),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(QUERY_KEYS.calendar, ctx.previous);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.calendar }),
  });
}
