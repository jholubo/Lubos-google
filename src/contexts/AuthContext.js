import { createContext, useContext, useState, useEffect } from 'react';
import api from '@/lib/api';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const token = localStorage.getItem('token');
      const savedUser = localStorage.getItem('user');
      if (token && savedUser) {
        try {
          setUser(JSON.parse(savedUser));
        } catch {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        }
      }
    } catch {
      // ignore storage errors in restricted iframes
    }
    setLoading(false);
  }, []);

  const login = async (username, password) => {
    const { data } = await api.post('/auth/login', { username, password });
    try {
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
    } catch {}
    setUser(data.user);
    return data.user;
  };

  const logout = () => {
    try {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    } catch {}
    setUser(null);
  };

  // Reload the user record from /auth/me (used after uploading photo, changing name, etc.)
  const refreshUser = async () => {
    try {
      const { data } = await api.get('/auth/me');
      const next = {
        id: data.id,
        username: data.username,
        name: data.name,
        role: data.role,
        allowed_panels: data.allowed_panels,
        photo_data_url: data.photo_data_url,
        color: data.color,
        whatsapp_access: Boolean(data.whatsapp_access),
      };
      setUser(next);
      localStorage.setItem('user', JSON.stringify(next));
      return next;
    } catch { return null; }
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}
