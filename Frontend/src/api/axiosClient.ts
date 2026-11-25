import axios, { type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

export const axiosClient = axios.create({
  baseURL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 20000,
});

// Helper to read stored auth state from localStorage
const getStoredAuth = () => {
  try {
    const authData = localStorage.getItem('auth-storage');
    if (!authData) return null;
    return JSON.parse(authData)?.state || null;
  } catch {
    return null;
  }
};

// Helper to update stored tokens in localStorage
const updateStoredTokens = (accessToken: string, refreshToken: string) => {
  try {
    const raw = localStorage.getItem('auth-storage');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.state) {
      parsed.state.token = accessToken;
      parsed.state.refreshToken = refreshToken;
      parsed.state.isAuthenticated = true;
      localStorage.setItem('auth-storage', JSON.stringify(parsed));
    }
  } catch {
    // Ignore error
  }
};

// Request Interceptor: Attach Access Token if available
axiosClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const auth = getStoredAuth();
    if (auth?.token && config.headers) {
      config.headers.Authorization = `Bearer ${auth.token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Variables for managing the refresh token queue
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else if (token) {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Response Interceptor: Handle 401 & Automatic Refresh Token
axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

    // Ignore if not a 401 or if originalRequest does not exist
    if (!error.response || error.response.status !== 401 || !originalRequest) {
      return Promise.reject(error);
    }

    // Do not attempt refresh on auth endpoints (login, register, refresh, logout)
    const url = originalRequest.url || '';
    if (
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh')
    ) {
      return Promise.reject(error);
    }

    // If already retried once and still 401, prevent infinite loop
    if (originalRequest._retry) {
      handleAuthFailure();
      return Promise.reject(error);
    }

    const auth = getStoredAuth();
    const refreshToken = auth?.refreshToken;

    if (!refreshToken) {
      handleAuthFailure();
      return Promise.reject(error);
    }

    // If already currently refreshing, queue this request
    if (isRefreshing) {
      return new Promise<string>((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      })
        .then((newAccessToken) => {
          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
          }
          return axiosClient(originalRequest);
        })
        .catch((err) => Promise.reject(err));
    }

    originalRequest._retry = true;
    isRefreshing = true;

    try {
      // Call refresh API with raw axios instance to prevent interceptor loops
      const refreshResponse = await axios.post<{
        success: boolean;
        accessToken: string;
        refreshToken: string;
        token?: string;
      }>(`${baseURL}/auth/refresh`, { refreshToken });

      const newAccessToken =
        refreshResponse.data.accessToken || refreshResponse.data.token;
      const newRefreshToken =
        refreshResponse.data.refreshToken || refreshToken;

      if (!newAccessToken) {
        throw new Error('Không nhận được Access Token mới');
      }

      // Update tokens in storage
      updateStoredTokens(newAccessToken, newRefreshToken);

      // Process any requests waiting in the queue
      processQueue(null, newAccessToken);

      // Retry the original request
      if (originalRequest.headers) {
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
      }
      return axiosClient(originalRequest);
    } catch (refreshErr) {
      processQueue(refreshErr, null);
      handleAuthFailure();
      return Promise.reject(refreshErr);
    } finally {
      isRefreshing = false;
    }
  }
);

// Clear storage & redirect if on protected paths
function handleAuthFailure() {
  const currentPath = window.location.pathname;
  if (
    currentPath.startsWith('/checkout') ||
    currentPath.startsWith('/orders') ||
    currentPath.startsWith('/admin')
  ) {
    localStorage.removeItem('auth-storage');
    window.location.href = '/login';
  }
}

export default axiosClient;
