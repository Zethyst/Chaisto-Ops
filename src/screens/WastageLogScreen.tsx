import React, { useEffect, useState } from 'react';
import { useLanguage } from '../i18n';
import type { TranslationKey } from '../i18n/translations';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput,  ActivityIndicator, RefreshControl, Modal,
  Keyboard, TouchableWithoutFeedback, KeyboardAvoidingView, Platform,
} from 'react-native';
import { showAlert } from '../components/AppAlert';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { wastageService } from '../services/wastageService';
import { WastageLog, WastageItem } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { todayISO } from '../utils/date';
import { apiErrorMessage } from '../utils/apiError';
import { useLoggingShop } from './useLoggingShop';
import MonthNavigator, { currentMonth, useMonthLabel } from '../components/MonthNavigator';
import DateSeparator from '../components/DateSeparator';
import DateStrip, { defaultDayFor } from '../components/DateStrip';

// A hardware shop writes stock off by the kind of thing it is, not by a fixed
// ingredient list — the SKU itself goes in the note.
const ITEMS = [
  { key: 'tools', label: 'Tools', unit: 'piece', icon: '🔨' },
  { key: 'fasteners', label: 'Fasteners', unit: 'box', icon: '🔩' },
  { key: 'plumbing', label: 'Plumbing', unit: 'piece', icon: '🚿' },
  { key: 'electrical', label: 'Electrical', unit: 'piece', icon: '💡' },
  { key: 'paint', label: 'Paint', unit: 'litre', icon: '🎨' },
  { key: 'sanitary', label: 'Sanitary', unit: 'piece', icon: '🚰' },
  { key: 'building', label: 'Building', unit: 'bag', icon: '🧱' },
  { key: 'other', label: 'Other', unit: 'piece', icon: '📦' },
] as const;

const REASONS = ['damaged', 'broken', 'rusted', 'returned', 'expired', 'theft', 'other'] as const;

// The reason is stored in English — it is a data value the backend also uses.
// Only its presentation is translated.
const REASON_KEY: Record<typeof REASONS[number], TranslationKey> = {
  damaged: 'reasonDamaged', broken: 'reasonBroken', rusted: 'reasonRusted',
  returned: 'reasonReturned', expired: 'reasonExpired', theft: 'reasonTheft',
  other: 'reasonOther',
};


