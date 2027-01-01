import { apiClient } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type { CreateMeetingRequest, Meeting, MeetingAnswer } from "../types";

export async function getMeetings(tripId: string): Promise<Meeting[]> {
  const { data } = await apiClient.get<Meeting[]>(apiRoutes.meetings.byTrip(tripId));
  return data;
}

export async function createMeeting(tripId: string, payload: CreateMeetingRequest): Promise<Meeting> {
  const { data } = await apiClient.post<Meeting>(apiRoutes.meetings.byTrip(tripId), payload);
  return data;
}

export async function answerMeeting(tripId: string, meetingId: string, answer: MeetingAnswer["answer"] | null): Promise<void> {
  await apiClient.put(apiRoutes.meetings.answer(tripId, meetingId), { answer });
}

export async function deleteMeeting(tripId: string, meetingId: string): Promise<void> {
  await apiClient.delete(apiRoutes.meetings.byId(tripId, meetingId));
}
