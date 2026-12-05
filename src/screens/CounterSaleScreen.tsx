import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Animated, Pressable, Modal, ActivityIndicator, TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import {
  ensureFreshCart, addToCart, removeFromCart,
  setCustomerName, setCustomerPhone, setCustomerGstin, setCartNotes, clearCart,
  setLineDiscount, setBillDiscount,
  fetchCatalog, getSellableUnits, contractorUnits, SellableUnit,
} from '../store/slices/catalogSlice';
import { PRODUCT_CATEGORIES } from '../constants/defaultProducts';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { computeInvoiceTotals, isInterState, inr, splitUncollected } from '../utils/invoiceTotals';
import { invoiceService } from '../services/invoiceService';
import { billingService } from '../services/billingService';
import { Invoice, InvoiceDraftLine, PaymentMode, Product } from '../types';
import { haptics } from '../utils/haptics';
import { showAlert } from '../components/AppAlert';
import BufferedTextInput from '../components/BufferedTextInput';
import { apiErrorMessage } from '../utils/apiError';

// ─── Animated +/− button ──────────────────────────────────────────────────────
function StepButton({ onPress, onLongPress, label, style, textStyle, disabled }: any) {
  const scale = useRef(new Animated.Value(1)).current;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={400}
      disabled={disabled}
      onPressIn={() => Animated.spring(scale, { toValue: 0.88, useNativeDriver: true, speed: 50 }).start()}
      onPressOut={() => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 50 }).start()}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>
        <Text style={textStyle}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

// ─── One sellable line: −  qty  + ─────────────────────────────────────────────
function UnitStepper({ qty, onAdd, onRemove, onAddMany, onRemoveMany }: any) {
  const scale = useRef(new Animated.Value(1)).current;
  const bump = () => {
    onAdd();
    Animated.sequence([
      Animated.spring(scale, { toValue: 1.25, useNativeDriver: true, speed: 80 }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 60 }),
    ]).start();
  };
  return (
    <View style={s.stepper}>
      <StepButton
        label="−"
        style={[s.stepBtn, s.stepMinus, qty === 0 && s.stepDisabled]}
        textStyle={[s.stepText, qty === 0 && { opacity: 0.3 }]}
        onPress={() => qty > 0 && onRemove()}
        onLongPress={() => qty > 0 && onRemoveMany()}
      />
      <Animated.View style={[s.qtyBox, { transform: [{ scale }] }]}>
        <Text style={[s.qtyText, qty > 0 && s.qtyTextActive]}>{qty}</Text>
      </Animated.View>
      <StepButton
        label="+"
        style={[s.stepBtn, s.stepPlus]}
        textStyle={s.stepTextPlus}
        onPress={bump}
        onLongPress={onAddMany}
      />
    </View>
  );
}

