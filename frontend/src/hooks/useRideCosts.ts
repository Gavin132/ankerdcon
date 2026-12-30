import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askRideCost, getRideCosts, setRideCost, setRideCostPaid } from "../services/rideCosts.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";

export function useRideCosts() {
  return useQuery({
    queryKey: QUERY_KEYS.rideCosts,
    queryFn: getRideCosts,
    staleTime: STALE_TIME,
  });
}

export function useAskRideCost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, names, paymentUrl }: { tripId: string; names: string[]; paymentUrl: string | null }) => askRideCost(tripId, names, paymentUrl),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rideCosts }),
  });
}

export function useSetRideCostPaid() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, name, paid }: { tripId: string; name: string; paid: boolean }) => setRideCostPaid(tripId, name, paid),
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rideCosts }),
  });
}

export function useSetRideCost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, amount }: { tripId: string; amount: number | null }) => setRideCost(tripId, amount),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.rideCosts }),
  });
}
