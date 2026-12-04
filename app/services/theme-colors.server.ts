import {
  buildCompleteThemePalette,
  normalizeHexColor,
  sanitizeDetectedThemePalette,
  type DetectedThemePalette,
} from "../utils/portal-theme";

interface CachedThemeEntry {
  palette: DetectedThemePalette | null;
  expiresAt: number;
}

const themePaletteCache = new Map<string, CachedThemeEntry>();
const THEME_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function invalidateThemePaletteCache(shop: string) {
  const key = (shop || "").trim().toLowerCase();
  if (key) themePaletteCache.delete(key);
}

function extractCssVar(cssText: string, varNames: string[]): string | undefined {
  for (const name of varNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`${escaped}\\s*:\\s*([^;}{\\n]+)`, "i");
    const match = cssText.match(regex);
    if (match && match[1]) {
      const hex = normalizeHexColor(match[1].trim());
      if (hex) return hex;
    }
  }
  return undefined;
}

/**
 * Fetches the store's public homepage HTML (when not password-protected) and parses
 * Shopify Online Store 2.0 theme CSS custom properties (:root / .color-scheme-1).
 */
async function fetchStorefrontThemePalette(shop: string): Promise<DetectedThemePalette | null> {
  const cleanShop = (shop || "").trim().toLowerCase();
  if (!cleanShop || !cleanShop.includes(".")) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`https://${cleanShop}/`, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; CustomerPortalThemeSync/1.0)",
      },
    });
    if (!res.ok) return null;
    // Password-protected stores redirect to /password whose styles may differ from storefront
    if (res.url && /\/password(\?|$|#)/i.test(res.url)) return null;

    const html = await res.text();
    const styleBlocks = html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi);
    if (!styleBlocks || styleBlocks.length === 0) return null;

    const combinedStyles = styleBlocks.join("\n");
    // Prioritize primary base scheme (:root / .color-scheme-1 / scheme-1) so dark footer/accent schemes do not pollute foreground/surface colors
    const primarySchemeMatches = combinedStyles.match(
      /(?:^|[},\s])(?::root|body|\.color-scheme-1|\[data-color-scheme=["']?scheme-1["']?\])\s*\{[^}]*\}/gi,
    );
    const primarySchemeCss = primarySchemeMatches ? primarySchemeMatches.join("\n") : combinedStyles;

    const extractPrimaryVar = (names: string[]) =>
      extractCssVar(primarySchemeCss, names) || extractCssVar(combinedStyles, names);

    const background = extractPrimaryVar([
      "--color-background",
      "--color-base-background-1",
      "--color-bg",
      "--background",
    ]);
    const surfaceBg = extractPrimaryVar([
      "--color-base-background-2",
      "--color-background-secondary",
    ]);
    const text = extractPrimaryVar([
      "--color-foreground",
      "--color-base-text",
      "--color-text",
      "--text-color",
    ]);
    const primary = extractPrimaryVar([
      "--color-button",
      "--color-base-accent-1",
      "--color-primary",
      "--color-accent",
    ]);
    const primaryText = extractPrimaryVar([
      "--color-button-text",
      "--color-base-solid-button-labels",
      "--color-primary-text",
    ]);
    const secondary = extractPrimaryVar([
      "--color-secondary-button",
      "--color-base-accent-2",
    ]);
    const secondaryText = extractPrimaryVar([
      "--color-secondary-button-text",
      "--color-base-outline-button-labels",
    ]);

    if (!background && !text && !primary) {
      return null;
    }

    return buildCompleteThemePalette({
      source: "theme_css",
      background,
      surfaceBg,
      text,
      primary,
      primaryText,
      secondary,
      secondaryText,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Extracts brand colors from Shopify Admin GraphQL `shop.brand.colors` (requires no theme scopes).
 */
export function buildPaletteFromShopBrand(brandColors: any): DetectedThemePalette | null {
  if (!brandColors || typeof brandColors !== "object") return null;
  const primaryEntry = Array.isArray(brandColors.primary) ? brandColors.primary[0] : null;
  const secondaryEntry = Array.isArray(brandColors.secondary) ? brandColors.secondary[0] : null;

  const primary = normalizeHexColor(primaryEntry?.background);
  const primaryText = normalizeHexColor(primaryEntry?.foreground);
  const secondary = normalizeHexColor(secondaryEntry?.background);
  const secondaryText = normalizeHexColor(secondaryEntry?.foreground);

  if (!primary && !secondary) return null;

  return buildCompleteThemePalette({
    source: "shop_brand",
    background: "#F4F5F7",
    text: "#111827",
    primary: primary || secondary || "#1E4D4B",
    primaryText,
    secondary,
    secondaryText,
  });
}

/**
 * Detects the active Shopify store's theme palette with multi-layer fallback:
 *  1. Live storefront captured palette (persisted via App Proxy from actual rendered theme CSS)
 *  2. Server-side storefront HTML CSS variable extraction (for public stores)
 *  3. Shopify Admin `shop.brand.colors` (if configured in Shopify Brand settings)
 */
export async function detectShopThemePalette(
  shop: string,
  options?: {
    existingDetectedPalette?: DetectedThemePalette | null;
    brandColors?: any;
  },
): Promise<DetectedThemePalette | null> {
  const existing = sanitizeDetectedThemePalette(options?.existingDetectedPalette);
  if (
    existing &&
    existing.source === "live_storefront" &&
    (existing.primaryBtnBg || existing.fullContainerBg || existing.headingColor)
  ) {
    return existing;
  }

  const key = (shop || "").trim().toLowerCase();
  const cached = themePaletteCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    if (cached.palette) return cached.palette;
  }

  const scraped = await fetchStorefrontThemePalette(shop);
  if (scraped) {
    themePaletteCache.set(key, {
      palette: scraped,
      expiresAt: Date.now() + THEME_CACHE_TTL_MS,
    });
    return scraped;
  }

  const fromBrand = buildPaletteFromShopBrand(options?.brandColors);
  if (fromBrand) {
    themePaletteCache.set(key, {
      palette: fromBrand,
      expiresAt: Date.now() + THEME_CACHE_TTL_MS,
    });
    return fromBrand;
  }

  if (existing && (existing.primaryBtnBg || existing.fullContainerBg || existing.headingColor)) {
    return existing;
  }

  themePaletteCache.set(key, {
    palette: null,
    expiresAt: Date.now() + 2 * 60 * 1000,
  });
  return null;
}
