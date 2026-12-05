import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../i18n';
import {
  TextInputProps,
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Modal, ActivityIndicator, Switch, RefreshControl, Image,
} from 'react-native';
import { showAlert } from '../components/AppAlert';
import { authService } from '../services/authService';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS, CLOUDINARY_CONFIG } from '../constants';
import { haptics } from '../utils/haptics';
import { pickImage, uploadToCloudinary, uploadErrorMessage } from '../services/imageUpload';

interface Shop {
  id: string;
  name: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  phone?: string;
  gstin?: string;
  /** Hosted scan of the signature printed above "Authorised Signatory". */
  signatureUrl?: string;
  isActive?: boolean;
}

const EMPTY_FORM = {
  name: '', address: '', latitude: '', longitude: '', phone: '', gstin: '', signatureUrl: '',
};

export default function ShopManagementScreen() {
  const { t } = useLanguage();
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingShop, setEditingShop] = useState<Shop | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [form, setForm] = useState(EMPTY_FORM);
  // The signature upload reports in the sheet, not through an alert: this is
  // a Modal, and iOS drops an alert raised from inside one.
  const [sigBusy, setSigBusy] = useState(false);
  const [sigError, setSigError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await authService.getShops();
      setShops(data as Shop[]);
    } catch {
      showAlert('Error', 'Could not load shops. Is the server running?');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    haptics.medium();
    setEditingShop(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setSigError(null);
    setShowModal(true);
  };

  const openEdit = (shop: Shop) => {
    haptics.light();
    setEditingShop(shop);
    setForm({
      name: shop.name,
      address: shop.address ?? '',
      latitude: shop.latitude != null ? String(shop.latitude) : '',
      longitude: shop.longitude != null ? String(shop.longitude) : '',
      phone: shop.phone ?? '',
      gstin: shop.gstin ?? '',
      signatureUrl: shop.signatureUrl ?? '',
    });
    setFormError(null);
    setSigError(null);
    setShowModal(true);
  };

  const validate = () => {
    if (!form.name.trim()) { setFormError('Shop name is required.'); return false; }
    if (!form.latitude || !form.longitude) { setFormError('Latitude and longitude are required.'); return false; }
    if (isNaN(Number(form.latitude)) || isNaN(Number(form.longitude))) { setFormError('Enter valid decimal coordinates.'); return false; }
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setFormError(null);
    haptics.medium();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        address: form.address.trim() || undefined,
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        phone: form.phone.trim() || undefined,
        gstin: form.gstin.trim().toUpperCase() || undefined,
        // Sent even when empty — that is how a signature is taken off again.
        signatureUrl: form.signatureUrl,
      };
      if (editingShop) {
        await authService.updateShop(editingShop.id, payload);
        setShops((prev) => prev.map((s) => s.id === editingShop.id ? { ...s, ...payload } : s));
        haptics.success();
        setShowModal(false);
        showAlert('Saved', `${payload.name} updated.`);
      } else {
        const created = await authService.createShop(payload);
        setShops((prev) => [...prev, { ...payload, id: created.id, isActive: true }]);
        haptics.success();
        setShowModal(false);
        showAlert('Created', `${payload.name} is now live.`);
      }
    } catch (err: any) {
      haptics.error();
      setFormError(err.response?.data?.error || 'Could not save shop. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  /**
   * Photograph or pick the signature, upload it, and keep the hosted URL on
   * the form. It is saved with the rest of the shop, so backing out of the
   * sheet leaves the old one in place.
   */
  const pickSignature = (source: 'camera' | 'gallery') => {
    haptics.light();
    setSigError(null);
    pickImage(
      source,
      async (uri) => {
        setSigBusy(true);
        try {
          const url = await uploadToCloudinary(uri, {
            folder: `${CLOUDINARY_CONFIG.FOLDER}/signatures`,
            fileName: 'signature.jpg',
          });
          haptics.success();
          setField('signatureUrl', url);
        } catch (err: any) {
          haptics.error();
          setSigError(`Could not upload: ${uploadErrorMessage(err)}`);
        } finally {
          setSigBusy(false);
        }
      },
      (message) => { haptics.error(); setSigError(message); },
    );
  };

  const toggleActive = (shop: Shop) => {
    const next = !shop.isActive;
    showAlert(
      `${next ? 'Enable' : 'Disable'} Shop`,
      `${next ? 'Activate' : 'Deactivate'} ${shop.name}? Staff at this shop will ${next ? 'regain' : 'lose'} access.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: next ? 'default' : 'destructive',
          onPress: async () => {
            try {
              await authService.updateShop(shop.id, { isActive: next });
              setShops((prev) => prev.map((s) => s.id === shop.id ? { ...s, isActive: next } : s));
              haptics.success();
            } catch {
              showAlert('Error', 'Could not update shop status.');
            }
          },
        },
      ]
    );
  };

  const setField = (key: keyof typeof EMPTY_FORM, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>;
  }

  return (
    <View style={styles.container}>
      {/* Stats bar */}
      <View style={styles.statsBar}>
        <StatPill label={t('totalPay')} value={shops.length} color={COLORS.primary} />
        <StatPill label={t('statusActive')} value={shops.filter((s) => s.isActive !== false).length} color={COLORS.success} />
        <StatPill label={t('statusInactive')} value={shops.filter((s) => s.isActive === false).length} color={COLORS.muted} />
        <TouchableOpacity style={styles.addBtn} onPress={openCreate}>
          <Text style={styles.addBtnText}>{t('addShop')}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { haptics.light(); setRefreshing(true); load(); }} tintColor={COLORS.primaryLight} />}
      >
        {shops.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyIcon}>🏪</Text>
            <Text style={styles.emptyTitle}>{t('noShopsYet')}</Text>
            <Text style={styles.emptySub}>{t('tapAddShopHint')}</Text>
          </View>
        ) : (
          shops.map((shop) => (
            <View key={shop.id} style={[styles.card, shop.isActive === false && styles.cardInactive]}>
              <View style={styles.cardHeader}>
                <View style={styles.shopIcon}>
                  <Text style={styles.shopIconText}>🏪</Text>
                </View>
                <View style={{ flex: 1, marginLeft: SPACING.md }}>
                  <Text style={styles.shopName}>{shop.name}</Text>
                  {shop.address ? (
                    <Text style={styles.shopAddress}>📍 {shop.address}</Text>
                  ) : shop.latitude ? (
                    <Text style={styles.shopAddress}>
                      📍 {shop.latitude?.toFixed(4)}, {shop.longitude?.toFixed(4)}
                    </Text>
                  ) : (
                    <Text style={[styles.shopAddress, { color: COLORS.warning }]}>{t('noLocationSet')}</Text>
                  )}
                </View>
                <TouchableOpacity style={styles.editBtn} onPress={() => openEdit(shop)}>
                  <Text style={styles.editBtnText}>{t('edit')}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.cardFooter}>
                <View style={styles.radiusBadge}>
                  <Text style={styles.radiusText}>
                    {shop.gstin ? `GSTIN ${shop.gstin}` : 'No GSTIN set'}
                  </Text>
                </View>
                <View style={styles.activeRow}>
                  <Text style={styles.activeLabel}>{shop.isActive !== false ? 'Active' : 'Inactive'}</Text>
                  <Switch
                    value={shop.isActive !== false}
                    onValueChange={() => { haptics.medium(); toggleActive(shop); }}
                    trackColor={{ false: COLORS.dangerBg, true: COLORS.successBg }}
                    thumbColor={shop.isActive !== false ? COLORS.success : COLORS.danger}
                  />
                </View>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Create / Edit Modal */}
      <Modal visible={showModal} animationType="slide" presentationStyle="pageSheet">
        <View style={styles.modal}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editingShop ? 'Edit Shop' : 'New Shop'}</Text>
            <TouchableOpacity onPress={() => setShowModal(false)}>
              <Text style={styles.modalClose}>{t('closeX')}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
            {formError && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>⚠️ {formError}</Text>
              </View>
            )}
            <Field label={t('shopNameRequired')} value={form.name} onChangeText={(v) => setField('name', v)} placeholder={t('egShopName')} />
            <Field label={t('address')} value={form.address} onChangeText={(v) => setField('address', v)} placeholder={t('egAddress')} />

            <View style={styles.coordRow}>
              <View style={{ flex: 1 }}>
                <Field label={t('latitudeRequired')} value={form.latitude} onChangeText={(v) => setField('latitude', v)} placeholder="25.4358" keyboardType="decimal-pad" />
              </View>
              <View style={{ width: SPACING.md }} />
              <View style={{ flex: 1 }}>
                <Field label={t('longitudeRequired')} value={form.longitude} onChangeText={(v) => setField('longitude', v)} placeholder="81.8463" keyboardType="decimal-pad" />
              </View>
            </View>



            <View style={styles.coordHint}>
              <Text style={styles.coordHintText}>
                💡 Open Google Maps, long-press your shop location, and copy the coordinates shown at the top.
              </Text>
            </View>

            <Field
              label={t('phone')}
              value={form.phone}
              onChangeText={(v) => setField('phone', v)}
              placeholder="0532-2260100"
              keyboardType="phone-pad"
              hint="Printed in the invoice header"
            />
            <Field
              label="GSTIN"
              value={form.gstin}
              onChangeText={(v) => setField('gstin', v)}
              placeholder="09AAACS1234H1ZX"
              hint="Printed on every bill, and decides CGST/SGST against the customer's state"
            />

            {/* ── Signature printed on the invoice ─────────────────────── */}
            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>Signature on invoices</Text>
              <View style={styles.sigRow}>
                {form.signatureUrl ? (
                  <Image
                    source={{ uri: form.signatureUrl }}
                    style={styles.sigPreview}
                    resizeMode="contain"
                  />
                ) : (
                  <View style={[styles.sigPreview, styles.sigEmpty]}>
                    <Text style={styles.sigEmptyText}>✍️</Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  {/* Camera and gallery get a button each. Offering the choice
                      in an alert first would put one modal inside another,
                      which iOS will not present. */}
                  {sigBusy ? (
                    <View style={styles.sigBtn}>
                      <ActivityIndicator size="small" color={COLORS.primary} />
                    </View>
                  ) : (
                    <View style={styles.sigBtnRow}>
                      <TouchableOpacity style={styles.sigBtn} onPress={() => pickSignature('camera')}>
                        <Text style={styles.sigBtnText}>📷 Photo</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.sigBtn} onPress={() => pickSignature('gallery')}>
                        <Text style={styles.sigBtnText}>🖼 Gallery</Text>
                      </TouchableOpacity>
                      {!!form.signatureUrl && (
                        <TouchableOpacity
                          style={styles.sigBtn}
                          onPress={() => { haptics.light(); setField('signatureUrl', ''); }}
                        >
                          <Text style={[styles.sigBtnText, { color: COLORS.danger }]}>✕</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              </View>
              <Text style={styles.fieldHint}>
                Sign a blank sheet of paper and photograph it, or use the shop's stamp.
                It prints above "Authorised Signatory". Leave it empty to sign by hand.
              </Text>
              {!!sigError && <Text style={styles.sigError}>{sigError}</Text>}
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.saveBtnText}>{editingShop ? 'Save Changes' : 'Create Shop'}</Text>}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType, hint }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
  hint?: string;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.fieldInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        keyboardType={keyboardType ?? 'default'}
        autoCapitalize="none"
      />
      {hint && <Text style={styles.fieldHint}>{hint}</Text>}
    </View>
  );
}

function StatPill({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={styles.statPill}>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  statsBar: {
    flexDirection: 'row', alignItems: 'center', padding: SPACING.lg,
    backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
    gap: SPACING.sm,
  },
  statPill: {
    alignItems: 'center', backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.border,
  },
  statValue: { fontSize: FONT_SIZE.lg, fontWeight: '800' },
  statLabel: { fontSize: 10, color: COLORS.muted, marginTop: 1 },
  addBtn: {
    marginLeft: 'auto' as any, backgroundColor: COLORS.primary,
    borderRadius: BORDER_RADIUS.sm, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
  },
  addBtnText: { color: '#fff', fontWeight: '700', fontSize: FONT_SIZE.sm },

  list: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },

  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyIcon: { fontSize: 52, marginBottom: SPACING.md },
  emptyTitle: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.dark },
  emptySub: { fontSize: FONT_SIZE.sm, color: COLORS.muted, marginTop: SPACING.sm, textAlign: 'center' },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.sm, overflow: 'hidden',
  },
  cardInactive: { opacity: 0.55 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', padding: SPACING.lg },
  shopIcon: {
    width: 48, height: 48, borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.primaryBg, alignItems: 'center', justifyContent: 'center',
  },
  shopIconText: { fontSize: 24 },
  shopName: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.black },
  shopAddress: { fontSize: FONT_SIZE.sm, color: COLORS.muted, marginTop: 2 },
  editBtn: {
    backgroundColor: COLORS.primaryBg, borderRadius: BORDER_RADIUS.sm,
    paddingHorizontal: SPACING.md, paddingVertical: 6, borderWidth: 1, borderColor: COLORS.border,
  },
  editBtnText: { fontSize: FONT_SIZE.sm, color: COLORS.primary, fontWeight: '700' },

  cardFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight, backgroundColor: COLORS.surface,
  },
  radiusBadge: { backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.full, paddingHorizontal: SPACING.md, paddingVertical: 4, borderWidth: 1, borderColor: COLORS.border },
  radiusText: { fontSize: FONT_SIZE.sm, color: COLORS.medium, fontWeight: '600' },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  activeLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium },

  modal: { flex: 1, backgroundColor: COLORS.white },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: SPACING.xl, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight,
  },
  modalTitle: { fontSize: FONT_SIZE.xl, fontWeight: '700', color: COLORS.black },
  modalClose: { color: COLORS.primary, fontWeight: '600' },
  modalBody: { flex: 1, padding: SPACING.xl },
  errorBanner: {
    backgroundColor: COLORS.dangerBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.danger,
  },
  errorBannerText: { fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600', lineHeight: 20 },

  fieldWrap: { marginBottom: SPACING.lg },
  fieldLabel: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.dark, marginBottom: 8 },
  fieldInput: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.sm,
    paddingHorizontal: SPACING.md, height: 48, fontSize: FONT_SIZE.md,
    color: COLORS.black, backgroundColor: COLORS.surface,
  },
  fieldHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 4 },
  sigRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  sigPreview: {
    width: 108, height: 56, borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  sigEmpty: { alignItems: 'center', justifyContent: 'center' },
  sigEmptyText: { fontSize: 22 },
  sigBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  sigBtn: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  sigBtnText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.dark },
  sigError: { fontSize: FONT_SIZE.xs, color: COLORS.danger, marginTop: 6 },
  coordRow: { flexDirection: 'row' },
  coordHint: {
    backgroundColor: COLORS.primaryBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.xl,
    borderWidth: 1, borderColor: COLORS.border,
  },
  coordHintText: { fontSize: FONT_SIZE.sm, color: COLORS.primaryLight, lineHeight: 20 },

  saveBtn: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    height: 56, alignItems: 'center', justifyContent: 'center', marginBottom: 40,
  },
  saveBtnText: { color: '#fff', fontSize: FONT_SIZE.lg, fontWeight: '700' },
});
