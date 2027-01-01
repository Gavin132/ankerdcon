/**
 * The access token of the session saved on this device, expired or not.
 *
 * supabase-js reports "no session" when the saved one has expired and it cannot be refreshed because there is no
 * connection. The session itself is still saved (a rejected one is removed), and without it a reload in a hall without
 * reception ended on the login screen instead of on the saved data.
 */
export function storedAccessToken(): string | null {
  try {
    const key = Object.keys(window.localStorage).find((k) => /^sb-.+-auth-token$/.test(k));
    const token = key ? JSON.parse(window.localStorage.getItem(key) ?? "null")?.access_token : null;
    return typeof token === "string" ? token : null;
  } catch {
    return null;
  }
}
