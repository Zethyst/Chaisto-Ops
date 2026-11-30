import { createApiClient } from './apiClient';
import { PayrollSummary } from '../types';

const api = createApiClient();

export const payrollService = {
  /**
   * The month's pay for every employee on the register.
   *
   * Salary is set on the employee record, not here — see `employeeService`.
   * What this endpoint adds is the attendance deduction.
   */
  async getPayroll(params: { month: string; shopId?: string }): Promise<PayrollSummary[]> {
    const response = await api.get('/payroll', { params });
    return response.data ?? [];
  },
};
