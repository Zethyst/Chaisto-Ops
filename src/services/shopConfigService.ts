import { createApiClient } from './apiClient';
import { ShopConfig } from '../types';

const api = createApiClient();

export const shopConfigService = {
  async getConfig(shopId: string): Promise<ShopConfig> {
    const response = await api.get(`/shop-config/${shopId}`);
    return response.data;
  },

  async updateConfig(shopId: string, data: Partial<Omit<ShopConfig, 'shopId'>>): Promise<ShopConfig> {
    const response = await api.patch(`/shop-config/${shopId}`, data);
    return response.data;
  },
};
