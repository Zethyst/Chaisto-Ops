// The printable invoice.
//
// Rendered on the server as a self-contained HTML page with no scripts beyond
// the print button and no external assets, so it prints identically from the
// shop's desktop browser, from the staff member's phone, and from whatever the
// customer opens the shared link in. Browsers print HTML; that is the whole
// mechanism — no PDF toolchain, no native print module, and the page doubles
// as the copy you send the customer on WhatsApp.
//
// Two layouts live in the one page, switched by a class on <body>: an A4 GST
// tax invoice for the file copy, and an 80mm roll for the counter printer.

const { round2 } = require('./invoiceTotals');

/**
 * Everything on this page comes from a customer name, an address or a note
 * somebody typed at a counter, and the page is served to anyone holding the
 * link. Every interpolation goes through here.
 */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const money = (n) => Number(n || 0).toFixed(2);

/** `1,23,456.78` — Indian digit grouping, which is what a bill here looks like. */
function inr(n) {
  const value = Number(n || 0);
  const [whole, frac] = Math.abs(value).toFixed(2).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest
    ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`
    : last3;
  return `${value < 0 ? '-' : ''}${grouped}.${frac}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n) {
  if (n < 20) return ONES[n];
  const t = TENS[Math.floor(n / 10)];
  const o = ONES[n % 10];
  return o ? `${t} ${o}` : t;
}

/**
 * The rupee amount written out, which a tax invoice is expected to carry.
 * Grouped the Indian way: crore, lakh, thousand, hundred.
 */
function amountInWords(amount) {
  const value = Math.round(Number(amount) || 0);
  if (value === 0) return 'Zero Rupees Only';
  if (value < 0) return `Minus ${amountInWords(-value)}`;

  const parts = [];
  const crore = Math.floor(value / 10000000);
  const lakh = Math.floor((value % 10000000) / 100000);
  const thousand = Math.floor((value % 100000) / 1000);
  const hundred = Math.floor((value % 1000) / 100);
  const rest = value % 100;

  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));

  return `${parts.join(' ')} Rupees Only`;
}

/**
 * GST wants the tax broken out per slab, not just one total — so a bill with
 * 12% bulbs and 28% cement shows a row for each.
 */
function taxBreakdown(invoice) {
  const bySlab = new Map();
  for (const item of invoice.items || []) {
    const rate = Number(item.gstRate) || 0;
    const row = bySlab.get(rate) || { rate, taxable: 0, tax: 0 };
    row.taxable = round2(row.taxable + Number(item.taxableValue || 0));
    row.tax = round2(row.tax + Number(item.gstAmount || 0));
    bySlab.set(rate, row);
  }
  return [...bySlab.values()].sort((a, b) => a.rate - b.rate);
}

// A bill the counter put on udhaar is `credit` when nothing was collected and
// `partial` when something was.
const STATUS_LABEL = {
  paid: 'PAID',
  partial: 'PART PAID',
  credit: 'ON CREDIT',
  cancelled: 'CANCELLED',
};

