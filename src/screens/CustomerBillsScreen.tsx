import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n';
import { RootState } from '../store';
import { invoiceService } from '../services/invoiceService';
import { Invoice } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { apiErrorMessage } from '../utils/apiError';
import { inr } from '../utils/invoiceTotals';

/** One customer's history, newest first, with what is still owed across it. */
export default function CustomerBillsScreen({ route, navigation }: any) {
  const { customerKey, name } = route.params || {};
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);

  const [data, setData] = useState<{
    name: string; phone: string; bills: number; billed: number;
    outstanding: number; invoices: Invoice[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await invoiceService.customer(customerKey, user?.shopId));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load those bills.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [customerKey, user?.shopId]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title} numberOfLines={1}>{data?.name || name || t('screenCustomers')}</Text>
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
              <View style={s.summary}>
                <View style={s.summaryCell}>
                  <Text style={s.summaryValue}>{data.bills}</Text>
                  <Text style={s.summaryLabel}>{t('bills')}</Text>
                </View>
                <View style={s.summaryDivider} />
                <View style={s.summaryCell}>
                  <Text style={s.summaryValue}>₹{inr(data.billed)}</Text>
                  <Text style={s.summaryLabel}>{t('lifetime')}</Text>
                </View>
                <View style={s.summaryDivider} />
                <View style={s.summaryCell}>
                  <Text style={[s.summaryValue, data.outstanding > 0 && { color: COLORS.warning }]}>
                    ₹{inr(data.outstanding)}
                  </Text>
                  <Text style={s.summaryLabel}>{t('stillDue')}</Text>
                </View>
              </View>

              {data.invoices.map((invoice) => {
                const cancelled = invoice.status === 'cancelled';
                return (
                  <TouchableOpacity
                    key={invoice.id || invoice._id || invoice.invoiceNo}
                    style={[s.card, cancelled && s.cardOff]}
                    onPress={() => {
                      haptics.light();
                      navigation.navigate('InvoiceDetail', { invoiceId: invoice.id || invoice._id });
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[s.no, cancelled && s.struck]}>{invoice.invoiceNo}</Text>
                      <Text style={s.meta}>
                        {invoice.date} · {invoice.items?.length || 0} {t('items')}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.amount, cancelled && s.struck]}>₹{inr(invoice.grandTotal)}</Text>
                      {invoice.balanceDue > 0 && !cancelled && (
                        <Text style={s.due}>₹{inr(invoice.balanceDue)} {t('stillDue')}</Text>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}

              {data.invoices.length === 0 && <Text style={s.empty}>{t('noBillsYet')}</Text>}
            </>
          )}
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
  title: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black, flex: 1 },

  summary: {
    flexDirection: 'row', backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    paddingVertical: SPACING.md, marginBottom: SPACING.lg, ...SHADOWS.sm,
  },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, backgroundColor: COLORS.borderLight },
  summaryValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  card: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.sm, ...SHADOWS.sm,
  },
  cardOff: { opacity: 0.55 },
  struck: { textDecorationLine: 'line-through' },
  no: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  amount: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  due: { fontSize: FONT_SIZE.xs, color: COLORS.warning, fontWeight: '700', marginTop: 2 },

  empty: { fontSize: FONT_SIZE.sm, color: COLORS.muted, textAlign: 'center', marginTop: SPACING.xxl },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.danger, marginBottom: SPACING.md, fontWeight: '600' },
});
