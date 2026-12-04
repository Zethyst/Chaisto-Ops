import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { payrollService } from '../services/payrollService';
import { PayrollSummary } from '../types';
import { COLORS, SPACING, FONT_SIZE, BORDER_RADIUS, SHADOWS } from '../constants';
import { inr } from '../utils/invoiceTotals';
import { apiErrorMessage } from '../utils/apiError';
import { haptics } from '../utils/haptics';
import MonthNavigator, { currentMonth, useMonthLabel } from '../components/MonthNavigator';

/**
 * What each employee is owed for the month.
 *
 * Salary comes off the employee register; the only thing worked out here is
 * what the attendance register takes off it. There is no sales incentive —
 * the shop bills from one shared account, so no bill belongs to any one
 * person and paying a commission on them would be guesswork.
 */
export default function PayrollScreen({ navigation }: any) {
  const monthLabel = useMonthLabel();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { user } = useSelector((s: RootState) => s.auth);

  const [month, setMonth] = useState(currentMonth());
  const [payroll, setPayroll] = useState<PayrollSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPayroll(await payrollService.getPayroll({ month, shopId: user?.shopId }));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not work out the payroll.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [month, user?.shopId]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  const totalPayout = payroll.reduce((sum, p) => sum + p.totalPay, 0);
  const totalSalaries = payroll.reduce((sum, p) => sum + p.baseSalary, 0);
  const totalDeductions = payroll.reduce((sum, p) => sum + p.deduction, 0);

  if (loading) {
    return <View style={s.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>;
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + SPACING.xl }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => { haptics.light(); setRefreshing(true); load(); }}
          tintColor={COLORS.primaryLight}
        />
      }
    >
      <Text style={s.title}>{t('screenPayroll')}</Text>
      <Text style={s.subtitle}>{monthLabel(month)}</Text>
      <MonthNavigator value={month} onChange={setMonth} />

      <View style={s.summaryBar}>
        <SummaryItem label={t('toPayOut')} value={`₹${inr(totalPayout)}`} color={COLORS.danger} />
        <SummaryItem label={t('salaries')} value={`₹${inr(totalSalaries)}`} color={COLORS.primary} />
        <SummaryItem label={t('deducted')} value={`₹${inr(totalDeductions)}`} color={COLORS.warning} />
      </View>

      {payroll.length === 0 ? (
        <TouchableOpacity onPress={() => { haptics.light(); navigation.navigate('Employees'); }}>
          <Text style={s.empty}>
            {error || 'Nobody on the register yet — tap to add your employees.'}
          </Text>
        </TouchableOpacity>
      ) : (
        payroll.map((row) => (
          <View key={row.employeeId} style={s.card}>
            <View style={s.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{row.employeeName}</Text>
                <Text style={s.meta}>{row.role || 'Staff'}</Text>
              </View>
              <Text style={s.totalPay}>₹{inr(row.totalPay)}</Text>
            </View>

            <View style={s.breakdown}>
              <PayRow label={t('monthlySalary')} value={row.baseSalary} />
              {row.deduction > 0 && (
                <PayRow
                  label={deductionLabel(row)}
                  value={-row.deduction}
                  color={COLORS.danger}
                />
              )}
              <View style={s.divider} />
              <PayRow label={t('payable')} value={row.totalPay} bold />
            </View>

            <View style={s.chips}>
              <Chip label={`${row.presentDays} present`} color={COLORS.success} bg={COLORS.successBg} />
              {row.absentDays > 0 && (
                <Chip label={`${row.absentDays} absent`} color={COLORS.danger} bg={COLORS.dangerBg} />
              )}
              {row.halfdayDays > 0 && (
                <Chip label={`${row.halfdayDays} half`} color={COLORS.warning} bg={COLORS.warningBg} />
              )}
              {row.leaveDays > 0 && (
                <Chip label={`${row.leaveDays} leave`} color={COLORS.info} bg={COLORS.infoBg} />
              )}
            </View>

            {row.daysRecorded === 0 && (
              <Text style={s.note}>{t('noAttendanceThisMonth')}</Text>
            )}
          </View>
        ))
      )}

      <TouchableOpacity
        style={s.linkBtn}
        onPress={() => { haptics.light(); navigation.navigate('Attendance'); }}
      >
        <Text style={s.linkBtnText}>{t('openAttendance')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

/** Spells out where the deduction came from, so the figure is checkable. */
function deductionLabel(row: PayrollSummary) {
  const parts: string[] = [];
  if (row.absentDays) parts.push(`${row.absentDays} absent`);
  if (row.unpaidLeaveDays) parts.push(`${row.unpaidLeaveDays} unpaid leave`);
  if (row.halfdayDays) parts.push(`${row.halfdayDays} half day${row.halfdayDays === 1 ? '' : 's'}`);
  return `Deduction (${parts.join(', ')} × ₹${inr(row.dayRate)})`;
}

function SummaryItem({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={s.summaryItem}>
      <Text style={[s.summaryValue, { color }]}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function PayRow({ label, value, bold, color }: {
  label: string; value: number; bold?: boolean; color?: string;
}) {
  return (
    <View style={s.payRow}>
      <Text style={[s.payLabel, bold && s.payLabelBold]}>{label}</Text>
      <Text style={[s.payValue, bold && s.payValueBold, color ? { color } : null]}>
        {value < 0 ? '−' : ''}₹{inr(Math.abs(value))}
      </Text>
    </View>
  );
}

function Chip({ label, color, bg }: { label: string; color: string; bg: string }) {
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Text style={[s.chipText, { color }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },

  title: { fontSize: FONT_SIZE.xxl, fontWeight: '800', color: COLORS.black },
  subtitle: { fontSize: FONT_SIZE.sm, color: COLORS.medium, marginBottom: SPACING.md },

  summaryBar: {
    flexDirection: 'row', backgroundColor: COLORS.white,
    borderRadius: BORDER_RADIUS.lg, padding: SPACING.md,
    marginTop: SPACING.md, marginBottom: SPACING.lg, ...SHADOWS.sm,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryValue: { fontSize: FONT_SIZE.lg, fontWeight: '800' },
  summaryLabel: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },

  card: {
    backgroundColor: COLORS.white, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.borderLight, ...SHADOWS.sm,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.black },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: 2 },
  totalPay: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.primaryDark },

  breakdown: {
    marginTop: SPACING.md, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.borderLight,
  },
  payRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  payLabel: { fontSize: FONT_SIZE.sm, color: COLORS.medium, flex: 1 },
  payLabelBold: { fontWeight: '700', color: COLORS.black },
  payValue: { fontSize: FONT_SIZE.sm, color: COLORS.dark, fontWeight: '600' },
  payValueBold: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.black },
  divider: { height: 1, backgroundColor: COLORS.borderLight, marginVertical: SPACING.sm },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.md },
  chip: { paddingHorizontal: SPACING.sm, paddingVertical: 3, borderRadius: BORDER_RADIUS.sm },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '700' },

  note: { fontSize: FONT_SIZE.xs, color: COLORS.muted, marginTop: SPACING.sm },

  empty: {
    textAlign: 'center', color: COLORS.muted, marginTop: SPACING.xxl,
    fontSize: FONT_SIZE.md, lineHeight: 22,
  },

  linkBtn: {
    marginTop: SPACING.lg, paddingVertical: SPACING.lg, alignItems: 'center',
    borderWidth: 1.5, borderColor: COLORS.primary, borderRadius: BORDER_RADIUS.md,
  },
  linkBtnText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: FONT_SIZE.md },
});
