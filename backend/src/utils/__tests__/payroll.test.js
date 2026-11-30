const { payFor, daysInMonth } = require('../../routes/payroll');

const record = (status, leaveType = null) => ({ status, leaveType });

describe('daysInMonth', () => {
  it('knows the length of each month', () => {
    expect(daysInMonth('2026-01')).toBe(31);
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
  });

  it('handles a leap February', () => {
    expect(daysInMonth('2028-02')).toBe(29);
  });
});

describe('payFor', () => {
  const SALARY = 31000; // ₹1,000 a day in a 31-day month

  it('pays the full salary when nothing is deducted', () => {
    const pay = payFor(SALARY, [record('present'), record('present')], '2026-01');
    expect(pay.deduction).toBe(0);
    expect(pay.totalPay).toBe(SALARY);
  });

  it('docks a full day for an absence', () => {
    const pay = payFor(SALARY, [record('absent')], '2026-01');
    expect(pay.deduction).toBe(1000);
    expect(pay.totalPay).toBe(30000);
  });

  it('docks half a day for a half day', () => {
    const pay = payFor(SALARY, [record('halfday')], '2026-01');
    expect(pay.deduction).toBe(500);
  });

  it('pays sick and casual leave', () => {
    // That is the point of calling it leave rather than absence.
    const pay = payFor(SALARY, [record('leave', 'sick'), record('leave', 'casual')], '2026-01');
    expect(pay.deduction).toBe(0);
    expect(pay.leaveDays).toBe(2);
    expect(pay.unpaidLeaveDays).toBe(0);
  });

  it('docks leave that was marked unpaid', () => {
    const pay = payFor(SALARY, [record('leave', 'unpaid')], '2026-01');
    expect(pay.deduction).toBe(1000);
    expect(pay.unpaidLeaveDays).toBe(1);
  });

  it('does not dock days nobody marked', () => {
    // A blank in the register means "not filled in", not "did not turn up".
    const pay = payFor(SALARY, [record('present')], '2026-01');
    expect(pay.daysRecorded).toBe(1);
    expect(pay.totalPay).toBe(SALARY);
  });

  it('works the day rate out of the month it is actually in', () => {
    // The same salary is worth more per day in February than in January.
    expect(payFor(28000, [record('absent')], '2026-02').deduction).toBe(1000);
    expect(payFor(28000, [record('absent')], '2026-01').deduction).toBe(903.23);
  });

  it('never pays a negative amount, however bad the month', () => {
    const allAbsent = Array.from({ length: 31 }, () => record('absent'));
    expect(payFor(SALARY, allAbsent, '2026-01').totalPay).toBe(0);
    // Even past the point where the deduction exceeds the salary
    expect(payFor(1000, allAbsent, '2026-01').totalPay).toBe(0);
  });

  it('deducts nothing from an employee on no salary', () => {
    const pay = payFor(0, [record('absent'), record('halfday')], '2026-01');
    expect(pay.dayRate).toBe(0);
    expect(pay.totalPay).toBe(0);
  });

  it('counts a month with no attendance at all as fully paid', () => {
    const pay = payFor(SALARY, [], '2026-01');
    expect(pay.daysRecorded).toBe(0);
    expect(pay.totalPay).toBe(SALARY);
  });
});
