import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n';
import { RootState } from '../store';
import { showAlert } from '../components/AppAlert';
import { invoiceService } from '../services/invoiceService';
import { LedgerCustomer } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { apiErrorMessage } from '../utils/apiError';
import { inr } from '../utils/invoiceTotals';

/**
 * Udhaar, as the shopkeeper thinks of it.
 *
 * A bill knows that it is owed ₹294. Nobody asks that question. The question is
 * "how much does Ramesh owe", and until this screen the app could not answer
 * it — which is why udhaar past a dozen debts went back into a paper notebook
 * however good the per-bill record was.
 *
 * Customers are grouped by phone number because that is the one thing a walk-in
 * reliably gives. Someone billed without a number is grouped by name instead:
 * imperfect, but it keeps them on one line rather than one line per bill.
 */
export default function CustomerLedgerScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);

  const [customers, setCustomers] = useState<LedgerCustomer[]>([]);
  const [totalOutstanding, setTotalOutstanding] = useState(0);
  const [owingOnly, setOwingOnly] = useState(true);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await invoiceService.customers({ shopId: user?.shopId, owing: owingOnly });
      setCustomers(data.customers);
      setTotalOutstanding(data.totalOutstanding);
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the customer list.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.shopId, owingOnly]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  const remind = async (customer: LedgerCustomer) => {
    haptics.medium();
    const how = await invoiceService.remindOnWhatsApp(
      { name: customer.name, phone: customer.phone, outstanding: customer.outstanding },
      user?.shopName,
    );
    if (how === 'shared') {
      // No WhatsApp, or a number it cannot use — the share sheet already opened,
      // so this only explains why it was not the one-tap path.
      showAlert({
        title: t('openedShareSheet'),
        message: t('noWhatsappForNumber'),
      });
    }
  };

  const visible = search.trim()
    ? customers.filter((c) => {
      const q = search.trim().toLowerCase();
      return c.name.toLowerCase().includes(q) || c.phone.includes(q);
    })
    : customers;

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t('screenCustomers')}</Text>
      </View>

      <View style={s.summary}>
        <Text style={[s.summaryValue, totalOutstanding > 0 && { color: COLORS.warning }]}>
          ₹{inr(totalOutstanding)}
        </Text>
        <Text style={s.summaryLabel}>
          {t('outstanding')} · {customers.filter((c) => c.outstanding > 0).length} {t('customers')}
        </Text>
      </View>

      <View style={s.tabs}>
        {([[true, t('owingOnly')], [false, t('everyone')]] as [boolean, string][])
          .map(([key, label]) => (
            <TouchableOpacity
              key={String(key)}
              style={[s.tab, owingOnly === key && s.tabActive]}
              onPress={() => { haptics.selection(); setOwingOnly(key); }}
            >
              <Text style={[s.tabText, owingOnly === key && s.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
      </View>

      <TextInput
        style={s.search}
        placeholder={t('searchNameOrPhone')}
        placeholderTextColor={COLORS.muted}
        value={search}
        onChangeText={setSearch}
      />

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

          {visible.length === 0 ? (
            <Text style={s.empty}>
              {search ? `${t('nothingMatches')} "${search}"`
                : owingOnly ? t('nothingOutstanding') : t('noCustomersYet')}
            </Text>
          ) : visible.map((customer) => (
            <View key={customer.key} style={s.card}>
              <View style={s.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{customer.name}</Text>
                  {!!customer.phone && <Text style={s.phone}>{customer.phone}</Text>}
                  <Text style={s.meta}>
                    {customer.bills} {customer.bills === 1 ? t('bill') : t('bills')}
                    {` · ₹${inr(customer.billed)} ${t('lifetime')}`}
                  </Text>
                  <Text style={s.meta}>{t('lastBill')} {customer.lastBill}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {customer.outstanding > 0 ? (
                    <>
                      <Text style={s.owed}>₹{inr(customer.outstanding)}</Text>
                      <Text style={s.owedLabel}>{t('stillDue')}</Text>
                    </>
                  ) : (
                    <Text style={s.settled}>{t('settled')}</Text>
                  )}
                </View>
              </View>

              <View style={s.actions}>
                <TouchableOpacity
                  style={s.action}
                  onPress={() => {
                    haptics.light();
                    navigation.navigate('CustomerBills', { customerKey: customer.key, name: customer.name });
                  }}
                >
                  <Text style={s.actionText}>{t('seeBills')}</Text>
                </TouchableOpacity>
                {customer.outstanding > 0 && !!customer.phone && (
                  <TouchableOpacity style={s.action} onPress={() => remind(customer)}>
                    <Text style={[s.actionText, { color: COLORS.success }]}>
                      {t('remindOnWhatsapp')}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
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
    backgroundColor: COLORS.white, alignItems: 'center', paddingVertical: SPACING.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  summaryValue: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.black },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  tabs: { flexDirection: 'row', gap: SPACING.sm, padding: SPACING.lg, paddingBottom: SPACING.sm },
  tab: {
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.white,
    borderWidth: 1, borderColor: COLORS.border,
  },
  tabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.medium },
  tabTextActive: { color: COLORS.white },

  search: {
    marginHorizontal: SPACING.lg, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    fontSize: FONT_SIZE.md, color: COLORS.black, backgroundColor: COLORS.white,
  },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.md, ...SHADOWS.sm,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  name: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  phone: { fontSize: FONT_SIZE.sm, color: COLORS.primaryDark, marginTop: 1 },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  owed: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.warning },
  owedLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  settled: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.success },

  actions: {
    flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight, paddingTop: SPACING.sm,
  },
  action: { paddingVertical: 6, paddingRight: SPACING.lg },
  actionText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.primaryDark },

  empty: { fontSize: FONT_SIZE.sm, color: COLORS.muted, textAlign: 'center', marginTop: SPACING.xxl },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.danger, marginBottom: SPACING.md, fontWeight: '600' },
});
