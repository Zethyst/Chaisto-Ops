import React, { useEffect, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
   ActivityIndicator, RefreshControl, Modal,
} from 'react-native';
import { showAlert } from '../components/AppAlert';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { attendanceService } from '../services/attendanceService';
import { employeeService } from '../services/employeeService';
import { AttendanceRecord, AttendanceSummaryRow, Employee } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { haptics } from '../utils/haptics';
import { todayISO } from '../utils/date';
import { apiErrorMessage } from '../utils/apiError';
import { useLoggingShop } from './useLoggingShop';
import DateStrip, { defaultDayFor } from '../components/DateStrip';
import MonthNavigator, { currentMonth, useMonthLabel } from '../components/MonthNavigator';

const STATUSES: { key: AttendanceRecord['status']; label: string; color: string; bg: string }[] = [
  { key: 'present', label: 'Present', color: COLORS.success, bg: COLORS.successBg },
  { key: 'absent', label: 'Absent', color: COLORS.danger, bg: COLORS.dangerBg },
  { key: 'halfday', label: 'Half Day', color: COLORS.warning, bg: COLORS.warningBg },
  { key: 'leave', label: 'Leave', color: COLORS.info, bg: COLORS.infoBg },
];


export default function AttendanceScreen({ navigation }: any) {
  const monthLabel = useMonthLabel();
  const { t } = useLanguage();
  // Dates follow the chosen language, so a Hindi till reads सोमवार, not Monday.
  const { language } = useLanguage();
  const dateLocale = language === 'hi' ? 'hi-IN' : 'en-IN';
  const { user } = useSelector((s: RootState) => s.auth);
  // Falls back to the first shop when the account has none set
  const { selectedShopId: fallbackShopId } = useLoggingShop();

  const [month, setMonth] = useState(currentMonth());
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [summary, setSummary] = useState<AttendanceSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Mark attendance modal
  const [markModal, setMarkModal] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [selectedStatus, setSelectedStatus] = useState<AttendanceRecord['status']>('present');
  const [saving, setSaving] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [recs, sum, list] = await Promise.all([
        attendanceService.getAttendance({ shopId: user?.shopId, month }),
        attendanceService.getAttendanceSummary({ shopId: user?.shopId, month }),
        employeeService.getEmployees({ shopId: user?.shopId }),
      ]);
      setRecords(recs);
      setSummary(sum);
      setEmployees(list);
    } catch {
      showAlert('Error', 'Could not load attendance');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [month]);

  // The month stepper and the day strip are one control: stepping to another
  // month moves the marked day into it, so you can never browse July while
  // marking a September date
  useEffect(() => {
    if (selectedDate.slice(0, 7) !== month) setSelectedDate(defaultDayFor(month));
  }, [month]);

  const openMarkModal = (employee: Employee) => {
    haptics.light();
    setSelectedEmployee(employee);
    // Pre-select whatever is already recorded for the chosen day, so reopening
    // a marked day shows its current status rather than defaulting to Present
    const existing = getRecord(employee.id || employee._id || '', selectedDate);
    setSelectedStatus(existing?.status ?? 'present');
    setMarkError(null);
    setMarkModal(true);
  };

  const handleMark = async () => {
    if (!selectedEmployee) return;
    if (!(selectedEmployee.shopId || user?.shopId || fallbackShopId)) {
      setMarkError('No shop set up yet — add one under Shop Details first.');
      return;
    }
    setMarkError(null);
    haptics.medium();
    setSaving(true);
    try {
      await attendanceService.markAttendance({
        employeeId: selectedEmployee.id || selectedEmployee._id || '',
        date: selectedDate,
        status: selectedStatus,
      });
      haptics.success();
      setMarkModal(false);
      load();
    } catch (err: any) {
      haptics.error();
      setMarkError(apiErrorMessage(err, 'Could not mark attendance. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  /** The record for one employee on one day, if it has been marked. */
  const getRecord = (employeeId: string, date: string) =>
    records.find((r) => String(r.employeeId) === String(employeeId) && r.date === date);

  const statusStyle = (s: AttendanceRecord['status']) => {
    const st = STATUSES.find((x) => x.key === s);
    return { bg: st?.bg || COLORS.surface, color: st?.color || COLORS.muted, label: st?.label || s };
  };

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
          <Text style={styles.headerTitle}>{t('screenAttendance')}</Text>
          <Text style={styles.headerSub}>{monthLabel(month)}</Text>
        </View>
        <MonthNavigator value={month} onChange={setMonth} />

        {/* Monthly summary */}
        {summary.length > 0 && (
          <View style={styles.summaryCard}>
            <Text style={styles.cardTitle}>{t('monthlySummary')}</Text>
            {summary.map((s: any) => (
              <View key={s._id?.toString()} style={styles.summaryRow}>
                <Text style={styles.summaryName}>{s.employeeName}</Text>
                <View style={styles.summaryChips}>
                  <Chip label={`${s.present}P`} color={COLORS.success} bg={COLORS.successBg} />
                  <Chip label={`${s.absent}A`} color={COLORS.danger} bg={COLORS.dangerBg} />
                  {s.halfday > 0 && <Chip label={`${s.halfday}H`} color={COLORS.warning} bg={COLORS.warningBg} />}
                  {s.leave > 0 && <Chip label={`${s.leave}L`} color={COLORS.info} bg={COLORS.infoBg} />}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Day being marked — attendance is often entered a few days late */}
        <Text style={styles.sectionTitle}>{t('markAttendance')}</Text>
        <View style={styles.dateStripWrap}>
          <DateStrip value={selectedDate} onChange={setSelectedDate} month={month} />
        </View>
        <Text style={styles.dateHint}>
          {selectedDate === todayISO()
            ? "Marking today — pick a day above to record a date you missed"
            : `Marking ${new Date(selectedDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}
        </Text>
        {employees.length === 0 ? (
          <TouchableOpacity onPress={() => navigation.navigate('Employees')}>
            <Text style={styles.noStaff}>{t('noEmployeesYet')}</Text>
          </TouchableOpacity>
        ) : (
          employees.map((employee) => {
            const sid = employee.id || employee._id || '';
            const dayRec = getRecord(sid, selectedDate);
            const ts = dayRec ? statusStyle(dayRec.status) : null;
            return (
              <TouchableOpacity key={sid} style={styles.staffRow} onPress={() => openMarkModal(employee)}>
                <View style={styles.staffAvatar}>
                  <Text style={styles.staffAvatarText}>{employee.name?.charAt(0) || 'E'}</Text>
                </View>
                <View style={{ flex: 1, marginLeft: SPACING.md }}>
                  <Text style={styles.staffName}>{employee.name}</Text>
                  <Text style={styles.staffShop}>{employee.role || 'Staff'}</Text>
                </View>
                {ts ? (
                  <View style={[styles.statusBadge, { backgroundColor: ts.bg }]}>
                    <Text style={[styles.statusText, { color: ts.color }]}>{ts.label}</Text>
                  </View>
                ) : (
                  <Text style={styles.markBtn}>{t('markArrow')}</Text>
                )}
                <Text style={styles.rowChevron}>›</Text>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Mark attendance modal */}
      <Modal visible={markModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('markAttendance')}</Text>
            {selectedEmployee && (
              <Text style={styles.modalSubTitle}>
                {selectedEmployee.name} · {new Date(selectedDate).toLocaleDateString(dateLocale, {
                  weekday: 'short', day: 'numeric', month: 'long', year: 'numeric',
                })}
              </Text>
            )}

            {markError && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>⚠️ {markError}</Text>
              </View>
            )}

            <Text style={styles.fieldLabel}>{t('status')}</Text>
            <View style={styles.statusOptions}>
              {STATUSES.map((s) => (
                <TouchableOpacity
                  key={s.key}
                  style={[styles.statusOption, selectedStatus === s.key && { backgroundColor: s.bg, borderColor: s.color }]}
                  onPress={() => { haptics.selection(); setSelectedStatus(s.key); }}
                >
                  <Text style={[styles.statusOptionText, selectedStatus === s.key && { color: s.color, fontWeight: '700' }]}>
                    {s.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setMarkModal(false)}>
                <Text style={styles.cancelText}>{t('cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={handleMark} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.saveBtnText}>{t('save')}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Chip({ label, color, bg }: { label: string; color: string; bg: string }) {
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <Text style={[styles.chipText, { color }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  content: { paddingBottom: 40 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  header: {
    padding: SPACING.xl, backgroundColor: COLORS.white,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black },
  headerSub: { fontSize: FONT_SIZE.sm, color: COLORS.muted, marginTop: 2 },

  summaryCard: {
    margin: SPACING.xl, backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.sm,
  },
  cardTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.black, marginBottom: SPACING.md },
  summaryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm, borderBottomWidth: 0.5, borderBottomColor: COLORS.borderLight },
  summaryName: { flex: 1, fontSize: FONT_SIZE.md, color: COLORS.dark, fontWeight: '600' },
  summaryChips: { flexDirection: 'row', gap: 6 },
  chip: { borderRadius: BORDER_RADIUS.full, paddingHorizontal: 8, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: '700' },

  sectionTitle: { fontSize: FONT_SIZE.lg, fontWeight: '700', color: COLORS.black, paddingHorizontal: SPACING.xl, marginVertical: SPACING.md },
  dateStripWrap: { paddingHorizontal: SPACING.xl },
  dateHint: {
    fontSize: FONT_SIZE.sm, color: COLORS.muted,
    paddingHorizontal: SPACING.xl, marginTop: SPACING.sm, marginBottom: SPACING.md,
  },
  rowChevron: { fontSize: 22, color: COLORS.border, fontWeight: '700', marginLeft: SPACING.sm },
  noStaff: { fontSize: FONT_SIZE.md, color: COLORS.muted, paddingHorizontal: SPACING.xl },

  staffRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.white,
    marginHorizontal: SPACING.xl, marginBottom: SPACING.sm, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.sm,
  },
  staffAvatar: {
    width: 40, height: 40, borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.primaryBg, alignItems: 'center', justifyContent: 'center',
  },
  staffAvatarText: { color: COLORS.primary, fontWeight: '800', fontSize: FONT_SIZE.md },
  staffName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  staffShop: { fontSize: FONT_SIZE.sm, color: COLORS.muted, marginTop: 2 },
  markBtn: { fontSize: FONT_SIZE.md, color: COLORS.primary, fontWeight: '700' },

  statusBadge: { borderRadius: BORDER_RADIUS.full, paddingHorizontal: SPACING.md, paddingVertical: 4 },
  statusText: { fontSize: FONT_SIZE.xs, fontWeight: '700' },

  recordRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.white,
    marginHorizontal: SPACING.xl, marginBottom: SPACING.sm, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.md,
  },
  recordDate: { flex: 1, fontSize: FONT_SIZE.md, color: COLORS.dark },
  recordNote: { fontSize: FONT_SIZE.xs, color: COLORS.muted },

  emptyState: { alignItems: 'center', paddingVertical: SPACING.xxxl },
  emptyText: { fontSize: FONT_SIZE.md, color: COLORS.muted, marginTop: SPACING.md },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: COLORS.white, borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl, padding: SPACING.xl, paddingBottom: 40,
  },
  modalTitle: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.black, marginBottom: 4 },
  modalSubTitle: { fontSize: FONT_SIZE.sm, color: COLORS.muted, marginBottom: SPACING.xl },
  errorBanner: {
    backgroundColor: COLORS.dangerBg, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.danger,
  },
  errorBannerText: { fontSize: FONT_SIZE.sm, color: COLORS.danger, fontWeight: '600', lineHeight: 20 },
  fieldLabel: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dark, marginBottom: SPACING.sm },
  statusOptions: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.xl, flexWrap: 'wrap' },
  statusOption: {
    borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
  },
  statusOptionText: { fontSize: FONT_SIZE.md, color: COLORS.dark },
  modalActions: { flexDirection: 'row', gap: SPACING.md },
  cancelBtn: {
    flex: 1, borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md, alignItems: 'center',
  },
  cancelText: { fontSize: FONT_SIZE.md, color: COLORS.medium, fontWeight: '600' },
  saveBtn: { flex: 2, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, paddingVertical: SPACING.md, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: FONT_SIZE.md },
});
