import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  TextInput, ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { invoiceService } from '../services/invoiceService';
import { Invoice } from '../types';
import { inr } from '../utils/invoiceTotals';
import { todayISO } from '../utils/date';
import { apiErrorMessage } from '../utils/apiError';
import { haptics } from '../utils/haptics';

type Range = 'today' | 'month' | 'due';

// Udhaar is a payment mode at the counter, so these are written as well as
// read. Each gets a colour of its own: what is still owed must not look like
// what has been collected.
const STATUS_STYLE: Record<Invoice['status'], { label: string; bg: string; fg: string }> = {
  paid: { label: 'Paid', bg: COLORS.successBg, fg: COLORS.success },
  partial: { label: 'Part paid', bg: COLORS.warningBg, fg: COLORS.warning },
  credit: { label: 'Udhaar', bg: COLORS.infoBg, fg: COLORS.info },
  cancelled: { label: 'Cancelled', bg: COLORS.dangerBg, fg: COLORS.danger },
};

function InvoiceRow({ invoice, onPress }: { invoice: Invoice; onPress: () => void }) {
  const { t } = useLanguage();
  const badge = STATUS_STYLE[invoice.status] ?? STATUS_STYLE.paid;
  const cancelled = invoice.status === 'cancelled';
  return (
    <TouchableOpacity style={s.row} onPress={onPress} activeOpacity={0.7}>
      <View style={{ flex: 1 }}>
        <Text style={[s.rowNo, cancelled && s.struck]}>{invoice.invoiceNo}</Text>
        <Text style={s.rowCustomer} numberOfLines={1}>
          {invoice.customer?.name || 'Cash Customer'}
          {invoice.customer?.phone ? ` · ${invoice.customer.phone}` : ''}
        </Text>
        <Text style={s.rowMeta}>
          {invoice.date} · {invoice.items?.length || 0} item
          {(invoice.items?.length || 0) === 1 ? '' : 's'}
        </Text>
      </View>
      <View style={s.rowRight}>
        <Text style={[s.rowAmount, cancelled && s.struck]}>₹{inr(invoice.grandTotal)}</Text>
        <View style={[s.badge, { backgroundColor: badge.bg }]}>
          <Text style={[s.badgeText, { color: badge.fg }]}>{badge.label}</Text>
        </View>
        {invoice.balanceDue > 0 && !cancelled && (
          <Text style={s.rowDue}>₹{inr(invoice.balanceDue)} {t('stillDue')}</Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

export default function InvoiceListScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);

  const [range, setRange] = useState<Range>('today');
  const [search, setSearch] = useState('');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const today = todayISO();
      const query =
        range === 'today' ? { date: today }
          : range === 'month' ? { month: today.slice(0, 7) }
            // "Due" is about money still owed, whenever the bill was raised, so
            // it deliberately ignores the date window.
            : { limit: 200 };

      const rows = await invoiceService.list({
        ...query,
        ...(search.trim() ? { q: search.trim() } : {}),
      });
      // The window query cannot express "still owed", so the filtering is done
       // here on the widest set the server will hand back.
      setInvoices(range === 'due'
        ? rows.filter((i) => i.balanceDue > 0 && i.status !== 'cancelled')
        : rows);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the bills.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range, search]);

  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(load, search ? 350 : 0); // debounce the search box
    return () => clearTimeout(timer);
  }, [load, search]);

  // Coming back from raising a bill should show it, not a stale list.
  useEffect(() => navigation.addListener('focus', load), [navigation, load]);

  const totals = useMemo(() => {
    const live = invoices.filter((i) => i.status !== 'cancelled');
    return {
      count: live.length,
      billed: live.reduce((sum, i) => sum + i.grandTotal, 0),
      discount: live.reduce((sum, i) => sum + (i.discountTotal || 0), 0),
      due: live.reduce((sum, i) => sum + (i.balanceDue || 0), 0),
    };
  }, [invoices]);

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t('billsTotal')}</Text>
      </View>

      <View style={s.summary}>
        <View style={s.summaryCell}>
          <Text style={s.summaryValue}>{totals.count}</Text>
          <Text style={s.summaryLabel}>{t('billsTotal')}</Text>
        </View>
        <View style={s.summaryDivider} />
        <View style={s.summaryCell}>
          <Text style={s.summaryValue}>₹{inr(totals.billed)}</Text>
          <Text style={s.summaryLabel}>{t('billed')}</Text>
        </View>
        <View style={s.summaryDivider} />
        <View style={s.summaryCell}>
          <Text style={[s.summaryValue, totals.discount > 0 && { color: COLORS.warning }]}>
            ₹{inr(totals.discount)}
          </Text>
          <Text style={s.summaryLabel}>{t('discountsGiven')}</Text>
        </View>
        <View style={s.summaryDivider} />
        <View style={s.summaryCell}>
          <Text style={[s.summaryValue, totals.due > 0 && { color: COLORS.warning }]}>
            ₹{inr(totals.due)}
          </Text>
          <Text style={s.summaryLabel}>{t('outstanding')}</Text>
        </View>
      </View>

      <View style={s.tabs}>
        {([['today', 'Today'], ['month', 'This month'], ['due', t('udhaar')]] as [Range, string][])
          .map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[s.tab, range === key && s.tabActive]}
              onPress={() => { haptics.selection(); setRange(key); }}
            >
              <Text style={[s.tabText, range === key && s.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
      </View>

      <TextInput
        style={s.search}
        placeholder={t('searchBills')}
        placeholderTextColor={COLORS.muted}
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
      />

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.xxl }} />
      ) : (
        <FlatList
          data={invoices}
          keyExtractor={(item) => item.id || item._id || item.invoiceNo}
          contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + 100 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { haptics.light(); setRefreshing(true); load(); }}
              tintColor={COLORS.primary}
            />
          }
          renderItem={({ item }) => (
            <InvoiceRow
              invoice={item}
              onPress={() => {
                haptics.light();
                navigation.navigate('InvoiceDetail', { invoiceId: item.id || item._id });
              }}
            />
          )}
          ListEmptyComponent={
            <Text style={s.empty}>
              {error
                || (search ? `No bill matches "${search}"`
                  : range === 'due' ? t('nothingOutstanding')
                    : 'No bills yet for this period.')}
            </Text>
          }
        />
      )}

      {!!user && (
        <TouchableOpacity
          style={[s.fab, { bottom: insets.bottom + SPACING.lg }]}
          // `fresh` tells the counter to drop any bill it is still showing;
          // without it the screen keeps the last sale's success state and the
          // FAB appears to reopen the bill you just saved.
          onPress={() => {
            haptics.medium();
            navigation.navigate('CounterSale', { fresh: Date.now() });
          }}
        >
          <Text style={s.fabText}>{t('addNewSale')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.surface },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.sm,
  },
  back: { padding: SPACING.sm, paddingHorizontal: SPACING.md },
  backText: { fontSize: 32, color: COLORS.primary, lineHeight: 34 },
  title: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.black },

  summary: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: SPACING.lg, padding: SPACING.md,
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg, ...SHADOWS.sm,
  },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, height: 28, backgroundColor: COLORS.borderLight },
  summaryValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },
  rowDue: { fontSize: FONT_SIZE.xs, color: COLORS.warning, fontWeight: '700' },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  tabs: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginTop: SPACING.md },
  tab: {
    flex: 1, paddingVertical: SPACING.sm, borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center',
  },
  tabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabText: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.medium },
  tabTextActive: { color: COLORS.white },

  search: {
    marginHorizontal: SPACING.lg, marginTop: SPACING.md,
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black,
  },

  row: {
    flexDirection: 'row', backgroundColor: COLORS.white,
    borderRadius: BORDER_RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.borderLight,
  },
  rowNo: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.primaryDark },
  rowCustomer: { fontSize: FONT_SIZE.md, color: COLORS.black, marginTop: 2 },
  rowMeta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  rowRight: { alignItems: 'flex-end', justifyContent: 'center', gap: 4 },
  rowAmount: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },
  struck: { textDecorationLine: 'line-through', color: COLORS.muted },
  badge: { paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: BORDER_RADIUS.sm },
  badgeText: { fontSize: FONT_SIZE.xs, fontWeight: '700' },

  empty: { textAlign: 'center', color: COLORS.muted, marginTop: SPACING.xxl, fontSize: FONT_SIZE.md },

  fab: {
    position: 'absolute', right: SPACING.lg,
    backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg,
    borderRadius: BORDER_RADIUS.full, ...SHADOWS.md,
  },
  fabText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
});
