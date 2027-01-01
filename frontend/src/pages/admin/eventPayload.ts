import type { AdminCreateEventPayload } from "../../services/admin.service";

/** The fields of `after` that are not what they were. Two admins can have the same event open: sending only what somebody
 *  changed keeps what the other one saved in the meantime. */
export function changedFields(before: AdminCreateEventPayload, after: AdminCreateEventPayload): Partial<AdminCreateEventPayload> {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof AdminCreateEventPayload])),
  );
}
