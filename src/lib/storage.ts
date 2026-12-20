/**
 * Safe LocalStorage and SessionStorage Wrapper
 * Handles quota limits, disabled cookies/storage, and JSON parsing errors without crashing app state.
 */
import { clientLogger } from './clientLogger';

export const safeStorage = {
  getItem<T>(key: string, defaultValue: T): T {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return defaultValue;
      }
      const item = window.localStorage.getItem(key);
      if (!item) return defaultValue;
      return JSON.parse(item) as T;
    } catch (error) {
      clientLogger.warn('storage.read_failed', { key, error: error instanceof Error ? error.message : String(error) });
      return defaultValue;
    }
  },

  setItem<T>(key: string, value: T): boolean {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return false;
      }
      const serialized = JSON.stringify(value);
      window.localStorage.setItem(key, serialized);
      return true;
    } catch (error) {
      clientLogger.error('storage.write_failed', { key, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  },

  removeItem(key: string): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch (error) {
      clientLogger.warn('storage.remove_failed', { key, error: error instanceof Error ? error.message : String(error) });
    }
  },

  clear(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.clear();
      }
    } catch (error) {
      clientLogger.warn('storage.clear_failed', { error: error instanceof Error ? error.message : String(error) });
    }
  }
};
