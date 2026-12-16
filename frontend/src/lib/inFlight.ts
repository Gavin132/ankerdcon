const pending = new Map<string, Promise<unknown>>();

/**
 * Runs `call` once while an identical one (same name and arguments) is still on its way. A thumb that taps Instappen
 * or Aanmelden three times in a row then sends one request and shows one result, instead of three of each.
 */
export function shareWhileInFlight<T>(name: string, args: unknown, call: () => Promise<T>): Promise<T> {
  const key = `${name}:${JSON.stringify(args)}`;
  const running = pending.get(key);
  if (running) return running as Promise<T>;
  const promise = call().finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}
