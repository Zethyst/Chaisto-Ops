import { createApiClient } from './apiClient';
import { Employee } from '../types';

const api = createApiClient();

/**
 * The people who work at the shop.
 *
 * An employee is not an account — the shop signs in once and everyone uses
 * that. These records exist so attendance can be marked against a name and
 * pay can be worked out from it.
 */
export const employeeService = {
  async getEmployees(options: { shopId?: string; includeInactive?: boolean } = {}): Promise<Employee[]> {
    const { data } = await api.get('/employees', {
      params: {
        ...(options.shopId ? { shopId: options.shopId } : {}),
        ...(options.includeInactive ? { includeInactive: 'true' } : {}),
      },
    });
    return data;
  },

  async addEmployee(employee: {
    name: string;
    phone?: string;
    shopId?: string;
    monthlySalary?: number;
    role?: string;
    joinedOn?: string;
  }): Promise<Employee> {
    const { data } = await api.post('/employees', employee);
    return data;
  },

  async updateEmployee(id: string, changes: Partial<Employee>): Promise<Employee> {
    const { data } = await api.patch(`/employees/${id}`, changes);
    return data;
  },

  /** Someone who has left keeps their record, so past pay stays readable. */
  async setActive(id: string, isActive: boolean): Promise<Employee> {
    const { data } = await api.patch(`/employees/${id}`, { isActive });
    return data;
  },
};
