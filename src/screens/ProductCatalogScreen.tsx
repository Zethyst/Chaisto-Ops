import React, { useMemo, useState, useEffect } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal,
  ActivityIndicator, Switch, TextInput, Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDispatch, useSelector } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import {
  addProduct, updateProduct, updateProductVariant, setProductVarianted,
  removeProduct, saveCatalog, fetchCatalog, getSellableUnits, marginPct, pricePerStockUnit,
} from '../store/slices/catalogSlice';
import {
  PRODUCT_CATEGORIES, PRODUCT_UNITS, GST_RATES, productCategoryIcon,
} from '../constants/defaultProducts';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS, CLOUDINARY_CONFIG } from '../constants';
import {
  pickImage, uploadToCloudinary, uploadErrorMessage,
} from '../services/imageUpload';
import { Product, ProductCategory, ProductUnit } from '../types';
import { inr } from '../utils/invoiceTotals';
import { showAlert } from '../components/AppAlert';
import { inventoryService } from '../services/inventoryService';
import { haptics } from '../utils/haptics';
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
  contractorPrice: '',
  gstRate: 18,
  imageUrl: '',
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
  /**
   * The editor holds the product's *key*, not a copy of the product.
   *
   * Every field in the sheet dispatches to the store as it is typed, so a copy
   * goes stale the moment anything else changes the product — which is what the
   * pack-sizes switch does. It had to close the sheet to show its own effect.
   */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const editing = useMemo(
    () => products.find((p) => p.key === editingKey) ?? null,
    [products, editingKey],
  );
  /** Arms the delete in the editor, so one stray tap cannot remove a product. */
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Stock, edited from the product rather than on a screen of its own.
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [stockAdd, setStockAdd] = useState('');
  const [stockCount, setStockCount] = useState('');
  const [stockMin, setStockMin] = useState('');
  const [stockBusy, setStockBusy] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);
  // An armed delete must not carry over to whichever product is opened next.
  useEffect(() => { setConfirmingDelete(false); }, [editingKey]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(blankDraft());
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [askingAi, setAskingAi] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /**
   * The photo being looked at full size. Only the catalogue cards open it:
   * the sheets are modals themselves, and iOS will not present a second
   * modal from the controller already showing one — see `pickImage`.
   */
  const [viewing, setViewing] = useState<{ url: string; name: string } | null>(null);

  /**
   * Offers the camera or the gallery, uploads whatever comes back and hands
   * the hosted URL to the caller. The camera matters more than the gallery
   * here: a photo of the box on the rack is how staff recognise a part whose
   * name is a string of dimensions.
   */
  const pickProductPhoto = (
    source: 'camera' | 'gallery',
    onUploaded: (url: string) => void,
  ) => {
    haptics.light();
    setPhotoError(null);
    pickImage(
      source,
      async (uri) => {
        setPhotoBusy(true);
        try {
          const url = await uploadToCloudinary(uri, {
            folder: `${CLOUDINARY_CONFIG.FOLDER}/products`,
            fileName: 'product.jpg',
          });
          haptics.success();
          onUploaded(url);
        } catch (err: any) {
          haptics.error();
          setPhotoError(`${t('photoUploadFailed')}: ${uploadErrorMessage(err)}`);
        } finally {
          setPhotoBusy(false);
        }
      },
      (message) => { haptics.error(); setPhotoError(message); },
    );
  };

  /** The photo block both sheets show, above the rest of the fields. */
  const photoRow = (url: string | undefined, onChange: (next: string) => void) => (
    <View style={s.photoRow}>
      {url
        ? <Image source={{ uri: url }} style={s.photoThumb} />
        : (
          <View style={[s.photoThumb, s.photoEmpty]}>
            <Text style={s.photoEmptyIcon}>📷</Text>
          </View>
        )}
      <View style={{ flex: 1 }}>
        <Text style={s.pickerLabel}>{t('productPhoto')}</Text>
        {/* The camera and the gallery each get their own button. Offering the
            choice in an alert first put one modal inside another, which iOS
            will not present — see `pickImage`. */}
        <View style={s.photoBtnRow}>
          {photoBusy ? (
            <View style={s.photoBtn}>
              <ActivityIndicator size="small" color={COLORS.primary} />
            </View>
          ) : (
            <>
              <TouchableOpacity
                style={s.photoBtn}
                onPress={() => pickProductPhoto('camera', onChange)}
              >
                <Text style={s.photoBtnText}>📷 {t('photoCamera')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.photoBtn}
                onPress={() => pickProductPhoto('gallery', onChange)}
              >
                <Text style={s.photoBtnText}>🖼 {t('photoGallery')}</Text>
              </TouchableOpacity>
              {!!url && (
                <TouchableOpacity
                  style={s.photoBtn}
                  onPress={() => { haptics.light(); onChange(''); }}
                >
                  <Text style={[s.photoBtnText, s.photoRemoveText]}>✕</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
        {!!photoError && <Text style={s.photoError}>{photoError}</Text>}
      </View>
    </View>
  );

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
      haptics.success();
      showAlert({ title: 'Catalogue saved', message: 'Every counter picks up the new rates.' });
    } catch (err: any) {
      haptics.error();
      showAlert({ title: 'Could not save', message: String(err || 'Try again.') });
    }
  };

  const handleAdd = () => {
    const price = Number(draft.price);
    if (!draft.name.trim()) {
      haptics.error();
      showAlert({ title: 'Name the product', message: 'A product needs a name to appear on a bill.' });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      haptics.error();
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
      contractorPrice: Number(draft.contractorPrice) || 0,
      gstRate: draft.gstRate,
      imageUrl: draft.imageUrl,
    }));
    haptics.success();
    setDraft(blankDraft());
    setAdding(false);
  };

  /**
   * Saves whatever was filled in: goods arriving, a corrected count, a new
   * reorder level, or all three. Errors show in the sheet rather than as an
   * alert, which iOS drops when one is raised from inside a Modal.
   */
  const saveStock = async () => {
    if (!stockFor?.stockId || !user?.shopId) return;
    const add = Number(stockAdd);
    const counted = Number(stockCount);
    const min = Number(stockMin);

    if (stockAdd.trim() && (!Number.isFinite(add) || add <= 0)) {
      haptics.error();
      setStockError(t('enterAQuantity'));
      return;
    }
    if (stockCount.trim() && (!Number.isFinite(counted) || counted < 0)) {
      haptics.error();
      setStockError(t('enterACount'));
      return;
    }

    setStockBusy(true);
    setStockError(null);
    try {
      // Goods in first: a count typed alongside it is the figure after they
      // landed, which is the order the two would happen on the floor.
      if (stockAdd.trim()) {
        await inventoryService.addSupply(stockFor.stockId, add, t('addedFromCatalogue'));
      }
      const patch: { minThreshold?: number; currentStock?: number } = {};
      if (stockMin.trim() && Number.isFinite(min)) patch.minThreshold = min;
      if (stockCount.trim()) patch.currentStock = counted;
      if (Object.keys(patch).length) {
        await inventoryService.updateStock(stockFor.stockId, patch);
      }

      haptics.success();
      setStockFor(null);
      // Stock lives on the server, so the list is refetched rather than guessed
      dispatch(fetchCatalog(user.shopId));
    } catch (err) {
      haptics.error();
      setStockError(apiErrorMessage(err, 'Nothing was changed.'));
    } finally {
      setStockBusy(false);
    }
  };

  const confirmRemove = (product: Product) => {
    haptics.light();
    showAlert({
      title: `${t('deleteProductQ')} — ${product.name}`,
      message: t('deleteProductNote'),
      buttons: [
        { text: t('keep'), style: 'cancel' },
        {
          text: t('delete'),
          style: 'destructive',
          onPress: () => {
            haptics.heavy();
            dispatch(removeProduct(product.key));
            // `products` in this closure is the list as it was before the
            // dispatch, so the filtered list has to be handed over explicitly
            // or the save would put the product straight back.
            persist(products.filter((p) => p.key !== product.key));
          },
        },
      ],
    });
  };

  const askAi = async () => {
    haptics.medium();
    setAskingAi(true);
    try {
      setSuggestions(await aiService.getPriceOptimizations(user?.shopId, products.filter((p) => p.active)));
      haptics.success();
    } catch (err) {
      haptics.error();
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
    haptics.medium();
    dispatch(updateProduct({ key: product.key, price: suggestion.suggestedPrice }));
    setSuggestions((prev) => prev?.filter((x) => x.sku !== suggestion.sku) ?? null);
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); navigation.goBack(); }} style={s.back}>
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
        <TouchableOpacity style={[s.chip, category === 'all' && s.chipActive]} onPress={() => { haptics.selection(); setCategory('all'); }}>
          <Text style={[s.chipText, category === 'all' && s.chipTextActive]}>{t('allFilter')}</Text>
        </TouchableOpacity>
        {PRODUCT_CATEGORIES.map((c) => (
          <TouchableOpacity
            key={c.key}
            style={[s.chip, category === c.key && s.chipActive]}
            onPress={() => { haptics.selection(); setCategory(c.key); }}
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
            <TouchableOpacity onPress={() => { haptics.light(); setSuggestions(null); }}>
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
                {product.imageUrl
                  ? (
                    <TouchableOpacity
                      onPress={() => {
                        haptics.light();
                        setViewing({ url: product.imageUrl!, name: product.name });
                      }}
                      activeOpacity={0.7}
                    >
                      <Image source={{ uri: product.imageUrl }} style={s.cardThumb} />
                    </TouchableOpacity>
                  )
                  : <Text style={s.cardIcon}>{productCategoryIcon(product.category)}</Text>}
                <View style={{ flex: 1 }}>
                  <Text style={[s.name, !product.active && s.nameOff]}>{product.name}</Text>
                  <Text style={s.meta}>
                    {product.sku}
                    {product.hsn ? ` · HSN ${product.hsn}` : ''} · GST {product.gstRate}%
                  </Text>
                </View>
                <Switch
                  value={product.active}
                  onValueChange={(v) => {
                    haptics.selection();
                    dispatch(updateProduct({ key: product.key, active: v }));
                  }}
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

              {/* Stock, on the product itself. This used to be a second screen
                  with a second list, joined to this one by nothing but a
                  matching SKU — so a product could have no rack, or a rack no
                  product, and neither screen would say so. */}
              {product.stockTracked && (
                <View style={s.stockRow}>
                  <Text style={[
                    s.stockValue,
                    (product.currentStock ?? 0) <= 0 && { color: COLORS.danger },
                    (product.currentStock ?? 0) > 0
                      && (product.currentStock ?? 0) <= (product.minThreshold ?? 0)
                      && { color: COLORS.warning },
                  ]}>
                    {(product.currentStock ?? 0) <= 0
                      ? t('outOfStock')
                      : `${inr(product.currentStock ?? 0)} ${product.unit} ${t('inStock')}`}
                  </Text>
                  {(product.minThreshold ?? 0) > 0 && (
                    <Text style={s.stockMeta}>
                      {t('minimum')} {product.minThreshold}
                      {(product.avgCost ?? 0) > 0 ? ` · ${t('costs')} ₹${inr(product.avgCost ?? 0)}` : ''}
                    </Text>
                  )}
                </View>
              )}

              <View style={s.cardActions}>
                <TouchableOpacity style={s.action} onPress={() => { haptics.light(); setEditingKey(product.key); }}>
                  <Text style={s.actionText}>{t('edit')}</Text>
                </TouchableOpacity>
                {product.stockTracked && (
                  <TouchableOpacity
                    style={s.action}
                    onPress={() => {
                      haptics.light();
                      setStockFor(product);
                      setStockAdd('');
                      setStockCount('');
                      setStockMin(String(product.minThreshold ?? 0));
                      setStockError(null);
                    }}
                  >
                    <Text style={s.actionText}>{t('stock')}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={s.action} onPress={() => confirmRemove(product)}>
                  <Text style={[s.actionText, { color: COLORS.danger }]}>{t('delete')}</Text>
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
        <TouchableOpacity style={s.footerGhost} onPress={() => { haptics.medium(); setAdding(true); }}>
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

              {photoRow(draft.imageUrl, (next) => setDraft({ ...draft, imageUrl: next }))}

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
                style={s.input} placeholder={t('contractorRateOptional')} keyboardType="numeric"
                placeholderTextColor={COLORS.muted}
                value={draft.contractorPrice}
                onChangeText={(v) => setDraft({ ...draft, contractorPrice: v })}
              />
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
                    onPress={() => { haptics.selection(); setDraft({ ...draft, unit: u }); }}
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
                    onPress={() => { haptics.selection(); setDraft({ ...draft, category: c.key }); }}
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
                    onPress={() => { haptics.selection(); setDraft({ ...draft, gstRate: rate }); }}
                  >
                    <Text style={[s.pillText, draft.gstRate === rate && s.pillTextActive]}>{rate}%</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity style={s.footerPrimary} onPress={handleAdd}>
                <Text style={s.footerPrimaryText}>{t('addToCatalogue')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setAdding(false); }}>
                <Text style={s.ghostBtnText}>{t('cancel')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Edit a product ────────────────────────────────────────────────── */}
      <Modal visible={!!editing} transparent animationType="slide" onRequestClose={() => setEditingKey(null)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            {editing && (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={s.sheetTitle}>{editing.name}</Text>

                {photoRow(editing.imageUrl, (next) => {
                  dispatch(updateProduct({ key: editing.key, imageUrl: next }));
                })}

                <BufferedTextInput
                  style={s.input} placeholder={t('name')} placeholderTextColor={COLORS.muted}
                  value={editing.name}
                  onChangeText={(v) => {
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
                      dispatch(updateProduct({ key: editing.key, price }));
                    }}
                  />
                  <BufferedTextInput
                    style={[s.input, { flex: 1 }]} placeholder={t('costRupees')} keyboardType="numeric"
                    placeholderTextColor={COLORS.muted}
                    value={editing.costPrice ? String(editing.costPrice) : ''}
                    onChangeText={(v) => {
                      const costPrice = Number(v) || 0;
                      dispatch(updateProduct({ key: editing.key, costPrice }));
                    }}
                  />
                </View>
                <BufferedTextInput
                  style={s.input} placeholder={t('contractorRateOptional')} keyboardType="numeric"
                  placeholderTextColor={COLORS.muted}
                  value={editing.contractorPrice ? String(editing.contractorPrice) : ''}
                  onChangeText={(v) => {
                    const contractorPrice = Number(v) || 0;
                    dispatch(updateProduct({ key: editing.key, contractorPrice }));
                  }}
                />
                <BufferedTextInput
                  style={s.input} placeholder={t('hsnCode')} placeholderTextColor={COLORS.muted}
                  keyboardType="numeric"
                  value={editing.hsn ?? ''}
                  onChangeText={(v) => {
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
                        haptics.selection();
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
                    <Text style={s.switchHint}>{t('soldInPacksHint')}</Text>
                  </View>
                  <Switch
                    value={!!editing.variants?.length}
                    onValueChange={(v) => {
                      haptics.medium();
                      dispatch(setProductVarianted({ key: editing.key, varianted: v }));
                    }}
                    trackColor={{ true: COLORS.primaryLight, false: COLORS.border }}
                    thumbColor={editing.variants?.length ? COLORS.primary : COLORS.muted}
                  />
                </View>

                {!!editing.variants?.length && (
                  <Text style={s.packRowHint}>{t('packRowHint')}</Text>
                )}
                {editing.variants?.map((variant) => (
                  <View key={variant.key} style={s.pairRow}>
                    <BufferedTextInput
                      style={[s.input, { flex: 1.5 }]} placeholder={t('packName')}
                      placeholderTextColor={COLORS.muted}
                      value={variant.name}
                      onChangeText={(v) => dispatch(updateProductVariant({
                        productKey: editing.key, variantKey: variant.key, name: v,
                      }))}
                    />
                    {/* How many stock units the pack holds. Without this the
                        name and the arithmetic drift apart: renaming a pack of
                        ten to "Box of 50" would still take ten off the rack. */}
                    <BufferedTextInput
                      style={[s.input, { flex: 0.8 }]} placeholder={t('unitsPerPack')}
                      keyboardType="numeric" placeholderTextColor={COLORS.muted}
                      value={variant.stockFactor ? String(variant.stockFactor) : ''}
                      onChangeText={(v) => dispatch(updateProductVariant({
                        productKey: editing.key,
                        variantKey: variant.key,
                        stockFactor: Math.max(0, Number(v) || 0),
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
                  onPress={() => { setEditingKey(null); persist(); }}
                >
                  <Text style={s.footerPrimaryText}>{t('saveCatalogue')}</Text>
                </TouchableOpacity>

                {/* Confirmed by tapping twice rather than by an alert: this is
                    inside the sheet's own Modal, and on iOS an alert raised
                    from there never appears, so the confirmation would be
                    invisible and the first tap would look like it did nothing. */}
                <TouchableOpacity
                  style={[s.dangerBtn, confirmingDelete && s.dangerBtnArmed]}
                  onPress={() => {
                    if (!confirmingDelete) {
                      haptics.medium();
                      setConfirmingDelete(true);
                      return;
                    }
                    haptics.heavy();
                    const key = editing.key;
                    setConfirmingDelete(false);
                    setEditingKey(null);
                    dispatch(removeProduct(key));
                    persist(products.filter((p) => p.key !== key));
                  }}
                >
                  <Text style={s.dangerBtnText}>
                    {confirmingDelete ? t('tapAgainToDelete') : t('delete')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setEditingKey(null); }}>
                  <Text style={s.ghostBtnText}>{t('done')}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ── Stock for one product ─────────────────────────────── */}
      <Modal
        visible={!!stockFor}
        transparent
        animationType="slide"
        onRequestClose={() => setStockFor(null)}
      >
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            {!!stockFor && (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={s.sheetTitle}>{stockFor.name}</Text>
                <Text style={s.sheetMeta}>
                  {(stockFor.currentStock ?? 0) <= 0
                    ? t('outOfStock')
                    : `${inr(stockFor.currentStock ?? 0)} ${stockFor.unit} ${t('inStock')}`}
                </Text>

                <Text style={s.stockLabel}>{t('addStock')}</Text>
                <Text style={s.sheetHint}>{t('addStockHint')}</Text>
                <BufferedTextInput
                  style={s.input} placeholder={`${t('qty')} (${stockFor.unit})`}
                  placeholderTextColor={COLORS.muted} keyboardType="numeric"
                  value={stockAdd} onChangeText={(v) => { setStockAdd(v); setStockError(null); }}
                />

                <Text style={s.stockLabel}>{t('countedStock')}</Text>
                <Text style={s.sheetHint}>{t('countedStockHint')}</Text>
                <BufferedTextInput
                  style={s.input} placeholder={String(stockFor.currentStock ?? 0)}
                  placeholderTextColor={COLORS.muted} keyboardType="numeric"
                  value={stockCount} onChangeText={(v) => { setStockCount(v); setStockError(null); }}
                />

                <Text style={s.stockLabel}>{t('reorderLevel')}</Text>
                <Text style={s.sheetHint}>{t('reorderLevelHint')}</Text>
                <BufferedTextInput
                  style={s.input} placeholder="5"
                  placeholderTextColor={COLORS.muted} keyboardType="numeric"
                  value={stockMin} onChangeText={(v) => { setStockMin(v); setStockError(null); }}
                />

                {!!stockError && <Text style={s.sheetError}>{stockError}</Text>}

                <TouchableOpacity
                  style={[s.footerPrimary, stockBusy && s.disabled]}
                  onPress={saveStock}
                  disabled={stockBusy}
                >
                  {stockBusy
                    ? <ActivityIndicator color={COLORS.white} />
                    : <Text style={s.footerPrimaryText}>{t('saveStock')}</Text>}
                </TouchableOpacity>
                <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setStockFor(null); }}>
                  <Text style={s.ghostBtnText}>{t('cancel')}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ── The photo, full size ──────────────────────────────────────────── */}
      <Modal
        visible={!!viewing}
        transparent
        animationType="fade"
        onRequestClose={() => setViewing(null)}
      >
        <TouchableOpacity
          style={s.viewerBackdrop}
          activeOpacity={1}
          onPress={() => { haptics.light(); setViewing(null); }}
        >
          {!!viewing && (
            <>
              <Image
                source={{ uri: viewing.url }}
                style={s.viewerImage}
                resizeMode="contain"
              />
              <Text style={s.viewerName}>{viewing.name}</Text>
              <Text style={s.viewerHint}>{t('tapToClose')}</Text>
            </>
          )}
        </TouchableOpacity>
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
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  viewerImage: { width: '100%', height: '70%' },
  viewerName: {
    color: COLORS.white,
    fontSize: FONT_SIZE.lg,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: SPACING.lg,
  },
  viewerHint: {
    color: COLORS.muted,
    fontSize: FONT_SIZE.sm,
    textAlign: 'center',
    marginTop: SPACING.sm,
  },
  cardThumb: {
    width: 44, height: 44, borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.borderLight,
  },

  photoRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  photoThumb: {
    width: 72, height: 72, borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.borderLight,
  },
  photoEmpty: { alignItems: 'center', justifyContent: 'center' },
  photoEmptyIcon: { fontSize: 26 },
  photoBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.xs },
  photoBtn: {
    paddingVertical: SPACING.sm, paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border,
    minHeight: 38, justifyContent: 'center',
  },
  photoBtnText: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.primary },
  photoRemoveText: { color: COLORS.danger },
  photoError: { fontSize: FONT_SIZE.xs, color: COLORS.danger, marginTop: SPACING.xs },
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
  stockRow: {
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight,
  },
  stockValue: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.success },
  stockLabel: {
    fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.muted,
    letterSpacing: 0.6, textTransform: 'uppercase',
    marginTop: SPACING.md, marginBottom: 2,
  },
  stockMeta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 1 },
  sheetMeta: {
    fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: -SPACING.sm,
    marginBottom: SPACING.md, fontWeight: '600',
  },
  sheetHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginBottom: SPACING.sm },
  sheetError: {
    marginTop: SPACING.md, fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600',
  },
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
  switchHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2, lineHeight: 16 },
  packRowHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginBottom: SPACING.xs },

  dangerBtn: {
    borderWidth: 1.5, borderColor: COLORS.danger, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.md,
  },
  /** Armed: filled rather than outlined, so the second tap looks like a commit. */
  dangerBtnArmed: { backgroundColor: COLORS.dangerBg },
  dangerBtnText: { color: COLORS.danger, fontWeight: '700', fontSize: FONT_SIZE.md },
  ghostBtn: { paddingVertical: SPACING.lg, alignItems: 'center' },
  ghostBtnText: { color: COLORS.medium, fontWeight: '600', fontSize: FONT_SIZE.md },
});
