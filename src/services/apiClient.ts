import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { API_CONFIG } from '../constants';
import { getStoredToken } from './authToken';

/**
 * The API is hosted on a plan that suspends the service while it is idle, so
 * the first request after a quiet spell waits for the server to boot — tens of
 * seconds. At the old 15s timeout that first request always failed, which is
 * why a screen would open empty and only fill in after a manual pull-to-refresh.
 * Requests are given room for that in production, and a transient failure is
 * retried before the calling screen ever hears about it.
 */
const COLD_START_TIMEOUT_MS = 60000;
const RETRY_BASE_DELAY_MS = 1500;
const RETRYABLE_STATUS = [502, 503, 504];

const delay = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** A dropped connection, a timeout or a gateway still waking up — not a real answer. */
function isTransient(error: any): boolean {
  if (error?.response) return RETRYABLE_STATUS.includes(error.response.status);
  // No response at all: timeout (ECONNABORTED) or the network went away
  return true;
}

/**
 * A write is never replayed by default — a resent report would be filed twice.
 * A caller whose request cannot double-apply anything (signing in) opts in with
 * `retrySafe`, and may widen the backoff to cover a server that is still waking.
 */
export type RetryableRequestConfig = AxiosRequestConfig & {
  retrySafe?: boolean;
  retryAttempts?: number;
  retryBaseDelayMs?: number;
};

type RetryConfig = RetryableRequestConfig & { _retryCount?: number };

/**
 * An axios instance for the Shree Ram Hardware API: the stored JWT on every request, a
 * timeout that survives a cold start, and automatic retries for reads.
 *
 * @param timeout - floor for the request timeout; production always allows at
 *   least a cold start on top of it.
 */
export function createApiClient({ timeout = API_CONFIG.TIMEOUT }: { timeout?: number } = {}): AxiosInstance {
  const api = axios.create({
    baseURL: API_CONFIG.BASE_URL,
    timeout: __DEV__ ? timeout : Math.max(timeout, COLD_START_TIMEOUT_MS),
  });

  api.interceptors.request.use(async (config) => {
    // A caller that set its own Authorization meant it. Binding a device during
    // login sends the token that login just returned, which is not in the
    // keychain yet — overwriting it with the one still stored there sent the
    // previous session's expired token and failed the login outright.
    if (config.headers?.Authorization) return config;

    const token = await getStoredToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });

  api.interceptors.response.use(undefined, async (error) => {
    const config = error?.config as RetryConfig | undefined;
    // Only reads are retried by default — replaying a POST could file the same
    // report twice. A write that cannot double-apply opts in with `retrySafe`.
    const isRead = (config?.method || 'get').toLowerCase() === 'get';
    const replayable = isRead || config?.retrySafe === true;
    if (!config || !replayable || !isTransient(error)) throw error;

    const maxAttempts = config.retryAttempts ?? API_CONFIG.RETRY_ATTEMPTS;
    const attempt = (config._retryCount ?? 0) + 1;
    if (attempt > maxAttempts) throw error;
    config._retryCount = attempt;

    await delay((config.retryBaseDelayMs ?? RETRY_BASE_DELAY_MS) * attempt);
    return api.request(config);
  });

  return api;
}
