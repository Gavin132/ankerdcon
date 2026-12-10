/** A short tap under the finger when a switch or choice is pressed. Only Android browsers can; iPhones ignore it. */
export function buzz(): void {
  if (typeof navigator !== "undefined") navigator.vibrate?.(15);
}
