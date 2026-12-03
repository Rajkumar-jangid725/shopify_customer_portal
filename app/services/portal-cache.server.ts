/**
 * Lightweight, memory-bounded per-shop TTL cache for App Proxy performance (ACT-09 / CHK-09).
 * Eliminates repeated DB round-trips and redundant Liquid template generation on warm requests,
 * with instant per-shop invalidation on any merchant config/page mutation or uninstall webhook.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class BoundedTtlCache<T> {
  private store = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly maxEntries: number,
    private readonly defaultTtlMs: number,
  ) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  deleteByPrefix(prefix: string): void {
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

const PORTAL_CONFIG_TTL_MS = 60_000; // 60s (instantly invalidated on admin save)
const CUSTOM_PAGES_TTL_MS = 60_000; // 60s (instantly invalidated on CMS change)
const LIQUID_TEMPLATE_TTL_MS = 60_000; // 60s (contains Liquid tags only, zero customer PII)
const ORDER_TRACKING_TTL_MS = 30_000; // 30s (bypassed when ?refresh=1)

// Anchor caches on globalThis so Vite HMR / separate route chunks always share one invalidation registry
const globalCacheRoot = globalThis as typeof globalThis & {
  __portalCacheRegistry?: {
    portalConfigCache: BoundedTtlCache<any>;
    customPagesCache: BoundedTtlCache<any[]>;
    liquidTemplateCache: BoundedTtlCache<string>;
    orderTrackingCache: BoundedTtlCache<any>;
  };
};

if (!globalCacheRoot.__portalCacheRegistry) {
  globalCacheRoot.__portalCacheRegistry = {
    portalConfigCache: new BoundedTtlCache<any>(500, PORTAL_CONFIG_TTL_MS),
    customPagesCache: new BoundedTtlCache<any[]>(500, CUSTOM_PAGES_TTL_MS),
    liquidTemplateCache: new BoundedTtlCache<string>(1000, LIQUID_TEMPLATE_TTL_MS),
    orderTrackingCache: new BoundedTtlCache<any>(1000, ORDER_TRACKING_TTL_MS),
  };
}

const {
  portalConfigCache,
  customPagesCache,
  liquidTemplateCache,
  orderTrackingCache,
} = globalCacheRoot.__portalCacheRegistry;

function normShop(shop: string): string {
  return (shop || "").trim().toLowerCase();
}

export function getCachedPortalConfig(shop: string) {
  return portalConfigCache.get(normShop(shop));
}

export function setCachedPortalConfig(shop: string, config: any) {
  portalConfigCache.set(normShop(shop), config);
}

export function getCachedCustomPages(shop: string) {
  return customPagesCache.get(normShop(shop));
}

export function setCachedCustomPages(shop: string, pages: any[]) {
  customPagesCache.set(normShop(shop), pages);
}

export function getCachedLiquidTemplate(
  shop: string,
  activeTab: string,
  pathPrefix: string,
) {
  const key = `${normShop(shop)}::${activeTab}::${pathPrefix}`;
  return liquidTemplateCache.get(key);
}

export function setCachedLiquidTemplate(
  shop: string,
  activeTab: string,
  pathPrefix: string,
  html: string,
) {
  const key = `${normShop(shop)}::${activeTab}::${pathPrefix}`;
  liquidTemplateCache.set(key, html);
}

export function getCachedOrderTracking(
  shop: string,
  customerId: string,
  orderId: string,
) {
  const key = `${normShop(shop)}::${customerId}::${orderId}`;
  return orderTrackingCache.get(key);
}

export function setCachedOrderTracking(
  shop: string,
  customerId: string,
  orderId: string,
  tracking: any,
) {
  const key = `${normShop(shop)}::${customerId}::${orderId}`;
  orderTrackingCache.set(key, tracking);
}

/**
 * Instantly invalidate all cached portal data and rendered Liquid templates for a shop.
 */
export function invalidateShopPortalCache(shop: string) {
  const key = normShop(shop);
  if (!key) return;
  portalConfigCache.delete(key);
  customPagesCache.delete(key);
  liquidTemplateCache.deleteByPrefix(`${key}::`);
  orderTrackingCache.deleteByPrefix(`${key}::`);
}