function lineRows(invoice) {
  return (invoice.items || []).map((item, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td>
            <span class="item-name">${esc(item.name)}</span>
            <span class="item-sku">${esc(item.sku)}</span>
          </td>
          <td class="hide-thermal hide-narrow">${esc(item.hsn || '—')}</td>
          <td class="num">${esc(item.qty)} ${esc(item.unit)}</td>
          <td class="num">${inr(item.rate)}</td>
          <td class="num hide-thermal hide-narrow">${item.discountPct ? `${esc(item.discountPct)}%` : '—'}</td>
          <td class="num hide-thermal hide-narrow">${inr(item.taxableValue)}</td>
          <td class="num hide-thermal hide-narrow">${esc(item.gstRate)}%</td>
          <td class="num hide-thermal hide-narrow">${inr(item.gstAmount)}</td>
          <td class="num strong">${inr(item.lineTotal)}</td>
        </tr>`).join('');
}

function taxRows(invoice) {
  const rows = taxBreakdown(invoice);
  if (!rows.length) return '';
  const split = invoice.interState
    ? '<th>IGST</th>'
    : '<th>CGST</th><th>SGST</th>';
  return `
      <table class="tax-table hide-thermal">
        <thead>
          <tr><th>GST&nbsp;%</th><th>Taxable&nbsp;Value</th>${split}<th>Total&nbsp;Tax</th></tr>
        </thead>
        <tbody>
          ${rows.map((r) => `
          <tr>
            <td>${esc(r.rate)}%</td>
            <td class="num">${inr(r.taxable)}</td>
            ${invoice.interState
              ? `<td class="num">${inr(r.tax)}</td>`
              : `<td class="num">${inr(r.tax / 2)}</td><td class="num">${inr(r.tax / 2)}</td>`}
            <td class="num strong">${inr(r.tax)}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
}

function paymentRows(invoice) {
  const p = invoice.payment || {};
  const rows = [
    ['Cash', p.cash],
    ['UPI', p.upi],
    ['Card', p.card],
    ['Credit (Udhaar)', p.credit],
  ].filter(([, amount]) => Number(amount) > 0);
  if (!rows.length) return '<div class="pay-line"><span>—</span></div>';
  return rows.map(([label, amount]) =>
    `<div class="pay-line"><span>${esc(label)}</span><b>₹${inr(amount)}</b></div>`).join('');
}

/**
 * @param {object} invoice - a saved Invoice document (or plain object)
 * @param {object} shop    - { name, location: { address }, phone, gstin }
 * @param {object} config  - the shop's ShopConfig (gstin, invoiceFooter, …)
 * @param {object} brand   - fallback identity when the shop has not set its own
 * @param {object} opts    - { embed } drops the toolbar and its script, for a
 *                           page that is being rendered to PDF rather than read
 */
function renderInvoiceHtml(invoice, shop = {}, config = {}, brand = {}, opts = {}) {
  const embed = !!opts.embed;
  const shopName = shop.name || brand.name || 'Shri Ram Hardware';
  const address = shop.location?.address || brand.addressLine || '';
  const phone = shop.phone || brand.phone || '';
  const gstin = config.gstin || shop.gstin || brand.gstin || '';
  const footer = config.invoiceFooter || '';
  // Only an https image is printed. The src is interpolated into the page, and
  // the page is served to whoever holds the share link.
  const signatureUrl = /^https:\/\//i.test(String(shop.signatureUrl || ''))
    ? shop.signatureUrl
    : '';
  const cancelled = invoice.status === 'cancelled';
  const badgeClass = { partial: ' part', credit: ' due', cancelled: ' cancelled' }[invoice.status] || '';
  const customer = invoice.customer || {};

  const taxLines = invoice.interState
    ? `<div class="total-line"><span>IGST</span><b>₹${inr(invoice.igst)}</b></div>`
    : `<div class="total-line"><span>CGST</span><b>₹${inr(invoice.cgst)}</b></div>
       <div class="total-line"><span>SGST</span><b>₹${inr(invoice.sgst)}</b></div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(invoice.invoiceNo)} · ${esc(shopName)}</title>
<style>
  :root {
    --ink: #1a1a1a; --muted: #5f5e5a; --line: #d3d1c7;
    --brand: #8b5e1a; --brand-bg: #fbf6ee; --danger: #e24b4a;
    --warn: #b06d10; --warn-bg: #fdf3e3; --danger-bg: #fcebeb;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 16px; background: #f1efe8; color: var(--ink);
    font: 14px/1.45 "Helvetica Neue", Arial, "Noto Sans", sans-serif;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet {
    max-width: 820px; margin: 0 auto; background: #fff; padding: 28px 32px;
    box-shadow: 0 2px 16px rgba(0,0,0,.08); border-radius: 4px;
  }
  .toolbar {
    max-width: 820px; margin: 0 auto 14px; display: flex; gap: 10px; flex-wrap: wrap;
  }
  .toolbar button {
    flex: 1 1 140px; padding: 13px 18px; font-size: 15px; font-weight: 700;
    border: 0; border-radius: 10px; background: var(--brand); color: #fff; cursor: pointer;
  }
  .toolbar button.ghost { background: #fff; color: var(--brand); border: 1.5px solid var(--brand); }

  header { display: flex; justify-content: space-between; gap: 20px; align-items: flex-start; }
  .shop-name { font-size: 25px; font-weight: 800; letter-spacing: .3px; color: var(--brand); }
  .shop-meta { color: var(--muted); font-size: 12.5px; margin-top: 3px; max-width: 320px; }
  .doc-title {
    text-align: right; font-size: 12px; letter-spacing: 1.6px; color: var(--muted);
    text-transform: uppercase; font-weight: 700;
  }
  .doc-no { font-size: 18px; font-weight: 800; margin-top: 2px; }
  /* The outline, not the fill, is what says this is a badge once the bill is
     printed: a mono engine renders every one of these tints as the same pale
     grey, and a cheap one drops them altogether. */
  .badge {
    display: inline-block; margin-top: 6px; padding: 3px 10px; border-radius: 999px;
    font-size: 11px; font-weight: 800; letter-spacing: .6px;
    background: var(--brand-bg); color: var(--brand);
    border: 1px solid currentColor;
  }
  /* Money still owed is the one thing on a bill that has to be impossible to
     miss. Left in the same calm brass as PAID, "ON CREDIT" read as a receipt
     to anyone glancing at it — including the customer who owes it. */
  /* Money owed is doubled up in black and white: colour carries it on screen,
     a heavier outline carries it on paper. A bill that has been paid stays
     quiet, which is the distinction that has to survive a photocopier. */
  .badge.part { background: var(--warn-bg); color: var(--warn); border-width: 2px; }
  .badge.due, .badge.cancelled { background: var(--danger-bg); color: var(--danger); border-width: 2px; }

  .rule { height: 2px; background: var(--brand); margin: 14px 0 0; opacity: .85; }

  .parties { display: flex; gap: 24px; margin: 16px 0 18px; }
  .party { flex: 1; }
  .party h4 {
    margin: 0 0 4px; font-size: 10.5px; letter-spacing: 1.2px; text-transform: uppercase;
    color: var(--muted);
  }
  .party .who { font-weight: 700; font-size: 15px; }
  .party div { font-size: 12.5px; color: var(--muted); }

  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  thead th {
    background: var(--brand-bg); color: var(--brand); font-size: 10.5px; letter-spacing: .6px;
    text-transform: uppercase; text-align: left; padding: 8px 7px; border-bottom: 1.5px solid var(--line);
  }
  tbody td { padding: 9px 7px; border-bottom: 1px solid #eceae3; vertical-align: top; font-size: 13px; }
  .num { text-align: right; white-space: nowrap; }
  thead th.num { text-align: right; }
  .strong { font-weight: 700; }
  .item-name { display: block; font-weight: 600; }
  .item-sku { display: block; font-size: 11px; color: var(--muted); }

  .foot { display: flex; gap: 24px; margin-top: 18px; align-items: flex-start; }
  .foot-left { flex: 1.3; }
  .foot-right { flex: 1; }
  .words {
    background: var(--brand-bg); border-left: 3px solid var(--brand);
    padding: 9px 12px; font-size: 12.5px; border-radius: 0 6px 6px 0;
  }
  .words b { display: block; font-size: 10.5px; letter-spacing: 1px; color: var(--muted);
             text-transform: uppercase; font-weight: 700; margin-bottom: 2px; }
  .total-line { display: flex; justify-content: space-between; padding: 5px 0; font-size: 13px; }
  .total-line.grand {
    border-top: 2px solid var(--brand); margin-top: 6px; padding-top: 9px;
    font-size: 19px; font-weight: 800; color: var(--brand);
  }
  .total-line.due { color: var(--danger); font-weight: 700; }
  .pay-box { margin-top: 14px; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; }
  .pay-box h4 { margin: 0 0 6px; font-size: 10.5px; letter-spacing: 1.1px;
                text-transform: uppercase; color: var(--muted); }
  .pay-line { display: flex; justify-content: space-between; font-size: 12.5px; padding: 2px 0; }

  .tax-table { margin-top: 16px; }
  .tax-table thead th { font-size: 10px; }
  .tax-table td { font-size: 12px; padding: 6px 7px; }

  .terms { margin-top: 20px; font-size: 11px; color: var(--muted); }
  .terms p { margin: 0; max-width: 440px; }

  /* Three columns along the foot of the sheet: where the customer signs,
     the shop's own terms, and where the shop signs. Spaced apart rather
     than stacked so a signature has somewhere to go on a printed copy. */
  .signs {
    margin-top: 26px; padding-top: 10px; border-top: 1px solid var(--line);
    display: flex; justify-content: space-between; align-items: flex-end; gap: 24px;
  }
  .sign { font-size: 11px; color: var(--muted); text-align: center; min-width: 170px; }
  /* The ink itself, when the shop has uploaded a scan of it. It sits on the
     rule rather than above it, the way a signature does on paper. */
  .sign .ink { display: block; height: 46px; margin: 0 auto; max-width: 190px; object-fit: contain; }
  /* The rule is the line signed on, so the empty space goes above it and the
     label sits just below. A scan, when there is one, fills that space. */
  .sign .line { width: 100%; margin-top: 46px; border-top: 1px solid var(--line); padding-top: 5px; }
  .sign .ink + .line { margin-top: 0; }
  .sign-note { flex: 1; text-align: center; font-size: 10.5px; line-height: 1.5; }
  .cancel-note {
    margin-top: 14px; padding: 9px 12px; border-radius: 6px;
    background: #fcebeb; color: var(--danger); font-size: 12.5px; font-weight: 600;
  }

  /* ── 80mm counter roll ───────────────────────────────────────────────── */
  body.thermal { background: #fff; padding: 0; }
  body.thermal .sheet { max-width: 302px; padding: 10px 8px; box-shadow: none; }
  body.thermal { font-size: 12px; }
  body.thermal .hide-thermal { display: none !important; }
  body.thermal header { display: block; text-align: center; }
  body.thermal .shop-name { font-size: 17px; }
  body.thermal .shop-meta { max-width: none; }
  body.thermal .doc-title { text-align: center; margin-top: 8px; }
  body.thermal .parties { display: block; }
  body.thermal .party { margin-bottom: 7px; }
  body.thermal .foot { display: block; }
  body.thermal .foot-left { margin-bottom: 10px; }
  body.thermal thead th, body.thermal tbody td { padding: 4px 2px; font-size: 11px; }
  body.thermal .terms { display: block; text-align: center; }
  body.thermal .signs { display: none; }

  ${embed ? `
  body { background: #fff; padding: 0; }
  .sheet { box-shadow: none; max-width: none; padding: 0; border-radius: 0; }
  ` : ''}
  @media print {
    body { background: #fff; padding: 0; }
    /* Every rule on this page is a pale warm grey, chosen to sit quietly
       behind the figures on a screen. Print drops the backgrounds they are
       separating, so on paper they have to do the separating themselves —
       a ten-line bill with no row rules is a wall of numbers. */
    tbody td { border-bottom-color: #b9b7ad; }
    thead th { border-bottom-color: #6b6a64; }
    .pay-box, .tax-table td, .tax-table th { border-color: #b9b7ad; }
    .signs, .sign .line { border-top-color: #8e8c84; }
    .toolbar { display: none !important; }
    .sheet { box-shadow: none; max-width: none; padding: 0; border-radius: 0; }
    @page { size: A4; margin: 12mm; }
    body.thermal { width: 80mm; }
    body.thermal .sheet { width: 80mm; }
    /* A4 has room for the full table even when printed from a phone, where
       the narrow-screen rules would otherwise still be in force. */
    th.hide-narrow, td.hide-narrow { display: table-cell; }
    body.thermal th.hide-thermal, body.thermal td.hide-thermal { display: none; }
  }
  @media (max-width: 640px) {
    body { padding: 10px; }
    .sheet { padding: 16px 14px; max-width: 100%; }
    header, .parties, .foot, .terms { display: block; }
    .doc-title { text-align: left; margin-top: 12px; }
    .shop-meta { max-width: none; }
    .foot-right, .party, .sign { margin-top: 12px; }
    /* A phone cannot hold three columns side by side, and a signature
       block is only ever used on a printed copy anyway. */
    .signs { display: block; text-align: center; }
    .sign { margin: 0 auto; }
    /* Nobody signs a phone screen, so the room left to do it shrinks. */
    .sign .line { margin-top: 24px; }
    .sign-note { margin: 14px 0; }
    table { font-size: 12px; }
    thead th, tbody td { padding: 7px 4px; }

    /* Ten columns cannot fit a phone. Squeezed in, the item name wrapped
       over four lines, the rows grew to a finger-length each and the sheet
       ran off the side of the screen. The detail stays on the printed copy
       and in the tax summary below; what a phone needs to show is what each
       line cost. */
    .hide-narrow { display: none; }
    .item-name { white-space: normal; }
  }
</style>
</head>
<body>
  ${embed ? '' : `<div class="toolbar">
    <button type="button" id="btn-print">Print / Save as PDF</button>
    <button type="button" class="ghost" id="btn-thermal">
      Toggle 80mm receipt
    </button>
  </div>`}

  <div class="sheet">
    <header>
      <div>
        <div class="shop-name">${esc(shopName)}</div>
        <div class="shop-meta">
          ${address ? `${esc(address)}<br>` : ''}
          ${phone ? `Phone: ${esc(phone)}<br>` : ''}
          ${gstin ? `GSTIN: <b>${esc(gstin)}</b>` : ''}
        </div>
      </div>
      <div class="doc-title">
        ${gstin ? 'Tax Invoice' : 'Invoice'}
        <div class="doc-no">${esc(invoice.invoiceNo)}</div>
        <div class="shop-meta">${esc(invoice.date)}</div>
        <span class="badge${badgeClass}">${esc(STATUS_LABEL[invoice.status] || invoice.status)}</span>
      </div>
    </header>
    <div class="rule"></div>

    <div class="parties">
      <div class="party">
        <h4>Billed to</h4>
        <div class="who">${esc(customer.name || 'Cash Customer')}</div>
        ${customer.phone ? `<div>${esc(customer.phone)}</div>` : ''}
        ${customer.address ? `<div>${esc(customer.address)}</div>` : ''}
        ${customer.gstin ? `<div>GSTIN: ${esc(customer.gstin)}</div>` : ''}
      </div>
      <div class="party hide-thermal">
        <h4>Supply</h4>
        <div class="who">${invoice.interState ? 'Inter-state' : 'Intra-state'}</div>
        ${invoice.notes ? `<div>Note: ${esc(invoice.notes)}</div>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Item</th>
          <th class="hide-thermal hide-narrow">HSN</th>
          <th class="num">Qty</th>
          <th class="num">Rate</th>
          <th class="num hide-thermal hide-narrow">Disc</th>
          <th class="num hide-thermal hide-narrow">Taxable</th>
          <th class="num hide-thermal hide-narrow">GST</th>
          <th class="num hide-thermal hide-narrow">Tax</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>${lineRows(invoice)}
      </tbody>
    </table>

    <div class="foot">
      <div class="foot-left">
        <div class="words">
          <b>Amount in words</b>
          ${esc(amountInWords(invoice.grandTotal))}
        </div>
        <div class="pay-box">
          <h4>Payment received</h4>
          ${paymentRows(invoice)}
        </div>
      </div>
      <div class="foot-right">
        <div class="total-line"><span>Subtotal</span><b>₹${inr(invoice.subtotal)}</b></div>
        ${Number(invoice.discountTotal) > 0
          ? `<div class="total-line"><span>Discount${Number(invoice.billDiscountTotal) > 0
              ? ` (incl. ₹${inr(invoice.billDiscountTotal)} on the bill)` : ''}</span><b>−₹${inr(invoice.discountTotal)}</b></div>` : ''}
        <div class="total-line"><span>Taxable value</span><b>₹${inr(invoice.taxableTotal)}</b></div>
        ${taxLines}
        ${Number(invoice.roundOff) !== 0
          ? `<div class="total-line"><span>Round off</span><b>${Number(invoice.roundOff) > 0 ? '+' : '−'}₹${inr(Math.abs(invoice.roundOff))}</b></div>` : ''}
        <div class="total-line grand"><span>Total</span><span>₹${inr(invoice.grandTotal)}</span></div>
        ${Number(invoice.balanceDue) > 0
          ? `<div class="total-line due"><span>Balance due</span><b>₹${inr(invoice.balanceDue)}</b></div>` : ''}
      </div>
    </div>

    ${taxRows(invoice)}

    ${cancelled ? `<div class="cancel-note">
      This invoice was cancelled${invoice.cancelReason ? ` — ${esc(invoice.cancelReason)}` : ''}.
    </div>` : ''}

    ${footer ? `<div class="terms"><p>${esc(footer)}</p></div>` : ''}

    <div class="signs hide-thermal">
      <div class="sign">
        <div class="line"></div>
        Customer's Signature
      </div>
      <div class="sign-note">
        Computer-generated invoice.<br>Retain for your records.
      </div>
      <div class="sign">
        ${signatureUrl ? `<img class="ink" src="${esc(signatureUrl)}" alt="">` : ''}
        <div class="line"></div>
        Authorised Signatory
      </div>
    </div>
  </div>
${embed ? '' : `<script nonce="${esc(config.cspNonce || '')}">
  document.getElementById('btn-print')
    .addEventListener('click', function () { window.print(); });
  document.getElementById('btn-thermal')
    .addEventListener('click', function () { document.body.classList.toggle('thermal'); });
</script>`}
</body>
</html>`;
}

module.exports = { renderInvoiceHtml, amountInWords, inr, esc, taxBreakdown, money };
