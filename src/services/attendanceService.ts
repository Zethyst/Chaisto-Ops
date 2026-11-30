import { createApiClient } from './apiClient';
import { AttendanceRecord, AttendanceSummaryRow } from '../types';

const api = createApiClient();

export const attendanceService = {
  async getAttendance(params: { shopId?: string; employeeId?: string; month?: string }): Promise<AttendanceRecord[]> {
    const response = await api.get('/attendance', { params });
    return response.data ?? [];
  },

  async getAttendanceSummary(params: { shopId?: string; month: string }): Promise<AttendanceSummaryRow[]> {
    const response = await api.get('/attendance/summary', { params });
    return response.data ?? [];
  },

  async markAttendance(data: {
    employeeId: string;
    date: string;
    status: AttendanceRecord['status'];
    leaveType?: AttendanceRecord['leaveType'];
    notes?: string;
  }): Promise<AttendanceRecord> {
    const response = await api.post('/attendance', data);
    return response.data;
  },

  async updateAttendance(id: string, data: Partial<AttendanceRecord>): Promise<AttendanceRecord> {
    const response = await api.patch(`/attendance/${id}`, data);
    return response.data;
  },
};