// ─── A product, with one stepper per pack size ────────────────────────────────
function ProductCard({ product, units, lines, onAdd, onRemove, onAddMany, onRemoveMany }: {
  product: Product;
  units: SellableUnit[];
  lines: Record<string, number>;
  onAdd: (k: string) => void;
  onRemove: (k: string) => void;
  onAddMany: (k: string) => void;
  onRemoveMany: (k: string) => void;
}) {
  const multiPack = units.length > 1;
  const subtotal = units.reduce((sum, u) => sum + (lines[u.unitKey] || 0) * u.price, 0);

  return (
    <View style={[s.card, subtotal > 0 && s.cardActive]}>
      <View style={s.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={s.productName}>{product.name}</Text>
          <View style={s.metaRow}>
            <Text style={s.sku}>{product.sku}</Text>
            {!multiPack && (
              <Text style={s.rate}>₹{inr(units[0].price)} / {product.unit}</Text>
            )}
            <Text style={s.gstTag}>GST {product.gstRate}%</Text>
          </View>
        </View>
        {subtotal > 0 && (
          <View style={s.subtotalBadge}>
            <Text style={s.subtotalText}>₹{inr(subtotal)}</Text>
          </View>
        )}
      </View>

      {units.map((unit) => (
        <View key={unit.unitKey} style={multiPack ? s.packRow : undefined}>
          {multiPack && (
            <View style={{ flex: 1 }}>
              <Text style={s.packName}>{unit.variantName}</Text>
              <Text style={s.packRate}>₹{inr(unit.price)}</Text>
            </View>
          )}
          <UnitStepper
            qty={lines[unit.unitKey] || 0}
            onAdd={() => onAdd(unit.unitKey)}
            onRemove={() => onRemove(unit.unitKey)}
            onAddMany={() => onAddMany(unit.unitKey)}
            onRemoveMany={() => onRemoveMany(unit.unitKey)}
          />
        </View>
      ))}
    </View>
  );
}

export default function CounterSaleScreen({ navigation, route }: any) {
  const { t } = useLanguage();
  const dispatch = useDispatch<AppDispatch>();
  const insets = useSafeAreaInsets();
  const user = useSelector((st: RootState) => st.auth.user);
  const { products, cart, pricesIncludeTax, stateCode, invoicePrefix, isLoaded } =
    useSelector((st: RootState) => st.catalog);

  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  /** Building the PDF takes a moment; the button has to say so. */
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Invoice | null>(null);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  /**
   * Books the uncollected part of a split as udhaar.
   *
   * A split that falls short is far more often a mistyped figure than a
   * deliberate loan, so the shortfall is refused unless this is ticked. Billing
   * to udhaar outright needs no tick — choosing it says the same thing.
   */
  const [splitOnUdhaar, setSplitOnUdhaar] = useState(false);
  /**
   * Bills this sale at trade rates.
   *
   * It is a property of the customer, not of the catalogue, so it lives with
   * the sale rather than being saved anywhere: the next walk-in must not
   * inherit the last mason's prices.
   */
  const [contractorMode, setContractorMode] = useState(false);
  /** Bills written with no connection and not yet sent. */
  const [pendingBills, setPendingBills] = useState(0);
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitCard, setSplitCard] = useState('');

  useEffect(() => {
    dispatch(ensureFreshCart());
    if (user?.shopId) dispatch(fetchCatalog(user.shopId));
  }, [dispatch, user?.shopId]);

  /**
   * Sends anything the phone billed while it had no connection.
   *
   * On focus, not on mount: the counter is a tab, so it stays mounted all day
   * and an effect keyed on load would run once and never again — a bill queued
   * at eleven would sit there unsent with nothing on screen to say so.
   *
   * Priming comes first. The phone only knows a number is used if it sent that
   * bill itself, so a fresh install would otherwise start the next offline bill
   * at 0001 and have it refused as a duplicate. Both are safe to repeat and
   * both are silent when there is no line.
   */
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        await billingService.primeSeries(user?.shopId);
        const waiting = await billingService.pendingCount();
        if (!alive) return;
        setPendingBills(waiting);
        if (!waiting) return;

        const { remaining } = await billingService.sync();
        if (alive) setPendingBills(remaining);
      })();
      return () => { alive = false; };
    }, [user?.shopId]),
  );

  // Every sellable line in the catalogue, indexed so the cart can be priced
  // without walking the product list again for each line.
  const unitsFor = useCallback(
    (product: Product) => (contractorMode ? contractorUnits(product) : getSellableUnits(product)),
    [contractorMode],
  );

  const unitsByKey = useMemo(() => {
    const map = new Map<string, SellableUnit>();
    products.forEach((p) => unitsFor(p).forEach((u) => map.set(u.unitKey, u)));
    return map;
  }, [products, unitsFor]);

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products
      .filter((p) => p.active)
      .filter((p) => category === 'all' || p.category === category)
      .filter((p) => !term
        || p.name.toLowerCase().includes(term)
        || p.sku.toLowerCase().includes(term))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [products, category, search]);

  /**
   * The cart, as invoice lines the totals engine and the API both understand.
   * The sellable-unit key rides along so the row can set a discount against
   * the line it belongs to.
   */
  const cartRows: { key: string; line: InvoiceDraftLine }[] = useMemo(() =>
    Object.entries(cart.lines)
      .filter(([, qty]) => qty > 0)
      .map(([key, qty]) => {
        const unit = unitsByKey.get(key);
        if (!unit) return null;
        return {
          key,
          line: {
            productKey: unit.productKey,
            variantKey: unit.variantKey,
            sku: unit.sku,
            name: unit.variantName ? `${unit.name} — ${unit.variantName}` : unit.name,
            unit: unit.unit,
            hsn: unit.hsn,
            qty,
            rate: cart.rateOverrides[key] ?? unit.price,
            discountPct: cart.discounts[key] ?? 0,
            gstRate: unit.gstRate,
          } as InvoiceDraftLine,
        };
      })
      .filter(Boolean) as { key: string; line: InvoiceDraftLine }[],
  [cart.lines, cart.rateOverrides, cart.discounts, unitsByKey]);

  const draftLines: InvoiceDraftLine[] = useMemo(
    () => cartRows.map((r) => r.line), [cartRows],
  );

  const interState = isInterState(cart.customerGstin, stateCode);
  const totals = useMemo(
    () => computeInvoiceTotals(draftLines, {
      pricesIncludeTax,
      interState,
      billDiscount: cart.billDiscount,
    }),
    [draftLines, pricesIncludeTax, interState, cart.billDiscount],
  );

  const itemCount = draftLines.reduce((n, l) => n + l.qty, 0);

  // What the customer has actually handed over. A single-mode sale covers the
  // bill by definition; udhaar collects nothing; a split is whatever was typed.
  const collected = paymentMode === 'split'
    ? (Number(splitCash) || 0) + (Number(splitUpi) || 0) + (Number(splitCard) || 0)
    : paymentMode === 'credit' ? 0 : totals.grandTotal;
  const uncollected = Math.max(0, Math.round((totals.grandTotal - collected) * 100) / 100);

  // Udhaar has to be asked for. Billing to udhaar says it; so does ticking it
  // on a split. Anything else left uncollected is a slip, and `shortfall` is
  // what the save button refuses over — the same rule the server applies.
  const onUdhaar = paymentMode === 'credit' || (paymentMode === 'split' && splitOnUdhaar);
  const { balanceDue, shortfall } = splitUncollected(totals.grandTotal, collected, onUdhaar);

  const paymentSplit = () => {
    if (paymentMode === 'split') {
      return { cash: Number(splitCash) || 0, upi: Number(splitUpi) || 0, card: Number(splitCard) || 0 };
    }
    if (paymentMode === 'credit') return {};
    return { [paymentMode]: totals.grandTotal };
  };

  const handleSave = async () => {
    if (!user?.shopId) {
      haptics.error();
      showAlert({ title: 'No shop assigned', message: 'Ask an admin to assign you to a shop before billing.' });
      return;
    }
    if (!draftLines.length) return;
    // The server refuses a bill that is not covered; say so here rather than
    // letting the staff member find out after a round trip.
    if (shortfall > 0) {
      haptics.error();
      showAlert({
        title: `₹${inr(shortfall)} ${t('shortOfTotal').toLowerCase()}`,
        message: t('collectFullAmount'),
      });
      return;
    }

    setSaving(true);
    try {
      // Through the queue, not straight at the API: with no connection the bill
      // is numbered and totalled on the phone and sent when there is one, so a
      // dead line never stops a sale.
      const { invoice, queued } = await billingService.raise({
        shopId: user.shopId,
        items: draftLines,
        customer: {
          name: cart.customerName.trim() || 'Cash Customer',
          phone: cart.customerPhone.trim(),
          gstin: cart.customerGstin.trim(),
        },
        paymentMode,
        payment: paymentSplit(),
        onUdhaar,
        billDiscount: cart.billDiscount.value > 0 ? cart.billDiscount : undefined,
        notes: cart.notes.trim(),
      }, {
        pricesIncludeTax,
        interState,
        invoicePrefix,
        shopName: user.shopName,
      });
      haptics.success();
      if (queued) setPendingBills(await billingService.pendingCount());
      setSaved(invoice);
      setCheckoutOpen(false);
      dispatch(clearCart());
      setPaymentMode('cash');
      setSplitOnUdhaar(false);
      setContractorMode(false);
      setSplitCash(''); setSplitUpi(''); setSplitCard('');
    } catch (err) {
      haptics.error();
      showAlert({
        title: 'Could not save the bill',
        message: apiErrorMessage(err, 'The bill was not saved. Check the connection and try again.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = async () => {
    if (!saved) return;
    haptics.light();
    const opened = await invoiceService.print(saved);
    if (!opened) {
      haptics.error();
      showAlert({
        title: 'Could not open the bill',
        message: 'No browser on this phone could open the print page. Try sharing it instead.',
      });
    }
  };

  /**
   * Takes some or all of a line back off the bill from the checkout sheet.
   *
   * An empty cart has nothing to pay for, so the sheet closes rather than
   * sitting there with a ₹0 total and a live "Collect" button.
   */
  const dropLine = (key: string, by: number) => {
    dispatch(removeFromCart({ key, by }));
    const remaining = Object.entries(cart.lines)
      .filter(([k, qty]) => (k === key ? qty - by > 0 : qty > 0));
    if (!remaining.length) setCheckoutOpen(false);
  };

  const confirmDiscard = () => {
    haptics.light();
    showAlert({
      title: 'Clear this bill?',
      message: `${itemCount} item${itemCount === 1 ? '' : 's'} will be removed from the counter.`,
      buttons: [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => { haptics.heavy(); dispatch(clearCart()); },
        },
      ],
    });
  };

  // ── Saved-bill confirmation ───────────────────────────────────────────────
  // Arriving from the Bills FAB (or anywhere else passing `fresh`) means the
  // person wants to start a sale, not look at the last one again.
  const fresh = route?.params?.fresh;
  useEffect(() => {
    if (fresh) setSaved(null);
  }, [fresh]);

  if (saved) {
    return (
      <View style={[s.screen, { paddingTop: insets.top }]}>
        <ScrollView contentContainerStyle={s.doneWrap}>
          <View style={s.doneTick}><Text style={s.doneTickText}>✓</Text></View>
          <Text style={s.doneTitle}>{t('billSaved')}</Text>
          <Text style={s.doneNo}>{saved.invoiceNo}</Text>
          <Text style={s.doneAmount}>₹{inr(saved.grandTotal)}</Text>
          {saved.balanceDue > 0 && (
            <Text style={s.doneDue}>₹{inr(saved.balanceDue)} {t('stillDue')}</Text>
          )}
          {saved.raisedOffline && (
            <Text style={s.doneOffline}>{t('savedOnPhoneOnly')}</Text>
          )}

          <TouchableOpacity style={s.primaryBtn} onPress={handlePrint}>
            <Text style={s.primaryBtnText}>{t('printOrPdf')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.secondaryBtn}
            onPress={async () => {
              haptics.light();
              setSending(true);
              try {
                const sent = await invoiceService.sendOnWhatsApp(saved, user?.shopName);
                haptics.success();
                if (!sent.attached) {
                  // Say so rather than let the shop believe a file went out.
                  showAlert({
                    title: 'Sent as a link',
                    message: 'The bill could not be turned into a PDF on this phone, so the link went instead.',
                  });
                }
              } finally {
                setSending(false);
              }
            }}
          >
            <Text style={s.secondaryBtnText}>{t('sendOnWhatsapp')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.secondaryBtn}
            disabled={sending}
            onPress={async () => {
              haptics.light();
              setSending(true);
              try {
                await invoiceService.share(saved, user?.shopName);
              } finally {
                setSending(false);
              }
            }}
          >
            <Text style={s.secondaryBtnText}>
              {sending ? t('preparingBill') : t('sendToCustomer')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.secondaryBtn}
            onPress={() => {
              haptics.light();
              navigation.navigate('InvoiceDetail', { invoiceId: saved.id || saved._id });
            }}
          >
            <Text style={s.secondaryBtnText}>{t('viewBill')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.medium(); setSaved(null); }}>
            <Text style={s.ghostBtnText}>{t('newSale')}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  // ── Counter ───────────────────────────────────────────────────────────────
  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t('counterSale')}</Text>
          <Text style={s.subtitle}>{user?.shopName || 'Shop'}</Text>
        </View>
        <TouchableOpacity
          style={s.headerLink}
          onPress={() => { haptics.light(); navigation.navigate('InvoiceList'); }}
        >
          <Text style={s.headerLinkText}>{t('billsTotal')}</Text>
        </TouchableOpacity>
      </View>

      {/* Unsent bills are shown at the counter rather than buried in a settings
          screen: the shopkeeper needs to know the server has not got them
          before the phone is wiped or reinstalled. */}
      {pendingBills > 0 && (
        <TouchableOpacity
          style={s.offlineBanner}
          onPress={async () => {
            haptics.light();
            const { remaining } = await billingService.sync();
            setPendingBills(remaining);
          }}
        >
          <Text style={s.offlineBannerText}>
            {pendingBills} {pendingBills === 1 ? t('billWaitingToSend') : t('billsWaitingToSend')}
          </Text>
          <Text style={s.offlineBannerAction}>{t('sendNow')}</Text>
        </TouchableOpacity>
      )}

      <TextInput
        style={s.search}
        placeholder={t('searchByNameOrSku')}
        placeholderTextColor={COLORS.muted}
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.chipScroll}
        contentContainerStyle={s.chipRow}
      >
        <TouchableOpacity
          style={[s.chip, category === 'all' && s.chipActive]}
          onPress={() => { haptics.selection(); setCategory('all'); }}
        >
          <Text style={[s.chipText, category === 'all' && s.chipTextActive]}>{t('allFilter')}</Text>
        </TouchableOpacity>
        {PRODUCT_CATEGORIES.map((c) => (
          <TouchableOpacity
            key={c.key}
            style={[s.chip, category === c.key && s.chipActive]}
            onPress={() => { haptics.selection(); setCategory(c.key); }}
          >
            <Text style={[s.chipText, category === c.key && s.chipTextActive]}>
              {c.icon} {c.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: SPACING.lg, paddingBottom: itemCount ? 180 : 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {!isLoaded && products.length === 0 && (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.xxl }} />
        )}
        {visibleProducts.map((product) => (
          <ProductCard
            key={product.key}
            product={product}
            units={unitsFor(product)}
            lines={cart.lines}
            onAdd={(k) => { haptics.light(); dispatch(addToCart({ key: k })); }}
            onRemove={(k) => { haptics.light(); dispatch(removeFromCart({ key: k })); }}
            onAddMany={(k) => { haptics.medium(); dispatch(addToCart({ key: k, by: 10 })); }}
            onRemoveMany={(k) => { haptics.medium(); dispatch(removeFromCart({ key: k, by: 10 })); }}
          />
        ))}
        {visibleProducts.length === 0 && isLoaded && (
          <Text style={s.empty}>
            {search ? `Nothing matches "${search}"` : 'No products in this category yet'}
          </Text>
        )}
      </ScrollView>

      {itemCount > 0 && (
        <View style={[s.cartBar, { paddingBottom: insets.bottom + SPACING.md }]}>
          <TouchableOpacity onPress={confirmDiscard} style={s.cartClear}>
            <Text style={s.cartClearText}>{t('clear')}</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.cartCount}>{itemCount} item{itemCount === 1 ? '' : 's'}</Text>
            <Text style={s.cartTotal}>₹{inr(totals.grandTotal)}</Text>
          </View>
          <TouchableOpacity style={s.checkoutBtn} onPress={() => { haptics.medium(); setCheckoutOpen(true); }}>
            <Text style={s.checkoutBtnText}>{t('checkoutArrow')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ── Checkout ─────────────────────────────────────────────────────── */}
      <Modal visible={checkoutOpen} animationType="slide" transparent onRequestClose={() => setCheckoutOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <View style={s.sheetGrip} />
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={s.sheetTitle}>{t('checkout')}</Text>

              {cartRows.map(({ key, line }) => (
                <View key={key} style={s.lineBlock}>
                  <View style={s.lineRow}>
                    <Text style={s.lineName} numberOfLines={1}>{line.name}</Text>
                    <Text style={s.lineQty}>{line.qty} × ₹{inr(line.rate)}</Text>
                    <Text style={s.lineTotal}>₹{inr(line.qty * line.rate)}</Text>
                  </View>
                  <View style={s.lineDiscountRow}>
                    {/* The quantity is correctable here too. Noticing a wrong
                        count at the payment screen used to mean closing it,
                        finding the product again and counting back down. */}
                    <StepButton
                      style={s.lineStep} textStyle={s.lineStepText} label="−"
                      onPress={() => { haptics.light(); dropLine(key, 1); }}
                    />
                    <StepButton
                      style={s.lineStep} textStyle={s.lineStepText} label="+"
                      onPress={() => { haptics.light(); dispatch(addToCart({ key })); }}
                    />
                    <TouchableOpacity
                      style={s.lineTakeOff}
                      onPress={() => { haptics.medium(); dropLine(key, line.qty); }}
                    >
                      <Text style={s.lineTakeOffText}>{t('takeOff')}</Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    <Text style={s.lineDiscountLabel}>{t('lineDiscount')}</Text>
                    <BufferedTextInput
                      style={s.lineDiscountInput}
                      placeholder="0"
                      placeholderTextColor={COLORS.muted}
                      keyboardType="numeric"
                      value={line.discountPct ? String(line.discountPct) : ''}
                      onChangeText={(v) => dispatch(setLineDiscount({
                        key,
                        discountPct: Number(v) || 0,
                      }))}
                    />
                    <Text style={s.lineDiscountLabel}>%</Text>
                  </View>
                </View>
              ))}

              {/* One discount on the whole bill, on top of any per-line ones.
                  It is spread back across the lines when the bill is totalled,
                  so the GST on each line stays right. */}
              <Text style={s.fieldLabel}>{t('billDiscount')}</Text>
              <View style={s.modeRow}>
                {(['amount', 'percent'] as const).map((type) => (
                  <TouchableOpacity
                    key={type}
                    style={[s.modeChip, cart.billDiscount.type === type && s.modeChipActive]}
                    onPress={() => {
                      haptics.selection();
                      dispatch(setBillDiscount({ type, value: cart.billDiscount.value }));
                    }}
                  >
                    <Text style={[
                      s.modeText,
                      cart.billDiscount.type === type && s.modeTextActive,
                    ]}>
                      {type === 'amount' ? t('offRupees') : t('offPercent')}
                    </Text>
                  </TouchableOpacity>
                ))}
                <BufferedTextInput
                  style={[s.input, s.discountInput]}
                  placeholder="0"
                  placeholderTextColor={COLORS.muted}
                  keyboardType="numeric"
                  value={cart.billDiscount.value ? String(cart.billDiscount.value) : ''}
                  onChangeText={(v) => dispatch(setBillDiscount({
                    type: cart.billDiscount.type,
                    value: Number(v) || 0,
                  }))}
                />
              </View>

              <View style={s.totalsBox}>
                {totals.discountTotal > 0 && (
                  <View style={s.totalLine}>
                    <Text style={s.totalLabel}>
                      {t('discount')}
                      {totals.billDiscountTotal > 0
                        ? ` (${t('discountOnBill')} ₹${inr(totals.billDiscountTotal)})`
                        : ''}
                    </Text>
                    <Text style={[s.totalValue, s.discountValue]}>
                      −₹{inr(totals.discountTotal, 2)}
                    </Text>
                  </View>
                )}
                <View style={s.totalLine}>
                  <Text style={s.totalLabel}>{t('taxableValue')}</Text>
                  <Text style={s.totalValue}>₹{inr(totals.taxableTotal, 2)}</Text>
                </View>
                {interState ? (
                  <View style={s.totalLine}>
                    <Text style={s.totalLabel}>IGST</Text>
                    <Text style={s.totalValue}>₹{inr(totals.igst, 2)}</Text>
                  </View>
                ) : (
                  <>
                    <View style={s.totalLine}>
                      <Text style={s.totalLabel}>CGST</Text>
                      <Text style={s.totalValue}>₹{inr(totals.cgst, 2)}</Text>
                    </View>
                    <View style={s.totalLine}>
                      <Text style={s.totalLabel}>SGST</Text>
                      <Text style={s.totalValue}>₹{inr(totals.sgst, 2)}</Text>
                    </View>
                  </>
                )}
                {totals.roundOff !== 0 && (
                  <View style={s.totalLine}>
                    <Text style={s.totalLabel}>{t('roundOff')}</Text>
                    <Text style={s.totalValue}>
                      {totals.roundOff > 0 ? '+' : '−'}₹{inr(Math.abs(totals.roundOff), 2)}
                    </Text>
                  </View>
                )}
                <View style={[s.totalLine, s.grandLine]}>
                  <Text style={s.grandLabel}>{t('totalPay')}</Text>
                  <Text style={s.grandValue}>₹{inr(totals.grandTotal)}</Text>
                </View>
              </View>

              <Text style={s.fieldLabel}>{t('customer')}</Text>
              <BufferedTextInput
                style={s.input}
                placeholder={t('nameOptional')}
                placeholderTextColor={COLORS.muted}
                value={cart.customerName}
                onChangeText={(v) => dispatch(setCustomerName(v))}
              />
              <BufferedTextInput
                style={s.input}
                placeholder={t('phoneOptional')}
                placeholderTextColor={COLORS.muted}
                keyboardType="phone-pad"
                value={cart.customerPhone}
                onChangeText={(v) => dispatch(setCustomerPhone(v))}
              />
              <BufferedTextInput
                style={s.input}
                placeholder={t('gstinForBusiness')}
                placeholderTextColor={COLORS.muted}
                autoCapitalize="characters"
                value={cart.customerGstin}
                onChangeText={(v) => dispatch(setCustomerGstin(v))}
              />
              {interState && (
                <Text style={s.hint}>{t('igstNote')}</Text>
              )}

              <TouchableOpacity
                style={[s.tradeToggle, contractorMode && s.tradeToggleOn]}
                onPress={() => { haptics.selection(); setContractorMode((v) => !v); }}
              >
                <View style={[s.checkbox, contractorMode && s.checkboxOn]}>
                  {contractorMode && <Text style={s.checkboxTick}>✓</Text>}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.tradeToggleText}>{t('contractorRates')}</Text>
                  <Text style={s.tradeToggleHint}>{t('contractorRatesHint')}</Text>
                </View>
              </TouchableOpacity>

              <Text style={s.fieldLabel}>{t('payment')}</Text>
              <View style={s.modeRow}>
                {(['cash', 'upi', 'card', 'credit', 'split'] as PaymentMode[]).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[s.modeChip, paymentMode === mode && s.modeChipActive]}
                    onPress={() => { haptics.selection(); setPaymentMode(mode); }}
                  >
                    <Text style={[s.modeText, paymentMode === mode && s.modeTextActive]}>
                      {mode === 'credit' ? t('udhaar') : mode.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {paymentMode === 'split' && (
                <View style={s.splitRow}>
                  <BufferedTextInput
                    style={[s.input, s.splitInput]} placeholder={t('payCash')} keyboardType="numeric"
                    placeholderTextColor={COLORS.muted} value={splitCash} onChangeText={setSplitCash}
                  />
                  <BufferedTextInput
                    style={[s.input, s.splitInput]} placeholder="UPI" keyboardType="numeric"
                    placeholderTextColor={COLORS.muted} value={splitUpi} onChangeText={setSplitUpi}
                  />
                  <BufferedTextInput
                    style={[s.input, s.splitInput]} placeholder={t('payCard')} keyboardType="numeric"
                    placeholderTextColor={COLORS.muted} value={splitCard} onChangeText={setSplitCard}
                  />
                </View>
              )}

              {/* The tick is what turns an uncovered split into udhaar, so it
                  only appears once a figure short of the total has been typed
                  — before that there is nothing to lend. */}
              {paymentMode === 'split' && collected > 0 && uncollected > 0 && (
                <TouchableOpacity
                  style={s.udhaarToggle}
                  onPress={() => { haptics.selection(); setSplitOnUdhaar((v) => !v); }}
                >
                  <View style={[s.checkbox, splitOnUdhaar && s.checkboxOn]}>
                    {splitOnUdhaar && <Text style={s.checkboxTick}>✓</Text>}
                  </View>
                  <Text style={s.udhaarToggleText}>{t('putRestOnUdhaar')}</Text>
                </TouchableOpacity>
              )}

              {/* A split opens with the three boxes empty, which is not yet a
                  shortfall — nothing has been typed. Say what to do until a
                  figure is entered, and only then what is still missing. */}
              {paymentMode === 'split' && collected === 0 && (
                <Text style={s.hintNote}>{t('splitHint')}</Text>
              )}
              {paymentMode === 'credit' && (
                <Text style={s.dueNote}>{t('wholeBillUdhaar')}</Text>
              )}
              {paymentMode === 'split' && collected > 0 && balanceDue > 0 && (
                <Text style={s.dueNote}>
                  ₹{inr(balanceDue)} {t('goesOnUdhaar')}
                </Text>
              )}
              {paymentMode === 'split' && collected > 0 && shortfall > 0 && (
                <Text style={s.dueNote}>
                  ₹{inr(shortfall)} {t('shortOfTotal')}
                </Text>
              )}

              <BufferedTextInput
                style={[s.input, { marginTop: SPACING.md }]}
                placeholder={t('noteOnBill')}
                placeholderTextColor={COLORS.muted}
                value={cart.notes}
                onChangeText={(v) => dispatch(setCartNotes(v))}
              />

              <TouchableOpacity
                style={[s.primaryBtn, saving && s.btnDisabled]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving
                  ? <ActivityIndicator color={COLORS.white} />
                  : <Text style={s.primaryBtnText}>Save bill · ₹{inr(totals.grandTotal)}</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setCheckoutOpen(false); }}>
                <Text style={s.ghostBtnText}>{t('backToCounter')}</Text>
              </TouchableOpacity>
            </ScrollView>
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
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.md, paddingBottom: SPACING.sm,
  },
  title: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.black },
  subtitle: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginTop: 2 },
  headerLink: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.primaryBg,
  },
  headerLinkText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: FONT_SIZE.sm },

  search: {
    marginHorizontal: SPACING.lg, marginTop: SPACING.sm,
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black,
  },

  chipScroll: { flexGrow: 0, marginTop: SPACING.md },
  chipRow: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  chip: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, backgroundColor: COLORS.white,
    borderWidth: 1, borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: FONT_SIZE.sm, color: COLORS.medium, fontWeight: '600' },
  chipTextActive: { color: COLORS.white },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.borderLight, ...SHADOWS.sm,
  },
  cardActive: { borderColor: COLORS.primaryLight },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: SPACING.sm },
  productName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: 3, flexWrap: 'wrap' },
  sku: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  rate: { fontSize: FONT_SIZE.sm, color: COLORS.primaryDark, fontWeight: '600' },
  gstTag: {
    fontSize: FONT_SIZE.xs, color: COLORS.medium,
    backgroundColor: COLORS.borderLight, paddingHorizontal: 6, paddingVertical: 1,
    borderRadius: BORDER_RADIUS.sm, overflow: 'hidden',
  },
  subtotalBadge: {
    backgroundColor: COLORS.primaryBg, paddingHorizontal: SPACING.sm, paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  subtotalText: { color: COLORS.primaryDark, fontWeight: '800', fontSize: FONT_SIZE.sm },

  packRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.borderLight, marginTop: SPACING.sm,
  },
  packName: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  packRate: { fontSize: FONT_SIZE.xs, color: COLORS.muted },

  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  stepBtn: {
    width: 42, height: 42, borderRadius: BORDER_RADIUS.md,
    alignItems: 'center', justifyContent: 'center',
  },
  stepMinus: { backgroundColor: COLORS.borderLight },
  stepPlus: { backgroundColor: COLORS.primary },
  stepDisabled: { opacity: 0.5 },
  stepText: { fontSize: 24, color: COLORS.dark, fontWeight: '600', lineHeight: 28 },
  stepTextPlus: { fontSize: 24, color: COLORS.white, fontWeight: '600', lineHeight: 28 },
  qtyBox: { minWidth: 44, alignItems: 'center' },
  qtyText: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.muted },
  qtyTextActive: { color: COLORS.black },

  empty: { textAlign: 'center', color: COLORS.muted, marginTop: SPACING.xxl, fontSize: FONT_SIZE.md },

  cartBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.md,
    backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border,
    ...SHADOWS.md,
  },
  cartClear: { paddingVertical: SPACING.sm, paddingHorizontal: SPACING.sm },
  cartClearText: { color: COLORS.danger, fontWeight: '600', fontSize: FONT_SIZE.sm },
  cartCount: { fontSize: FONT_SIZE.xs, color: COLORS.medium },
  cartTotal: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  checkoutBtn: {
    backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  checkoutBtnText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, maxHeight: '92%',
  },
  sheetGrip: {
    width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border,
    alignSelf: 'center', marginBottom: SPACING.md,
  },
  sheetTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black, marginBottom: SPACING.md },

  lineRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, gap: SPACING.sm },
  lineBlock: { borderBottomWidth: 1, borderBottomColor: COLORS.borderLight, paddingBottom: 4 },
  lineDiscountRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    paddingBottom: SPACING.xs,
  },
  lineDiscountLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  lineDiscountInput: {
    minWidth: 54, paddingVertical: 4, paddingHorizontal: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.sm,
    fontSize: FONT_SIZE.xs, color: COLORS.black, textAlign: 'right',
  },
  discountInput: { flex: 1, marginTop: 0, marginBottom: 0, minWidth: 80 },
  discountValue: { color: COLORS.success },
  lineName: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.dark },
  lineStep: {
    width: 30, height: 30, borderRadius: BORDER_RADIUS.sm, borderWidth: 1,
    borderColor: COLORS.border, backgroundColor: COLORS.white,
    alignItems: 'center', justifyContent: 'center',
  },
  lineStepText: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.dark },
  lineTakeOff: { paddingHorizontal: SPACING.sm, paddingVertical: 6 },
  lineTakeOffText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.danger },
  lineQty: { fontSize: FONT_SIZE.xs, color: COLORS.muted },
  lineTotal: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.black, minWidth: 64, textAlign: 'right' },

  totalsBox: {
    marginTop: SPACING.md, padding: SPACING.md,
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
  },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  totalLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium },
  totalValue: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  grandLine: {
    borderTopWidth: 2, borderTopColor: COLORS.primary,
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
  },
  grandLabel: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.primaryDark },
  grandValue: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.primaryDark },

  fieldLabel: {
    fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.muted,
    textTransform: 'uppercase', letterSpacing: 1,
    marginTop: SPACING.lg, marginBottom: SPACING.sm,
  },
  input: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black, marginBottom: SPACING.sm,
  },
  hint: { fontSize: FONT_SIZE.xs, color: COLORS.info, marginBottom: SPACING.sm },

  // alignItems matters: the bill-discount row sets a full-height input beside
  // these chips, and the default `stretch` pulled them to its height, which a
  // pill radius then rounded into circles.
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  modeChip: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    flexShrink: 0,
  },
  modeChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  modeText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.medium },
  modeTextActive: { color: COLORS.white },
  splitRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  splitInput: { flex: 1 },
  hintNote: {
    fontSize: FONT_SIZE.sm, color: COLORS.muted,
    marginTop: SPACING.sm, lineHeight: 18,
  },
  dueNote: {
    marginTop: SPACING.sm, fontSize: FONT_SIZE.sm, color: COLORS.warning, fontWeight: '600',
  },
  udhaarToggle: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.md,
  },
  checkbox: {
    width: 22, height: 22, borderRadius: BORDER_RADIUS.sm, borderWidth: 1.5,
    borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  checkboxTick: { color: COLORS.white, fontSize: FONT_SIZE.sm, fontWeight: '800' },
  udhaarToggleText: { fontSize: FONT_SIZE.sm, color: COLORS.medium, fontWeight: '600' },
  tradeToggle: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    marginTop: SPACING.lg, padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border,
  },
  tradeToggleOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryBg },
  tradeToggleText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark },
  tradeToggleHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 1 },
  offlineBanner: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.warningBg, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
  },
  offlineBannerText: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  offlineBannerAction: { fontSize: FONT_SIZE.sm, color: COLORS.primaryDark, fontWeight: '800' },

  primaryBtn: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.lg,
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
  secondaryBtn: {
    borderWidth: 1.5, borderColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.md,
  },
  secondaryBtnText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: FONT_SIZE.md },
  ghostBtn: { paddingVertical: SPACING.lg, alignItems: 'center' },
  ghostBtnText: { color: COLORS.medium, fontWeight: '600', fontSize: FONT_SIZE.md },
  btnDisabled: { opacity: 0.6 },

  doneWrap: { padding: SPACING.xl, alignItems: 'stretch', paddingTop: SPACING.xxxl },
  doneTick: {
    width: 72, height: 72, borderRadius: 36, backgroundColor: COLORS.successBg,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
  },
  doneTickText: { fontSize: 36, color: COLORS.success },
  doneTitle: {
    fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.medium,
    textAlign: 'center', marginTop: SPACING.lg,
  },
  doneNo: {
    fontSize: FONT_SIZE.md, color: COLORS.muted, textAlign: 'center', marginTop: 4,
  },
  doneAmount: {
    fontSize: FONT_SIZE.display, fontWeight: '800', color: COLORS.black,
    textAlign: 'center', marginTop: SPACING.sm,
  },
  doneDue: {
    fontSize: FONT_SIZE.md, color: COLORS.warning, fontWeight: '700',
    textAlign: 'center', marginTop: 4,
  },
  doneOffline: {
    fontSize: FONT_SIZE.sm, color: COLORS.warning, fontWeight: '600',
    textAlign: 'center', marginTop: SPACING.sm, lineHeight: 18,
  },
});
