import { Linking, Share } from 'react-native';
import { createApiClient } from './apiClient';
import { API_CONFIG } from '../constants';
import { getStoredToken } from './authToken';
import { DayClose, Gstr1Report } from '../types';

const api = createApiClient();

export const reportService = {
  /** The day's whole picture: takings, stock bought, cost of goods, drawer. */
  async dayClose(params: { shopId?: string; date?: string } = {}): Promise<DayClose> {
    const { data } = await api.get('/reports/day-close', { params });
    return data;
  },

  async gstr1(params: { shopId?: string; month: string }): Promise<Gstr1Report> {
    const { data } = await api.get('/reports/gstr1', { params });
    return data;
  },

  /**
   * Hands the month's workings to whoever files the return.
   *
   * The CSV is fetched and shared as text rather than opened as a URL: the
   * endpoint needs the auth header, so a browser sent to it would be bounced to
   * a login. Sharing the contents puts it into WhatsApp or mail, which is how
   * it reaches a CA in practice.
   */
  async shareGstr1Csv(params: { shopId?: string; month: string }): Promise<boolean> {
    const { data } = await api.get('/reports/gstr1.csv', {
      params,
      responseType: 'text',
      transformResponse: [(raw: any) => raw],
    });
    await Share.share({
      title: `GSTR-1 ${params.month}`,
      message: String(data),
    });
    return true;
  },

  /** The same file in a browser, for a phone where sharing text is unwieldy. */
  async openGstr1Csv(params: { shopId?: string; month: string }): Promise<boolean> {
    const token = await getStoredToken();
    const query = new URLSearchParams({
      month: params.month,
      ...(params.shopId ? { shopId: params.shopId } : {}),
      ...(token ? { token } : {}),
    });
    const url = `${API_CONFIG.BASE_URL}/reports/gstr1.csv?${query.toString()}`;
    if (!(await Linking.canOpenURL(url))) return false;
    await Linking.openURL(url);
    return true;
  },
};
