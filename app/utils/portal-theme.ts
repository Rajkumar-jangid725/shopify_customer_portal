/**
 * Shared Portal Theme Token, Inheritance, & Custom CSS Scoping Resolver
 *
 * Used identically by both:
 *  - LiveStorefrontPreview.tsx (Shopify Admin Settings View)
 *  - customerdashboard.tsx (Live Storefront App Proxy View)
 *
 * Guarantees 1:1 color, typography, border radius, navigation style,
 * theme inheritance, and Custom CSS parity between Settings Preview and Storefront.
 */

export interface DetectedThemePalette {
  source?: "live_storefront" | "theme_css" | "shop_brand" | "default";
  fullContainerBg?: string;
  halfContainerBg?: string;
  foreground?: string;
  foregroundText?: string;
  primaryBtnBg?: string;
  primaryBtnText?: string;
  primaryBtnHover?: string;
  secondaryBtnBg?: string;
  secondaryBtnText?: string;
  textColor?: string;
  headingColor?: string;
  labelColor?: string;
  inputBgColor?: string;
  borderColor?: string;
  navBorder?: string;
  navCustomerName?: string;
  navHeaderBg?: string;
  navItemsBg?: string;
  navItemText?: string;
  navActiveBg?: string;
  navActiveText?: string;
  navHoverBg?: string;
  navHoverText?: string;
  detectedAt?: string;
}

export interface PortalThemeTokens {
  isInheritingTheme: boolean;

  // Container & surfaces
  fullContainerBg: string;
  halfContainerBg: string;
  foreground: string;
  foregroundText: string;

  // Primary & secondary buttons
  primaryColor: string;
  primaryBtnBg: string;
  primaryBtnText: string;
  primaryBtnHover: string;
  secondaryBtnBg: string;
  secondaryBtnText: string;

  // Text, headings, labels & inputs
  textColor: string;
  headingColor: string;
  labelColor: string;
  inputBgColor: string;

  // Borders & radii
  borderColor: string;
  borderRadius: string;
  radiusSm: string;
  radiusMd: string;
  radiusLg: string;

  // Typography sizes & stacks
  textSize: number;
  headingSize: number;
  heroTitleSize: number;
  bodyFontFamily: string;
  headingFontFamily: string;
  editorialFontFamily: string;
  googleFontsHref: string;

  // Navigation style
  mobileStyle: "toggle" | "slides";
  navBorder: string;
  navCustomerName: string;
  navHeaderBg: string;
  navItemsBg: string;
  navItemText: string;
  navActiveBg: string;
  navActiveText: string;
  navHoverBg: string;
  navHoverText: string;
  menuTextSize: number;
}

export const PORTAL_FONT_OPTIONS = [
  { label: "Bellefair (Default Luxury Serif)", value: "Bellefair, 'Cormorant Garamond', serif" },
  { label: "Inter (Modern Clean Sans)", value: "Inter, sans-serif" },
  { label: "Roboto (Clean Standard)", value: "Roboto, sans-serif" },
  { label: "Poppins (Geometric Sans)", value: "Poppins, sans-serif" },
  { label: "Playfair Display (Classic Editorial)", value: "Playfair Display, Georgia, serif" },
];

export const DEFAULT_PORTAL_SETTINGS = {
  general: {
    appStatus: true,
    quickReorder: true,
    cancelOrder: true,
    totalSpent: true,
    allOrders: true,
    addresses: true,
    editProfile: true,
    downloadInvoice: true,
    payNowButton: false,
    addressSuggestions: true,
    newOrderStatus: false,
    ordersPerPage: 4,
    returnRequest: false,
  },
  forYou: {
    showRecommendations: true,
    showRecentlyViewed: true,
    showLoyaltyPerks: true,
    showWishlist: true,
  },
  colorTypography: {
    fullContainerBg: "#F8FAFC",
    halfContainerBg: "#FFFFFF",
    foreground: "#FAF7F2",
    foregroundText: "#1A1A1A",
    primaryBtnBg: "#121212",
    primaryBtnText: "#FFFFFF",
    primaryBtnHover: "#2D2D2D",
    secondaryBtnBg: "#FFFFFF",
    secondaryBtnText: "#121212",
    textColor: "#4C4D4D",
    headingColor: "#121212",
    labelColor: "#78716C",
    inputBgColor: "#FFFFFF",
    borderColor: "#E8E3DD",
    borderRadius: "8px",
    inheritThemeColors: true,
    textSize: 15,
    headingSize: 30,
  },
  navigationStyle: {
    mobileStyle: "slides" as "toggle" | "slides",
    border: "#E5E5E5",
    customerName: "#121212",
    headerBg: "#F8F8F8",
    itemsBg: "#FFFFFF",
    itemText: "#121212",
    activeItemBg: "#121212",
    activeItemText: "#FFFFFF",
    hoverItemBg: "#F1F5F9",
    hoverItemText: "#121212",
    menuTextSize: 15,
  },
  address: {
    addressSuggestions: true,
    fields: {
      firstName: true,
      lastName: true,
      company: false,
      address: true,
      apartment: false,
      city: true,
      zip: true,
      phone: false,
    },
    allowedCountries: [] as string[],
  },
  customFields: [] as Array<{
    id: string;
    label: string;
    type: "text" | "number" | "date" | "select";
    required: boolean;
  }>,
};

