import { useEffect, useState } from "react";
import { useTimeStore } from "../store/time.store";
import { todayKey } from "../utils/date";

/**
 * Today's date as YYYY-MM-DD by the app's clock (time travel included), kept fresh: it changes at midnight and
 * when a phone that slept in a pocket wakes up on another day. A page that is open all night at a con would
 * otherwise go on showing yesterday's plan, countdowns and "vandaag".
 */
export function useTodayKey(): string {
  const override = useTimeStore((s) => s.override);
  const [key, setKey] = useState(todayKey);

  useEffect(() => {
    const refresh = () => setKey(todayKey());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [override]);

  return key;
}
