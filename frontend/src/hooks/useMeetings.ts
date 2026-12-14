import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { answerMeeting, createMeeting, deleteMeeting, getMeetings } from "../services/meetings.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import type { CreateMeetingRequest, MeetingAnswer } from "../types";

/** A trip's meeting points. Asked again every minute, so "who is coming" keeps up while the screen is open. */
export function useMeetings(tripId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.meetings(tripId),
    queryFn: () => getMeetings(tripId),
    staleTime: STALE_TIME,
    refetchInterval: 60_000,
  });
}

export function useMeetingActions(tripId: string) {
  const qc = useQueryClient();
  const onSuccess = () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.meetings(tripId) });
  const create = useMutation({ mutationFn: (payload: CreateMeetingRequest) => createMeeting(tripId, payload), onSuccess });
  const answer = useMutation({
    mutationFn: (v: { id: string; answer: MeetingAnswer["answer"] | null }) => answerMeeting(tripId, v.id, v.answer),
    onSuccess,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteMeeting(tripId, id), onSuccess });
  return { create, answer, remove };
}
