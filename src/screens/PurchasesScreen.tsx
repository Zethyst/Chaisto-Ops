import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch,
  ActivityIndicator, RefreshControl, Modal,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n';
import { RootState } from '../store';
import { showAlert } from '../components/AppAlert';
import BufferedTextInput from '../components/BufferedTextInput';
import { purchaseService } from '../services/purchaseService';
import { Product, Purchase, PurchaseLine, SupplierPayable } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { todayISO } from '../utils/date';
import { apiErrorMessage } from '../utils/apiError';
import { inr } from '../utils/invoiceTotals';

/**
 * Stock bought in.
 *
 * The shop had no way to record this at all. Stock arrived as a bare quantity
 * on a rack, and the money that paid for it was recorded nowhere — purchases
 * were deliberately left out of the expense categories on the grounds that
 * they are cost of goods and belong on a day-close report, which did not exist.
 *
 * Entering a bill here does four things at once: it puts the stock on the rack,
 * moves that product's average cost, records the input GST the shop can claim,
 * and leaves a payable if the supplier was not paid in full.
 */
type Tab = 'month' | 'owing';

const blankLine = (): PurchaseLine => ({
  name: '', sku: '', unit: 'piece', qty: 1, rate: 0, gstRate: 18,
});

export default function PurchasesScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);
  const products = useSelector((st: RootState) => st.catalog.products);

  const [tab, setTab] = useState<Tab>('month');
  const [rows, setRows] = useState<Purchase[]>([]);
  const [payables, setPayables] = useState<{ suppliers: SupplierPayable[]; totalOwed: number }>({
    suppliers: [], totalOwed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [billNo, setBillNo] = useState('');
  const [costsIncludeTax, setCostsIncludeTax] = useState(false);
  const [lines, setLines] = useState<PurchaseLine[]>([blankLine()]);
  const [paidCash, setPaidCash] = useState('');
  const [notes, setNotes] = useState('');
  const [sheetError, setSheetError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, owed] = await Promise.all([
        purchaseService.list(
          tab === 'owing'
            ? { shopId: user?.shopId, owing: true, limit: 200 }
            : { shopId: user?.shopId, month: todayISO().slice(0, 7) },
        ),
        purchaseService.payables(user?.shopId),
      ]);
      setRows(list);
      setPayables(owed);
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load purchases.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.shopId, tab]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  /** What the bill comes to, mirroring the server so it can be checked first. */
  const totals = useMemo(() => {
    const taxable = lines.reduce((sum, l) => {
      const gross = (Number(l.qty) || 0) * (Number(l.rate) || 0);
      return sum + (costsIncludeTax ? gross / (1 + (Number(l.gstRate) || 0) / 100) : gross);
    }, 0);
    const gst = lines.reduce((sum, l) => {
      const gross = (Number(l.qty) || 0) * (Number(l.rate) || 0);
      const base = costsIncludeTax ? gross / (1 + (Number(l.gstRate) || 0) / 100) : gross;
      return sum + base * ((Number(l.gstRate) || 0) / 100);
    }, 0);
    return {
      taxable: Math.round(taxable * 100) / 100,
      gst: Math.round(gst * 100) / 100,
      total: Math.round(taxable + gst),
    };
  }, [lines, costsIncludeTax]);

  const resetSheet = () => {
    setSupplierName(''); setSupplierPhone(''); setSupplierGstin('');
    setBillNo(''); setCostsIncludeTax(false); setLines([blankLine()]);
    setPaidCash(''); setNotes(''); setSheetError(null);
  };

  /** Fills a line from the catalogue, so the SKU matches a rack and stock moves. */
  const pickProduct = (index: number, product: Product) => {
    haptics.selection();
    setLines((prev) => prev.map((l, i) => (i === index ? {
      ...l,
      name: product.name,
      sku: product.sku,
      productKey: product.key,
      unit: product.unit,
      hsn: product.hsn,
      gstRate: product.gstRate,
      // The last cost paid is the best guess at this one, and it is the figure
      // most often unchanged bill to bill.
      rate: l.rate || product.costPrice || 0,
    } : l)));
  };

  const save = async () => {
    if (!user?.shopId) {
      setSheetError('Pick a shop before recording a purchase.');
      return;
    }
    if (!supplierName.trim()) {
      haptics.error();
      setSheetError(t('whoSuppliedIt'));
      return;
    }
    const usable = lines.filter((l) => l.name.trim() && Number(l.qty) > 0);
    if (!usable.length) {
      haptics.error();
      setSheetError(t('addAtLeastOneItem'));
      return;
    }

    setSaving(true);
    setSheetError(null);
    try {
      await purchaseService.create({
        shopId: user.shopId,
        billNo: billNo.trim(),
        date: todayISO(),
        supplier: {
          name: supplierName.trim(),
          phone: supplierPhone.trim(),
          gstin: supplierGstin.trim().toUpperCase(),
        },
        items: usable.map((l) => ({
          ...l,
          qty: Number(l.qty) || 0,
          rate: Number(l.rate) || 0,
          gstRate: Number(l.gstRate) || 0,
        })),
        costsIncludeTax,
        paymentMode: 'cash',
        payment: { cash: Number(paidCash) || 0 },
        // Anything unpaid is simply owed: buying stock on credit is how a shop
        // is stocked, and needs no extra confirmation.
        onCredit: true,
        notes: notes.trim(),
      });
      haptics.success();
      setAdding(false);
      resetSheet();
      load();
    } catch (err) {
      haptics.error();
      setSheetError(apiErrorMessage(err, 'The purchase was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  const settle = (purchase: Purchase) => {
    haptics.medium();
    showAlert({
      title: `${t('payTheSupplier')} — ₹${inr(purchase.balanceDue)}`,
      message: `${purchase.supplier?.name}${purchase.billNo ? ` · ${purchase.billNo}` : ''}`,
      buttons: [
        { text: t('keep'), style: 'cancel' },
        {
          text: t('paidInFull'),
          onPress: async () => {
            try {
              await purchaseService.settle(
                purchase.id || purchase._id!, purchase.balanceDue, 'cash',
              );
              haptics.success();
              load();
            } catch (err) {
              haptics.error();
              showAlert({
                title: 'Could not record the payment',
                message: apiErrorMessage(err, 'Nothing was recorded.'),
              });
            }
          },
        },
      ],
    });
  };

  const monthSpend = rows
    .filter((r) => r.status !== 'cancelled')
    .reduce((sum, r) => sum + r.grandTotal, 0);

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t('screenPurchases')}</Text>
      </View>

      <View style={s.summary}>
        <View style={s.summaryCell}>
          <Text style={s.summaryValue}>₹{inr(monthSpend)}</Text>
          <Text style={s.summaryLabel}>{t('spentThisMonth')}</Text>
        </View>
        <View style={s.summaryDivider} />
        <View style={s.summaryCell}>
          <Text style={[s.summaryValue, payables.totalOwed > 0 && { color: COLORS.warning }]}>
            ₹{inr(payables.totalOwed)}
          </Text>
          <Text style={s.summaryLabel}>{t('owedToSuppliers')}</Text>
        </View>
      </View>

      <View style={s.tabs}>
        {([['month', t('calendarMonth')], ['owing', t('owedToSuppliers')]] as [Tab, string][])
          .map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[s.tab, tab === key && s.tabActive]}
              onPress={() => { haptics.selection(); setTab(key); }}
            >
              <Text style={[s.tabText, tab === key && s.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.xxl }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + 100 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { haptics.light(); setRefreshing(true); load(); }}
              tintColor={COLORS.primary}
            />
          }
        >
          {!!error && <Text style={s.error}>{error}</Text>}

          {tab === 'owing' && payables.suppliers.length > 0 && (
            <View style={s.card}>
              <Text style={s.cardHeading}>{t('bySupplier')}</Text>
              {payables.suppliers.map((sup) => (
                <View key={sup._id} style={s.payableRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.payableName}>{sup.supplierName}</Text>
                    <Text style={s.payableMeta}>
                      {sup.bills} {sup.bills === 1 ? t('bill') : t('billsTotal').toLowerCase()}
                      {sup.oldest ? ` · ${t('since')} ${sup.oldest}` : ''}
                    </Text>
                  </View>
                  <Text style={s.payableAmount}>₹{inr(sup.owed)}</Text>
                </View>
              ))}
            </View>
          )}

          {rows.length === 0 ? (
            <Text style={s.empty}>
              {tab === 'owing' ? t('nothingOwedToSuppliers') : t('noPurchasesThisMonth')}
            </Text>
          ) : rows.map((row) => (
            <View key={row.id || row._id} style={[s.card, row.status === 'cancelled' && s.cardOff]}>
              <View style={s.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.supplier}>{row.supplier?.name}</Text>
                  <Text style={s.meta}>
                    {row.date}
                    {row.billNo ? ` · ${t('bill')} ${row.billNo}` : ''}
                    {` · ${row.items?.length || 0} ${t('items')}`}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.amount}>₹{inr(row.grandTotal)}</Text>
                  {row.balanceDue > 0 && (
                    <Text style={s.due}>₹{inr(row.balanceDue)} {t('stillDue')}</Text>
                  )}
                </View>
              </View>
              <Text style={s.gstLine}>
                {t('taxableValueCaps')} ₹{inr(row.subtotal)} · GST ₹{inr(row.gstTotal)}
              </Text>
              {row.balanceDue > 0 && row.status !== 'cancelled' && (
                <TouchableOpacity style={s.settleBtn} onPress={() => settle(row)}>
                  <Text style={s.settleBtnText}>{t('payTheSupplier')}</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      <TouchableOpacity
        style={[s.fab, { bottom: insets.bottom + SPACING.lg }]}
        onPress={() => { haptics.medium(); resetSheet(); setAdding(true); }}
      >
        <Text style={s.fabText}>+ {t('recordAPurchase')}</Text>
      </TouchableOpacity>

      {/* ── Enter a supplier's bill ───────────────────────────────────────── */}
      <Modal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={s.sheetTitle}>{t('recordAPurchase')}</Text>

              <BufferedTextInput
                style={s.input} placeholder={t('supplierName')}
                placeholderTextColor={COLORS.muted}
                value={supplierName} onChangeText={setSupplierName}
              />
              <View style={s.pairRow}>
                <BufferedTextInput
                  style={[s.input, { flex: 1 }]} placeholder={t('phoneOptional')}
                  placeholderTextColor={COLORS.muted} keyboardType="phone-pad"
                  value={supplierPhone} onChangeText={setSupplierPhone}
                />
                <BufferedTextInput
                  style={[s.input, { flex: 1 }]} placeholder={t('billNoOptional')}
                  placeholderTextColor={COLORS.muted}
                  value={billNo} onChangeText={setBillNo}
                />
              </View>
              <BufferedTextInput
                style={s.input} placeholder={t('supplierGstinOptional')}
                placeholderTextColor={COLORS.muted} autoCapitalize="characters"
                value={supplierGstin} onChangeText={setSupplierGstin}
              />

              <View style={s.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.switchLabel}>{t('ratesIncludeGst')}</Text>
                  <Text style={s.switchHint}>{t('wholesaleUsuallyExGst')}</Text>
                </View>
                <Switch
                  value={costsIncludeTax}
                  onValueChange={(v) => { haptics.selection(); setCostsIncludeTax(v); }}
                  trackColor={{ true: COLORS.primaryLight, false: COLORS.border }}
                  thumbColor={costsIncludeTax ? COLORS.primary : COLORS.muted}
                />
              </View>

              <Text style={s.fieldLabel}>{t('items')}</Text>
              {lines.map((line, index) => (
                <View key={index} style={s.lineCard}>
                  <BufferedTextInput
                    style={s.input} placeholder={t('itemName')}
                    placeholderTextColor={COLORS.muted}
                    value={line.name}
                    onChangeText={(v) => setLines((prev) =>
                      prev.map((l, i) => (i === index ? { ...l, name: v } : l)))}
                  />
                  {!line.sku && products.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.pickRow}>
                      {products
                        .filter((p) => !line.name
                          || p.name.toLowerCase().includes(line.name.toLowerCase()))
                        .slice(0, 8)
                        .map((p) => (
                          <TouchableOpacity
                            key={p.key} style={s.pickChip}
                            onPress={() => pickProduct(index, p)}
                          >
                            <Text style={s.pickChipText}>{p.name}</Text>
                          </TouchableOpacity>
                        ))}
                    </ScrollView>
                  )}
                  {!!line.sku && (
                    <Text style={s.skuNote}>{line.sku} · {t('stockWillGoUp')}</Text>
                  )}
                  <View style={s.pairRow}>
                    <BufferedTextInput
                      style={[s.input, { flex: 1 }]} placeholder={t('qty')} keyboardType="numeric"
                      placeholderTextColor={COLORS.muted}
                      value={line.qty ? String(line.qty) : ''}
                      onChangeText={(v) => setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, qty: Number(v) || 0 } : l)))}
                    />
                    <BufferedTextInput
                      style={[s.input, { flex: 1 }]} placeholder={t('costPerUnit')} keyboardType="numeric"
                      placeholderTextColor={COLORS.muted}
                      value={line.rate ? String(line.rate) : ''}
                      onChangeText={(v) => setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, rate: Number(v) || 0 } : l)))}
                    />
                    <BufferedTextInput
                      style={[s.input, { width: 70 }]} placeholder="GST%" keyboardType="numeric"
                      placeholderTextColor={COLORS.muted}
                      value={String(line.gstRate)}
                      onChangeText={(v) => setLines((prev) =>
                        prev.map((l, i) => (i === index ? { ...l, gstRate: Number(v) || 0 } : l)))}
                    />
                  </View>
                  {lines.length > 1 && (
                    <TouchableOpacity
                      onPress={() => { haptics.light(); setLines((prev) => prev.filter((_, i) => i !== index)); }}
                    >
                      <Text style={s.removeLine}>{t('removeLine')}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}

              <TouchableOpacity
                style={s.addLineBtn}
                onPress={() => { haptics.light(); setLines((prev) => [...prev, blankLine()]); }}
              >
                <Text style={s.addLineText}>+ {t('addAnotherItem')}</Text>
              </TouchableOpacity>

              <View style={s.totalsCard}>
                <View style={s.row}>
                  <Text style={s.rowLabel}>{t('taxableValueCaps')}</Text>
                  <Text style={s.rowValue}>₹{inr(totals.taxable)}</Text>
                </View>
                <View style={s.row}>
                  <Text style={s.rowLabel}>GST</Text>
                  <Text style={s.rowValue}>₹{inr(totals.gst)}</Text>
                </View>
                <View style={s.row}>
                  <Text style={[s.rowLabel, s.rowStrong]}>{t('totalPay')}</Text>
                  <Text style={[s.rowValue, s.rowStrong]}>₹{inr(totals.total)}</Text>
                </View>
              </View>

              <BufferedTextInput
                style={s.input} placeholder={t('paidNowOptional')} keyboardType="numeric"
                placeholderTextColor={COLORS.muted}
                value={paidCash} onChangeText={setPaidCash}
              />
              {totals.total > (Number(paidCash) || 0) && (
                <Text style={s.owedNote}>
                  ₹{inr(totals.total - (Number(paidCash) || 0))} {t('willBeOwed')}
                </Text>
              )}
              <BufferedTextInput
                style={s.input} placeholder={t('notesOptional')}
                placeholderTextColor={COLORS.muted}
                value={notes} onChangeText={setNotes}
              />

              {!!sheetError && <Text style={s.sheetError}>{sheetError}</Text>}

              <TouchableOpacity
                style={[s.primaryBtn, saving && s.btnDisabled]}
                onPress={save}
                disabled={saving}
              >
                {saving
                  ? <ActivityIndicator color={COLORS.white} />
                  : <Text style={s.primaryBtnText}>{t('savePurchase')}</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setAdding(false); }}>
                <Text style={s.ghostBtnText}>{t('cancel')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.surface },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
    backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  back: { paddingRight: SPACING.md },
  backText: { fontSize: 30, color: COLORS.primary, marginTop: -6 },
  title: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },

  summary: {
    flexDirection: 'row', backgroundColor: COLORS.white,
    paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, backgroundColor: COLORS.borderLight },
  summaryValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  tabs: { flexDirection: 'row', gap: SPACING.sm, padding: SPACING.lg, paddingBottom: 0 },
  tab: {
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.white,
    borderWidth: 1, borderColor: COLORS.border,
  },
  tabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.medium },
  tabTextActive: { color: COLORS.white },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.md, ...SHADOWS.sm,
  },
  cardOff: { opacity: 0.55 },
  cardHeading: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.muted,
    letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: SPACING.md,
  },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start' },
  supplier: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  amount: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  due: { fontSize: FONT_SIZE.xs, color: COLORS.warning, fontWeight: '700', marginTop: 2 },
  gstLine: { fontSize: FONT_SIZE.xs, color: COLORS.medium, marginTop: SPACING.sm },
  settleBtn: {
    marginTop: SPACING.md, borderWidth: 1.5, borderColor: COLORS.primary,
    borderRadius: BORDER_RADIUS.md, paddingVertical: SPACING.sm, alignItems: 'center',
  },
  settleBtnText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: FONT_SIZE.sm },

  payableRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  payableName: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark },
  payableMeta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 1 },
  payableAmount: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.warning },

  empty: { fontSize: FONT_SIZE.sm, color: COLORS.muted, textAlign: 'center', marginTop: SPACING.xxl },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.danger, marginBottom: SPACING.md, fontWeight: '600' },

  fab: {
    position: 'absolute', right: SPACING.lg,
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.full,
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md, ...SHADOWS.md,
  },
  fabText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.sm },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg, maxHeight: '92%',
  },
  sheetTitle: {
    fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black, marginBottom: SPACING.lg,
  },
  sheetError: {
    marginTop: SPACING.md, fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600',
  },
  input: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black, marginBottom: SPACING.sm,
    backgroundColor: COLORS.white,
  },
  pairRow: { flexDirection: 'row', gap: SPACING.sm },
  fieldLabel: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.muted,
    letterSpacing: 0.6, textTransform: 'uppercase',
    marginTop: SPACING.md, marginBottom: SPACING.sm,
  },
  switchRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: SPACING.sm, gap: SPACING.md,
  },
  switchLabel: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark },
  switchHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  lineCard: {
    borderWidth: 1, borderColor: COLORS.borderLight, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm, backgroundColor: COLORS.surface,
  },
  pickRow: { marginBottom: SPACING.sm },
  pickChip: {
    paddingHorizontal: SPACING.md, paddingVertical: 6, marginRight: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.primaryBg,
  },
  pickChipText: { fontSize: FONT_SIZE.xs, color: COLORS.primaryDark, fontWeight: '700' },
  skuNote: { fontSize: FONT_SIZE.xs, color: COLORS.success, fontWeight: '600', marginBottom: SPACING.sm },
  removeLine: { fontSize: FONT_SIZE.xs, color: COLORS.danger, fontWeight: '700', marginTop: 4 },
  addLineBtn: { paddingVertical: SPACING.md, alignItems: 'center' },
  addLineText: { fontSize: FONT_SIZE.sm, color: COLORS.primaryDark, fontWeight: '800' },

  totalsCard: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  rowLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium },
  rowValue: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  rowStrong: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  owedNote: {
    fontSize: FONT_SIZE.sm, color: COLORS.warning, fontWeight: '700', marginBottom: SPACING.sm,
  },

  primaryBtn: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.md,
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
  ghostBtn: { paddingVertical: SPACING.lg, alignItems: 'center' },
  ghostBtnText: { color: COLORS.medium, fontWeight: '600', fontSize: FONT_SIZE.md },
  btnDisabled: { opacity: 0.6 },
});
