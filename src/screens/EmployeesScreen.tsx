import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal,
  ActivityIndicator, RefreshControl, Switch,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { employeeService } from '../services/employeeService';
import { Employee } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { inr } from '../utils/invoiceTotals';
import { todayISO } from '../utils/date';
import { haptics } from '../utils/haptics';
import { showAlert } from '../components/AppAlert';
import BufferedTextInput from '../components/BufferedTextInput';
import { apiErrorMessage } from '../utils/apiError';

const blankDraft = () => ({
  name: '',
  phone: '',
  role: '',
  monthlySalary: '',
  joinedOn: todayISO(),
});

/**
 * The people who work at the shop.
 *
 * Not accounts: the shop signs in once and everyone uses that login. This
 * register exists so attendance can be marked against a name and pay can be
 * worked out from a salary — nothing here grants access to anything.
 */
export default function EmployeesScreen({ navigation }: any) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { user } = useSelector((s: RootState) => s.auth);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [draft, setDraft] = useState(blankDraft());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEmployees(await employeeService.getEmployees({ includeInactive: showInactive }));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the employee register.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showInactive]);

  useEffect(() => { load(); }, [load]);

  const openNew = () => {
    haptics.light();
    setEditing(null);
    setDraft(blankDraft());
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (employee: Employee) => {
    haptics.light();
    setEditing(employee);
    setDraft({
      name: employee.name,
      phone: employee.phone ?? '',
      role: employee.role ?? '',
      monthlySalary: employee.monthlySalary ? String(employee.monthlySalary) : '',
      joinedOn: employee.joinedOn ?? todayISO(),
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!draft.name.trim()) {
      setFormError('A name is needed — attendance is marked against it.');
      return;
    }
    const salary = Number(draft.monthlySalary) || 0;
    if (salary < 0) {
      setFormError('Salary cannot be negative.');
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        name: draft.name.trim(),
        phone: draft.phone.trim(),
        role: draft.role.trim(),
        monthlySalary: salary,
        joinedOn: draft.joinedOn,
      };
      if (editing) {
        await employeeService.updateEmployee(editing.id || editing._id || '', payload);
      } else {
        await employeeService.addEmployee({ ...payload, shopId: user?.shopId });
      }
      haptics.success();
      setFormOpen(false);
      load();
    } catch (err) {
      haptics.error();
      setFormError(apiErrorMessage(err, 'Could not save. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const confirmSetActive = (employee: Employee, isActive: boolean) => {
    haptics.light();
    showAlert({
      title: isActive ? `Bring ${employee.name} back?` : `${employee.name} has left?`,
      message: isActive
        ? 'They go back on the register and can be marked present again.'
        : 'They come off the register. Their past attendance and pay stay on record.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isActive ? 'Bring back' : 'Mark as left',
          style: isActive ? 'default' : 'destructive',
          onPress: async () => {
            haptics.heavy();
            try {
              await employeeService.setActive(employee.id || employee._id || '', isActive);
              load();
            } catch (err) {
              haptics.error();
              showAlert({
                title: 'Could not update',
                message: apiErrorMessage(err, 'The register is unchanged.'),
              });
            }
          },
        },
      ],
    });
  };

  const payrollTotal = employees
    .filter((e) => e.isActive)
    .reduce((sum, e) => sum + (e.monthlySalary || 0), 0);

  return (
    <View style={s.screen}>
      <ScrollView
        contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + 110 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { haptics.light(); setRefreshing(true); load(); }}
            tintColor={COLORS.primaryLight}
          />
        }
      >
        <View style={s.summary}>
          <View style={s.summaryCell}>
            <Text style={s.summaryValue}>{employees.filter((e) => e.isActive).length}</Text>
            <Text style={s.summaryLabel}>{t('onTheRegister')}</Text>
          </View>
          <View style={s.summaryDivider} />
          <View style={s.summaryCell}>
            <Text style={s.summaryValue}>₹{inr(payrollTotal)}</Text>
            <Text style={s.summaryLabel}>{t('monthlySalaries')}</Text>
          </View>
        </View>

        <View style={s.toggleRow}>
          <Text style={s.toggleLabel}>{t('showFormerStaff')}</Text>
          <Switch
            value={showInactive}
            onValueChange={(v) => { haptics.selection(); setLoading(true); setShowInactive(v); }}
            trackColor={{ true: COLORS.primaryLight, false: COLORS.border }}
            thumbColor={showInactive ? COLORS.primary : COLORS.muted}
          />
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.xxl }} />
        ) : employees.length === 0 ? (
          <Text style={s.empty}>
            {error || 'Nobody on the register yet. Add whoever works here so you can mark attendance.'}
          </Text>
        ) : (
          employees.map((employee) => (
            <View key={employee.id || employee._id} style={[s.card, !employee.isActive && s.cardOff]}>
              <View style={s.cardTop}>
                <View style={s.avatar}>
                  <Text style={s.avatarText}>{employee.name.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1, marginLeft: SPACING.md }}>
                  <Text style={[s.name, !employee.isActive && s.nameOff]}>{employee.name}</Text>
                  <Text style={s.meta}>
                    {employee.role || 'Staff'}
                    {employee.phone ? ` · ${employee.phone}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.salary}>₹{inr(employee.monthlySalary)}</Text>
                  <Text style={s.salaryLabel}>{t('aMonth')}</Text>
                </View>
              </View>

              <View style={s.cardActions}>
                <TouchableOpacity style={s.action} onPress={() => openEdit(employee)}>
                  <Text style={s.actionText}>{t('edit')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.action}
                  onPress={() => { haptics.light(); navigation.navigate('Attendance'); }}
                >
                  <Text style={s.actionText}>{t('screenAttendance')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.action}
                  onPress={() => confirmSetActive(employee, !employee.isActive)}
                >
                  <Text style={[s.actionText, employee.isActive && { color: COLORS.danger }]}>
                    {employee.isActive ? 'Mark as left' : 'Bring back'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <TouchableOpacity style={[s.fab, { bottom: insets.bottom + SPACING.lg }]} onPress={openNew}>
        <Text style={s.fabText}>{t('addEmployee')}</Text>
      </TouchableOpacity>

      {/* ── Add / edit ───────────────────────────────────────────────────── */}
      <Modal visible={formOpen} transparent animationType="slide" onRequestClose={() => setFormOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={s.sheetTitle}>{editing ? editing.name : 'Add an employee'}</Text>
              <Text style={s.sheetNote}>
                This is a register entry, not a login — the shop has one shared account.
              </Text>

              {formError && (
                <View style={s.errorBanner}>
                  <Text style={s.errorBannerText}>⚠️ {formError}</Text>
                </View>
              )}

              <BufferedTextInput
                style={s.input}
                placeholder={t('name')}
                placeholderTextColor={COLORS.muted}
                value={draft.name}
                onChangeText={(v) => setDraft({ ...draft, name: v })}
              />
              <BufferedTextInput
                style={s.input}
                placeholder={t('phoneOptional')}
                placeholderTextColor={COLORS.muted}
                keyboardType="phone-pad"
                value={draft.phone}
                onChangeText={(v) => setDraft({ ...draft, phone: v })}
              />
              <BufferedTextInput
                style={s.input}
                placeholder={t('roleePlaceholder')}
                placeholderTextColor={COLORS.muted}
                value={draft.role}
                onChangeText={(v) => setDraft({ ...draft, role: v })}
              />
              <BufferedTextInput
                style={s.input}
                placeholder={t('monthlySalaryRupees')}
                placeholderTextColor={COLORS.muted}
                keyboardType="numeric"
                value={draft.monthlySalary}
                onChangeText={(v) => setDraft({ ...draft, monthlySalary: v })}
              />
              <Text style={s.fieldHint}>
                Payroll takes this and deducts for absences from the attendance register.
              </Text>

              <TouchableOpacity
                style={[s.primaryBtn, saving && s.disabled]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving
                  ? <ActivityIndicator color={COLORS.white} />
                  : <Text style={s.primaryBtnText}>{editing ? 'Save changes' : 'Add to register'}</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={s.ghostBtn} onPress={() => { haptics.light(); setFormOpen(false); }}>
                <Text style={s.ghostBtnText}>{t('cancel')}</Text>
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

  summary: {
    flexDirection: 'row', alignItems: 'center', padding: SPACING.md,
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg, ...SHADOWS.sm,
  },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, height: 28, backgroundColor: COLORS.borderLight },
  summaryValue: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  toggleRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: SPACING.lg, marginBottom: SPACING.sm,
  },
  toggleLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.borderLight, ...SHADOWS.sm,
  },
  cardOff: { opacity: 0.6 },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primaryBg,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.primaryDark },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  nameOff: { textDecorationLine: 'line-through', color: COLORS.muted },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  salary: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.primaryDark },
  salaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted },

  cardActions: {
    flexDirection: 'row', gap: SPACING.lg, marginTop: SPACING.md,
    paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.borderLight,
  },
  action: { paddingVertical: 2 },
  actionText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.primary },

  empty: {
    textAlign: 'center', color: COLORS.muted, marginTop: SPACING.xxl,
    fontSize: FONT_SIZE.md, lineHeight: 22,
  },

  fab: {
    position: 'absolute', right: SPACING.lg,
    backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg,
    borderRadius: BORDER_RADIUS.full, ...SHADOWS.md,
  },
  fabText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg, maxHeight: '92%',
  },
  sheetTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  sheetNote: {
    fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 4, marginBottom: SPACING.lg,
  },
  input: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    fontSize: FONT_SIZE.md, color: COLORS.black, marginBottom: SPACING.sm,
  },
  fieldHint: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  errorBanner: {
    backgroundColor: COLORS.dangerBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  errorBannerText: { color: COLORS.danger, fontSize: FONT_SIZE.sm, fontWeight: '600' },

  primaryBtn: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.lg,
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: FONT_SIZE.md },
  ghostBtn: { paddingVertical: SPACING.lg, alignItems: 'center' },
  ghostBtnText: { color: COLORS.medium, fontWeight: '600', fontSize: FONT_SIZE.md },
  disabled: { opacity: 0.6 },
});
