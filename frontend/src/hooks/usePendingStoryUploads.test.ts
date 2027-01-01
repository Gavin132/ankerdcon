import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api/client";
import { isFinalRejection } from "./usePendingStoryUploads";

const failure = (status: number) => new ApiError(status, "x");

describe("isFinalRejection", () => {
  it("drops a photo only when the server says the photo itself is wrong", () => {
    for (const status of [400, 413, 415, 422]) expect(isFinalRejection(failure(status))).toBe(true);
  });

  it("drops it when its day was deleted, so it does not hold up the photos behind it", () => {
    expect(isFinalRejection(new ApiError(404, "Evenementdag niet gevonden."))).toBe(true);
  });

  it("keeps it on a sign-in problem, a missing route or any server error", () => {
    for (const status of [0, 401, 403, 404, 429, 500, 503, 524]) expect(isFinalRejection(failure(status))).toBe(false);
  });

  it("keeps it on something that is not an API error", () => {
    expect(isFinalRejection(new Error("boom"))).toBe(false);
  });
});
