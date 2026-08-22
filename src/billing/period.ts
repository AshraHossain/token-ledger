function daysInMonth(year: number, month: number): number {
  // Day 0 of the following month is the last day of this one.
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * The anchor date advanced by `months`, clamping the day-of-month to the
 * length of the target month.
 *
 * Always computed from the original anchor rather than from the previous
 * period's start, so a 31st anchor clamped to Feb 28 returns to the 31st in
 * March instead of being permanently lost.
 */
function addMonthsClamped(anchor: Date, months: number): Date {
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth() + months;
  const target = new Date(Date.UTC(year, month, 1));
  const day = Math.min(
    anchor.getUTCDate(),
    daysInMonth(target.getUTCFullYear(), target.getUTCMonth()),
  );

  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      day,
      anchor.getUTCHours(),
      anchor.getUTCMinutes(),
      anchor.getUTCSeconds(),
      anchor.getUTCMilliseconds(),
    ),
  );
}

/**
 * The half-open billing period `[start, end)` containing `now`, for an
 * account whose periods recur monthly from `anchor`.
 */
export function currentPeriod(anchor: Date, now: Date): { start: Date; end: Date } {
  if (now.getTime() < anchor.getTime()) {
    throw new Error('now precedes the billing anchor');
  }

  let months =
    (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - anchor.getUTCMonth());

  if (addMonthsClamped(anchor, months).getTime() > now.getTime()) {
    months -= 1;
  }

  return {
    start: addMonthsClamped(anchor, months),
    end: addMonthsClamped(anchor, months + 1),
  };
}
