/**
 * Flaticon UIcons (https://www.flaticon.com/uicons) centralized icon registry,
 * legacy-emoji normalizer, and HTML renderer.
 *
 * Uses Flaticon's official Regular Rounded (`fi-rr-*`) icon font stylesheet.
 */

export const FLATICON_UICONS_CSS_URL =
  "https://cdn-uicons.flaticon.com/3.0.0/uicons-regular-rounded/css/uicons-regular-rounded.css";

export const DEFAULT_FLATICON_ICON = "fi-rr-sparkles";
export const DEFAULT_FLATICON_LINK_ICON = "fi-rr-link-alt";
export const DEFAULT_FLATICON_MENU_ICON = "fi-rr-menu-burger";

export interface FlaticonOption {
  label: string;
  value: string;
}

/**
 * Curated Flaticon UIcons options available in the Admin Menu Builder.
 * Every value is a verified Flaticon Regular Rounded (`fi-rr-*`) icon class.
 */
export const FLATICON_MENU_OPTIONS: FlaticonOption[] = [
  { label: "Profile / Details", value: "fi-rr-user" },
  { label: "Shopping Cart / Orders", value: "fi-rr-shopping-cart" },
  { label: "Medal / Loyalty Rewards", value: "fi-rr-badge" },
  { label: "Location / Addresses", value: "fi-rr-marker" },
  { label: "Message / Customer Support", value: "fi-rr-comment-alt" },
  { label: "Package / Shipment Tracking", value: "fi-rr-box-open" },
  { label: "Return / Exchange Requests", value: "fi-rr-refresh" },
  { label: "Gift / Coupons & Offers", value: "fi-rr-gift" },
  { label: "Heart / Wishlist", value: "fi-rr-heart" },
  { label: "Question / FAQ & Help", value: "fi-rr-interrogation" },
  { label: "Document / Invoice & Receipts", value: "fi-rr-document" },
  { label: "Card / Payment Methods", value: "fi-rr-credit-card" },
  { label: "Settings / Account Preferences", value: "fi-rr-settings" },
  { label: "Link / External Destination", value: "fi-rr-link-alt" },
  { label: "Delivery / Track Courier", value: "fi-rr-truck-side" },
  { label: "Form / Notes & Feedback", value: "fi-rr-edit" },
  { label: "Quick Action / Dynamic Widget", value: "fi-rr-bolt" },
  { label: "VIP / Sparkles & Perks", value: "fi-rr-sparkles" },
  { label: "Star / Favorites", value: "fi-rr-star" },
  { label: "Shop / Storefront", value: "fi-rr-shop" },
];

/**
 * Automatic migration map from any legacy emoji or Unicode symbol stored in
 * existing merchant databases to its matching Flaticon UIcons class.
 */
export const LEGACY_ICON_TO_FLATICON: Record<string, string> = {
  "👤": "fi-rr-user",
  "🛒": "fi-rr-shopping-cart",
  "🏅": "fi-rr-badge",
  "📍": "fi-rr-marker",
  "💬": "fi-rr-comment-alt",
  "📦": "fi-rr-box-open",
  "🔄": "fi-rr-refresh",
  "🎁": "fi-rr-gift",
  "❤️": "fi-rr-heart",
  "❤": "fi-rr-heart",
  "❓": "fi-rr-interrogation",
  "📄": "fi-rr-document",
  "💳": "fi-rr-credit-card",
  "⚙️": "fi-rr-settings",
  "⚙": "fi-rr-settings",
  "🔗": "fi-rr-link-alt",
  "📝": "fi-rr-edit",
  "⚡": "fi-rr-bolt",
  "✨": "fi-rr-sparkles",
  "✦": "fi-rr-sparkles",
  "☰": "fi-rr-menu-burger",
  "🚪": "fi-rr-sign-out-alt",
  "🚚": "fi-rr-truck-side",
  "🖨️": "fi-rr-print",
  "🖨": "fi-rr-print",
  "✏️": "fi-rr-pencil",
  "✏": "fi-rr-pencil",
  "🗑️": "fi-rr-trash",
  "🗑": "fi-rr-trash",
  "📞": "fi-rr-phone-call",
  "🏬": "fi-rr-shop",
  "🕒": "fi-rr-clock",
  "📅": "fi-rr-calendar",
  "⏳": "fi-rr-hourglass-end",
  "💎": "fi-rr-gem",
  "📱": "fi-rr-mobile-notch",
  "★": "fi-rr-star",
  "✓": "fi-rr-check",
  "✕": "fi-rr-cross-small",
  "⚠": "fi-rr-exclamation",
  "⚠️": "fi-rr-exclamation",
  "ⓘ": "fi-rr-info",
};

const FLATICON_STYLE_CLASS_RE = /^fi-(?:rr|rs|br|bs|sr|ss|tr|ts)-([a-z0-9-]+)$/i;

/**
 * Resolves any stored icon value (Flaticon class name or legacy emoji) into a
 * strict Regular Rounded Flaticon UIcons class name (`fi-rr-*`).
 * Any non-regular style prefix (e.g. `fi-sr-user`, `fi-br-user`, `fi-tr-user`)
 * is automatically normalized to its regular form (`fi-rr-user`).
 */
export function normalizeFlaticonIcon(
  raw?: string | null,
  fallback: string = DEFAULT_FLATICON_ICON,
): string {
  const safeFallbackMatch = String(fallback || "").trim().match(FLATICON_STYLE_CLASS_RE);
  const regularFallback = safeFallbackMatch
    ? `fi-rr-${safeFallbackMatch[1].toLowerCase()}`
    : DEFAULT_FLATICON_ICON;

  const trimmed = String(raw || "").trim();
  if (!trimmed) return regularFallback;

  // Accept full "fi fi-rr-user" or shorthand "fi-rr-user", and coerce any weight/corner to fi-rr-*
  const parts = trimmed.split(/\s+/);
  for (const part of parts) {
    const match = part.match(FLATICON_STYLE_CLASS_RE);
    if (match) {
      return `fi-rr-${match[1].toLowerCase()}`;
    }
  }

  // Strip variation selector (\uFE0F) when looking up legacy emojis
  if (LEGACY_ICON_TO_FLATICON[trimmed]) {
    return LEGACY_ICON_TO_FLATICON[trimmed];
  }
  const stripped = trimmed.replace(/\uFE0F/g, "");
  if (LEGACY_ICON_TO_FLATICON[stripped]) {
    return LEGACY_ICON_TO_FLATICON[stripped];
  }

  return regularFallback;
}

/**
 * Renders a Flaticon UIcons `<i>` tag as an HTML string for server-rendered
 * templates (App Proxy storefront dashboard).
 */
export function renderFlaticonHtml(
  raw?: string | null,
  options?: {
    fallback?: string;
    className?: string;
    style?: string;
  },
): string {
  const iconClass = normalizeFlaticonIcon(
    raw,
    options?.fallback || DEFAULT_FLATICON_ICON,
  );
  const extraClass = options?.className ? ` ${options.className}` : "";
  const styleAttr = options?.style ? ` style="${options.style.replace(/"/g, "&quot;")}"` : "";
  return `<i class="fi ${iconClass}${extraClass}" aria-hidden="true"${styleAttr}></i>`;
}
