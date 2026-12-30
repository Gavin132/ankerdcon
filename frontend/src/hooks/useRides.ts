import { shareWhileInFlight } from "../lib/inFlight";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getRides, createRide, updateRide, deleteRide, removeRide, tellRideLate, claimSeat, leaveSeat, addRestaurantDriver, leaveRestaurantDriver, assignToDriver, unassignFromDriver, getTransportAnswers, setTransportAnswer } from "../services/rides.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import { namesOf } from "../utils/names";
import type { Ride, CreateRideRequest, ClaimSeatRequest, RestaurantDriverRequest, LeaveRestaurantDriverRequest, RestaurantAssignRequest, RestaurantUnassignRequest, UpdateRideRequest, SeatMove, TransportAnswer } from "../types";

export function useRides() {
  return useQuery({
    queryKey: QUERY_KEYS.rides,
    queryFn: () => getRides(),
    staleTime: STALE_TIME,
  });
}

export function useCreateRide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateRideRequest) => createRide(payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useUpdateRide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateRideRequest }) => updateRide(id, payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useDeleteRide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteRide(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

/** The car goes and its passengers move to other cars. Also refreshed when it is refused: then a seat was just taken. */
export function useRemoveRide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, moves }: { id: string; moves: SeatMove[] }) => removeRide(id, moves),
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useRideLate() {
  return useMutation({ mutationFn: ({ id, minutes }: { id: string; minutes: number }) => tellRideLate(id, minutes) });
}

export function useClaimSeat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ClaimSeatRequest }) =>
      shareWhileInFlight("claimSeat", { id, payload }, () => claimSeat(id, payload)),
    onMutate: async ({ id, payload }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.rides });
      // Snapshot all cached ride lists (base key + any direction-filtered keys)
      const previous = qc.getQueriesData<Ride[]>({ queryKey: QUERY_KEYS.rides });
      qc.setQueriesData<Ride[]>({ queryKey: QUERY_KEYS.rides }, (old) =>
        old?.map((r) =>
          r.id === id
            ? { ...r, passengers: [...new Set([...r.passengers, ...namesOf(payload)])] }
            : r,
        ),
      );
      return { previous };
    },
    // Put back this ride only, not every list as it was: another change still in flight would be undone too.
    onError: (_err, { id }, ctx) => {
      ctx?.previous?.forEach(([queryKey, data]) => {
        const before = data?.find((r) => r.id === id);
        if (before) qc.setQueryData<Ride[]>(queryKey, (old) => old?.map((r) => (r.id === id ? before : r)));
      });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useLeaveSeat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ClaimSeatRequest }) =>
      shareWhileInFlight("leaveSeat", { id, payload }, () => leaveSeat(id, payload)),
    onMutate: async ({ id, payload }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.rides });
      const previous = qc.getQueriesData<Ride[]>({ queryKey: QUERY_KEYS.rides });
      qc.setQueriesData<Ride[]>({ queryKey: QUERY_KEYS.rides }, (old) =>
        old?.map((r) =>
          r.id === id
            ? { ...r, passengers: r.passengers.filter((p) => !namesOf(payload).includes(p)) }
            : r,
        ),
      );
      return { previous };
    },
    // Put back this ride only, not every list as it was: another change still in flight would be undone too.
    onError: (_err, { id }, ctx) => {
      ctx?.previous?.forEach(([queryKey, data]) => {
        const before = data?.find((r) => r.id === id);
        if (before) qc.setQueryData<Ride[]>(queryKey, (old) => old?.map((r) => (r.id === id ? before : r)));
      });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useAddRestaurantDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: RestaurantDriverRequest }) =>
      addRestaurantDriver(id, payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useLeaveRestaurantDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: LeaveRestaurantDriverRequest }) =>
      leaveRestaurantDriver(id, payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useAssignToDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: RestaurantAssignRequest }) =>
      assignToDriver(id, payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useUnassignFromDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: RestaurantUnassignRequest }) =>
      unassignFromDriver(id, payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rides }),
  });
}

export function useTransportAnswers(tripId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.transportAnswers(tripId),
    queryFn: () => getTransportAnswers(tripId),
    staleTime: STALE_TIME,
    enabled: !!tripId,
  });
}

/** Your own answer, shown at once and put back when the server refuses it. */
export function useSetTransportAnswer(tripId: string, myName: string) {
  const qc = useQueryClient();
  const key = QUERY_KEYS.transportAnswers(tripId);
  return useMutation({
    mutationFn: ({ direction, answer }: { direction: TransportAnswer["direction"]; answer: TransportAnswer["answer"] | null }) =>
      setTransportAnswer(tripId, direction, answer),
    onMutate: async ({ direction, answer }) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<TransportAnswer[]>(key);
      const others = (before ?? []).filter((a) => !(a.user_name === myName && a.direction === direction));
      qc.setQueryData<TransportAnswer[]>(key, answer ? [...others, { user_name: myName, direction, answer }] : others);
      return { before };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(key, ctx?.before),
    onSettled: () => void qc.invalidateQueries({ queryKey: key }),
  });
}