export default function WastageLogScreen() {
  const monthLabel = useMonthLabel();
  const { t } = useLanguage();
  const { user } = useSelector((s: RootState) => s.auth);
  const { canPickShop, shops, selectedShopId, setSelectedShopId, missingShopMessage } = useLoggingShop();

  const [month, setMonth] = useState(currentMonth());
  const [logs, setLogs] = useState<WastageLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form state
  // The day the wastage is logged against — defaults into whichever month is
  // being browsed, so a past month can be filled in
  const [entryDate, setEntryDate] = useState(todayISO());
  const [selectedItem, setSelectedItem] = useState<typeof ITEMS[number]['key']>('tools');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<typeof REASONS[number]>('expired');
  const [notes, setNotes] = useState('');

  const load = async () => {
    try {
      const data = await wastageService.getWastageLogs({ shopId: canPickShop ? undefined : user?.shopId, month });
      setLogs(data);
    } catch {
      showAlert('Error', 'Could not load wastage logs');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [month]);

  const handleSave = async () => {
    const qty = parseFloat(quantity);
    if (!quantity || isNaN(qty) || qty <= 0) {
      setFormError('Enter a valid quantity.');
      return;
    }
    if (missingShopMessage) {
      setFormError(missingShopMessage);
      return;
    }
    setFormError(null);
    haptics.medium();
    setSaving(true);
    const itemMeta = ITEMS.find((i) => i.key === selectedItem)!;
    try {
      await wastageService.logWastage({
        shopId: selectedShopId!,
        date: entryDate,
        items: [{ item: selectedItem, quantity: qty, unit: itemMeta.unit, reason }],
        notes: notes.trim() || undefined,
      });
      haptics.success();
      setShowForm(false);
      setQuantity('');
      setNotes('');
      load();
    } catch (err: any) {
      haptics.error();
      setFormError(apiErrorMessage(err, 'Could not save. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const totalLoss = logs.reduce((s, l) => s + (l.totalEstimatedLoss || 0), 0);

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>;
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { haptics.light(); setRefreshing(true); load(); }} tintColor={COLORS.primaryLight} />}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.headerTitle}>{t('screenWastage')}</Text>
            <Text style={styles.headerSub}>{monthLabel(month)}</Text>
          </View>
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => {
              haptics.light();
              setFormError(null);
              setEntryDate(defaultDayFor(month));
              setShowForm(true);
            }}
          >
            <Text style={styles.addBtnText}>{t('logEntry')}</Text>
          </TouchableOpacity>
        </View>

        <MonthNavigator value={month} onChange={setMonth} />

        {totalLoss > 0 && (
          <View style={styles.lossCard}>
            <Text style={styles.lossLabel}>{t('estimatedLoss')} · {monthLabel(month)}</Text>
            <Text style={styles.lossAmount}>₹{totalLoss.toLocaleString('en-IN')}</Text>
          </View>
        )}

        <Text style={styles.sectionTitle}>{t('entriesCount')} ({logs.length})</Text>
        {logs.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={{ fontSize: 40 }}>♻️</Text>
            <Text style={styles.emptyText}>{t('noWastageIn')} {monthLabel(month)}</Text>
          </View>
        ) : (
          logs.map((log, i) => {
            const lid = (log as any)._id || log.id;
            const startsNewDay = i === 0 || logs[i - 1].date !== log.date;
            return (
              <React.Fragment key={lid}>
                {startsNewDay && <DateSeparator date={log.date} />}
                <View style={styles.logCard}>
                <View style={styles.logHeader}>
                  {log.totalEstimatedLoss > 0 && (
                    <Text style={styles.logLoss}>~₹{log.totalEstimatedLoss} loss</Text>
                  )}
                </View>
                {log.items.map((item, i) => {
                  const meta = ITEMS.find((it) => it.key === item.item);
                  return (
                    <View key={i} style={styles.itemRow}>
                      <Text style={styles.itemIcon}>{meta?.icon || '📦'}</Text>
                      <Text style={styles.itemText}>
                        {meta?.label || item.item}: <Text style={styles.itemQty}>{item.quantity} {item.unit}</Text>
                      </Text>
                      <View style={[styles.reasonBadge, { backgroundColor: reasonColor(item.reason).bg }]}>
                        <Text style={[styles.reasonText, { color: reasonColor(item.reason).text }]}>{t(REASON_KEY[item.reason as typeof REASONS[number]] ?? 'reasonOther')}</Text>
                      </View>
                    </View>
                  );
                })}
                {log.notes ? <Text style={styles.logNotes}>Note: {log.notes}</Text> : null}
                </View>
              </React.Fragment>
            );
          })
        )}
      </ScrollView>

      <Modal visible={showForm} animationType="slide" transparent onRequestClose={() => setShowForm(false)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('logWastage')}</Text>

            {formError && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>⚠️ {formError}</Text>
              </View>
            )}

            {/* Admins have no shop of their own, so they choose one */}
            {canPickShop && shops.length > 0 && (
              <>
                <Text style={styles.fieldLabel}>{t('shop')}</Text>
                <View style={styles.shopRow}>
                  {shops.map((st) => (
                    <TouchableOpacity
                      key={st.id}
                      style={[styles.shopChip, selectedShopId === st.id && styles.shopChipActive]}
                      onPress={() => { haptics.selection(); setSelectedShopId(st.id); }}
                    >
                      <Text style={[styles.shopChipText, selectedShopId === st.id && styles.shopChipTextActive]}>
                        {st.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            <Text style={styles.fieldLabel}>{t('date')}</Text>
            <DateStrip value={entryDate} onChange={setEntryDate} month={month} />
            <View style={{ height: SPACING.md }} />

            <Text style={styles.fieldLabel}>{t('item')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.lg }}>
              {ITEMS.map((item) => (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.itemOption, selectedItem === item.key && styles.itemOptionActive]}
                  onPress={() => { haptics.selection(); setSelectedItem(item.key); }}
                >
                  <Text style={{ fontSize: 22 }}>{item.icon}</Text>
                  <Text style={[styles.itemOptionLabel, selectedItem === item.key && styles.itemOptionLabelActive]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.fieldLabel}>
              Quantity ({ITEMS.find((i) => i.key === selectedItem)?.unit})
            </Text>
            <TextInput
              style={styles.input}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="numeric"
              placeholder="0"
              placeholderTextColor={COLORS.muted}
            />

            <Text style={styles.fieldLabel}>{t('reason')}</Text>
            <View style={styles.reasonRow}>
              {REASONS.map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.reasonOption, reason === r && styles.reasonOptionActive]}
                  onPress={() => { haptics.selection(); setReason(r); }}
                >
                  <Text style={[styles.reasonOptionText, reason === r && styles.reasonOptionTextActive]}>{t(REASON_KEY[r])}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.fieldLabel}>{t('notesOptional')}</Text>
            <TextInput
              style={styles.input}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('anyAdditionalNotes')}
              placeholderTextColor={COLORS.muted}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowForm(false)}>
                <Text style={styles.cancelText}>{t('cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={handleSave} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.saveBtnText}>{t('save')}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
        </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function reasonColor(reason: string): { bg: string; text: string } {
  const map: Record<string, { bg: string; text: string }> = {
    expired: { bg: COLORS.dangerBg, text: COLORS.danger },
    spilled: { bg: COLORS.infoBg, text: COLORS.info },
    unsold: { bg: COLORS.warningBg, text: COLORS.warning },
    damaged: { bg: '#FFF0E6', text: '#D97706' },
    other: { bg: COLORS.surface, text: COLORS.muted },
  };
  return map[reason] || { bg: COLORS.surface, text: COLORS.muted };
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  content: { paddingBottom: 40 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: SPACING.xl, backgroundColor: COLORS.white,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  headerSub: { fontSize: FONT_SIZE.sm, color: COLORS.muted, marginTop: 2 },
  addBtn: { backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
  addBtnText: { color: '#fff', fontWeight: '700', fontSize: FONT_SIZE.md },

  lossCard: {
    margin: SPACING.xl, backgroundColor: COLORS.dangerBg, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.danger,
  },
  lossLabel: { fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600' },
  lossAmount: { fontSize: FONT_SIZE.xxxl, fontWeight: '800', color: COLORS.danger, marginTop: 4 },

  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.black, paddingHorizontal: SPACING.xl, marginBottom: SPACING.md },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xxxl },
  emptyText: { fontSize: FONT_SIZE.md, color: COLORS.muted, marginTop: SPACING.md },

  logCard: {
    backgroundColor: COLORS.white, marginHorizontal: SPACING.xl, marginBottom: SPACING.md,
    borderRadius: BORDER_RADIUS.md, padding: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.sm,
  },
  logHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md, gap: SPACING.sm },
  logDate: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.black },
  logLoss: { fontSize: FONT_SIZE.xs, color: COLORS.danger, fontWeight: '700' },
  itemRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  itemIcon: { fontSize: 18, marginRight: SPACING.sm },
  itemText: { flex: 1, fontSize: FONT_SIZE.sm, color: COLORS.dark },
  itemQty: { fontWeight: '700' },
  reasonBadge: { borderRadius: BORDER_RADIUS.full, paddingHorizontal: SPACING.sm, paddingVertical: 2 },
  reasonText: { fontSize: 11, fontWeight: '700' },
  logNotes: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: SPACING.sm, fontStyle: 'italic' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: COLORS.white, borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl, padding: SPACING.xl, paddingBottom: 40,
  },
  modalTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black, marginBottom: SPACING.xl },
  shopRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginBottom: SPACING.sm },
  shopChip: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.full,
    paddingHorizontal: SPACING.md, paddingVertical: 6,
    borderWidth: 1, borderColor: COLORS.border,
  },
  shopChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  shopChipText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark },
  shopChipTextActive: { color: '#fff' },

  errorBanner: {
    backgroundColor: COLORS.dangerBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.danger,
  },
  errorBannerText: { fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600', lineHeight: 20 },
  fieldLabel: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark, marginBottom: SPACING.sm },
  itemOption: {
    alignItems: 'center', marginRight: SPACING.sm, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border, padding: SPACING.md,
    backgroundColor: COLORS.surface, minWidth: 70,
  },
  itemOptionActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryBg },
  itemOptionLabel: { fontSize: 11, color: COLORS.dark, marginTop: 4 },
  itemOptionLabelActive: { color: COLORS.primary, fontWeight: '700' },
  input: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black, backgroundColor: COLORS.surface,
    marginBottom: SPACING.lg,
  },
  reasonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginBottom: SPACING.lg },
  reasonOption: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.full,
    paddingHorizontal: SPACING.md, paddingVertical: 6,
  },
  reasonOptionActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryBg },
  reasonOptionText: { fontSize: FONT_SIZE.sm, color: COLORS.dark },
  reasonOptionTextActive: { color: COLORS.primary, fontWeight: '700' },
  modalActions: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.md },
  cancelBtn: {
    flex: 1, borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md, alignItems: 'center',
  },
  cancelText: { fontSize: FONT_SIZE.md, color: COLORS.medium, fontWeight: '600' },
  saveBtn: { flex: 2, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, paddingVertical: SPACING.md, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: FONT_SIZE.md },
});
