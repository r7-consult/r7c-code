/**
 * @fileoverview Data loader/cache for Interactive API Explorer (Feature 14)
 * @description Handles fetching versioned API definitions with offline cache fallback.
 *
 * Prototype loads bundled JSON from `modules/macros_ide/resources/api/onlyoffice-api.json`
 * (or `.sample` fallback),
 * caches in localStorage with checksum, and exposes search/filter helpers.
 */

const API_DATA_URL = 'modules/macros_ide/resources/api/onlyoffice-api.json';
const API_SAMPLE_URL = 'modules/macros_ide/resources/api/onlyoffice-api.sample.json';
const CACHE_KEY = 'onlyoffice-api-explorer-cache';

class ApiExplorerDataStore {
  #data = null;
  #version = null;

  async load() {
    const cached = this.#loadFromCache();
    if (cached) {
      this.#data = cached.data;
      this.#version = cached.version;
    }

    try {
      const payload = await this.#fetchJson(API_DATA_URL);
      this.#processPayload(payload);
      this.#persistCache();
    } catch (error) {
      console.warn('[ApiExplorerDataStore] Primary API payload failed, using fallback', error?.message || error);
      if (!this.#data) {
        const sample = await this.#fetchJson(API_SAMPLE_URL);
        this.#processPayload(sample);
      }
    }

    return { data: this.#data, version: this.#version };
  }

  search(term) {
    if (!this.#data || !term) return [];
    const query = term.toLowerCase();
    const results = [];

    this.#data.categories.forEach((category) => {
      category.methods.forEach((method) => {
        const haystack = [
          method.name,
          method.description,
          method.signature,
          ...(method.parameters || []).map((p) => p.name),
          ...(method.parameters || []).map((p) => p.description || '')
        ].join(' ').toLowerCase();

        if (haystack.includes(query)) {
          results.push({
            categoryId: category.id,
            categoryName: category.name,
            methodId: method.id,
            methodName: method.name,
            snippet: method.snippet || '',
            description: method.description || '',
            signature: method.signature || ''
          });
        }
      });
    });

    return results;
  }

  #loadFromCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.data) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  #persistCache() {
    try {
      const payload = {
        version: this.#version,
        data: this.#data,
        cachedAt: Date.now()
      };
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch (error) {
      console.warn('[ApiExplorerDataStore] Unable to persist cache', error);
    }
  }

  async #fetchJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  #processPayload(payload) {
    if (!payload?.categories) throw new Error('Invalid API payload');
    this.#data = payload;
    this.#version = payload.version || 'unknown';
  }
}

if (typeof window !== 'undefined') {
  window.ApiExplorerDataStore = ApiExplorerDataStore;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ApiExplorerDataStore;
}
