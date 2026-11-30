const cron = require('node-cron');
const Invoice = require('./../models/Invoice');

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
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const date = yesterday.toISOString().split('T')[0];

      const [totals] = await Invoice.aggregate([
        { $match: { date, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            billed: { $sum: '$grandTotal' },
            outstanding: { $sum: '$balanceDue' },
          },
        },
      ]);

      if (totals) {
        console.log(
          `[CRON] ${date}: ${totals.count} bills, ₹${Math.round(totals.billed)} billed, `
          + `₹${Math.round(totals.outstanding)} still due`,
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
