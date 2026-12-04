jest.mock('../apiClient', () => ({ createApiClient: () => ({}) }));

const mockCreate = jest.fn();
jest.mock('../invoiceService', () => ({
  invoiceService: { create: (...args: any[]) => mockCreate(...args) },
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { billingService, noteInvoiceNo, _internals } from '../billingService';
import { CreateInvoiceInput } from '../invoiceService';

const opts = {
  pricesIncludeTax: true,
  interState: false,
  invoicePrefix: 'SRH',
  shopName: 'Shree Ram Hardware',
};

const draft = (over: Partial<CreateInvoiceInput> = {}): CreateInvoiceInput => ({
  shopId: 'shop1',
  date: '2026-12-05',
  items: [{ sku: 'SRH-TEST-001', name: 'Test Bolt M10', qty: 2, rate: 50, gstRate: 18, unit: 'piece' } as any],
  customer: { name: 'Ramesh', phone: '9876543210' },
  paymentMode: 'cash',
  payment: { cash: 100 },
  ...over,
});

/** axios shapes: a dropped connection has no `response`, a refusal has one. */
const networkError = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });
const refusal = (error: string, status = 400) =>
  Object.assign(new Error(error), { response: { status, data: { error } } });

beforeEach(async () => {
  await AsyncStorage.clear();
  mockCreate.mockReset();
});

describe('raising a bill with a connection', () => {
  it('saves on the server and queues nothing', async () => {
    mockCreate.mockResolvedValue({ invoiceNo: 'SRH/2026-27/0001', grandTotal: 100 });

    const { invoice, queued } = await billingService.raise(draft(), opts);

    expect(queued).toBe(false);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0001');
    expect(await billingService.pendingCount()).toBe(0);
  });

  it('sends a clientRef, so a lost reply cannot bill twice on retry', async () => {
    mockCreate.mockResolvedValue({ invoiceNo: 'SRH/2026-27/0001' });
    await billingService.raise(draft(), opts);
    expect(mockCreate.mock.calls[0][0].clientRef).toMatch(/\S{8,}/);
  });

  it('passes a refusal straight to the counter instead of queueing it', async () => {
    // The server answered, so it is reachable: queueing would hide a real
    // problem and the shopkeeper would never fix the bill.
    mockCreate.mockRejectedValue(refusal('₹50.00 short of the bill total.'));

    await expect(billingService.raise(draft(), opts)).rejects.toThrow('short of the bill total');
    expect(await billingService.pendingCount()).toBe(0);
  });
});

describe('raising a bill with no connection', () => {
  it('still produces a bill, numbered by the phone', async () => {
    mockCreate.mockRejectedValue(networkError());

    const { invoice, queued } = await billingService.raise(draft(), opts);

    expect(queued).toBe(true);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0001');
    expect(invoice.raisedOffline).toBe(true);
    expect(await billingService.pendingCount()).toBe(1);
  });

  it('totals the bill on the phone, GST and all', async () => {
    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(draft(), opts);

    expect(invoice.grandTotal).toBe(100);
    // 100 inclusive of 18%, split as CGST and SGST within the state
    expect(invoice.cgst + invoice.sgst).toBeCloseTo(15.25, 1);
    expect(invoice.status).toBe('paid');
  });

  it('carries udhaar through, so a credit sale is not lost either', async () => {
    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(
      draft({ payment: { cash: 40 }, onUdhaar: true }), opts,
    );

    expect(invoice.balanceDue).toBe(60);
    expect(invoice.status).toBe('partial');
    expect(invoice.payment.credit).toBe(60);
  });

  it('continues the series rather than restarting it', async () => {
    // the shop has already billed up to 0042 online
    await noteInvoiceNo('SRH/2026-27/0042');
    mockCreate.mockRejectedValue(networkError());

    const { invoice } = await billingService.raise(draft(), opts);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0043');
  });

  it('numbers a second offline bill after the first', async () => {
    mockCreate.mockRejectedValue(networkError());
    const first = await billingService.raise(draft(), opts);
    const second = await billingService.raise(draft(), opts);

    expect(first.invoice.invoiceNo).toBe('SRH/2026-27/0001');
    expect(second.invoice.invoiceNo).toBe('SRH/2026-27/0002');
    expect(await billingService.pendingCount()).toBe(2);
  });

  it('keeps the queue across a restart, because it is on disk', async () => {
    mockCreate.mockRejectedValue(networkError());
    await billingService.raise(draft(), opts);

    // a fresh read, as a cold start would do
    const pending = await billingService.pending();
    expect(pending).toHaveLength(1);
    expect(pending[0].input.invoiceNo).toBe('SRH/2026-27/0001');
    expect(pending[0].input.clientRef).toBe(pending[0].clientRef);
  });
});

describe('syncing the queue', () => {
  it('sends everything and empties the queue', async () => {
    mockCreate.mockRejectedValue(networkError());
    await billingService.raise(draft(), opts);
    await billingService.raise(draft(), opts);

    mockCreate.mockReset();
    mockCreate.mockImplementation(async (input: any) => ({ invoiceNo: input.invoiceNo }));

    const result = await billingService.sync();
    expect(result).toEqual({ sent: 2, failed: 0, remaining: 0 });
    expect(await billingService.pendingCount()).toBe(0);
  });

  it('sends them in series order, oldest number first', async () => {
    mockCreate.mockRejectedValue(networkError());
    await billingService.raise(draft(), opts);
    await billingService.raise(draft(), opts);
    await billingService.raise(draft(), opts);

    mockCreate.mockReset();
    mockCreate.mockImplementation(async (input: any) => ({ invoiceNo: input.invoiceNo }));
    await billingService.sync();

    expect(mockCreate.mock.calls.map((c) => c[0].invoiceNo)).toEqual([
      'SRH/2026-27/0001', 'SRH/2026-27/0002', 'SRH/2026-27/0003',
    ]);
  });

  it('replays the number and the key the bill was printed with', async () => {
    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(draft(), opts);

    mockCreate.mockReset();
    mockCreate.mockResolvedValue({ invoiceNo: invoice.invoiceNo });
    await billingService.sync();

    expect(mockCreate.mock.calls[0][0].invoiceNo).toBe(invoice.invoiceNo);
    expect(mockCreate.mock.calls[0][0].clientRef).toBe(invoice.clientRef);
  });

  it('stops at a dropped connection and keeps the rest queued', async () => {
    mockCreate.mockRejectedValue(networkError());
    await billingService.raise(draft(), opts);
    await billingService.raise(draft(), opts);

    mockCreate.mockReset();
    mockCreate
      .mockResolvedValueOnce({ invoiceNo: 'SRH/2026-27/0001' })
      .mockRejectedValueOnce(networkError());

    const result = await billingService.sync();
    expect(result.sent).toBe(1);
    expect(result.remaining).toBe(1);
    expect(await billingService.pendingCount()).toBe(1);
  });

  it('records a refusal against the bill and carries on with the others', async () => {
    mockCreate.mockRejectedValue(networkError());
    await billingService.raise(draft(), opts);
    await billingService.raise(draft(), opts);

    mockCreate.mockReset();
    mockCreate
      .mockRejectedValueOnce(refusal('SRH/2026-27/0001 is already saved', 409))
      .mockResolvedValueOnce({ invoiceNo: 'SRH/2026-27/0002' });

    const result = await billingService.sync();
    expect(result).toEqual({ sent: 1, failed: 1, remaining: 1 });

    const left = await billingService.pending();
    expect(left[0].lastError).toContain('already saved');
    expect(left[0].attempts).toBe(1);
  });

  it('does nothing, cheaply, when there is nothing waiting', async () => {
    const result = await billingService.sync();
    expect(result).toEqual({ sent: 0, failed: 0, remaining: 0 });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('does not reuse a number after the queue has drained', async () => {
    mockCreate.mockRejectedValue(networkError());
    await billingService.raise(draft(), opts);

    mockCreate.mockReset();
    mockCreate.mockImplementation(async (input: any) => ({ invoiceNo: input.invoiceNo }));
    await billingService.sync();

    // offline again: the next number must follow the one that synced
    mockCreate.mockReset();
    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(draft(), opts);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0002');
  });
});

describe('discarding a queued bill', () => {
  it('removes just that one', async () => {
    mockCreate.mockRejectedValue(networkError());
    const a = await billingService.raise(draft(), opts);
    await billingService.raise(draft(), opts);

    await billingService.discard(a.invoice.clientRef!);
    const left = await billingService.pending();
    expect(left).toHaveLength(1);
    expect(left[0].invoiceNo).toBe('SRH/2026-27/0002');
  });
});

describe('telling a dropped connection from a refusal', () => {
  it('reads a missing response as offline', () => {
    expect(_internals.isOffline(networkError())).toBe(true);
    expect(_internals.isOffline({ code: 'ECONNABORTED' })).toBe(true);
    expect(_internals.isOffline(new Error('timeout of 60000ms exceeded'))).toBe(true);
  });

  it('reads any answer from the server as online', () => {
    expect(_internals.isOffline(refusal('nope', 400))).toBe(false);
    expect(_internals.isOffline(refusal('server exploded', 500))).toBe(false);
  });
});

/**
 * Knowing where the series has got to.
 *
 * The phone only learns a number is used by sending that bill itself, so a
 * fresh install — a new phone, a reinstall — knows nothing. Its first offline
 * bill restarted the series at 0001, which the server already had, and the
 * sync came back "already saved" with the printed bill already handed over.
 */
describe('priming the series from the server', () => {
  const list = jest.fn();

  beforeEach(() => {
    list.mockReset();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../invoiceService').invoiceService.list = list;
  });

  it('continues from the newest bill the server has', async () => {
    list.mockResolvedValue([{ invoiceNo: 'SRH/2026-27/0004' }]);
    await billingService.primeSeries('shop1');

    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(draft(), opts);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0005');
  });

  it('starts at the beginning when the shop has never billed', async () => {
    list.mockResolvedValue([]);
    await billingService.primeSeries('shop1');

    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(draft(), opts);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0001');
  });

  it('says nothing when there is no connection to ask over', async () => {
    list.mockRejectedValue(networkError());
    await expect(billingService.primeSeries('shop1')).resolves.toBeUndefined();
  });

  it('never moves the series backwards', async () => {
    // the phone has already issued 0009; a stale answer must not undo that
    await noteInvoiceNo('SRH/2026-27/0009');
    list.mockResolvedValue([{ invoiceNo: 'SRH/2026-27/0002' }]);
    await billingService.primeSeries('shop1');

    mockCreate.mockRejectedValue(networkError());
    const { invoice } = await billingService.raise(draft(), opts);
    expect(invoice.invoiceNo).toBe('SRH/2026-27/0010');
  });
});
