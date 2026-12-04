import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, Image,
  RefreshControl, Dimensions, ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LineChart } from 'react-native-chart-kit';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import { BRAND, COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { invoiceService } from '../services/invoiceService';
import { notificationService } from '../services/notificationService';
import { aiService } from '../services/aiService';
import { fetchCatalog } from '../store/slices/catalogSlice';
import { AnalyticsSummary, Invoice } from '../types';
import { inr } from '../utils/invoiceTotals';
import { todayISO } from '../utils/date';
import { haptics } from '../utils/haptics';
import { useLanguage } from '../i18n';
import type { TranslationKey } from '../i18n/translations';

const { width } = Dimensions.get('window');
const chartWidth = width - SPACING.xl * 2 - 8;

const chartConfig = {
  backgroundColor: COLORS.white,
  backgroundGradientFrom: COLORS.white,
  backgroundGradientTo: COLORS.white,
  decimalPlaces: 0,
  color: (opacity = 1) => `rgba(193, 123, 47, ${opacity})`,
  labelColor: () => COLORS.medium,
  strokeWidth: 2,
  propsForDots: { r: '4', strokeWidth: '2', stroke: COLORS.primaryDark },
};

const EMPTY_CHART = { labels: ['—', '—'], datasets: [{ data: [0, 0] }] };

// Labels are keys, resolved at render: a module-level constant is built once,
// before any language is chosen, so a baked string would never switch.
const QUICK_ACTIONS: { labelKey: TranslationKey; icon: string; screen: string }[] = [
  { labelKey: 'qaNewSale', icon: '🧾', screen: 'CounterSale' },
  { labelKey: 'qaBills', icon: '📒', screen: 'InvoiceList' },
  // Day close sits high up: it is the screen that answers "did today go well",
  // and it is the first one in the app that can, now that cost of goods exists.
  { labelKey: 'qaDayClose', icon: '🧾', screen: 'DayClose' },
  { labelKey: 'qaPurchases', icon: '🚛', screen: 'Purchases' },
  { labelKey: 'qaCustomers', icon: '🤝', screen: 'CustomerLedger' },
  { labelKey: 'qaCatalogue', icon: '🔩', screen: 'ProductCatalog' },  // products and their stock
  { labelKey: 'qaReorder', icon: '📋', screen: 'ReorderList' },
  { labelKey: 'qaExpenses', icon: '💸', screen: 'ExpenseTracker' },
  { labelKey: 'qaDamages', icon: '🔧', screen: 'WastageLog' },
  { labelKey: 'qaAnalytics', icon: '📈', screen: 'Analytics' },
  { labelKey: 'qaPnl', icon: '🧮', screen: 'PnLReport' },
  { labelKey: 'qaGstReturn', icon: '📄', screen: 'GstReturn' },
  { labelKey: 'qaEmployees', icon: '👥', screen: 'Employees' },
  { labelKey: 'qaAttendance', icon: '🗓️', screen: 'Attendance' },
  { labelKey: 'qaPayroll', icon: '💰', screen: 'Payroll' },
  { labelKey: 'qaShop', icon: '🏪', screen: 'ShopManagement' },
];
function greetingKeyFor(hour: number): TranslationKey {
  if (hour < 12) return 'goodMorning';
  if (hour < 17) return 'goodAfternoon';
  return 'goodEvening';
}

export default function DashboardScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const { user } = useSelector((s: RootState) => s.auth);
  const { t } = useLanguage();
  const dispatch = useDispatch<AppDispatch>();

  const [period, setPeriod] = useState<7 | 30>(7);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [today, setToday] = useState<{ invoiceCount: number; invoicedTotal: number } | null>(null);
  const [recent, setRecent] = useState<Invoice[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [dailyTip, setDailyTip] = useState<string | null>(null);
  const [inventoryAlert, setInventoryAlert] = useState<{
    alert: string;
    lowStockCount: number;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(true);

  const shopId = user?.shopId;

  const loadData = useCallback(async () => {
    try {
      const [summary, daySummary, bills] = await Promise.all([
        invoiceService.analytics({ shopId, days: period }),
        invoiceService.summary({ shopId, date: todayISO() }),
        invoiceService.list({ shopId, date: todayISO(), limit: 5 }),
      ]);
      setAnalytics(summary);
      setToday({ invoiceCount: daySummary.invoiceCount, invoicedTotal: daySummary.invoicedTotal });
      setRecent(bills);
      setLoadFailed(false);
    } catch {
      // Keep whatever is already on screen — a dropped connection should not
      // blank the dashboard mid-trade.
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, [shopId, period]);

  const loadUnreadCount = useCallback(async () => {
    try {
      const { unreadCount: unread } = await notificationService.getNotifications();
      setUnreadCount(unread ?? 0);
    } catch {
      // The badge is a nicety; a failure here is not worth surfacing.
    }
  }, []);

  const loadAiInsights = useCallback(async () => {
    setAiLoading(true);
    const [tip, alert] = await Promise.allSettled([
      aiService.getDailyTip(shopId),
      aiService.getInventoryAlert(shopId),
    ]);
    if (tip.status === 'fulfilled') setDailyTip(tip.value);
    if (alert.status === 'fulfilled') setInventoryAlert(alert.value);
    setAiLoading(false);
  }, [shopId]);

  useEffect(() => { setIsLoading(true); loadData(); }, [loadData]);
  useEffect(() => { loadUnreadCount(); loadAiInsights(); }, [loadUnreadCount, loadAiInsights]);
  useEffect(() => { if (shopId) dispatch(fetchCatalog(shopId)); }, [dispatch, shopId]);
  useEffect(() => navigation.addListener('focus', () => {
    loadData();
    loadUnreadCount();
  }), [navigation, loadData, loadUnreadCount]);

  const summary = analytics?.summary;
  const daily = analytics?.daily ?? [];

  const chart = (() => {
    if (daily.length < 2) return EMPTY_CHART;
    const slice = daily.slice(-7);
    return {
      labels: slice.map((d) => new Date(d._id)
        .toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })),
      datasets: [{ data: slice.map((d) => Math.round(d.revenue)) }],
    };
  })();

  const avgPerDay = summary && summary.tradingDays > 0
    ? summary.totalRevenue / summary.tradingDays
    : 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + SPACING.md }]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => { haptics.light(); setRefreshing(true); loadData(); loadUnreadCount(); }}
          tintColor={COLORS.primaryLight}
        />
      }
    >
      {/* Header */}
      <View style={styles.header}>
        {/* Whoever is signed in, not the app's own logo — the logo is on the
            icon they just tapped and on the login screen behind them, and this
            is the one place the shop can see which account is at the till.
            Falls back to the initial, the same as Settings does, because a
            photo is optional and a blank circle says nothing. */}
        {user?.profilePhoto ? (
          <Image source={{ uri: user.profilePhoto }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarInitial}>
              {user?.name?.trim()?.charAt(0)?.toUpperCase() || 'U'}
            </Text>
          </View>
        )}
        <View style={{ flex: 1, marginLeft: SPACING.md }}>
          <Text style={styles.greeting}>{t(greetingKeyFor(new Date().getHours()))}</Text>
          <Text style={styles.shopName}>{user?.shopName || BRAND.name}</Text>
        </View>
        <TouchableOpacity
          style={styles.bell}
          onPress={() => { haptics.light(); navigation.navigate('Notifications'); }}
        >
          <Text style={styles.bellIcon}>🔔</Text>
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* Today */}
      <TouchableOpacity
        style={styles.todayCard}
        activeOpacity={0.85}
        onPress={() => { haptics.medium(); navigation.navigate('CounterSale'); }}
      >
        <Text style={styles.todayLabel}>{t('todayCaps')}</Text>
        <Text style={styles.todayAmount}>₹{inr(today?.invoicedTotal ?? 0)}</Text>
        <Text style={styles.todaySub}>
          {today?.invoiceCount ?? 0} bill{(today?.invoiceCount ?? 0) === 1 ? '' : 's'} raised · tap to sell
        </Text>
      </TouchableOpacity>

      {loadFailed && (
        <TouchableOpacity
          style={styles.loadError}
          onPress={() => { haptics.light(); setIsLoading(true); loadData(); }}
        >
          <Text style={styles.loadErrorText}>
            ⚠️  Could not reach the server{analytics ? ' — showing the last figures' : ''}.
          </Text>
          <Text style={styles.loadErrorAction}>{t('tapToRetry')}</Text>
        </TouchableOpacity>
      )}

      {/* Period toggle */}
      <View style={styles.periodRow}>
        {([7, 30] as const).map((days) => (
          <TouchableOpacity
            key={days}
            style={[styles.periodBtn, period === days && styles.periodBtnActive]}
            onPress={() => { haptics.selection(); setPeriod(days); }}
          >
            <Text style={[styles.periodText, period === days && styles.periodTextActive]}>
              {days} days
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading && !analytics ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginVertical: SPACING.xxl }} />
      ) : (
        <>
          {/* KPIs */}
          <View style={styles.kpiGrid}>
            <KpiCard
              label={t('billed')}
              value={`₹${inr(summary?.totalRevenue ?? 0)}`}
              sub={`${summary?.invoiceCount ?? 0} bills`}
              icon="🧾"
              color={COLORS.primaryLight}
            />
            <KpiCard
              label={t('averageBill')}
              value={`₹${inr(summary?.avgInvoiceValue ?? 0)}`}
              sub={`₹${inr(avgPerDay)} a day`}
              icon="📈"
              color={COLORS.success}
            />
            <KpiCard
              label={t('discountsGiven')}
              value={`₹${inr(summary?.discountTotal ?? 0)}`}
              sub={t('offTheBills')}
              icon="🏷️"
              color={COLORS.warning}
            />
            <KpiCard
              label={t('gstCollected')}
              value={`₹${inr(summary?.gstCollected ?? 0)}`}
              sub="on bills raised"
              icon="🧮"
              color={COLORS.info}
            />
            {/* A balance, not a flow: this is everything still owed, whenever
                it was billed, so it does not move with the date window. */}
            {(summary?.creditOutstanding ?? 0) > 0 && (
              <KpiCard
                label={t('udhaarDue')}
                value={`₹${inr(summary?.creditOutstanding ?? 0)}`}
                sub={`${summary?.billsOwing ?? 0} bills`}
                icon="📒"
                color={COLORS.danger}
              />
            )}
          </View>

          {/* AI cards */}
          {(dailyTip || inventoryAlert || aiLoading) && (
            <View style={styles.aiRow}>
              <View style={[styles.aiCard, { backgroundColor: COLORS.primaryBg }]}>
                <View style={styles.aiCardHeader}>
                  <Text style={styles.aiCardIcon}>💡</Text>
                  <Text style={[styles.aiCardTitle, { color: COLORS.primaryDark }]}>{t('todaysTip')}</Text>
                  {aiLoading && !dailyTip && (
                    <ActivityIndicator size="small" color={COLORS.primary} style={{ marginLeft: 'auto' }} />
                  )}
                </View>
                {!!dailyTip && (
                  <Text style={[styles.aiCardText, { color: COLORS.primaryDark }]}>{dailyTip}</Text>
                )}
              </View>

              <View style={[styles.aiCard, { backgroundColor: '#FDF6E3' }]}>
                <View style={styles.aiCardHeader}>
                  <Text style={styles.aiCardIcon}>📦</Text>
                  <Text style={[styles.aiCardTitle, { color: '#7A5C00' }]}>{t('stockFilter')}</Text>
                  {aiLoading && !inventoryAlert && (
                    <ActivityIndicator size="small" color="#D4A017" style={{ marginLeft: 'auto' }} />
                  )}
                </View>
                {!!inventoryAlert && (
                  <>
                    <Text style={[styles.aiCardText, { color: '#5C4000' }]}>{inventoryAlert.alert}</Text>
                    {inventoryAlert.lowStockCount > 0 && (
                      <TouchableOpacity
                        style={styles.aiInventoryBadge}
                        onPress={() => {
                          haptics.light();
                          // the reorder list is where a low-stock warning leads now
                          navigation.navigate('ReorderList');
                        }}
                      >
                        <Text style={styles.aiInventoryBadgeText}>
                          {inventoryAlert.lowStockCount} line
                          {inventoryAlert.lowStockCount === 1 ? '' : 's'} to reorder
                        </Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
              </View>
            </View>
          )}

          {/* Revenue chart */}
          {daily.length >= 2 && (
            <View style={styles.chartCard}>
              <Text style={styles.chartTitle}>{t('chartBilledDaily')}</Text>
              <LineChart
                data={chart}
                width={chartWidth}
                height={180}
                chartConfig={chartConfig}
                bezier
                style={styles.chart}
                withInnerLines={false}
                withOuterLines={false}
              />
            </View>
          )}

          {/* Today's bills */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('todaysBills')}</Text>
              <TouchableOpacity onPress={() => { haptics.light(); navigation.navigate('InvoiceList'); }}>
                <Text style={styles.sectionLink}>{t('seeAll')}</Text>
              </TouchableOpacity>
            </View>
            {recent.length === 0 ? (
              <Text style={styles.emptyText}>{t('noBillsToday')}</Text>
            ) : (
              <View style={styles.billList}>
                {recent.map((invoice) => (
                  <TouchableOpacity
                    key={invoice.id || invoice._id}
                    style={styles.billRow}
                    onPress={() => {
                      haptics.light();
                      navigation.navigate('InvoiceDetail', { invoiceId: invoice.id || invoice._id });
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.billNo}>{invoice.invoiceNo}</Text>
                      <Text style={styles.billCustomer} numberOfLines={1}>
                        {invoice.customer?.name || 'Cash Customer'}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.billAmount}>₹{inr(invoice.grandTotal)}</Text>
                      {invoice.balanceDue > 0 && (
                        <Text style={styles.billDue}>₹{inr(invoice.balanceDue)} {t('stillDue')}</Text>
                      )}
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          {/* Top sellers */}
          {(analytics?.topProducts?.length ?? 0) > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('topSellingLines')}</Text>
              <View style={styles.billList}>
                {analytics!.topProducts.slice(0, 5).map((product, i) => (
                  <View key={product.sku} style={styles.billRow}>
                    <Text style={[styles.rank, i === 0 && { color: COLORS.primary }]}>
                      {i === 0 ? '🥇' : `#${i + 1}`}
                    </Text>
                    <View style={{ flex: 1, marginLeft: SPACING.sm }}>
                      <Text style={styles.billCustomer}>{product.name}</Text>
                      <Text style={styles.billNo}>{product.sku}</Text>
                    </View>
                    <Text style={styles.billAmount}>₹{inr(product.revenue)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </>
      )}

      {/* Quick actions */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{t('quickActions')}</Text>
        <View style={styles.actionGrid}>
          {QUICK_ACTIONS.map((action) => (
            <TouchableOpacity
              key={action.screen}
              style={styles.actionCard}
              onPress={() => { haptics.light(); navigation.navigate(action.screen); }}
            >
              <Text style={styles.actionIcon}>{action.icon}</Text>
              <Text style={styles.actionLabel}>{t(action.labelKey)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={{ height: insets.bottom + SPACING.xl }} />
    </ScrollView>
  );
}

function KpiCard({ label, value, sub, icon, color }: {
  label: string; value: string; sub: string; icon: string; color: string;
}) {
  return (
    <View style={[styles.kpiCard, { borderLeftColor: color }]}>
      <Text style={styles.kpiIcon}>{icon}</Text>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiSub}>{sub}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  content: { padding: SPACING.lg },

  header: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.lg },
  avatar: {
    width: 48, height: 48, borderRadius: 24,
    borderWidth: 2, borderColor: COLORS.primaryLight,
    backgroundColor: COLORS.primaryBg,
  },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.primaryDark },
  greeting: { fontSize: FONT_SIZE.sm, color: COLORS.medium },
  shopName: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  bell: { padding: SPACING.sm },
  bellIcon: { fontSize: 22 },
  badge: {
    position: 'absolute', top: 2, right: 2, minWidth: 18, height: 18,
    borderRadius: 9, backgroundColor: COLORS.danger,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
  },
  badgeText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },

  todayCard: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, ...SHADOWS.md,
  },
  todayLabel: {
    color: COLORS.primaryBg, fontSize: FONT_SIZE.xs, fontWeight: '700', letterSpacing: 1.4,
  },
  todayAmount: {
    color: COLORS.white, fontSize: FONT_SIZE.display, fontWeight: '800', marginTop: 2,
  },
  todaySub: { color: COLORS.primaryBg, fontSize: FONT_SIZE.sm, marginTop: 2 },

  loadError: {
    marginTop: SPACING.md, padding: SPACING.md,
    backgroundColor: COLORS.warningBg, borderRadius: BORDER_RADIUS.md,
  },
  loadErrorText: { color: COLORS.warning, fontSize: FONT_SIZE.sm, fontWeight: '600' },
  loadErrorAction: { color: COLORS.warning, fontSize: FONT_SIZE.xs, marginTop: 2 },

  periodRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
  periodBtn: {
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.white,
    borderWidth: 1, borderColor: COLORS.border,
  },
  periodBtnActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  periodText: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.medium },
  periodTextActive: { color: COLORS.white },

  kpiGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, marginTop: SPACING.lg,
  },
  kpiCard: {
    flexGrow: 1, flexBasis: '45%', backgroundColor: COLORS.white,
    borderRadius: BORDER_RADIUS.lg, padding: SPACING.md,
    borderLeftWidth: 4, ...SHADOWS.sm,
  },
  kpiIcon: { fontSize: 18 },
  kpiValue: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black, marginTop: 4 },
  kpiLabel: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  kpiSub: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  aiRow: { gap: SPACING.md, marginTop: SPACING.lg },
  aiCard: { borderRadius: BORDER_RADIUS.lg, padding: SPACING.md },
  aiCardHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  aiCardIcon: { fontSize: 16 },
  aiCardTitle: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase',
  },
  aiCardText: { fontSize: FONT_SIZE.sm, lineHeight: 19, marginTop: SPACING.sm },
  aiInventoryBadge: {
    alignSelf: 'flex-start', marginTop: SPACING.sm,
    backgroundColor: '#D4A017', paddingHorizontal: SPACING.md, paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  aiInventoryBadgeText: { color: COLORS.white, fontSize: FONT_SIZE.xs, fontWeight: '700' },

  chartCard: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginTop: SPACING.lg, ...SHADOWS.sm,
  },
  chartTitle: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.dark },
  chart: { marginTop: SPACING.sm, borderRadius: BORDER_RADIUS.md },

  section: { marginTop: SPACING.xl },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },
  sectionLink: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.primary },
  emptyText: { color: COLORS.muted, fontSize: FONT_SIZE.sm, marginTop: SPACING.md },

  billList: {
    marginTop: SPACING.md, backgroundColor: COLORS.white,
    borderRadius: BORDER_RADIUS.lg, overflow: 'hidden', ...SHADOWS.sm,
  },
  billRow: {
    flexDirection: 'row', alignItems: 'center', padding: SPACING.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  billNo: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  billCustomer: { fontSize: FONT_SIZE.md, color: COLORS.black, fontWeight: '600' },
  billAmount: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  billDue: { fontSize: FONT_SIZE.xs, color: COLORS.warning, fontWeight: '700' },
  rank: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.muted, width: 28 },

  actionGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, marginTop: SPACING.md,
  },
  actionCard: {
    flexGrow: 1, flexBasis: '28%', backgroundColor: COLORS.white,
    borderRadius: BORDER_RADIUS.lg, paddingVertical: SPACING.lg,
    alignItems: 'center', ...SHADOWS.sm,
  },
  actionIcon: { fontSize: 24 },
  actionLabel: {
    fontSize: FONT_SIZE.xs, color: COLORS.dark, fontWeight: '600',
    marginTop: SPACING.sm, textAlign: 'center',
  },
});
