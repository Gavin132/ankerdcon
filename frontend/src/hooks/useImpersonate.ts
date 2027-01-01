import { useState } from "react";
import { ApiError } from "../lib/api/client";
import { useAuthStore } from "../store/auth.store";
import { askConfirm } from "../store/confirm.store";
import { toast } from "../store/toast.store";
import type { User } from "../types";
import { useAdminImpersonateUser } from "./useAdmin";

/** Admins: use the app as somebody else. Says first what that means; the page reloads once it is started. */
export function useImpersonate() {
  const mutation = useAdminImpersonateUser();
  const start = useAuthStore((s) => s.startImpersonation);
  const [pending, setPending] = useState(false);

  async function impersonate(user: User) {
    if (!user.id) return;
    const ok = await askConfirm({
      title: `Inloggen als ${user.name}?`,
      message: "Wat je doet, gebeurt echt en op hun naam. Alleen betalingen, hun naam en hun koppelingen kun je niet aanpassen. Na 30 minuten ben je weer jezelf. Alle admins zien in het logboek wat je deed.",
      confirmLabel: "Inloggen",
      cancelLabel: "Annuleren",
    });
    if (!ok) return;
    setPending(true);
    try {
      const { access_token } = await mutation.mutateAsync(user.id);
      start(access_token, user.name);
      // startImpersonation reloads the page: nothing after this runs.
    } catch (err) {
      toast("error", (err instanceof ApiError && err.message) || "Kon niet inloggen als dit lid. Probeer het opnieuw.");
      setPending(false);
    }
  }

  return { impersonate, pending };
}
