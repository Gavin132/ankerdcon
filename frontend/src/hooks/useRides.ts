import { shareWhileInFlight } from "../lib/inFlight";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getRides, createRide, updateRide, deleteRide, claimSeat, leaveSeat, addRestaurantDriver, leaveRestaurantDriver, assignToDriver, unassignFromDriver } from "../services/rides.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import { namesOf } from "../utils/names";
import type { Ride, CreateRideRequest, ClaimSeatRequest, Direction, RestaurantDriverRequest, LeaveRestaurantDriverRequest, RestaurantAssignRequest, RestaurantUnassignRequest, UpdateRideRequest } from "../types";

export function useRides(direction?: Direction) {
  return useQuery({
    queryKey: direction ? [...QUERY_KEYS.rides, direction] : QUERY_KEYS.rides,
    queryFn: () => getRides(direction),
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
