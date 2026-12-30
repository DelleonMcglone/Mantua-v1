const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** @returns a time as people say it: "Sunday, January 3, 2027 at 1:00 PM ET" */
export const easternText = (d: Date): string => `${EASTERN.format(d)} ET`;
