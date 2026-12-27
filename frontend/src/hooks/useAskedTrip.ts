import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/** An admin page that remembers its event, opened for a certain one (`?trip=`): hands it over once and cleans the address. */
export function useAskedTrip(choose: (tripId: string) => void) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("trip");
  useEffect(() => {
    if (!asked) return;
    choose(asked);
    setParams((prev) => { prev.delete("trip"); return prev; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
}
