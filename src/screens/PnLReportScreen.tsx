import React, { useEffect, useState } from 'react';
import { useMonthLabel } from '../components/MonthNavigator';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { expenseService } from '../services/expenseService';
import { invoiceService } from '../services/invoiceService';
import { wastageService } from '../services/wastageService';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { expenseCategoryKey, expenseCategoryFallback } from '../constants/expenseCategories';
import { todayISO, currentMonthISO } from '../utils/date';
import { haptics } from '../utils/haptics';

function prevMonth(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 2);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function nextMonth(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function PnLReportScreen() {
  const monthLabel = useMonthLabel();
  const { t } = useLanguage();
  const { user } = useSelector((s: RootState) => s.auth);
  const [month, setMonth] = useState(() => currentMonthISO());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [revenue, setRevenue] = useState(0);
  const [expenses, setExpenses] = useState(0);
  const [expenseBreakdown, setExpenseBreakdown] = useState<Record<string, number>>({});
  const [wastage, setWastage] = useState(0);
  const [tradingDays, setTradingDays] = useState(0);
  const [invoiceCount, setInvoiceCount] = useState(0);
  const [costOfGoods, setCostOfGoods] = useState(0);
  const [costCoverage, setCostCoverage] = useState({ lines: 0, priced: 0 });

  const load = async () => {
    setLoading(true);
    try {
      const [analytics, expList, wastageList] = await Promise.all([
        // The selected month, not a rolling window — every month used to show
        // the same revenue and report count while the expenses beneath
        // them changed
        invoiceService.analytics({ month }),
        expenseService.getExpenses({ month }),
        wastageService.getWastageLogs({ month }),
      ]);

      const rev = analytics?.summary?.totalRevenue || 0;
      setRevenue(rev);
      setInvoiceCount(analytics?.summary?.invoiceCount || 0);
      setTradingDays(analytics?.summary?.tradingDays || 0);
      setCostOfGoods(analytics?.summary?.costOfGoods || 0);
      setCostCoverage(analytics?.summary?.costCoverage || { lines: 0, priced: 0 });

      const expTotal = expList.reduce((s: number, e: any) => s + (e.amount || 0), 0);
      setExpenses(expTotal);

      const breakdown: Record<string, number> = {};
      expList.forEach((e: any) => { breakdown[e.category] = (breakdown[e.category] || 0) + e.amount; });
      setExpenseBreakdown(breakdown);

      const wastTotal = wastageList.reduce((s: number, w: any) => s + (w.totalEstimatedLoss || 0), 0);
      setWastage(wastTotal);
    } catch (err) {
      console.error('PnL load error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [month]);

  /**
   * Cost of goods belongs in here.
   *
   * This read `revenue - expenses - wastage` and called it profit, with the
   * cost of the stock sold left out entirely — because nothing recorded what
   * stock cost until purchases existed. On a quarter margin that overstated
   * profit about fourfold, and it is the number an owner decides to hire or
   * restock on.
   */
  const grossProfit = revenue - costOfGoods;
  const profit = grossProfit - expenses - wastage;
  const margin = revenue > 0 ? ((profit / revenue) * 100).toFixed(1) : '0';
  // A margin drawn from half-costed lines misleads more than no margin does.
  const costGap = costCoverage.lines > 0 && costCoverage.priced < costCoverage.lines;

  const PnLRow = ({ label, value, color, bold }: { label: string; value: number; color: string; bold?: boolean }) => (
    <View style={[styles.pnlRow, bold && styles.pnlRowBold]}>
      <Text style={[styles.pnlLabel, bold && styles.pnlLabelBold]}>{label}</Text>
      <Text style={[styles.pnlValue, { color }, bold && styles.pnlValueBold]}>
        {value < 0 ? '-' : ''}₹{Math.abs(value).toLocaleString('en-IN')}
      </Text>
    </View>
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { haptics.light(); setRefreshing(true); load(); }} tintColor={COLORS.primaryLight} />}
    >
      {/* Month picker */}
      <View style={styles.monthPicker}>
        <TouchableOpacity onPress={() => { haptics.selection(); setMonth(prevMonth(month)); }}>
          <Text style={styles.monthArrow}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.monthLabel}>{monthLabel(month)}</Text>
        <TouchableOpacity
          onPress={() => { haptics.selection(); setMonth(nextMonth(month)); }}
          disabled={month >= currentMonthISO()}
        >
          <Text style={[styles.monthArrow, month >= currentMonthISO() && styles.arrowDisabled]}>›</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>
      ) : (
        <>
          {/* Profit headline card */}
          <View style={[styles.headlineCard, { borderColor: profit >= 0 ? COLORS.success : COLORS.danger }]}>
            <Text style={styles.headlineSub}>{t('netProfit')}</Text>
            <Text style={[styles.headlineAmount, { color: profit >= 0 ? COLORS.success : COLORS.danger }]}>
              {profit < 0 ? '-' : ''}₹{Math.abs(profit).toLocaleString('en-IN')}
            </Text>
            <Text style={styles.headlineMargin}>Margin: {margin}%</Text>
          </View>

          {/* KPI row */}
          <View style={styles.kpiRow}>
            <KpiCard label={t('revenueTotal')} value={`₹${revenue.toLocaleString('en-IN')}`} icon="💰" color={COLORS.success} />
            <KpiCard label={t('screenExpenses')} value={`₹${expenses.toLocaleString('en-IN')}`} icon="💸" color={COLORS.danger} />
            <KpiCard label={t('billsTotal')} value={String(invoiceCount)} icon="🧾" color={COLORS.primary} />
            <KpiCard label={t('tradingDays')} value={String(tradingDays)} icon="🗓️" color={COLORS.info} />
          </View>

          {/* P&L Statement */}
          <View style={styles.pnlCard}>
            <Text style={styles.cardTitle}>{t('pnlStatement')}</Text>

            <PnLRow label={t('totalRevenue')} value={revenue} color={COLORS.success} />
            <PnLRow label={t('costOfGoodsSold')} value={-costOfGoods} color={COLORS.danger} />
            <PnLRow
              label={t('grossProfit')}
              value={grossProfit}
              color={grossProfit >= 0 ? COLORS.success : COLORS.danger}
              bold
            />
            <View style={styles.divider} />

            <Text style={styles.subheading}>{t('screenExpenses')}</Text>
            {Object.entries(expenseBreakdown).map(([cat, amt]) => (
              <PnLRow key={cat} label={`  ${(() => { const k = expenseCategoryKey(cat); return k ? t(k) : expenseCategoryFallback(cat); })()}`} value={-amt} color={COLORS.danger} />
            ))}
            {Object.keys(expenseBreakdown).length === 0 && (
              <Text style={styles.noData}>{t('noExpenses')}</Text>
            )}
            <PnLRow label={t('totalExpenses')} value={-expenses} color={COLORS.danger} bold />

            {wastage > 0 && (
              <>
                <View style={styles.divider} />
                <PnLRow label={t('wastageLoss')} value={-wastage} color={COLORS.warning} />
              </>
            )}

            <View style={styles.divider} />
            <PnLRow label={t('netProfitLoss')} value={profit} color={profit >= 0 ? COLORS.success : COLORS.danger} bold />
            {costGap && (
              <Text style={styles.costWarning}>
                {costCoverage.priced} {t('of')} {costCoverage.lines} {t('linesHaveACost')}
              </Text>
            )}
          </View>

          <Text style={styles.disclaimer}>
            * Expense data from logged entries only. Wastage loss based on admin estimates.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

function KpiCard({ label, value, icon, color }: any) {
  return (
    <View style={styles.kpiCard}>
      <Text style={{ fontSize: 20 }}>{icon}</Text>
      {/* A shop with a very large month should scale the figure down rather
          than hyphenate it across lines */}
      <Text style={[styles.kpiValue, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <Text style={styles.kpiLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  content: { paddingBottom: 40 },
  center: { paddingVertical: 60, alignItems: 'center' },

  monthPicker: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    padding: SPACING.xl, backgroundColor: COLORS.white,
    borderBottomWidth: 1, borderBottomColor: COLORS.border, gap: SPACING.xl,
  },
  monthArrow: { fontSize: 28, color: COLORS.primary, fontWeight: '700', paddingHorizontal: SPACING.md },
  arrowDisabled: { color: COLORS.border },
  monthLabel: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.black, minWidth: 160, textAlign: 'center' },

  headlineCard: {
    margin: SPACING.xl, borderRadius: BORDER_RADIUS.lg, padding: SPACING.xl,
    backgroundColor: COLORS.white, alignItems: 'center',
    borderWidth: 2, ...SHADOWS.md,
  },
  headlineSub: { fontSize: FONT_SIZE.sm, color: COLORS.muted, fontWeight: '600' },
  headlineAmount: { fontSize: 44, fontWeight: '900', marginTop: 4 },
  headlineMargin: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: 4 },

  // Five tiles across a phone left each one about 60pt wide, so "₹18,555" broke
  // across three lines and "Reports" lost its last letter. They wrap into rows
  // of three instead, which fits the widest figure a shop produces.
  kpiRow: {
    flexDirection: 'row', flexWrap: 'wrap',
    paddingHorizontal: SPACING.xl, gap: SPACING.sm, marginBottom: SPACING.xl,
  },
  kpiCard: {
    // Three per row, with the two gaps between them accounted for
    flexGrow: 1, flexBasis: '30%', minWidth: 96,
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border,
  },
  kpiValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', marginTop: 4 },
  kpiLabel: { fontSize: 10, color: COLORS.muted, marginTop: 2 },

  pnlCard: {
    marginHorizontal: SPACING.xl, backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xl, borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.sm,
  },
  cardTitle: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black, marginBottom: SPACING.lg },
  subheading: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.muted, marginTop: SPACING.md, marginBottom: SPACING.sm, letterSpacing: 0.5 },
  costWarning: {
    fontSize: 11, color: '#B26B00', fontWeight: '600',
    marginTop: 8, lineHeight: 15,
  },
  pnlRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  pnlRowBold: { paddingTop: SPACING.sm },
  pnlLabel: { fontSize: FONT_SIZE.md, color: COLORS.dark },
  pnlLabelBold: { fontWeight: '700', color: COLORS.black },
  pnlValue: { fontSize: FONT_SIZE.md, fontWeight: '600' },
  pnlValueBold: { fontSize: FONT_SIZE.lg, fontWeight: '800' },
  divider: { height: 1, backgroundColor: COLORS.borderLight, marginVertical: SPACING.sm },
  noData: { fontSize: FONT_SIZE.sm, color: COLORS.muted, paddingVertical: 8 },

  disclaimer: {
    fontSize: 11, color: COLORS.muted, textAlign: 'center',
    marginHorizontal: SPACING.xl, marginTop: SPACING.lg,
  },
});
