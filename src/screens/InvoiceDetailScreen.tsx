import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { invoiceService } from '../services/invoiceService';
import { Invoice } from '../types';
import { inr } from '../utils/invoiceTotals';
import { showAlert } from '../components/AppAlert';
import { haptics } from '../utils/haptics';
import BufferedTextInput from '../components/BufferedTextInput';
import { apiErrorMessage } from '../utils/apiError';

function Row({ label, value, strong, danger }: {
  label: string; value: string; strong?: boolean; danger?: boolean;
}) {
  return (
    <View style={s.totalRow}>
      <Text style={[s.totalLabel, strong && s.totalLabelStrong]}>{label}</Text>
      <Text style={[
        s.totalValue,
        strong && s.totalValueStrong,
        danger && { color: COLORS.danger },
      ]}>{value}</Text>
    </View>
  );
}

export default function InvoiceDetailScreen({ route, navigation }: any) {
  const { t } = useLanguage();
  const { invoiceId } = route.params;
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Building the PDF takes a moment; the button has to say so. */
  const [sending, setSending] = useState(false);


  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [settleOpen, setSettleOpen] = useState(false);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMode, setSettleMode] = useState<'cash' | 'upi' | 'card'>('cash');
  /**
   * Shown inside the sheet rather than raised as an alert. On iOS a React
   * Native alert asked for from inside a screen's own Modal never appears —
   * both resolve to the same presenting controller — so a message put here is
   * the only one the staff member would actually read.
   */
  const [settleError, setSettleError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setInvoice(await invoiceService.getById(invoiceId));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load this bill.'));
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => { load(); }, [load]);

  const handlePrint = async () => {
    if (!invoice) return;
    haptics.light();
    const opened = await invoiceService.print(invoice);
    if (!opened) {
      haptics.error();
      showAlert({
        title: 'Could not open the bill',
        message: 'No browser on this phone could open the print page. Try sharing it instead.',
      });
    }
  };


  const handleSettle = async () => {
    if (!invoice) return;
    const amount = Number(settleAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      haptics.error();
      setSettleError('How much did the customer pay?');
      return;
    }
    setBusy(true);
    setSettleError(null);
    try {
      setInvoice(await invoiceService.settle(invoiceId, amount, settleMode));
      haptics.success();
      setSettleOpen(false);
      setSettleAmount('');
    } catch (err) {
      haptics.error();
      setSettleError(apiErrorMessage(err, 'Nothing was recorded. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (cancelReason.trim().length < 3) {
      haptics.error();
      showAlert({ title: 'Say why', message: 'A cancelled bill needs a reason on the record.' });
      return;
    }
    setBusy(true);
    try {
      setInvoice(await invoiceService.cancel(invoiceId, cancelReason.trim()));
      // Cancelling burns an invoice number for good, so it lands heavier than
      // an ordinary save does.
      haptics.heavy();
      setCancelOpen(false);
      setCancelReason('');
    } catch (err) {
      haptics.error();
      showAlert({
        title: 'Could not cancel the bill',
        message: apiErrorMessage(err, 'The bill is unchanged.'),
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={[s.screen, s.centre, { paddingTop: insets.top }]}>
        <ActivityIndicator color={COLORS.primary} />
      </View>
    );
  }

  if (!invoice) {
    return (
      <View style={[s.screen, s.centre, { paddingTop: insets.top }]}>
        <Text style={s.empty}>{error || 'Bill not found'}</Text>
        <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); navigation.goBack(); }}>
          <Text style={s.ghostBtnText}>{t('goBack')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const cancelled = invoice.status === 'cancelled';

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{invoice.invoiceNo}</Text>
          <Text style={s.subtitle}>{invoice.date}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + 40 }}>
        {cancelled && (
          <View style={s.cancelBanner}>
            <Text style={s.cancelBannerTitle}>{t('billCancelled')}</Text>
            {!!invoice.cancelReason && (
              <Text style={s.cancelBannerText}>{invoice.cancelReason}</Text>
            )}
          </View>
        )}

        <View style={s.card}>
          <Text style={s.cardHeading}>{t('billedTo')}</Text>
          <Text style={s.customerName}>{invoice.customer?.name || 'Cash Customer'}</Text>
          {!!invoice.customer?.phone && <Text style={s.customerMeta}>{invoice.customer.phone}</Text>}
          {!!invoice.customer?.address && <Text style={s.customerMeta}>{invoice.customer.address}</Text>}
          {!!invoice.customer?.gstin && (
            <Text style={s.customerMeta}>GSTIN {invoice.customer.gstin}</Text>
          )}
          {invoice.interState && <Text style={s.tag}>{t('interStateSupply')}</Text>}
        </View>

        <View style={s.card}>
          <Text style={s.cardHeading}>{t('items')}</Text>
          {invoice.items?.map((item, i) => (
            <View key={`${item.sku}-${i}`} style={s.itemRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.itemName}>{item.name}</Text>
                <Text style={s.itemMeta}>
                  {item.sku}
                  {item.hsn ? ` · HSN ${item.hsn}` : ''} · GST {item.gstRate}%
                  {item.discountPct ? ` · ${item.discountPct}% off` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.itemTotal}>₹{inr(item.lineTotal, 2)}</Text>
                <Text style={s.itemMeta}>{item.qty} {item.unit} × ₹{inr(item.rate)}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.card}>
          <Row label={t('subtotal')} value={`₹${inr(invoice.subtotal, 2)}`} />
          {invoice.discountTotal > 0 && (
            <Row label={t('discount')} value={`−₹${inr(invoice.discountTotal, 2)}`} />
          )}
          <Row label={t('taxableValue')} value={`₹${inr(invoice.taxableTotal, 2)}`} />
          {invoice.interState ? (
            <Row label="IGST" value={`₹${inr(invoice.igst, 2)}`} />
          ) : (
            <>
              <Row label="CGST" value={`₹${inr(invoice.cgst, 2)}`} />
              <Row label="SGST" value={`₹${inr(invoice.sgst, 2)}`} />
            </>
          )}
          {invoice.roundOff !== 0 && (
            <Row
              label={t('roundOff')}
              value={`${invoice.roundOff > 0 ? '+' : '−'}₹${inr(Math.abs(invoice.roundOff), 2)}`}
            />
          )}
          <View style={s.grandDivider} />
          <Row label={t('totalPay')} value={`₹${inr(invoice.grandTotal)}`} strong />
          {invoice.balanceDue > 0 && (
            <Row label={t('balanceDue')} value={`₹${inr(invoice.balanceDue)}`} danger />
          )}
        </View>

        <View style={s.card}>
          <Text style={s.cardHeading}>{t('payment')}</Text>
          {(['cash', 'upi', 'card', 'credit'] as const)
            .filter((mode) => (invoice.payment?.[mode] || 0) > 0)
            .map((mode) => (
              <Row
                key={mode}
                label={mode === 'credit' ? t('udhaar') : mode.toUpperCase()}
                value={`₹${inr(invoice.payment[mode], 2)}`}
              />
            ))}
          {invoice.amountPaid === 0 && invoice.balanceDue === 0 && (
            <Text style={s.customerMeta}>{t('nothingRecorded')}</Text>
          )}
        </View>

        {!!invoice.notes && (
          <View style={s.card}>
            <Text style={s.cardHeading}>{t('note')}</Text>
            <Text style={s.customerMeta}>{invoice.notes}</Text>
          </View>
        )}

        <TouchableOpacity style={s.primaryBtn} onPress={handlePrint}>
          <Text style={s.primaryBtnText}>{t('printOrPdf')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={s.secondaryBtn}
          disabled={sending}
          onPress={async () => {
            haptics.light();
            setSending(true);
            try {
              const sent = await invoiceService.share(invoice, user?.shopName);
              if (!sent.attached) {
                showAlert({
                  title: 'Sent as a link',
                  message: 'The bill could not be turned into a PDF on this phone, so the link went instead.',
                });
              }
            } finally {
              setSending(false);
            }
          }}
        >
          <Text style={s.secondaryBtnText}>
            {sending ? t('preparingBill') : t('sendToCustomer')}
          </Text>
        </TouchableOpacity>

        {invoice.balanceDue > 0 && !cancelled && (
          <TouchableOpacity
            style={s.secondaryBtn}
            onPress={() => { haptics.medium(); setSettleError(null); setSettleOpen(true); }}
          >
            <Text style={s.secondaryBtnText}>{t('recordAPayment')}</Text>
          </TouchableOpacity>
        )}

        {!cancelled && (
          <TouchableOpacity style={s.dangerBtn} onPress={() => { haptics.medium(); setCancelOpen(true); }}>
            <Text style={s.dangerBtnText}>{t('cancelThisBill')}</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* ── Record a payment against udhaar ──────────────────────── */}
      <Modal visible={settleOpen} transparent animationType="slide" onRequestClose={() => setSettleOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <Text style={s.sheetTitle}>{t('recordAPayment')}</Text>
            <Text style={s.sheetText}>
              ₹{inr(invoice.balanceDue)} is outstanding on this bill.
            </Text>
            <BufferedTextInput
              style={s.input}
              placeholder={t('amountReceived')}
              placeholderTextColor={COLORS.muted}
              keyboardType="numeric"
              value={settleAmount}
              onChangeText={(v) => { setSettleAmount(v); setSettleError(null); }}
            />
            <View style={s.modeRow}>
              {(['cash', 'upi', 'card'] as const).map((mode) => (
                <TouchableOpacity
                  key={mode}
                  style={[s.modeChip, settleMode === mode && s.modeChipActive]}
                  onPress={() => { haptics.selection(); setSettleMode(mode); }}
                >
                  <Text style={[s.modeText, settleMode === mode && s.modeTextActive]}>
                    {mode.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {!!settleError && <Text style={s.sheetError}>{settleError}</Text>}
            <TouchableOpacity
              style={[s.primaryBtn, busy && s.btnDisabled]}
              onPress={handleSettle}
              disabled={busy}
            >
              {busy
                ? <ActivityIndicator color={COLORS.white} />
                : <Text style={s.primaryBtnText}>{t('record')}</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setSettleOpen(false); }}>
              <Text style={s.ghostBtnText}>{t('cancel')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Cancel the bill ───────────────────────────────────────────────── */}
      <Modal visible={cancelOpen} transparent animationType="slide" onRequestClose={() => setCancelOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <Text style={s.sheetTitle}>{t('cancelThisBillQ')}</Text>
            <Text style={s.sheetText}>
              The bill keeps its number — GST needs the series unbroken — and is marked
              cancelled. Any stock it moved goes back on the rack.
            </Text>
            <BufferedTextInput
              style={s.input}
              placeholder={t('whyCancelled')}
              placeholderTextColor={COLORS.muted}
              value={cancelReason}
              onChangeText={setCancelReason}
              multiline
            />
            <TouchableOpacity style={[s.dangerBtn, busy && s.btnDisabled]} onPress={handleCancel} disabled={busy}>
              {busy ? <ActivityIndicator color={COLORS.danger} /> : <Text style={s.dangerBtnText}>{t('cancelTheBill')}</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setCancelOpen(false); }}>
              <Text style={s.ghostBtnText}>{t('keepIt')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.surface },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.sm,
  },
  back: { padding: SPACING.sm, paddingHorizontal: SPACING.md },
  backText: { fontSize: 32, color: COLORS.primary, lineHeight: 34 },
  title: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  subtitle: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: 2 },

  cancelBanner: {
    backgroundColor: COLORS.dangerBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  cancelBannerTitle: { color: COLORS.danger, fontWeight: '800', fontSize: FONT_SIZE.md },
  cancelBannerText: { color: COLORS.danger, fontSize: FONT_SIZE.sm, marginTop: 2 },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.borderLight, ...SHADOWS.sm,
  },
  cardHeading: {
    fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.muted,
    textTransform: 'uppercase', letterSpacing: 1, marginBottom: SPACING.sm,
  },
  customerName: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.black },
  customerMeta: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: 2 },
  tag: {
    marginTop: SPACING.sm, alignSelf: 'flex-start',
    fontSize: FONT_SIZE.xs, color: COLORS.info, backgroundColor: COLORS.infoBg,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm, overflow: 'hidden',
  },

  itemRow: {
    flexDirection: 'row', paddingVertical: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight, gap: SPACING.sm,
  },
  itemName: { fontSize: FONT_SIZE.md, color: COLORS.black, fontWeight: '600' },
  itemMeta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  itemTotal: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },

  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  totalLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium },
  totalLabelStrong: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.primaryDark },
  totalValue: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  totalValueStrong: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.primaryDark },
  grandDivider: { height: 2, backgroundColor: COLORS.primary, marginVertical: SPACING.sm },

  primaryBtn: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.md,
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
  secondaryBtn: {
    borderWidth: 1.5, borderColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.md,
  },
  secondaryBtnText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: FONT_SIZE.md },
  dangerBtn: {
    borderWidth: 1.5, borderColor: COLORS.danger, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.md,
  },
  dangerBtnText: { color: COLORS.danger, fontWeight: '700', fontSize: FONT_SIZE.md },
  ghostBtn: { paddingVertical: SPACING.lg, alignItems: 'center' },
  ghostBtnText: { color: COLORS.medium, fontWeight: '600', fontSize: FONT_SIZE.md },
  btnDisabled: { opacity: 0.6 },

  empty: { color: COLORS.muted, fontSize: FONT_SIZE.md },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
  },
  sheetTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  sheetText: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: SPACING.sm },
  input: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black, marginTop: SPACING.md,
  },
  modeRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  modeChip: {
    flex: 1, paddingVertical: SPACING.sm, alignItems: 'center',
    borderRadius: BORDER_RADIUS.full, borderWidth: 1, borderColor: COLORS.border,
  },
  modeChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  modeText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.medium },
  sheetError: {
    marginTop: SPACING.md, fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600',
  },
  modeTextActive: { color: COLORS.white },
});
