import { isStandalone } from "../../utils/push";

/** Under a payment-link field: the link can also be shared in from the other app. Only where that works, which is the
 * installed app on Android (`share_target` in the manifest). */
export function ShareTip() {
  if (!isStandalone() || !/Android/i.test(navigator.userAgent)) return null;
  return (
    <p className="field-hint">
      Tip: deel je Tikkie vanuit de Tikkie-app met Ankerd Con. Staat die er niet bij, kijk dan bij Meer.
    </p>
  );
}
