import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Share,
  ActivityIndicator, RefreshControl, Linking,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n';
import { RootState } from '../store';
import { inventoryService } from '../services/inventoryService';
import { whatsappNumber } from '../services/invoiceService';
import { ReorderItem } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { apiErrorMessage } from '../utils/apiError';
import { inr } from '../utils/invoiceTotals';

/**
 * What needs buying.
 *
 * `minThreshold` was stored against every rack and used only to colour a number
 * amber on the inventory screen. The useful thing is the list: what is short,
 * how much to order, and what it cost last time — which is something you can
 * read down the phone, or send to the supplier as it stands.
 */
export default function ReorderListScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);

  const [data, setData] = useState<{
    items: ReorderItem[]; outOfStock: number; totalEstimate: number;
  }>({ items: [], outOfStock: 0, totalEstimate: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.shopId) { setLoading(false); return; }
    try {
      setData(await inventoryService.getReorderList(user.shopId));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not build the reorder list.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.shopId]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  /** The list as plain text, which is what actually gets sent to a supplier. */
  const asText = (items: ReorderItem[]) => [
    `${user?.shopName || 'Order'} — ${t('reorderList')}`,
    ...items.map((i) => `${i.name}${i.sku ? ` (${i.sku})` : ''} — ${i.suggestedQty} ${i.unit}`),
  ].join('\n');

  const sendWholeList = async () => {
    haptics.medium();
    await Share.share({ message: asText(data.items) });
  };

  /** Everything this supplier last supplied, straight to them on WhatsApp. */
  const sendToSupplier = async (supplier: string, phone: string) => {
    haptics.medium();
    const theirs = data.items.filter((i) => i.lastSupplier === supplier);
    const message = asText(theirs);
    const to = whatsappNumber(phone);
    if (to) {
      try {
        await Linking.openURL(`whatsapp://send?phone=${to}&text=${encodeURIComponent(message)}`);
        return;
      } catch { /* fall through to the share sheet */ }
    }
    await Share.share({ message });
  };

  const suppliers = [...new Set(data.items.map((i) => i.lastSupplier).filter(Boolean))];

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t('reorderList')}</Text>
      </View>

      <View style={s.summary}>
        <View style={s.summaryCell}>
          <Text style={s.summaryValue}>{data.items.length}</Text>
          <Text style={s.summaryLabel}>{t('toReorder')}</Text>
        </View>
        <View style={s.summaryDivider} />
        <View style={s.summaryCell}>
          <Text style={[s.summaryValue, data.outOfStock > 0 && { color: COLORS.danger }]}>
            {data.outOfStock}
          </Text>
          <Text style={s.summaryLabel}>{t('outOfStock')}</Text>
        </View>
        <View style={s.summaryDivider} />
        <View style={s.summaryCell}>
          <Text style={s.summaryValue}>₹{inr(data.totalEstimate)}</Text>
          <Text style={s.summaryLabel}>{t('estimatedCost')}</Text>
        </View>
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

          {data.items.length === 0 ? (
            <Text style={s.empty}>{t('nothingToReorder')}</Text>
          ) : (
            <>
              {suppliers.length > 0 && (
                <View style={s.card}>
                  <Text style={s.cardHeading}>{t('orderFrom')}</Text>
                  {suppliers.map((supplier) => {
                    const theirs = data.items.filter((i) => i.lastSupplier === supplier);
                    const phone = theirs.find((i) => i.lastSupplierPhone)?.lastSupplierPhone || '';
                    return (
                      <TouchableOpacity
                        key={supplier}
                        style={s.supplierRow}
                        onPress={() => sendToSupplier(supplier, phone)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={s.supplierName}>{supplier}</Text>
                          <Text style={s.supplierMeta}>
                            {theirs.length} {t('items')}
                            {` · ₹${inr(theirs.reduce((sum, i) => sum + i.estimatedCost, 0))}`}
                          </Text>
                        </View>
                        <Text style={s.sendText}>{t('send')}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {data.items.map((item) => (
                <View key={item.id} style={s.card}>
                  <View style={s.rowTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{item.name}</Text>
                      <Text style={s.meta}>
                        {item.sku}
                        {item.lastBoughtOn ? ` · ${t('lastBought')} ${item.lastBoughtOn}` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[
                        s.stock,
                        item.currentStock <= 0 && { color: COLORS.danger },
                      ]}>
                        {item.currentStock} {item.unit}
                      </Text>
                      <Text style={s.meta}>{t('minimum')} {item.minThreshold}</Text>
                    </View>
                  </View>
                  <View style={s.orderRow}>
                    <Text style={s.orderQty}>
                      {t('order')} {item.suggestedQty} {item.unit}
                    </Text>
                    {item.lastRate > 0 && (
                      <Text style={s.orderCost}>
                        ≈ ₹{inr(item.estimatedCost)} ({t('at')} ₹{inr(item.lastRate)})
                      </Text>
                    )}
                  </View>
                  {!!item.lastSupplier && (
                    <Text style={s.supplierHint}>{t('lastFrom')} {item.lastSupplier}</Text>
                  )}
                </View>
              ))}
            </>
          )}
        </ScrollView>
      )}

      {data.items.length > 0 && (
        <TouchableOpacity
          style={[s.fab, { bottom: insets.bottom + SPACING.lg }]}
          onPress={sendWholeList}
        >
          <Text style={s.fabText}>{t('sendWholeList')}</Text>
        </TouchableOpacity>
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
    flexDirection: 'row', backgroundColor: COLORS.white,
    paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, backgroundColor: COLORS.borderLight },
  summaryValue: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.black },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.md, ...SHADOWS.sm,
  },
  cardHeading: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.muted,
    letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: SPACING.sm,
  },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start' },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  stock: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.warning },

  orderRow: {
    flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm,
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight,
  },
  orderQty: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.primaryDark },
  orderCost: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  supplierHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 4 },

  supplierRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  supplierName: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark },
  supplierMeta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 1 },
  sendText: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.success },

  fab: {
    position: 'absolute', right: SPACING.lg,
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.full,
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md, ...SHADOWS.md,
  },
  fabText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.sm },

  empty: { fontSize: FONT_SIZE.sm, color: COLORS.muted, textAlign: 'center', marginTop: SPACING.xxl },
  error: { fontSize: FONT_SIZE.sm, color: COLORS.danger, marginBottom: SPACING.md, fontWeight: '600' },
});
