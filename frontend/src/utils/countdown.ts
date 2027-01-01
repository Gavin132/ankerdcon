export interface TimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/**
 * What is left until `to`: whole days on the calendar's clock, then the rest. The days are counted as dates and not as
 * blocks of 24 hours, so a clock change on the way does not make it an hour more or less. Never below zero.
 */
export function timeLeft(to: Date, now: Date): TimeLeft {
  const wall = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  const left = Math.max(0, Math.floor((wall(to) - wall(now)) / 1000));
  return {
    days: Math.floor(left / 86_400),
    hours: Math.floor((left % 86_400) / 3600),
    minutes: Math.floor((left % 3600) / 60),
    seconds: left % 60,
  };
}
