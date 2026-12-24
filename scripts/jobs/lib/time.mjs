// Deadlines are Cyprus wall-clock times. A job whose closing date has passed in
// Asia/Nicosia is closed, whatever timezone this script or the reader's
// browser happens to be in.

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Nicosia',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Current Cyprus date and time: { date: 'yyyy-mm-dd', time: 'HH:MM' }. */
export function nicosiaNow(now = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/**
 * True once the deadline has passed. A date without a time runs to the end of
 * that day; a date with a time ends at that minute.
 */
export function isPastDeadline(job, now = new Date()) {
  if (!job.deadline) return false;
  const n = nicosiaNow(now);
  if (job.deadline < n.date) return true;
  return job.deadline === n.date && !!job.deadlineTime && job.deadlineTime < n.time;
}
