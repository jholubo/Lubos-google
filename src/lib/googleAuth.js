import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App only once
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);

export const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/gmail.readonly');
// Preset account for seamless authentication with jhonnylubo9@gmail.com
provider.setCustomParameters({
  login_hint: 'jhonnylubo9@gmail.com',
  prompt: 'select_account'
});

const STORAGE_TOKEN_KEY = 'lubos_google_access_token';
const STORAGE_USER_KEY = 'lubos_google_user';
const STORAGE_TOKEN_TIME_KEY = 'lubos_google_token_timestamp';

/**
 * Checks if current time is within Venezuelan operating hours (12:00 PM to 10:00 PM / 12:00 - 22:00 VET, UTC-4)
 */
export const isWithinVenezuelaOperatingHours = () => {
  try {
    const vetDate = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Caracas' }));
    const hour = vetDate.getHours();
    return hour >= 12 && hour < 22;
  } catch (e) {
    // Fallback if timezone not supported: compute UTC-4
    const now = new Date();
    const vetHour = (now.getUTCHours() - 4 + 24) % 24;
    return vetHour >= 12 && vetHour < 22;
  }
};

let isSigningIn = false;
let isRefreshingSilently = false;
let cachedAccessToken = (function() {
  try {
    return localStorage.getItem(STORAGE_TOKEN_KEY) || null;
  } catch {
    return null;
  }
})();

export const getStoredTokenTimestamp = () => {
  try {
    const raw = localStorage.getItem(STORAGE_TOKEN_TIME_KEY);
    return raw ? parseInt(raw, 10) : null;
  } catch {
    return null;
  }
};

export const getStoredGoogleUser = () => {
  try {
    const raw = localStorage.getItem(STORAGE_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const getStoredAccessToken = () => {
  try {
    return localStorage.getItem(STORAGE_TOKEN_KEY) || cachedAccessToken;
  } catch {
    return cachedAccessToken;
  }
};

export const initAuth = (onAuthSuccess, onAuthFailure) => {
  // Check localStorage first for instant restore
  const storedToken = getStoredAccessToken();
  const storedUser = getStoredGoogleUser();

  if (storedToken && storedUser) {
    if (onAuthSuccess) onAuthSuccess(storedUser, storedToken);
  }

  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      const token = getStoredAccessToken() || cachedAccessToken;
      if (token) {
        try {
          const serializedUser = {
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
            photoURL: user.photoURL,
          };
          localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(serializedUser));
        } catch (e) {}
        if (onAuthSuccess) onAuthSuccess(user, token);
      }
    } else if (!isSigningIn && !storedToken) {
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (isSilent = false) => {
  try {
    if (!isSilent) isSigningIn = true;
    else isRefreshingSilently = true;

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('No se pudo obtener el token de acceso de Google');
    }
    cachedAccessToken = credential.accessToken;
    const now = Date.now();
    try {
      localStorage.setItem(STORAGE_TOKEN_KEY, credential.accessToken);
      localStorage.setItem(STORAGE_TOKEN_TIME_KEY, String(now));
      localStorage.setItem(
        STORAGE_USER_KEY,
        JSON.stringify({
          uid: result.user.uid,
          email: result.user.email,
          displayName: result.user.displayName,
          photoURL: result.user.photoURL,
        })
      );
    } catch (e) {}
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    if (!isSilent) {
      console.error('Error al iniciar sesión con Google:', error);
    }
    throw error;
  } finally {
    isSigningIn = false;
    isRefreshingSilently = false;
  }
};

export const silentRefreshGoogleToken = async () => {
  // Never open automated popups. Notifications are handled 24/7 by the cloud script.
  return null;
};

export const getAccessToken = async () => {
  return getStoredAccessToken();
};

export const logoutGoogle = async () => {
  try {
    await auth.signOut();
  } catch (e) {
    console.warn('Error en signout de Google:', e);
  }
  cachedAccessToken = null;
  try {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    localStorage.removeItem(STORAGE_TOKEN_TIME_KEY);
  } catch (e) {}
};
