const cron = require('node-cron');
const Invoice = require('./../models/Invoice');
const { yesterday } = require('./../utils/date');

/**
 * What is left to schedule.
 *
 * The report reminders and the missing-report alerts went with the daily
 * reports; there is nothing to chase up any more. What remains is a summary
 * worth having in the log, taken from the day's bills.
 */
const scheduleJobs = () => {
  // ─── 8 AM: yesterday, in one line ────────────────────────────────────────
  cron.schedule('0 8 * * *', async () => {
    try {
      // The 08:00 cron fires in the shop's morning, so "yesterday" has to be
      // yesterday there, not in whatever zone the host happens to run in.
      const date = yesterday();

      const [totals] = await Invoice.aggregate([
        { $match: { date, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            billed: { $sum: '$grandTotal' },
            discounted: { $sum: '$discountTotal' },
            outstanding: { $sum: '$balanceDue' },
          },
        },
      ]);

      if (totals) {
        console.log(
          `[CRON] ${date}: ${totals.count} bills, ₹${Math.round(totals.billed)} billed, `
          + `₹${Math.round(totals.discounted)} given away in discounts`
          + (totals.outstanding > 0 ? `, ₹${Math.round(totals.outstanding)} still due` : ''),
        );
      } else {
        console.log(`[CRON] ${date}: no bills raised`);
      }
    } catch (err) {
      console.error('[CRON] Morning summary error:', err.message);
    }
  }, { timezone: 'Asia/Kolkata' });

  console.log('[CRON] Scheduled jobs registered (IST timezone)');
};

module.exports = { scheduleJobs };