function sanitizeCssValue(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.replace(/[;<>{}]/g, "") || fallback;
}

export function normalizeHexColor(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Already #RRGGBB
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  // Short #RGB
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  // 8-digit hex #RRGGBBAA -> strip alpha
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    return trimmed.slice(0, 7).toUpperCase();
  }
  // rgb(r, g, b) or rgba(r, g, b, a) or Dawn triplet "r, g, b" / "r g b"
  const rgbMatch = trimmed.match(
    /^(?:rgba?\(\s*)?(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)?$/i,
  );
  if (rgbMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, parseInt(n, 10)))
        .toString(16)
        .padStart(2, "0");
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`.toUpperCase();
  }
  return undefined;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const norm = normalizeHexColor(hex);
  if (!norm) return null;
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function blendHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return hexA;
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a[0] * (1 - w) + b[0] * w,
    a[1] * (1 - w) + b[1] * w,
    a[2] * (1 - w) + b[2] * w,
  );
}

export function getContrastingTextHex(bgHex: string): string {
  const rgb = hexToRgb(bgHex);
  if (!rgb) return "#FFFFFF";
  const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return luminance > 0.62 ? "#121212" : "#FFFFFF";
}

/**
 * Expands raw theme colors (background, foreground/text, primary button, button text, secondary)
 * into a complete, harmonious DetectedThemePalette covering every portal color slot.
 */
export function buildCompleteThemePalette(
  raw: {
    source?: DetectedThemePalette["source"];
    background?: string | null;
    surfaceBg?: string | null;
    text?: string | null;
    primary?: string | null;
    primaryText?: string | null;
    secondary?: string | null;
    secondaryText?: string | null;
    border?: string | null;
  },
): DetectedThemePalette {
  const bg = normalizeHexColor(raw.background) || "#FFFFFF";
  const text = normalizeHexColor(raw.text) || getContrastingTextHex(bg);
  const primary = normalizeHexColor(raw.primary) || text;
  const primaryText =
    normalizeHexColor(raw.primaryText) || getContrastingTextHex(primary);

  const bgRgb = hexToRgb(bg) || [255, 255, 255];
  const isDarkBg = (0.299 * bgRgb[0] + 0.587 * bgRgb[1] + 0.114 * bgRgb[2]) / 255 < 0.45;

  const surfaceBg =
    normalizeHexColor(raw.surfaceBg) ||
    (isDarkBg ? blendHex(bg, "#FFFFFF", 0.06) : blendHex(bg, text, 0.03));
  const cardBg = isDarkBg ? blendHex(bg, "#FFFFFF", 0.04) : "#FFFFFF";
  const border =
    normalizeHexColor(raw.border) ||
    blendHex(bg, text, isDarkBg ? 0.18 : 0.12);
  const label = blendHex(text, bg, 0.32);
  const primaryHover = blendHex(primary, isDarkBg ? "#FFFFFF" : "#000000", 0.14);
  const secondaryBg = normalizeHexColor(raw.secondary) || cardBg;
  const secondaryText =
    normalizeHexColor(raw.secondaryText) || getContrastingTextHex(secondaryBg);
  const hoverItemBg = blendHex(surfaceBg, primary, 0.1);
  const hoverItemText = primary;

  return {
    source: raw.source || "theme_css",
    fullContainerBg: bg,
    halfContainerBg: cardBg,
    foreground: surfaceBg,
    foregroundText: text,
    primaryBtnBg: primary,
    primaryBtnText: primaryText,
    primaryBtnHover: primaryHover,
    secondaryBtnBg: secondaryBg,
    secondaryBtnText: secondaryText,
    textColor: blendHex(text, bg, 0.18),
    headingColor: text,
    labelColor: label,
    inputBgColor: cardBg,
    borderColor: border,
    navBorder: border,
    navCustomerName: text,
    navHeaderBg: surfaceBg,
    navItemsBg: surfaceBg,
    navItemText: text,
    navActiveBg: primary,
    navActiveText: primaryText,
    navHoverBg: hoverItemBg,
    navHoverText: hoverItemText,
    detectedAt: new Date().toISOString(),
  };
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function parsePortalSettingsJson(raw?: string | null): Record<string, any> {
  if (!raw || typeof raw !== "string") return {};
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return {};
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function resolveRadii(rawRadius: string): { sm: string; md: string; lg: string } {
  const parsed = parseFloat(rawRadius);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { sm: "0px", md: "0px", lg: "0px" };
  }
  const md = Math.min(24, Math.max(0, Math.round(parsed)));
  const sm = Math.max(2, Math.round(md * 0.75));
  const lg = Math.min(24, Math.round(md * 1.5));
  return {
    sm: `${sm}px`,
    md: `${md}px`,
    lg: `${lg}px`,
  };
}

function resolveFonts(rawFontFamily?: string | null): {
  bodyFontFamily: string;
  headingFontFamily: string;
  editorialFontFamily: string;
  googleFontsHref: string;
} {
  const raw = (rawFontFamily || "").trim();
  const lower = raw.toLowerCase();

  const baseFamilies = [
    "Bellefair",
    "Cormorant+Garamond:wght@400;500;600",
    "Inter:wght@400;500;600;700",
  ];

  if (
    !raw ||
    lower === "inherit" ||
    lower === "bellefair" ||
    lower.includes("bellefair") ||
    lower.includes("theme")
  ) {
    return {
      bodyFontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      headingFontFamily: "'Bellefair', 'Cormorant Garamond', Garamond, Georgia, serif",
      editorialFontFamily: "'Cormorant Garamond', 'Bellefair', Garamond, Georgia, serif",
      googleFontsHref: `https://fonts.googleapis.com/css2?${baseFamilies.map((f) => `family=${f}`).join("&")}&display=swap`,
    };
  }

  const primaryFontName = raw.split(",")[0].replace(/['"]/g, "").trim();
  const isSystemFont =
    !primaryFontName ||
    primaryFontName.startsWith("-apple-system") ||
    primaryFontName.toLowerCase() === "sans-serif" ||
    primaryFontName.toLowerCase() === "serif" ||
    primaryFontName.toLowerCase() === "monospace";

  if (isSystemFont) {
    const safeStack = sanitizeCssValue(
      raw,
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    );
    return {
      bodyFontFamily: safeStack,
      headingFontFamily: safeStack,
      editorialFontFamily: safeStack,
      googleFontsHref: `https://fonts.googleapis.com/css2?${baseFamilies.map((f) => `family=${f}`).join("&")}&display=swap`,
    };
  }

  const extraFamily = `${encodeURIComponent(primaryFontName)}:wght@400;500;600;700`;
  const families =
    primaryFontName.toLowerCase() === "inter"
      ? baseFamilies
      : [...baseFamilies, extraFamily];

  const isSerif = lower.includes("serif") || lower.includes("playfair") || lower.includes("georgia");
  const fallbackStack = isSerif
    ? "Georgia, serif"
    : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  const safeFontName = primaryFontName.replace(/['";<>{}]/g, "");
  const resolvedStack = `'${safeFontName}', ${fallbackStack}`;

  return {
    bodyFontFamily: isSerif
      ? "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : resolvedStack,
    headingFontFamily: resolvedStack,
    editorialFontFamily: resolvedStack,
    googleFontsHref: `https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join("&")}&display=swap`,
  };
}

export function resolvePortalThemeTokens(
  config: Record<string, any> | null | undefined,
  explicitSettings?: Record<string, any> | null,
  explicitFontFamily?: string | null,
  explicitThemePalette?: DetectedThemePalette | null,
): PortalThemeTokens {
  const parsedFromConfig = parsePortalSettingsJson(config?.baseFontSize);
  const rawSettings = explicitSettings || parsedFromConfig || {};
  const ct = rawSettings.colorTypography || {};
  const nav = rawSettings.navigationStyle || {};

  // Inherit store theme colors unless the tenant explicitly turned it off or made custom edits
  const isInheritingTheme =
    ct.inheritThemeColors !== undefined
      ? Boolean(ct.inheritThemeColors)
      : config?.inheritThemeColors !== false;

  const themePalette: DetectedThemePalette | null =
    explicitThemePalette || rawSettings.detectedThemePalette || parsedFromConfig.detectedThemePalette || null;
  const useTheme = isInheritingTheme && Boolean(themePalette && (themePalette.primaryBtnBg || themePalette.fullContainerBg || themePalette.headingColor));
  const tp = useTheme ? themePalette! : {};

  const fullContainerBg = sanitizeCssValue(
    tp.fullContainerBg || ct.fullContainerBg,
    DEFAULT_PORTAL_SETTINGS.colorTypography.fullContainerBg,
  );
  const halfContainerBg = sanitizeCssValue(
    tp.halfContainerBg || ct.halfContainerBg || config?.cardBgColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.halfContainerBg,
  );
  const foreground = sanitizeCssValue(
    tp.foreground || ct.foreground,
    DEFAULT_PORTAL_SETTINGS.colorTypography.foreground,
  );
  const foregroundText = sanitizeCssValue(
    tp.foregroundText || ct.foregroundText,
    DEFAULT_PORTAL_SETTINGS.colorTypography.foregroundText,
  );

  const primaryBtnBg = sanitizeCssValue(
    tp.primaryBtnBg || ct.primaryBtnBg || config?.primaryColor || nav.activeItemBg,
    DEFAULT_PORTAL_SETTINGS.colorTypography.primaryBtnBg,
  );
  const primaryBtnText = sanitizeCssValue(
    tp.primaryBtnText || ct.primaryBtnText,
    DEFAULT_PORTAL_SETTINGS.colorTypography.primaryBtnText,
  );
  const primaryBtnHover = sanitizeCssValue(
    tp.primaryBtnHover || ct.primaryBtnHover || primaryBtnBg,
    DEFAULT_PORTAL_SETTINGS.colorTypography.primaryBtnHover,
  );
  const secondaryBtnBg = sanitizeCssValue(
    tp.secondaryBtnBg || ct.secondaryBtnBg || config?.secondaryColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.secondaryBtnBg,
  );
  const secondaryBtnText = sanitizeCssValue(
    tp.secondaryBtnText || ct.secondaryBtnText,
    DEFAULT_PORTAL_SETTINGS.colorTypography.secondaryBtnText,
  );

  const textColor = sanitizeCssValue(
    tp.textColor || ct.textColor || config?.textColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.textColor,
  );
  const headingColor = sanitizeCssValue(
    tp.headingColor || ct.headingColor || config?.headingColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.headingColor,
  );
  const labelColor = sanitizeCssValue(
    tp.labelColor || ct.labelColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.labelColor,
  );
  const inputBgColor = sanitizeCssValue(
    tp.inputBgColor || ct.inputBgColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.inputBgColor,
  );

  const borderColor = sanitizeCssValue(
    tp.borderColor || ct.borderColor || config?.borderColor,
    DEFAULT_PORTAL_SETTINGS.colorTypography.borderColor,
  );
  const borderRadius = sanitizeCssValue(
    ct.borderRadius || config?.borderRadius,
    DEFAULT_PORTAL_SETTINGS.colorTypography.borderRadius,
  );
  const radii = resolveRadii(borderRadius);

  const textSize = clampNumber(
    ct.textSize,
    DEFAULT_PORTAL_SETTINGS.colorTypography.textSize,
    12,
    22,
  );
  const headingSize = clampNumber(
    ct.headingSize,
    DEFAULT_PORTAL_SETTINGS.colorTypography.headingSize,
    20,
    48,
  );
  const heroTitleSize = Math.min(52, headingSize + 4);

  const navBorder = sanitizeCssValue(
    tp.navBorder || nav.border,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.border,
  );
  const navCustomerName = sanitizeCssValue(
    tp.navCustomerName || nav.customerName,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.customerName,
  );
  const navHeaderBg = sanitizeCssValue(
    tp.navHeaderBg || nav.headerBg,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.headerBg,
  );
  const navItemsBg = sanitizeCssValue(
    tp.navItemsBg || nav.itemsBg || config?.sidebarBgColor,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.itemsBg,
  );
  const navItemText = sanitizeCssValue(
    tp.navItemText || nav.itemText || textColor,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.itemText,
  );
  const navActiveBg = sanitizeCssValue(
    tp.navActiveBg || nav.activeItemBg || primaryBtnBg,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.activeItemBg,
  );
  const navActiveText = sanitizeCssValue(
    tp.navActiveText || nav.activeItemText,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.activeItemText,
  );
  const navHoverBg = sanitizeCssValue(
    tp.navHoverBg || nav.hoverItemBg,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.hoverItemBg,
  );
  const navHoverText = sanitizeCssValue(
    tp.navHoverText || nav.hoverItemText,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.hoverItemText,
  );
  const menuTextSize = clampNumber(
    nav.menuTextSize,
    DEFAULT_PORTAL_SETTINGS.navigationStyle.menuTextSize,
    12,
    22,
  );
  const mobileStyle: "toggle" | "slides" =
    nav.mobileStyle === "toggle" ? "toggle" : "slides";

  const fonts = resolveFonts(explicitFontFamily ?? config?.fontFamily);

  return {
    isInheritingTheme,
    fullContainerBg,
    halfContainerBg,
    foreground,
    foregroundText,
    primaryColor: primaryBtnBg,
    primaryBtnBg,
    primaryBtnText,
    primaryBtnHover,
    secondaryBtnBg,
    secondaryBtnText,
    textColor,
    headingColor,
    labelColor,
    inputBgColor,
    borderColor,
    borderRadius,
    radiusSm: radii.sm,
    radiusMd: radii.md,
    radiusLg: radii.lg,
    textSize,
    headingSize,
    heroTitleSize,
    bodyFontFamily: fonts.bodyFontFamily,
    headingFontFamily: fonts.headingFontFamily,
    editorialFontFamily: fonts.editorialFontFamily,
    googleFontsHref: fonts.googleFontsHref,
    mobileStyle,
    navBorder,
    navCustomerName,
    navHeaderBg,
    navItemsBg,
    navItemText,
    navActiveBg,
    navActiveText,
    navHoverBg,
    navHoverText,
    menuTextSize,
  };
}

/**
 * Generates the canonical CSS custom property declarations shared by both
 * the Live Preview (.portal-pv-scope) and the Live Storefront (:root / .portal-page-outer).
 */
export function buildPortalCssVariables(t: PortalThemeTokens): string {
  return `
    --portal-primary: ${t.primaryColor};
    --portal-primary-dark: ${t.primaryBtnHover};
    --portal-primary-light: rgba(66, 110, 109, 0.08);
    --portal-secondary: ${t.secondaryBtnBg};
    --portal-secondary-bg: ${t.secondaryBtnBg};
    --portal-secondary-text: ${t.secondaryBtnText};
    --portal-container-bg: ${t.fullContainerBg};
    --portal-half-container-bg: ${t.halfContainerBg};
    --portal-bg: ${t.halfContainerBg};
    --portal-card-bg: ${t.halfContainerBg};
    --portal-foreground: ${t.foreground};
    --portal-foreground-text: ${t.foregroundText};
    --portal-sidebar: ${t.navItemsBg};
    --portal-border: ${t.borderColor};
    --portal-border-light: ${t.borderColor};
    --portal-text: ${t.textColor};
    --portal-heading: ${t.headingColor};
    --portal-label: ${t.labelColor};
    --portal-input-bg: ${t.inputBgColor};
    --portal-input-height: 46px;
    --portal-text-muted: #64748B;
    --portal-gold: ${t.primaryColor};
    --portal-gold-dark: ${t.labelColor};
    --portal-gold-light: ${t.foreground};
    --portal-gold-border: ${t.borderColor};
    --portal-btn-bg: ${t.primaryBtnBg};
    --portal-btn-text: ${t.primaryBtnText};
    --portal-btn-hover: ${t.primaryBtnHover};
    --portal-nav-border: ${t.navBorder};
    --portal-nav-customer-name: ${t.navCustomerName};
    --portal-nav-header-bg: ${t.navHeaderBg};
    --portal-nav-item-text: ${t.navItemText};
    --portal-nav-active-bg: ${t.navActiveBg};
    --portal-nav-active-text: ${t.navActiveText};
    --portal-nav-hover-bg: ${t.navHoverBg};
    --portal-nav-hover-text: ${t.navHoverText};
    --portal-radius: ${t.radiusMd};
    --portal-radius-sm: ${t.radiusSm};
    --portal-radius-lg: ${t.radiusLg};
    --portal-font-luxury: 'Bellefair', 'Cormorant Garamond', Garamond, Georgia, serif;
    --portal-font-editorial: ${t.editorialFontFamily};
    --portal-font-modern: ${t.bodyFontFamily};
    --portal-font-family: ${t.bodyFontFamily};
    --portal-heading-font: ${t.headingFontFamily};
    --portal-heading-size: ${t.headingSize}px;
    --portal-hero-size: ${t.heroTitleSize}px;
    --portal-body-size: ${t.textSize}px;
    --portal-menu-size: ${t.menuTextSize}px;
    --portal-shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.04);
    --portal-shadow: 0 4px 20px -2px rgba(15, 23, 42, 0.06), 0 2px 6px -1px rgba(0, 0, 0, 0.04);
    --portal-shadow-hover: 0 10px 25px -4px rgba(15, 23, 42, 0.12), 0 4px 10px -2px rgba(0, 0, 0, 0.06);
  `;
}

function splitTopLevelSelectors(selectorList: string): string[] {
  const parts: string[] = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let inQuote: string | null = null;

  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i];
    if (inQuote) {
      current += ch;
      if (ch === inQuote && selectorList[i - 1] !== "\\") {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      current += ch;
    } else if (ch === "(") {
      parenDepth++;
      current += ch;
    } else if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
    } else if (ch === "[") {
      bracketDepth++;
      current += ch;
    } else if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
    } else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const PREVIEW_TO_STOREFRONT_CLASS_MAP: Record<string, string> = {
  ".portal-pv-outer": ".portal-page-outer",
  ".portal-pv-scope": ".portal-dashboard",
  ".portal-pv-hero-watermark": ".portal-hero-banner::after",
  ".portal-pv-hero-title": ".portal-hero-title",
  ".portal-pv-hero": ".portal-hero-banner",
  ".portal-pv-avatar": ".portal-avatar-circle",
  ".portal-pv-layout": ".portal-layout",
  ".portal-pv-sidebar-logout": ".portal-sidebar-logout",
  ".portal-pv-sidebar": ".portal-sidebar",
  ".portal-pv-profile-header": ".portal-sidebar-profile",
  ".portal-pv-user-name": ".portal-sidebar-name",
  ".portal-pv-user-email": ".portal-sidebar-email",
  ".portal-pv-nav-label": ".portal-menu-label",
  ".portal-pv-nav-item": ".portal-menu-item",
  ".portal-pv-badge": ".portal-badge",
  ".portal-pv-panel-header": ".portal-panel-header",
  ".portal-pv-panel": ".portal-panel",
  ".portal-pv-pane-subtitle": ".portal-pane-subtitle",
  ".portal-pv-pane-title": ".portal-pane-title",
  ".portal-pv-divider": ".portal-divider",
  ".portal-pv-metrics-grid": ".portal-metrics-grid",
  ".portal-pv-metric-card": ".portal-metric-card",
  ".portal-pv-metric-label": ".portal-metric-label",
  ".portal-pv-metric-val": ".portal-metric-val",
  ".portal-pv-metric-sub": ".portal-metric-sub",
  ".portal-pv-order-header": ".portal-order-header",
  ".portal-pv-order-name": ".portal-order-name",
  ".portal-pv-order-card": ".portal-order-card",
  ".portal-pv-status-pill": ".portal-status-pill",
  ".portal-pv-btn-primary": ".portal-button",
  ".portal-pv-btn-secondary": ".portal-button-secondary",
  ".portal-pv-field-box": ".portal-field-box",
  ".portal-pv-field-val": ".portal-field-val",
  ".portal-pv-fields": ".portal-fields",
  ".portal-pv-form-label": ".portal-form-group label",
  ".portal-pv-input": ".portal-input",
  ".portal-pv-span-2": ".portal-span-2",
  ".portal-pv-mobile-toggle-wrap": ".portal-sidebar[data-mobile-style=\"toggle\"]",
  ".portal-pv-mobile-toggle-trigger": ".portal-mobile-toggle-btn",
  ".portal-pv-mobile-toggle-chevron": ".portal-mobile-toggle-chevron",
  ".portal-pv-mobile-toggle-body": ".portal-nav-scroll-wrapper",
  ".portal-pv-mobile-slides-shell": ".portal-nav-scroll-wrapper",
  ".portal-pv-mobile-slides-track": ".portal-nav-scroll-track",
  ".portal-pv-slide-pill": ".portal-menu-item",
};

const STOREFRONT_TO_EMBED_CLASS_MAP: Record<string, string> = {
  ".portal-page-outer": "#portal-portal-wrapper",
  ".portal-dashboard": "#portal-portal-wrapper",
  ".portal-layout": ".portal-portal-layout",
  ".portal-sidebar-profile": ".portal-sidebar-header",
  ".portal-sidebar-name": ".portal-user-name",
  ".portal-sidebar-email": ".portal-user-email",
  ".portal-nav-scroll-track": ".portal-nav-menu",
  ".portal-menu-item.is-active": ".portal-nav-item.portal-active",
  ".portal-menu-item": ".portal-nav-item",
  ".portal-menu-label": ".portal-nav-left",
  ".portal-badge": ".portal-nav-badge",
  ".portal-sidebar-logout": ".portal-sidebar-footer",
  ".portal-main-pane": ".portal-main-content",
  ".portal-panel": ".portal-main-content",
  ".portal-fields": ".portal-profile-grid",
  ".portal-field-box": ".portal-field-group",
  ".portal-field-val": ".portal-value-box",
  ".portal-button": ".portal-order-action",
  ".portal-button-secondary": ".portal-order-action",
};

const EMBED_TO_STOREFRONT_CLASS_MAP: Record<string, string> = {
  "#portal-portal-wrapper": ".portal-dashboard",
  ".portal-portal-layout": ".portal-layout",
  ".portal-sidebar-header": ".portal-sidebar-profile",
  ".portal-user-name": ".portal-sidebar-name",
  ".portal-user-email": ".portal-sidebar-email",
  ".portal-nav-menu": ".portal-nav-scroll-track",
  ".portal-nav-item.portal-active": ".portal-menu-item.is-active",
  ".portal-nav-item": ".portal-menu-item",
  ".portal-nav-left": ".portal-menu-label",
  ".portal-nav-badge": ".portal-badge",
  ".portal-sidebar-footer": ".portal-sidebar-logout",
  ".portal-main-content": ".portal-panel",
  ".portal-profile-grid": ".portal-fields",
  ".portal-field-group": ".portal-field-box",
  ".portal-value-box": ".portal-field-val",
  ".portal-order-action": ".portal-button",
};

const SORTED_PREVIEW_TO_STOREFRONT = Object.entries(PREVIEW_TO_STOREFRONT_CLASS_MAP).sort(
  (a, b) => b[0].length - a[0].length,
);
const SORTED_STOREFRONT_TO_EMBED = Object.entries(STOREFRONT_TO_EMBED_CLASS_MAP).sort(
  (a, b) => b[0].length - a[0].length,
);
const SORTED_EMBED_TO_STOREFRONT = Object.entries(EMBED_TO_STOREFRONT_CLASS_MAP).sort(
  (a, b) => b[0].length - a[0].length,
);

function escapeRegexLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceClassAliases(selector: string, pairs: Array<[string, string]>): string {
  let result = selector;
  for (const [from, to] of pairs) {
    const regex = new RegExp(`${escapeRegexLiteral(from)}(?![a-zA-Z0-9_-])`, "g");
    result = result.replace(regex, to);
  }
  return result;
}

function scopeSingleSelector(
  selector: string,
  mode: "storefront" | "preview" | "embed",
): string[] {
  const raw = selector.trim();
  if (!raw) return [];

  // Normalize aliases so selectors copied from Preview (.portal-pv-*), Storefront (.portal-*),
  // or Embed (.portal-nav-item / #portal-portal-wrapper) all work seamlessly everywhere.
  let s = raw;
  if (mode === "storefront") {
    s = replaceClassAliases(s, SORTED_PREVIEW_TO_STOREFRONT);
    s = replaceClassAliases(s, SORTED_EMBED_TO_STOREFRONT);
  } else if (mode === "preview") {
    s = replaceClassAliases(s, SORTED_EMBED_TO_STOREFRONT);
  } else {
    s = replaceClassAliases(s, SORTED_PREVIEW_TO_STOREFRONT);
    s = replaceClassAliases(s, SORTED_STOREFRONT_TO_EMBED);
  }

  if (mode === "embed") {
    if (/^:root\b/i.test(s)) {
      return [s.replace(/^:root\b/i, "#portal-portal-wrapper")];
    }
    if (/^(?:html|body)\b/i.test(s)) {
      return [s.replace(/^(?:html|body)\b/i, "#portal-portal-wrapper")];
    }
    if (/^#portal-portal-wrapper\b/.test(s)) {
      return [s.replace(/^#portal-portal-wrapper\b/, "#portal-portal-wrapper#portal-portal-wrapper")];
    }
    return [`#portal-portal-wrapper ${s}`];
  }

  const isPreview = mode === "preview";
  const outerScope = isPreview ? ".portal-pv-outer" : ".portal-page-outer";
  const dashScope = isPreview
    ? ".portal-pv-outer .portal-pv-scope.portal-dashboard"
    : ".portal-page-outer .portal-dashboard";

  if (/^:root\b/i.test(s)) {
    return isPreview
      ? [s.replace(/^:root\b/i, ".portal-pv-outer, .portal-pv-outer .portal-pv-scope")]
      : [`${s}, .portal-page-outer, .portal-page-outer .portal-dashboard`];
  }
  if (/^(?:html|body)\b/i.test(s)) {
    return [s.replace(/^(?:html|body)\b/i, outerScope)];
  }
  if (/^\.portal-page-outer\b/.test(s)) {
    return [
      isPreview
        ? s.replace(/^\.portal-page-outer\b/, ".portal-pv-outer.portal-page-outer")
        : s.replace(/^\.portal-page-outer\b/, ".portal-page-outer.portal-page-outer"),
    ];
  }
  if (/^\.portal-pv-outer\b/.test(s)) {
    return [
      isPreview
        ? s.replace(/^\.portal-pv-outer\b/, ".portal-pv-outer.portal-page-outer")
        : s.replace(/^\.portal-pv-outer\b/, ".portal-page-outer.portal-page-outer"),
    ];
  }
  if (/^\.portal-dashboard\b/.test(s)) {
    return [s.replace(/^\.portal-dashboard\b/, dashScope)];
  }
  if (/^\.portal-pv-scope\b/.test(s)) {
    return [
      isPreview
        ? `.portal-pv-outer ${s}`
        : s.replace(/^\.portal-pv-scope\b/, dashScope),
    ];
  }
  return [`${dashScope} ${s}`];
}

function rewriteCssBlock(css: string, mode: "storefront" | "preview" | "embed"): string {
  let out = "";
  let i = 0;
  const len = css.length;

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(css[i])) {
      out += css[i++];
    }
    if (i >= len) break;

    // Read prelude until '{' or ';'
    const start = i;
    let inQuote: string | null = null;
    while (i < len) {
      const ch = css[i];
      if (inQuote) {
        if (ch === inQuote && css[i - 1] !== "\\") inQuote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        i++;
      } else if (ch === "{" || ch === ";") {
        break;
      } else {
        i++;
      }
    }

    const prelude = css.slice(start, i).trim();
    if (i >= len) {
      out += prelude;
      break;
    }

    if (css[i] === ";") {
      out += `${prelude};`;
      i++;
      continue;
    }

    // Match balanced '{ ... }'
    i++; // consume '{'
    const bodyStart = i;
    let depth = 1;
    inQuote = null;
    while (i < len && depth > 0) {
      const ch = css[i];
      if (inQuote) {
        if (ch === inQuote && css[i - 1] !== "\\") inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) break;
      }
      i++;
    }
    const body = css.slice(bodyStart, i);
    if (i < len && css[i] === "}") i++;

    if (/^@(?:media|supports|container|layer)\b/i.test(prelude)) {
      out += `${prelude} { ${rewriteCssBlock(body, mode)} }`;
    } else if (/^@/i.test(prelude)) {
      // Preserve @keyframes, @font-face, @page verbatim
      out += `${prelude} { ${body} }`;
    } else {
      const scopedSelectors = splitTopLevelSelectors(prelude)
        .flatMap((sel) => scopeSingleSelector(sel, mode))
        .filter(Boolean)
        .join(", ");
      out += `${scopedSelectors} { ${body} }`;
    }
  }

  return out;
}

/**
 * Scopes merchant Custom CSS identically for Live Preview, Live Storefront (App Proxy),
 * and Theme Embed mode so:
 *  1. Any selector written by the merchant — whether canonical storefront classes
 *     (`.portal-hero-banner`, `.portal-sidebar`, `.portal-menu-item.is-active`),
 *     preview classes copied from DevTools (`.portal-pv-hero`, `.portal-pv-panel`),
 *     embed classes (`.portal-nav-item.portal-active`), or `:root` CSS variables —
 *     automatically matches and wins over base portal styles in ALL views.
 *  2. Rules never leak into Shopify Admin / Polaris UI or the storefront header/footer.
 */
export function scopePortalCustomCss(
  rawCss: string | null | undefined,
  mode: "storefront" | "preview" | "embed",
): string {
  if (!rawCss || !rawCss.trim()) return "";
  const cleaned = rawCss
    .replace(/<\/style/gi, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return rewriteCssBlock(cleaned, mode);
}
