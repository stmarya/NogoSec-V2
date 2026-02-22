// src/utils/FilterStorage.js
/**
 * FilterStorage - Centralized utility for managing UI filter state in sessionStorage
 * 
 * Purpose: Keep URLs clean by storing filter/query state in browser storage
 * instead of query parameters. Prevents info leakage during redirects.
 * 
 * Usage:
 *   import FilterStorage from '../utils/FilterStorage';
 *   
 *   // Save filters
 *   FilterStorage.set('dashboard', { start: '2026-01-16', end: '2027-01-22' });
 *   
 *   // Load filters
 *   const filters = FilterStorage.get('dashboard', { start: null, end: null });
 *   
 *   // Clear filters
 *   FilterStorage.clear('dashboard');
 */

class FilterStorage {
  /**
   * Save filters for a specific page/context
   * @param {string} key - Storage key (e.g., 'dashboard', 'reports', 'cve-search')
   * @param {object} filters - Filter object to save
   */
  static set(key, filters) {
    try {
      if (!key || typeof filters !== 'object') return;
      const storageKey = `filters_${key}`;
      sessionStorage.setItem(storageKey, JSON.stringify(filters));
    } catch (err) {
      console.warn(`[FilterStorage] Failed to save filters for ${key}:`, err);
    }
  }

  /**
   * Load filters for a specific page/context
   * @param {string} key - Storage key
   * @param {object} defaultFilters - Default values if not found
   * @returns {object} Loaded filters or defaults
   */
  static get(key, defaultFilters = {}) {
    try {
      const storageKey = `filters_${key}`;
      const stored = sessionStorage.getItem(storageKey);
      
      if (!stored) return defaultFilters;
      
      const parsed = JSON.parse(stored);
      // Merge with defaults to ensure all expected keys exist
      return { ...defaultFilters, ...parsed };
    } catch (err) {
      console.warn(`[FilterStorage] Failed to load filters for ${key}:`, err);
      return defaultFilters;
    }
  }

  /**
   * Clear filters for a specific page/context
   * @param {string} key - Storage key
   */
  static clear(key) {
    try {
      const storageKey = `filters_${key}`;
      sessionStorage.removeItem(storageKey);
    } catch (err) {
      console.warn(`[FilterStorage] Failed to clear filters for ${key}:`, err);
    }
  }

  /**
   * Clear all filter storage (useful on logout)
   */
  static clearAll() {
    try {
      const keys = Object.keys(sessionStorage);
      keys.forEach(key => {
        if (key.startsWith('filters_')) {
          sessionStorage.removeItem(key);
        }
      });
    } catch (err) {
      console.warn('[FilterStorage] Failed to clear all filters:', err);
    }
  }

  /**
   * Check if filters exist for a key
   * @param {string} key - Storage key
   * @returns {boolean}
   */
  static has(key) {
    try {
      const storageKey = `filters_${key}`;
      return sessionStorage.getItem(storageKey) !== null;
    } catch {
      return false;
    }
  }
}

export default FilterStorage;
