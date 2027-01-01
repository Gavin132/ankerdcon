import { supabase } from "./supabase";
import { askConfirm } from "../store/confirm.store";
import { PENDING_DISCORD_LINK_KEY } from "../store/auth.store";

// We no longer need a custom `login` or `refresh` function!
// - Login is handled by the Discord OAuth button in LoginForm.tsx
// - Refresh is handled completely invisibly by the Supabase client in the background.

/** Signs out this device only: Supabase's default ends the member's session everywhere. */
export async function logout(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    console.error("Error logging out:", error.message);
  }
}

/** Attaches a Discord identity to the current session's account (for a user
 * who signed in with Google) via Supabase's linkIdentity flow — sends the
 * browser to Discord and back, same as a normal login redirect. */
/** Ask first: the button sits next to Profiel and was easy to hit by accident. */
export const confirmLogout = () =>
  askConfirm({
    title: "Uitloggen?",
    message: "Je moet daarna opnieuw inloggen op dit apparaat.",
    confirmLabel: "Uitloggen",
    cancelLabel: "Blijf ingelogd",
  });

export async function startDiscordLink(): Promise<void> {
  try {
    sessionStorage.setItem(PENDING_DISCORD_LINK_KEY, "1");
  } catch {
    // sessionStorage unavailable — link still works, just won't auto-sync after the redirect
  }
  const { error } = await supabase.auth.linkIdentity({
    provider: "discord",
    options: { redirectTo: window.location.origin },
  });
  if (error) {
    try { sessionStorage.removeItem(PENDING_DISCORD_LINK_KEY); } catch { /* ignore */ }
    throw error;
  }
}