import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n';
import { RootState } from '../store';
import { showAlert } from '../components/AppAlert';
import { reportService } from '../services/reportService';
import { Gstr1Report } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { apiErrorMessage } from '../utils/apiError';
import { currentMonthISO } from '../utils/date';
import { inr } from '../utils/invoiceTotals';

/**
 * The month's GST return, ready to hand over.
 *
 * Every figure here was already in the database and none of it was reachable,
 * so somebody re-keys it by hand off printed bills every month. B2B is split
 * from B2C by whether the customer gave a GSTIN, which is the test the return
 * itself uses, and the HSN summary — the table hand-copying gets wrong most
 * often, because it has to reconcile against the invoice totals — is worked out
 * rather than typed.
 *
 * Cancelled bills are listed rather than left out. The series is gapless by
 * design, so a number the return never mentions looks like a hidden invoice.
 */
const monthLabel = (month: string) => {
  const [y, m] = month.split('-');
  const names = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  return `${names[Number(m) - 1] || month} ${y}`;
};

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function GstReturnScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);

  const thisMonth = currentMonthISO();
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Gstr1Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await reportService.gstr1({ shopId: user?.shopId, month }));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not build the return.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.shopId, month]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  const shareCsv = async () => {
    haptics.medium();
    setSharing(true);
    try {
      await reportService.shareGstr1Csv({ shopId: user?.shopId, month });
      haptics.success();
    } catch (err) {
      haptics.error();
      showAlert({
        title: t('couldNotShare'),
        message: apiErrorMessage(err, 'The file was not created.'),
      });
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t('screenGstReturn')}</Text>
      </View>

      <View style={s.monthRow}>
        <TouchableOpacity
          onPress={() => { haptics.selection(); setMonth(shiftMonth(month, -1)); }}
          style={s.monthBtn}
        >
          <Text style={s.monthBtnText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.monthText}>{monthLabel(month)}</Text>
        <TouchableOpacity
          onPress={() => { haptics.selection(); if (month < thisMonth) setMonth(shiftMonth(month, 1)); }}
          style={[s.monthBtn, month >= thisMonth && s.monthBtnOff]}
          disabled={month >= thisMonth}
        >
          <Text style={s.monthBtnText}>›</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.xxl }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { haptics.light(); setRefreshing(true); load(); }}
              tintColor={COLORS.primary}
            />
          }
        >
          {!!error && <Text style={s.error}>{error}</Text>}

          {!!data && (
            <>
              <View style={s.card}>
                <Text style={s.cardHeading}>{t('returnSummary')}</Text>
                {!data.gstin && (
                  <Text style={s.warn}>{t('noGstinOnFile')}</Text>
                )}
                <Row label={t('billsTotal')} value={String(data.invoiceCount)} />
                <Row label={t('taxableValueCaps')} value={`₹${inr(data.totals.taxableValue)}`} />
                <Row label="CGST" value={`₹${inr(data.totals.cgst)}`} />
                <Row label="SGST" value={`₹${inr(data.totals.sgst)}`} />
                {data.totals.igst > 0 && <Row label="IGST" value={`₹${inr(data.totals.igst)}`} />}
                <View style={s.divider} />
                <Row label={t('totalPay')} value={`₹${inr(data.totals.grandTotal)}`} strong />
              </View>

              <TouchableOpacity
                style={[s.primaryBtn, sharing && s.btnDisabled]}
                onPress={shareCsv}
                disabled={sharing}
              >
                {sharing
                  ? <ActivityIndicator color={COLORS.white} />
                  : <Text style={s.primaryBtnText}>{t('sendToAccountant')}</Text>}
              </TouchableOpacity>
              <Text style={s.note}>{t('csvNote')}</Text>

              <View style={s.card}>
                <Text style={s.cardHeading}>
                  B2B · {data.b2b.length} {t('bills')}
                </Text>
                {data.b2b.length === 0 ? (
                  <Text style={s.empty}>{t('noGstCustomersThisMonth')}</Text>
                ) : data.b2b.map((row) => (
                  <View key={row.invoiceNo} style={s.listRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>{row.invoiceNo}</Text>
                      <Text style={s.rowMeta}>{row.customerName}</Text>
                      <Text style={s.rowMeta}>{row.customerGstin}</Text>
                    </View>
                    <Text style={s.rowAmount}>₹{inr(row.total)}</Text>
                  </View>
                ))}
              </View>

              <View style={s.card}>
                <Text style={s.cardHeading}>
                  B2C · {data.b2c.length} {t('bills')}
                </Text>
                <Row label={t('taxableValueCaps')} value={`₹${inr(
                  data.b2c.reduce((sum, r) => sum + r.taxableValue, 0),
                )}`} />
                <Row label={t('totalPay')} value={`₹${inr(
                  data.b2c.reduce((sum, r) => sum + r.total, 0),
                )}`} />
                <Text style={s.note}>{t('b2cNote')}</Text>
              </View>

              <View style={s.card}>
                <Text style={s.cardHeading}>{t('hsnSummary')}</Text>
                {data.hsnSummary.length === 0 ? (
                  <Text style={s.empty}>{t('nothingSoldThisMonth')}</Text>
                ) : data.hsnSummary.map((row, i) => (
                  <View key={`${row.hsn}-${row.gstRate}-${i}`} style={s.listRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>{row.hsn || t('noHsn')}</Text>
                      <Text style={s.rowMeta}>
                        {row.gstRate}% · {row.qty} {row.unit}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.rowAmount}>₹{inr(row.taxableValue)}</Text>
                      <Text style={s.rowMeta}>GST ₹{inr(row.gstAmount)}</Text>
                    </View>
                  </View>
                ))}
                {data.hsnSummary.some((r) => !r.hsn) && (
                  <Text style={s.warn}>{t('someItemsHaveNoHsn')}</Text>
                )}
              </View>

              {data.cancelled.length > 0 && (
                <View style={s.card}>
                  <Text style={s.cardHeading}>{t('cancelledBills')}</Text>
                  {data.cancelled.map((row) => (
                    <View key={row.invoiceNo} style={s.listRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.rowTitle}>{row.invoiceNo}</Text>
                        <Text style={s.rowMeta}>{row.date} · {row.reason}</Text>
                      </View>
                    </View>
                  ))}
                  <Text style={s.note}>{t('cancelledNote')}</Text>
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, strong && s.rowStrong]}>{label}</Text>
      <Text style={[s.rowValue, strong && s.rowStrong]}>{value}</Text>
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

  monthRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: SPACING.lg, paddingVertical: SPACING.md, backgroundColor: COLORS.white,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  monthBtn: {
    width: 36, height: 36, borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.primaryBg, alignItems: 'center', justifyContent: 'center',
  },
  monthBtnOff: { opacity: 0.35 },
  monthBtnText: { fontSize: FONT_SIZE.lg, color: COLORS.primary, fontWeight: '800', marginTop: -2 },
  monthText: {
    fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.dark,
    minWidth: 150, textAlign: 'center',
  },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg, ...SHADOWS.sm,
  },
  cardHeading: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.muted,
    letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: SPACING.md,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium, flex: 1 },
  rowValue: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  rowStrong: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  divider: { height: 1, backgroundColor: COLORS.borderLight, marginVertical: SPACING.sm },

  listRow: {
    flexDirection: 'row', alignItems: 'flex-start',
    paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  rowTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark },
  rowMeta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 1 },
  rowAmount: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.black },

  primaryBtn: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
  btnDisabled: { opacity: 0.6 },

  note: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: SPACING.sm, marginBottom: SPACING.lg, lineHeight: 16 },
  warn: { fontSize: FONT_SIZE.xs, color: COLORS.warning, fontWeight: '700', marginTop: SPACING.sm },
  empty: { fontSize: FONT_SIZE.sm, color: COLORS.muted },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.danger, marginBottom: SPACING.md, fontWeight: '600' },
});
