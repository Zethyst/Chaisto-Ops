import { User } from '../types';
import { createApiClient } from './apiClient';
import { storeToken, getStoredToken, clearToken } from './authToken';

const api = createApiClient();

export const authService = {
  async login(phone: string, password: string): Promise<{ user: User; token: string }> {
    const response = await api.post('/auth/login', { phone, password });
    return response.data;
  },

  async validateToken(token: string): Promise<User> {
    const response = await api.get('/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.data;
  },

  // The keychain itself lives in authToken, so the API client can read the JWT
  // without importing this module
  storeCredentials: storeToken,

  getStoredToken,

  async logout(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } catch {}
    await clearToken();
  },

  async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    await api.post('/auth/change-password', { oldPassword, newPassword });
  },

  async updateProfile(data: { name?: string; profilePhoto?: string }): Promise<User> {
    const response = await api.patch('/auth/profile', data);
    return response.data;
  },

  async createShop(data: {
    name: string;
    address?: string;
    latitude: number;
    longitude: number;
    phone?: string;
    gstin?: string;
  }): Promise<{ id: string; name: string }> {
    const response = await api.post('/shops', data);
    return response.data;
  },

  async updateShop(
    id: string,
    data: Partial<{
      name: string; address: string; latitude: number; longitude: number;
      phone: string; gstin: string; isActive: boolean;
    }>,
  ): Promise<void> {
    await api.patch(`/shops/${id}`, data);
  },

  async getShops(): Promise<{ id: string; name: string; address?: string }[]> {
    const response = await api.get('/shops');
    return response.data;
  },

  async updateFCMToken(token: string): Promise<void> {
    await api.patch('/auth/fcm-token', { fcmToken: token });
  },
};
