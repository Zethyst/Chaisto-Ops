import React, { useMemo, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal,
  ActivityIndicator, Switch, TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDispatch, useSelector } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import {
  addProduct, updateProduct, updateProductVariant, setProductVarianted,
  removeProduct, saveCatalog, getSellableUnits, marginPct, pricePerStockUnit,
} from '../store/slices/catalogSlice';
import {
  PRODUCT_CATEGORIES, PRODUCT_UNITS, GST_RATES, productCategoryIcon,
} from '../constants/defaultProducts';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { Product, ProductCategory, ProductUnit } from '../types';
import { inr } from '../utils/invoiceTotals';
import { showAlert } from '../components/AppAlert';
import BufferedTextInput from '../components/BufferedTextInput';
import { aiService } from '../services/aiService';
import { apiErrorMessage } from '../utils/apiError';

interface Suggestion {
  sku: string;
  itemName: string;
  currentPrice: number;
  suggestedPrice: number;
  reason: string;
}

const blankDraft = () => ({
  name: '',
  sku: '',
  hsn: '',
  unit: 'piece' as ProductUnit,
  category: 'other' as ProductCategory,
  price: '',
  costPrice: '',
  gstRate: 18,
});

export default function ProductCatalogScreen({ navigation }: any) {
  const { t } = useLanguage();
  const dispatch = useDispatch<AppDispatch>();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);
  const { products, isSaving, pricesIncludeTax, gstin, invoicePrefix } =
    useSelector((st: RootState) => st.catalog);

  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(blankDraft());
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [askingAi, setAskingAi] = useState(false);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products
      .filter((p) => category === 'all' || p.category === category)
      .filter((p) => !term
        || p.name.toLowerCase().includes(term)
        || p.sku.toLowerCase().includes(term))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [products, category, search]);

  const stats = useMemo(() => {
    const active = products.filter((p) => p.active);
    const withCost = active.filter((p) => typeof p.costPrice === 'number' && p.costPrice > 0);
    const avgMargin = withCost.length
      ? withCost.reduce((sum, p) => sum + (marginPct(p) ?? 0), 0) / withCost.length
      : null;
    return { total: products.length, active: active.length, avgMargin };
  }, [products]);

  const persist = async (next?: Product[]) => {
    if (!user?.shopId) {
      showAlert({ title: 'No shop selected', message: 'Pick a shop before saving the catalogue.' });
      return;
    }
    try {
      await dispatch(saveCatalog({
        shopId: user.shopId,
        products: next ?? products,
      })).unwrap();
      showAlert({ title: 'Catalogue saved', message: 'Every counter picks up the new rates.' });
    } catch (err: any) {
      showAlert({ title: 'Could not save', message: String(err || 'Try again.') });
    }
  };

  const handleAdd = () => {
    const price = Number(draft.price);
    if (!draft.name.trim()) {
      showAlert({ title: 'Name the product', message: 'A product needs a name to appear on a bill.' });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      showAlert({ title: 'Set a rate', message: 'A product needs a selling rate.' });
      return;
    }
    dispatch(addProduct({
      name: draft.name.trim(),
      sku: draft.sku.trim(),
      hsn: draft.hsn.trim(),
      unit: draft.unit,
      category: draft.category,
      price,
      costPrice: Number(draft.costPrice) || undefined,
      gstRate: draft.gstRate,
    }));
    setDraft(blankDraft());
    setAdding(false);
  };

  const confirmRemove = (product: Product) => {
    showAlert({
      title: product.isDefault ? `Switch off ${product.name}?` : `Delete ${product.name}?`,
      message: product.isDefault
        ? 'It stays in the catalogue but stops appearing at the counter.'
        : 'It is removed from the catalogue. Bills already raised keep it.',
      buttons: [
        { text: 'Keep', style: 'cancel' },
        {
          text: product.isDefault ? 'Switch off' : 'Delete',
          style: 'destructive',
          onPress: () => dispatch(removeProduct(product.key)),
        },
      ],
    });
  };

  const askAi = async () => {
    setAskingAi(true);
    try {
      setSuggestions(await aiService.getPriceOptimizations(user?.shopId, products.filter((p) => p.active)));
    } catch (err) {
      showAlert({
        title: 'No suggestions right now',
        message: apiErrorMessage(err, 'The pricing assistant could not be reached.'),
      });
    } finally {
      setAskingAi(false);
    }
  };

  const applySuggestion = (suggestion: Suggestion) => {
    const product = products.find((p) => p.sku === suggestion.sku);
    if (!product) return;
    dispatch(updateProduct({ key: product.key, price: suggestion.suggestedPrice }));
    setSuggestions((prev) => prev?.filter((x) => x.sku !== suggestion.sku) ?? null);
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={s.back}>
          <Text style={s.backText}>‹</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t('productCatalogue')}</Text>
          <Text style={s.subtitle}>
            {stats.active} of {stats.total} on sale
            {stats.avgMargin != null ? ` · ${stats.avgMargin.toFixed(0)}% average margin` : ''}
          </Text>
        </View>
      </View>

      <View style={s.taxNote}>
        <Text style={s.taxNoteText}>
          Rates {pricesIncludeTax ? 'include' : 'exclude'} GST · Bills numbered {invoicePrefix}/…
          {gstin ? ` · GSTIN ${gstin}` : ''}
        </Text>
      </View>

      <TextInput
        style={s.search}
        placeholder={t('searchByNameOrSku')}
        placeholderTextColor={COLORS.muted}
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll} contentContainerStyle={s.chipRow}>
        <TouchableOpacity style={[s.chip, category === 'all' && s.chipActive]} onPress={() => setCategory('all')}>
          <Text style={[s.chipText, category === 'all' && s.chipTextActive]}>{t('allFilter')}</Text>
        </TouchableOpacity>
        {PRODUCT_CATEGORIES.map((c) => (
          <TouchableOpacity
            key={c.key}
            style={[s.chip, category === c.key && s.chipActive]}
            onPress={() => setCategory(c.key)}
          >
            <Text style={[s.chipText, category === c.key && s.chipTextActive]}>{c.icon} {c.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + 140 }}>
        {!!suggestions?.length && (
          <View style={s.aiCard}>
            <Text style={s.aiTitle}>{t('suggestedRateChanges')}</Text>
            {suggestions.map((sug) => (
              <View key={sug.sku} style={s.aiRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.aiName}>{sug.itemName}</Text>
                  <Text style={s.aiReason}>{sug.reason}</Text>
                </View>
                <TouchableOpacity style={s.aiApply} onPress={() => applySuggestion(sug)}>
                  <Text style={s.aiApplyText}>
                    ₹{inr(sug.currentPrice)} → ₹{inr(sug.suggestedPrice)}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity onPress={() => setSuggestions(null)}>
              <Text style={s.aiDismiss}>{t('dismiss')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {visible.map((product) => {
          const margin = marginPct(product);
          const units = getSellableUnits(product);
          return (
            <View key={product.key} style={[s.card, !product.active && s.cardOff]}>
              <View style={s.cardTop}>
                <Text style={s.cardIcon}>{productCategoryIcon(product.category)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.name, !product.active && s.nameOff]}>{product.name}</Text>
                  <Text style={s.meta}>
                    {product.sku}
                    {product.hsn ? ` · HSN ${product.hsn}` : ''} · GST {product.gstRate}%
                  </Text>
                </View>
                <Switch
                  value={product.active}
                  onValueChange={(v) => { dispatch(updateProduct({ key: product.key, active: v })); }}
                  trackColor={{ true: COLORS.primaryLight, false: COLORS.border }}
                  thumbColor={product.active ? COLORS.primary : COLORS.muted}
                />
              </View>

              <View style={s.priceRow}>
                <View>
                  <Text style={s.priceLabel}>{t('sellsAt')}</Text>
                  <Text style={s.price}>₹{inr(pricePerStockUnit(product))} / {product.unit}</Text>
                </View>
                <View>
                  <Text style={s.priceLabel}>{t('costs')}</Text>
                  <Text style={s.cost}>
                    {product.costPrice ? `₹${inr(product.costPrice)}` : '—'}
                  </Text>
                </View>
                <View>
                  <Text style={s.priceLabel}>{t('margin')}</Text>
                  <Text style={[
                    s.margin,
                    margin != null && margin < 10 && { color: COLORS.danger },
                  ]}>
                    {margin != null ? `${margin.toFixed(0)}%` : '—'}
                  </Text>
                </View>
              </View>

              {units.length > 1 && (
                <View style={s.packs}>
                  {units.map((u) => (
                    <Text key={u.unitKey} style={s.packLine}>
                      {u.variantName}: ₹{inr(u.price)}
                    </Text>
                  ))}
                </View>
              )}

              <View style={s.cardActions}>
                <TouchableOpacity style={s.action} onPress={() => setEditing(product)}>
                  <Text style={s.actionText}>{t('edit')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.action} onPress={() => confirmRemove(product)}>
                  <Text style={[s.actionText, { color: COLORS.danger }]}>
                    {product.isDefault ? 'Switch off' : 'Delete'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}

        {visible.length === 0 && (
          <Text style={s.empty}>
            {search ? `Nothing matches "${search}"` : 'No products in this category yet'}
          </Text>
        )}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + SPACING.md }]}>
        <TouchableOpacity style={s.footerGhost} onPress={askAi} disabled={askingAi}>
          {askingAi
            ? <ActivityIndicator color={COLORS.primaryDark} />
            : <Text style={s.footerGhostText}>{t('suggestRates')}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={s.footerGhost} onPress={() => setAdding(true)}>
          <Text style={s.footerGhostText}>{t('addShort')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.footerPrimary, isSaving && s.disabled]}
          onPress={() => persist()}
          disabled={isSaving}
        >
          {isSaving
            ? <ActivityIndicator color={COLORS.white} />
            : <Text style={s.footerPrimaryText}>{t('saveCatalogue')}</Text>}
        </TouchableOpacity>
      </View>

      {/* ── Add a product ─────────────────────────────────────────────────── */}
      <Modal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={s.sheetTitle}>{t('addAProduct')}</Text>

              <BufferedTextInput
                style={s.input} placeholder={'Name, e.g. Brass Hinge 3"'}
                placeholderTextColor={COLORS.muted}
                value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })}
              />
              <BufferedTextInput
                style={s.input} placeholder={t('skuHelp')}
                placeholderTextColor={COLORS.muted} autoCapitalize="characters"
                value={draft.sku} onChangeText={(v) => setDraft({ ...draft, sku: v })}
              />
              <View style={s.pairRow}>
                <BufferedTextInput
                  style={[s.input, { flex: 1 }]} placeholder={t('sellingRateRupees')} keyboardType="numeric"
                  placeholderTextColor={COLORS.muted}
                  value={draft.price} onChangeText={(v) => setDraft({ ...draft, price: v })}
                />
                <BufferedTextInput
                  style={[s.input, { flex: 1 }]} placeholder={t('costRupees')} keyboardType="numeric"
                  placeholderTextColor={COLORS.muted}
                  value={draft.costPrice} onChangeText={(v) => setDraft({ ...draft, costPrice: v })}
                />
              </View>
              <BufferedTextInput
                style={s.input} placeholder={t('hsnCodeHelp')}
                placeholderTextColor={COLORS.muted} keyboardType="numeric"
                value={draft.hsn} onChangeText={(v) => setDraft({ ...draft, hsn: v })}
              />

              <Text style={s.pickerLabel}>{t('soldBy')}</Text>
              <View style={s.pickerRow}>
                {PRODUCT_UNITS.map((u) => (
                  <TouchableOpacity
                    key={u}
                    style={[s.pill, draft.unit === u && s.pillActive]}
                    onPress={() => setDraft({ ...draft, unit: u })}
                  >
                    <Text style={[s.pillText, draft.unit === u && s.pillTextActive]}>{u}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={s.pickerLabel}>{t('category')}</Text>
              <View style={s.pickerRow}>
                {PRODUCT_CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c.key}
                    style={[s.pill, draft.category === c.key && s.pillActive]}
                    onPress={() => setDraft({ ...draft, category: c.key })}
                  >
                    <Text style={[s.pillText, draft.category === c.key && s.pillTextActive]}>
                      {c.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={s.pickerLabel}>{t('gstSlab')}</Text>
              <View style={s.pickerRow}>
                {GST_RATES.map((rate) => (
                  <TouchableOpacity
                    key={rate}
                    style={[s.pill, draft.gstRate === rate && s.pillActive]}
                    onPress={() => setDraft({ ...draft, gstRate: rate })}
                  >
                    <Text style={[s.pillText, draft.gstRate === rate && s.pillTextActive]}>{rate}%</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity style={s.footerPrimary} onPress={handleAdd}>
                <Text style={s.footerPrimaryText}>{t('addToCatalogue')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.ghostBtn} onPress={() => setAdding(false)}>
                <Text style={s.ghostBtnText}>{t('cancel')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Edit a product ────────────────────────────────────────────────── */}
      <Modal visible={!!editing} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            {editing && (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={s.sheetTitle}>{editing.name}</Text>

                <BufferedTextInput
                  style={s.input} placeholder={t('name')} placeholderTextColor={COLORS.muted}
                  value={editing.name}
                  onChangeText={(v) => {
                    setEditing({ ...editing, name: v });
                    dispatch(updateProduct({ key: editing.key, name: v }));
                  }}
                />
                <View style={s.pairRow}>
                  <BufferedTextInput
                    style={[s.input, { flex: 1 }]} placeholder={t('rateRupees')} keyboardType="numeric"
                    placeholderTextColor={COLORS.muted}
                    value={editing.price ? String(editing.price) : ''}
                    onChangeText={(v) => {
                      const price = Number(v) || 0;
                      setEditing({ ...editing, price });
                      dispatch(updateProduct({ key: editing.key, price }));
                    }}
                  />
                  <BufferedTextInput
                    style={[s.input, { flex: 1 }]} placeholder={t('costRupees')} keyboardType="numeric"
                    placeholderTextColor={COLORS.muted}
                    value={editing.costPrice ? String(editing.costPrice) : ''}
                    onChangeText={(v) => {
                      const costPrice = Number(v) || 0;
                      setEditing({ ...editing, costPrice });
                      dispatch(updateProduct({ key: editing.key, costPrice }));
                    }}
                  />
                </View>
                <BufferedTextInput
                  style={s.input} placeholder={t('hsnCode')} placeholderTextColor={COLORS.muted}
                  keyboardType="numeric"
                  value={editing.hsn ?? ''}
                  onChangeText={(v) => {
                    setEditing({ ...editing, hsn: v });
                    dispatch(updateProduct({ key: editing.key, hsn: v }));
                  }}
                />

                <Text style={s.pickerLabel}>{t('gstSlab')}</Text>
                <View style={s.pickerRow}>
                  {GST_RATES.map((rate) => (
                    <TouchableOpacity
                      key={rate}
                      style={[s.pill, editing.gstRate === rate && s.pillActive]}
                      onPress={() => {
                        setEditing({ ...editing, gstRate: rate });
                        dispatch(updateProduct({ key: editing.key, gstRate: rate }));
                      }}
                    >
                      <Text style={[s.pillText, editing.gstRate === rate && s.pillTextActive]}>
                        {rate}%
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={s.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.switchLabel}>{t('soldInPacks')}</Text>
                    <Text style={s.switchHint}>
                      Loose and by the box, priced separately but counted against one stock figure.
                    </Text>
                  </View>
                  <Switch
                    value={!!editing.variants?.length}
                    onValueChange={(v) => {
                      dispatch(setProductVarianted({ key: editing.key, varianted: v }));
                      setEditing(null);
                    }}
                    trackColor={{ true: COLORS.primaryLight, false: COLORS.border }}
                    thumbColor={editing.variants?.length ? COLORS.primary : COLORS.muted}
                  />
                </View>

                {editing.variants?.map((variant) => (
                  <View key={variant.key} style={s.pairRow}>
                    <BufferedTextInput
                      style={[s.input, { flex: 1.4 }]} placeholder={t('packName')}
                      placeholderTextColor={COLORS.muted}
                      value={variant.name}
                      onChangeText={(v) => dispatch(updateProductVariant({
                        productKey: editing.key, variantKey: variant.key, name: v,
                      }))}
                    />
                    <BufferedTextInput
                      style={[s.input, { flex: 1 }]} placeholder="₹" keyboardType="numeric"
                      placeholderTextColor={COLORS.muted}
                      value={String(variant.price)}
                      onChangeText={(v) => dispatch(updateProductVariant({
                        productKey: editing.key, variantKey: variant.key, price: Number(v) || 0,
                      }))}
                    />
                  </View>
                ))}

                <TouchableOpacity
                  style={s.footerPrimary}
                  onPress={() => { setEditing(null); persist(); }}
                >
                  <Text style={s.footerPrimaryText}>{t('saveCatalogue')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.ghostBtn} onPress={() => setEditing(null)}>
                  <Text style={s.ghostBtnText}>{t('done')}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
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
    paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.sm,
  },
  back: { padding: SPACING.sm, paddingHorizontal: SPACING.md },
  backText: { fontSize: 32, color: COLORS.primary, lineHeight: 34 },
  title: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.black },
  subtitle: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: 2 },

  taxNote: {
    marginHorizontal: SPACING.lg, padding: SPACING.sm,
    backgroundColor: COLORS.primaryBg, borderRadius: BORDER_RADIUS.sm,
  },
  taxNoteText: { fontSize: FONT_SIZE.xs, color: COLORS.primaryDark, fontWeight: '600' },

  search: {
    marginHorizontal: SPACING.lg, marginTop: SPACING.md,
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black,
  },
  // The row must not be squeezed by whatever space is left over: measured on
  // a 13 Pro the chips came out 25pt tall where padding alone accounts for 16,
  // leaving the label about 9pt in a box that needs 16 — so every glyph was
  // sliced through the middle. flexShrink pins the row's height, and the chip
  // below carries a floor of its own.
  chipScroll: { flexGrow: 0, flexShrink: 0, marginTop: SPACING.md },
  // Centring stops the chips stretching to the tallest of them.
  chipRow: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, alignItems: 'center' },
  chip: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    // 8 + 18 + 8 plus the border. A hard floor, so no parent can compress the
    // label however the surrounding layout works out.
    minHeight: 36, justifyContent: 'center',
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.white,
    borderWidth: 1, borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  // An explicit lineHeight gives the glyphs a box that cannot collapse below
  // them; without it the Text was free to be measured smaller than its own
  // ascenders and descenders.
  chipText: { fontSize: FONT_SIZE.sm, lineHeight: 18, color: COLORS.medium, fontWeight: '600' },
  chipTextActive: { color: COLORS.white },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.borderLight, ...SHADOWS.sm,
  },
  cardOff: { opacity: 0.6 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  cardIcon: { fontSize: 22 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  nameOff: { textDecorationLine: 'line-through', color: COLORS.muted },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  priceRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    marginTop: SPACING.md, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight,
  },
  priceLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  price: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.primaryDark },
  cost: { fontSize: FONT_SIZE.md, fontWeight: '600', color: COLORS.dark },
  margin: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.success },

  packs: { marginTop: SPACING.sm },
  packLine: { fontSize: FONT_SIZE.sm, color: COLORS.medium },

  cardActions: { flexDirection: 'row', gap: SPACING.lg, marginTop: SPACING.md },
  action: { paddingVertical: 4 },
  actionText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.primary },

  empty: { textAlign: 'center', color: COLORS.muted, marginTop: SPACING.xxl, fontSize: FONT_SIZE.md },

  aiCard: {
    backgroundColor: COLORS.infoBg, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  aiTitle: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.info, marginBottom: SPACING.sm },
  aiRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm },
  aiName: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.black },
  aiReason: { fontSize: FONT_SIZE.xs, color: COLORS.medium, marginTop: 2 },
  aiApply: {
    backgroundColor: COLORS.info, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm,
  },
  aiApplyText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZE.xs },
  aiDismiss: { color: COLORS.info, fontWeight: '600', marginTop: SPACING.sm, fontSize: FONT_SIZE.sm },

  footer: {
    flexDirection: 'row', gap: SPACING.sm,
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.md,
    backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border,
    position: 'absolute', left: 0, right: 0, bottom: 0,
  },
  footerGhost: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md, borderWidth: 1.5, borderColor: COLORS.primary,
    justifyContent: 'center',
  },
  footerGhostText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: FONT_SIZE.sm },
  footerPrimary: {
    flex: 1, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md, alignItems: 'center', justifyContent: 'center',
    marginTop: SPACING.md,
  },
  footerPrimaryText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
  disabled: { opacity: 0.6 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg, maxHeight: '92%',
  },
  sheetTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black, marginBottom: SPACING.md },
  input: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black, marginBottom: SPACING.sm,
  },
  pairRow: { flexDirection: 'row', gap: SPACING.sm },
  pickerLabel: {
    fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.muted,
    textTransform: 'uppercase', letterSpacing: 1, marginTop: SPACING.md, marginBottom: SPACING.sm,
  },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  pill: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, borderWidth: 1, borderColor: COLORS.border,
  },
  pillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillText: { fontSize: FONT_SIZE.sm, color: COLORS.medium, fontWeight: '600' },
  pillTextActive: { color: COLORS.white },

  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    marginTop: SPACING.lg, paddingTop: SPACING.md,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight,
  },
  switchLabel: { fontSize: FONT_SIZE.md, fontWeight: '600', color: COLORS.black },
  switchHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  ghostBtn: { paddingVertical: SPACING.lg, alignItems: 'center' },
  ghostBtnText: { color: COLORS.medium, fontWeight: '600', fontSize: FONT_SIZE.md },
});
