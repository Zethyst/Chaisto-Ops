import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n';
import { RootState } from '../store';
import { reportService } from '../services/reportService';
import { DayClose } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { todayISO } from '../utils/date';
import { apiErrorMessage } from '../utils/apiError';
import { inr } from '../utils/invoiceTotals';

/**
 * The day, closed.
 *
 * This is where the shop finds out whether it made money, and it is the first
 * screen in the app that can say so: the P&L subtracted overheads from revenue
 * and called the difference profit, with no cost of goods in it anywhere,
 * because nothing recorded what stock cost. For a shop working on a quarter
 * margin that reads about four times too high.
 *
 * Two things are deliberately kept apart here. Cost of goods is what the things
 * sold today cost, taken off each bill's own lines; money spent on stock today
 * is a separate figure, because fifty thousand rupees of cement bought on a
 * slow Tuesday is not a loss, it is stock on a rack. Totalling them would make
 * every delivery day look like a disaster.
 */
export default function DayCloseScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((s: RootState) => s.auth.user);

  const [date, setDate] = useState(todayISO());
  const [data, setData] = useState<DayClose | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await reportService.dayClose({ shopId: user?.shopId, date }));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not build the day close.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.shopId, date]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  const shiftDay = (days: number) => {
    haptics.selection();
    const d = new Date(`${date}T00:00:00`);
    d.setDate(d.getDate() + days);
    const next = d.toISOString().slice(0, 10);
    if (next <= todayISO()) setDate(next);
  };

  const coverage = data?.costCoverage;
  // A margin worked out from half-costed lines is worse than no margin at all,
  // so it is shown as a caveat rather than quietly averaged away.
  const costGap = coverage && coverage.lines > 0 && coverage.priced < coverage.lines;

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t('dayClose')}</Text>
      </View>

      <View style={s.dateRow}>
        <TouchableOpacity onPress={() => shiftDay(-1)} style={s.dateBtn}>
          <Text style={s.dateBtnText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.dateText}>{date === todayISO() ? t('today') : date}</Text>
        <TouchableOpacity
          onPress={() => shiftDay(1)}
          style={[s.dateBtn, date === todayISO() && s.dateBtnOff]}
          disabled={date === todayISO()}
        >
          <Text style={s.dateBtnText}>›</Text>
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
              {/* What the day actually made */}
              <View style={[s.headline, { borderColor: data.netProfit >= 0 ? COLORS.success : COLORS.danger }]}>
                <Text style={s.headlineLabel}>{t('profitToday')}</Text>
                <Text style={[
                  s.headlineValue,
                  { color: data.netProfit >= 0 ? COLORS.success : COLORS.danger },
                ]}>
                  {data.netProfit < 0 ? '−' : ''}₹{inr(Math.abs(data.netProfit))}
                </Text>
                <Text style={s.headlineSub}>
                  {t('grossMargin')} {data.grossMarginPct}%
                </Text>
              </View>

              {costGap && (
                <View style={s.warnCard}>
                  <Text style={s.warnText}>
                    {coverage!.priced} {t('of')} {coverage!.lines} {t('linesHaveACost')}
                  </Text>
                  <TouchableOpacity onPress={() => { haptics.light(); navigation.navigate('Purchases'); }}>
                    <Text style={s.warnLink}>{t('recordAPurchase')}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Sales */}
              <View style={s.card}>
                <Text style={s.cardHeading}>{t('sales')}</Text>
                <Row label={t('billsTotal')} value={String(data.sales.bills)} />
                <Row label={t('billed')} value={`₹${inr(data.sales.billed)}`} strong />
                <Row label={t('payCash')} value={`₹${inr(data.sales.cash)}`} />
                <Row label="UPI" value={`₹${inr(data.sales.upi)}`} />
                <Row label={t('payCard')} value={`₹${inr(data.sales.card)}`} />
                {data.sales.udhaarGiven > 0 && (
                  <Row label={t('udhaar')} value={`₹${inr(data.sales.udhaarGiven)}`} warn />
                )}
                {data.sales.discountGiven > 0 && (
                  <Row label={t('discountsGiven')} value={`−₹${inr(data.sales.discountGiven)}`} />
                )}
              </View>

              {/* Margin */}
              <View style={s.card}>
                <Text style={s.cardHeading}>{t('whatItCost')}</Text>
                <Row label={t('costOfGoodsSold')} value={`₹${inr(data.costOfGoods)}`} />
                <Row label={t('grossProfit')} value={`₹${inr(data.grossProfit)}`} strong />
                <View style={s.divider} />
                <Row label={t('screenExpenses')} value={`−₹${inr(data.expenses.total)}`} />
                {data.wastage.total > 0 && (
                  <Row label={t('screenWastage')} value={`−₹${inr(data.wastage.total)}`} />
                )}
                <Row
                  label={t('netProfit')}
                  value={`${data.netProfit < 0 ? '−' : ''}₹${inr(Math.abs(data.netProfit))}`}
                  strong
                />
                <Text style={s.note}>{t('cogsNote')}</Text>
              </View>

              {/* Stock bought */}
              <View style={s.card}>
                <Text style={s.cardHeading}>{t('stockBoughtIn')}</Text>
                {data.purchases.bills === 0 ? (
                  <Text style={s.empty}>{t('noPurchasesToday')}</Text>
                ) : (
                  <>
                    <Row label={t('billsTotal')} value={String(data.purchases.bills)} />
                    <Row label={t('spentOnStock')} value={`₹${inr(data.purchases.bought)}`} strong />
                    <Row label={t('paidInCash')} value={`₹${inr(data.purchases.cash)}`} />
                    {data.purchases.onCredit > 0 && (
                      <Row label={t('owedToSuppliers')} value={`₹${inr(data.purchases.onCredit)}`} warn />
                    )}
                  </>
                )}
              </View>

              {/* The drawer */}
              <View style={s.card}>
                <Text style={s.cardHeading}>{t('cashDrawer')}</Text>
                <Row label={t('cashTakenIn')} value={`₹${inr(data.cash.in)}`} />
                <Row label={t('cashPaidOut')} value={`−₹${inr(data.cash.out)}`} />
                <View style={s.divider} />
                <Row label={t('shouldBeInDrawer')} value={`₹${inr(data.cash.expectedInDrawer)}`} strong />
                <Text style={s.note}>{t('drawerNote')}</Text>
              </View>

              {/* GST */}
              <View style={s.card}>
                <Text style={s.cardHeading}>GST</Text>
                <Row label={t('gstCollected')} value={`₹${inr(data.sales.gstCollected)}`} />
                <Row label={t('gstPaidOnStock')} value={`₹${inr(data.purchases.gstPaid)}`} />
                <View style={s.divider} />
                <Row
                  label={data.gstPosition >= 0 ? t('gstToClaim') : t('gstToPay')}
                  value={`₹${inr(Math.abs(data.gstPosition))}`}
                  strong
                />
              </View>
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function Row({ label, value, strong, warn }: {
  label: string; value: string; strong?: boolean; warn?: boolean;
}) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, strong && s.rowStrong]}>{label}</Text>
      <Text style={[s.rowValue, strong && s.rowStrong, warn && { color: COLORS.warning }]}>
        {value}
      </Text>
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

  dateRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: SPACING.lg, paddingVertical: SPACING.md, backgroundColor: COLORS.white,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  dateBtn: {
    width: 36, height: 36, borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.primaryBg, alignItems: 'center', justifyContent: 'center',
  },
  dateBtnOff: { opacity: 0.35 },
  dateBtnText: { fontSize: FONT_SIZE.lg, color: COLORS.primary, fontWeight: '800', marginTop: -2 },
  dateText: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.dark, minWidth: 120, textAlign: 'center' },

  headline: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg, borderWidth: 2,
    padding: SPACING.xl, alignItems: 'center', marginBottom: SPACING.lg, ...SHADOWS.sm,
  },
  headlineLabel: { fontSize: FONT_SIZE.sm, color: COLORS.muted, fontWeight: '700' },
  headlineValue: { fontSize: FONT_SIZE.display, fontWeight: '800', marginTop: 4 },
  headlineSub: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: 4 },

  warnCard: {
    backgroundColor: COLORS.warningBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  warnText: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  warnLink: { fontSize: FONT_SIZE.sm, color: COLORS.primaryDark, fontWeight: '800', marginTop: SPACING.sm },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg, ...SHADOWS.sm,
  },
  cardHeading: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.muted,
    letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: SPACING.md,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  rowLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium, flex: 1 },
  rowValue: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  rowStrong: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  divider: { height: 1, backgroundColor: COLORS.borderLight, marginVertical: SPACING.sm },
  note: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: SPACING.md, lineHeight: 16 },
  empty: { fontSize: FONT_SIZE.sm, color: COLORS.muted },
  error: {
    fontSize: FONT_SIZE.sm, color: COLORS.danger, marginBottom: SPACING.lg, fontWeight: '600',
  },
});
