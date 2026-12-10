import axios from 'axios';

const backendUrl = (typeof process !== 'undefined' && process.env?.REACT_APP_BACKEND_URL) || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BACKEND_URL) || '';
const api = axios.create({
  baseURL: `${backendUrl}/api`,
});

api.interceptors.request.use((config) => {
  try {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch {}
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname;
        const isExcluded = 
          currentPath === '/app' ||
          currentPath === '/login' ||
          currentPath === '/' ||
          currentPath.startsWith('/lubos') ||
          currentPath.startsWith('/pedir') ||
          currentPath.startsWith('/ordenar') ||
          currentPath.startsWith('/rastreo') ||
          currentPath.startsWith('/pedido') ||
          currentPath.startsWith('/mapaentregas') ||
          currentPath.startsWith('/mapa-entregas');

        if (!isExcluded) {
          try {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
          } catch {}
          window.location.href = '/app';
        }
      }
    }
    return Promise.reject(err);
  }
);

export default api;

export const formatUSD = (amount) => {
  const num = Number(amount || 0);
  const isNegative = num < 0;
  const absNum = Math.abs(num);
  const rounded = Math.round(absNum);
  let formatted = '';
  if (Math.abs(absNum - rounded) < 0.001) {
    formatted = `$${rounded}`;
  } else {
    const str = absNum.toFixed(2);
    const trimmed = str.endsWith('.00') ? str.slice(0, -3) : str.endsWith('0') ? str.slice(0, -1) : str;
    formatted = `$${trimmed}`;
  }
  return isNegative ? `-${formatted}` : formatted;
};

export const formatDeliveryUSD = (amount) => {
  return formatUSD(amount);
};
export const formatVES = (amount, rate) => {
  const rounded = Math.round(Number(amount || 0) * (Number(rate) || 0));
  return `Bs. ${rounded.toLocaleString('es-VE')}`;
};
