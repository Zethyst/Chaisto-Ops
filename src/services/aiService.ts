import { createApiClient } from './apiClient';
import { Product } from '../types';

// AI answers are slow by nature, so the floor is higher than the app default
const api = createApiClient({ timeout: 25000 });

export const aiService = {
  async getDailyTip(shopId?: string): Promise<string> {
    const { data } = await api.post('/ai/daily-tip', { shopId });
    return data.tip as string;
  },

  async getInventoryAlert(shopId?: string): Promise<{
    alert: string;
    lowStockCount: number;
    lowStockItems: { sku: string; name: string; currentStock: number; unit: string }[];
  }> {
    const { data } = await api.post('/ai/inventory-alert', { shopId });
    return data;
  },

  async getPriceOptimizations(shopId: string | undefined, products: Product[]): Promise<Array<{
    sku: string;
    itemName: string;
    currentPrice: number;
    suggestedPrice: number;
    reason: string;
  }>> {
    const { data } = await api.post('/ai/price-optimize', { shopId, products });
    return data.suggestions ?? [];
  },
};
