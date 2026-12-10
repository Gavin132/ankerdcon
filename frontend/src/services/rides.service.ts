import { apiClient } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type {
  Ride,
  CreateRideRequest,
  UpdateRideRequest,
  Direction,
  RestaurantDriverRequest,
  LeaveRestaurantDriverRequest,
  ClaimSeatRequest,
  RestaurantAssignRequest,
  RestaurantUnassignRequest,
} from "../types";

export async function getRides(direction?: Direction): Promise<Ride[]> {
  const params = direction ? { direction } : {};
  const { data } = await apiClient.get<Ride[]>(apiRoutes.rides.base, { params });
  return data;
}

export async function createRide(payload: CreateRideRequest): Promise<Ride> {
  const { data } = await apiClient.post<Ride>(apiRoutes.rides.base, payload);
  return data;
}

export async function updateRide(id: string, payload: UpdateRideRequest): Promise<Ride> {
  const { data } = await apiClient.patch<Ride>(apiRoutes.rides.byId(id), payload);
  return data;
}

export async function deleteRide(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.rides.byId(id));
}

export async function claimSeat(id: string, payload: ClaimSeatRequest): Promise<void> {
  await apiClient.post(apiRoutes.rides.claim(id), payload);
}

export async function leaveSeat(id: string, payload: ClaimSeatRequest): Promise<void> {
  await apiClient.post(apiRoutes.rides.leave(id), payload);
}

export async function addRestaurantDriver(id: string, payload: RestaurantDriverRequest): Promise<void> {
  await apiClient.post(apiRoutes.rides.restaurantDriver(id), payload);
}

export async function leaveRestaurantDriver(id: string, payload: LeaveRestaurantDriverRequest): Promise<void> {
  await apiClient.post(apiRoutes.rides.restaurantDriverLeave(id), payload);
}

export async function assignToDriver(id: string, payload: RestaurantAssignRequest): Promise<void> {
  await apiClient.post(apiRoutes.rides.restaurantDriverAssign(id), payload);
}

export async function unassignFromDriver(id: string, payload: RestaurantUnassignRequest): Promise<void> {
  await apiClient.post(apiRoutes.rides.restaurantDriverUnassign(id), payload);
}
