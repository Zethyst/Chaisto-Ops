/**
 * Shop-calendar date helpers.
 *
 * `new Date().toISOString().split('T')[0]` looks like "today" but is the date
 * in UTC, and the server no longer runs in the shop's timezone — on Render it
 * runs in UTC. For the five and a half hours between midnight IST and midnight
 * UTC that stamps everything with yesterday's date, which is how a bill raised
 * at 4am came back as 2026-11-30 and vanished from the "Today" list.
 *
 * These format from the shop's own timezone instead, so a date here means the
 * same day the person standing at the counter is having. The frontend already
 * does this in src/utils/date.ts; this is the same rule for the server.
 */

// Asia/Kolkata unless a deployment says otherwise. Not the host's timezone:
// that is a property of where the server happens to run, not of the shop.
const SHOP_TIMEZONE = process.env.SHOP_TIMEZONE || 'Asia/Kolkata';

// en-CA renders as YYYY-MM-DD, which is the format stored throughout.
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHOP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD for a Date, in the shop's timezone. */
function toShopDate(d = new Date()) {
  return formatter.format(d);
}

/** Today's date, YYYY-MM-DD, in the shop's timezone. */
function today() {
  return toShopDate(new Date());
}

/** `days` before today, YYYY-MM-DD, in the shop's timezone. */
function daysAgo(days) {
  return toShopDate(new Date(Date.now() - days * 86400000));
}

/** Yesterday, YYYY-MM-DD, in the shop's timezone. */
function yesterday() {
  return daysAgo(1);
}

module.exports = { SHOP_TIMEZONE, toShopDate, today, daysAgo, yesterday };
