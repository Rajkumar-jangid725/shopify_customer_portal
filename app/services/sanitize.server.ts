import sanitizeHtmlLib, { type IOptions } from "sanitize-html";

/**
 * Hardened parser-based HTML & CSS sanitizer for merchant-authored Custom Pages
 * and Custom CSS (ACT-06 / MOD-20).
 *
 * Uses `sanitize-html` (htmlparser2 + PostCSS inline style validation) instead of
 * regex stripping so nested/malformed tags, mXSS vectors, HTML-entity obfuscated
 * protocols, SVG/MathML payloads, event handlers, and CSS expressions cannot bypass
 * sanitization.
 */

const SAFE_COLOR_REGEX =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d{1,3}%?\s*(?:,\s*|\s+)\d{1,3}%?\s*(?:,\s*|\s+)\d{1,3}%?(?:\s*(?:,|\/)\s*(?:0?\.\d+|1(?:\.0+)?|\d{1,3}%))?\s*\)|hsla?\(\s*\d{1,3}(?:deg|rad|turn)?\s*(?:,\s*|\s+)\d{1,3}%\s*(?:,\s*|\s+)\d{1,3}%(?:\s*(?:,|\/)\s*(?:0?\.\d+|1(?:\.0+)?|\d{1,3}%))?\s*\)|transparent|currentColor|inherit|initial|unset|[a-zA-Z]{3,20}|var\(--[a-zA-Z0-9_-]+(?:\s*,\s*(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\([^;()<>]+\)))?\))$/i;

const SAFE_LENGTH_REGEX =
  /^(?:0|-?(?:\d+|\d*\.\d+)(?:px|em|rem|%|vh|vw|vmin|vmax|ch|ex|fr)|auto|none|inherit|initial|unset|fit-content|max-content|min-content|normal)$/i;

const SAFE_MULTI_LENGTH_REGEX =
  /^(?:(?:0|-?(?:\d+|\d*\.\d+)(?:px|em|rem|%|vh|vw|ch)|auto|inherit)(?:\s+(?:0|-?(?:\d+|\d*\.\d+)(?:px|em|rem|%|vh|vw|ch)|auto|inherit)){0,3})$/i;

const SAFE_BORDER_REGEX =
  /^(?:none|0|inherit|(?:(?:\d+|\d*\.\d+)(?:px|em|rem)|thin|medium|thick)\s+(?:solid|dashed|dotted|double|groove|ridge|inset|outset|none)(?:\s+(?:#[0-9a-f]{3,8}|rgba?\([^;()<>]+\)|[a-zA-Z]{3,20}|var\(--[a-zA-Z0-9_-]+(?:\s*,\s*[^;()<>]+)?\)))?)$/i;

const SAFE_BACKGROUND_REGEX =
  /^(?:none|transparent|inherit|#[0-9a-f]{3,8}|[a-zA-Z]{3,20}|rgba?\([^;()<>]+\)|hsla?\([^;()<>]+\)|var\(--[a-zA-Z0-9_-]+(?:\s*,\s*[^;()<>]+)?\)|(?:linear|radial)-gradient\(\s*(?:(?!url\s*\(|expression\s*\(|javascript:|vbscript:)[^;<>])+\))$/i;

const SAFE_BOX_SHADOW_REGEX =
  /^(?:none|inherit|(?:inset\s+)?(?:-?(?:\d+|\d*\.\d+)(?:px|em|rem)|0)(?:\s+(?:-?(?:\d+|\d*\.\d+)(?:px|em|rem)|0)){1,3}(?:\s+(?:#[0-9a-f]{3,8}|rgba?\([^;()<>]+\)|[a-zA-Z]{3,20}))?(?:\s*,\s*(?:inset\s+)?(?:-?(?:\d+|\d*\.\d+)(?:px|em|rem)|0)(?:\s+(?:-?(?:\d+|\d*\.\d+)(?:px|em|rem)|0)){1,3}(?:\s+(?:#[0-9a-f]{3,8}|rgba?\([^;()<>]+\)|[a-zA-Z]{3,20}))?)*)$/i;

const SAFE_FONT_FAMILY_REGEX =
  /^(?:inherit|var\(--[a-zA-Z0-9_-]+(?:\s*,\s*[^;()<>]+)?\)|['"]?[a-zA-Z0-9 _-]+['"]?(?:\s*,\s*['"]?[a-zA-Z0-9 _-]+['"]?)*)$/;

const SAFE_GRID_TRACK_REGEX =
  /^(?:none|auto|inherit|(?:repeat\(\s*(?:\d+|auto-fit|auto-fill)\s*,\s*(?:minmax\(\s*(?:\d+(?:px|em|rem|%)|auto|min-content|max-content)\s*,\s*(?:\d+(?:px|em|rem|%|fr)|auto)\s*\)|(?:\d+(?:px|em|rem|%|fr)|auto))\s*\)|(?:\d+(?:px|em|rem|%|fr)|auto))(?:\s+(?:\d+(?:px|em|rem|%|fr)|auto))*)$/i;

const RESERVED_DOM_IDS = new Set([
  "location",
  "document",
  "window",
  "top",
  "self",
  "parent",
  "frames",
  "forms",
  "cookie",
  "domain",
  "referrer",
  "portal-root",
  "portal-custom-css",
  "portal-portal-custom-css",
]);

function isSafeMediaUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  // Block protocol-relative URLs (//evil.com)
  if (trimmed.startsWith("//")) return false;
  // Allow clean single-slash site-relative URLs (/cdn/..., /files/...)
  if (trimmed.startsWith("/")) return !/[\x00-\x1f\s]/.test(trimmed);
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function sanitizeSrcset(rawSrcset: string): string | undefined {
  const cleaned = rawSrcset
    .split(",")
    .map((candidate) => candidate.trim())
    .filter(Boolean)
    .map((candidate) => {
      const parts = candidate.split(/\s+/);
      const url = parts[0] || "";
      const descriptor = parts[1];
      if (!isSafeMediaUrl(url)) return null;
      if (descriptor && !/^(?:\d+(?:\.\d+)?x|\d+w)$/i.test(descriptor)) {
        return url;
      }
      return descriptor ? `${url} ${descriptor}` : url;
    })
    .filter((entry): entry is string => Boolean(entry));

  return cleaned.length > 0 ? cleaned.join(", ") : undefined;
}

const CUSTOM_PAGE_SANITIZE_OPTIONS: IOptions = {
  allowedTags: [
    // Headings & text
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "p",
    "br",
    "hr",
    "span",
    "div",
    "blockquote",
    "pre",
    "code",
    "kbd",
    "samp",
    "small",
    "sub",
    "sup",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "del",
    "ins",
    "mark",
    "abbr",
    "cite",
    "q",
    "time",
    "address",
    // Lists
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    // Semantic layout & disclosure
    "section",
    "article",
    "header",
    "footer",
    "main",
    "aside",
    "nav",
    "figure",
    "figcaption",
    "details",
    "summary",
    // Links & media
    "a",
    "img",
    "picture",
    "source",
    // Tables
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "caption",
    "colgroup",
    "col",
  ],
  // Discard both tag and inner text/payload for dangerous/executable containers
  nonTextTags: [
    "script",
    "style",
    "textarea",
    "option",
    "noscript",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "svg",
    "math",
    "template",
    "title",
    "head",
    "xmp",
    "noembed",
    "noframes",
  ],
  disallowedTagsMode: "discard",
  allowedAttributes: {
    "*": [
      "class",
      "id",
      "title",
      "lang",
      "dir",
      "role",
      "style",
      "aria-label",
      "aria-labelledby",
      "aria-describedby",
      "aria-hidden",
      "aria-expanded",
      "aria-controls",
    ],
    a: ["href", "name", "target", "rel", "download"],
    img: ["src", "srcset", "alt", "title", "width", "height", "loading", "decoding"],
    source: ["src", "srcset", "media", "type", "sizes"],
    td: ["colspan", "rowspan", "scope", "headers", "align", "valign"],
    th: ["colspan", "rowspan", "scope", "headers", "align", "valign"],
    col: ["span"],
    colgroup: ["span"],
    ol: ["start", "type", "reversed"],
    time: ["datetime"],
    details: ["open"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: {
    a: ["http", "https", "mailto", "tel"],
    img: ["http", "https"],
    source: ["http", "https"],
  },
  allowedSchemesAppliedToAttributes: ["href", "src", "cite"],
  allowProtocolRelative: false,
  enforceHtmlBoundary: true,
  parseStyleAttributes: true,
  allowedStyles: {
    "*": {
      // Colors & backgrounds (strictly blocks url(), expression(), javascript:)
      color: [SAFE_COLOR_REGEX],
      background: [SAFE_BACKGROUND_REGEX],
      "background-color": [SAFE_COLOR_REGEX],
      opacity: [/^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/],

      // Typography
      "font-family": [SAFE_FONT_FAMILY_REGEX],
      "font-size": [
        /^(?:(?:\d+|\d*\.\d+)(?:px|em|rem|%)|xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger|inherit)$/i,
      ],
      "font-weight": [/^(?:normal|bold|bolder|lighter|[1-9]00|inherit)$/i],
      "font-style": [/^(?:normal|italic|oblique|inherit)$/i],
      "line-height": [/^(?:normal|inherit|(?:\d+|\d*\.\d+)(?:px|em|rem|%)?)$/i],
      "letter-spacing": [/^(?:normal|inherit|-?(?:\d+|\d*\.\d+)(?:px|em|rem))$/i],
      "text-align": [/^(?:left|right|center|justify|start|end|inherit)$/i],
      "text-decoration": [
        /^(?:none|underline|overline|line-through|inherit)(?:\s+(?:solid|double|dotted|dashed|wavy|#[0-9a-f]{3,8}|[a-zA-Z]{3,20}))*$/i,
      ],
      "text-transform": [/^(?:none|capitalize|uppercase|lowercase|inherit)$/i],
      "white-space": [/^(?:normal|nowrap|pre|pre-wrap|pre-line|break-spaces|inherit)$/i],
      "word-break": [/^(?:normal|break-all|keep-all|break-word|inherit)$/i],
      "overflow-wrap": [/^(?:normal|break-word|anywhere|inherit)$/i],
      "vertical-align": [/^(?:baseline|sub|super|top|text-top|middle|bottom|text-bottom|inherit)$/i],

      // Spacing & sizing
      margin: [SAFE_MULTI_LENGTH_REGEX],
      "margin-top": [SAFE_LENGTH_REGEX],
      "margin-right": [SAFE_LENGTH_REGEX],
      "margin-bottom": [SAFE_LENGTH_REGEX],
      "margin-left": [SAFE_LENGTH_REGEX],
      padding: [SAFE_MULTI_LENGTH_REGEX],
      "padding-top": [SAFE_LENGTH_REGEX],
      "padding-right": [SAFE_LENGTH_REGEX],
      "padding-bottom": [SAFE_LENGTH_REGEX],
      "padding-left": [SAFE_LENGTH_REGEX],
      width: [SAFE_LENGTH_REGEX],
      "min-width": [SAFE_LENGTH_REGEX],
      "max-width": [SAFE_LENGTH_REGEX],
      height: [SAFE_LENGTH_REGEX],
      "min-height": [SAFE_LENGTH_REGEX],
      "max-height": [SAFE_LENGTH_REGEX],
      "box-sizing": [/^(?:border-box|content-box|inherit)$/i],

      // Borders & elevation
      border: [SAFE_BORDER_REGEX],
      "border-top": [SAFE_BORDER_REGEX],
      "border-right": [SAFE_BORDER_REGEX],
      "border-bottom": [SAFE_BORDER_REGEX],
      "border-left": [SAFE_BORDER_REGEX],
      "border-color": [SAFE_COLOR_REGEX],
      "border-width": [SAFE_MULTI_LENGTH_REGEX],
      "border-style": [/^(?:none|solid|dashed|dotted|double|inherit)$/i],
      "border-radius": [SAFE_MULTI_LENGTH_REGEX],
      "border-collapse": [/^(?:collapse|separate|inherit)$/i],
      "box-shadow": [SAFE_BOX_SHADOW_REGEX],

      // Layout (deliberately excludes fixed/absolute/sticky positioning & z-index to prevent UI clickjacking)
      display: [
        /^(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|table-row|table-cell|list-item|none|contents)$/i,
      ],
      flex: [/^(?:none|auto|initial|(?:\d+|\d*\.\d+)(?:\s+(?:\d+|\d*\.\d+))?(?:\s+(?:0|auto|(?:\d+|\d*\.\d+)(?:px|em|rem|%)))?)$/i],
      "flex-direction": [/^(?:row|row-reverse|column|column-reverse|inherit)$/i],
      "flex-wrap": [/^(?:nowrap|wrap|wrap-reverse|inherit)$/i],
      "flex-grow": [/^(?:\d+|\d*\.\d+)$/],
      "flex-shrink": [/^(?:\d+|\d*\.\d+)$/],
      "justify-content": [
        /^(?:flex-start|flex-end|start|end|center|space-between|space-around|space-evenly|stretch|inherit)$/i,
      ],
      "align-items": [/^(?:flex-start|flex-end|start|end|center|baseline|stretch|inherit)$/i],
      "align-self": [/^(?:auto|flex-start|flex-end|start|end|center|baseline|stretch|inherit)$/i],
      gap: [SAFE_MULTI_LENGTH_REGEX],
      "row-gap": [SAFE_LENGTH_REGEX],
      "column-gap": [SAFE_LENGTH_REGEX],
      "grid-template-columns": [SAFE_GRID_TRACK_REGEX],
      "grid-template-rows": [SAFE_GRID_TRACK_REGEX],
      "grid-column": [/^(?:auto|\d+|span\s+\d+|\d+\s*\/\s*(?:-?\d+|span\s+\d+))$/i],
      "grid-row": [/^(?:auto|\d+|span\s+\d+|\d+\s*\/\s*(?:-?\d+|span\s+\d+))$/i],
      overflow: [/^(?:visible|hidden|scroll|auto|clip|inherit)$/i],
      "overflow-x": [/^(?:visible|hidden|scroll|auto|clip|inherit)$/i],
      "overflow-y": [/^(?:visible|hidden|scroll|auto|clip|inherit)$/i],
      "list-style": [/^(?:none|disc|circle|square|decimal|inside|outside|inherit)$/i],
      "list-style-type": [/^(?:none|disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman|inherit)$/i],
      "table-layout": [/^(?:auto|fixed|inherit)$/i],
      "object-fit": [/^(?:contain|cover|fill|none|scale-down|inherit)$/i],
      "aspect-ratio": [/^(?:auto|\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)$/i],
      cursor: [/^(?:auto|default|pointer|text|not-allowed|help)$/i],
    },
  },
  transformTags: {
    "*": (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      // Prevent DOM clobbering of globals or core portal containers
      if (nextAttribs.id) {
        const normId = nextAttribs.id.trim().toLowerCase();
        if (
          RESERVED_DOM_IDS.has(normId) ||
          normId.startsWith("portal-tab-panel-") ||
          !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(nextAttribs.id.trim())
        ) {
          delete nextAttribs.id;
        }
      }
      return { tagName, attribs: nextAttribs };
    },
    a: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      if (nextAttribs.target) {
        const target = nextAttribs.target.trim().toLowerCase();
        if (target === "_blank") {
          nextAttribs.target = "_blank";
          const relTokens = new Set(
            (nextAttribs.rel || "")
              .toLowerCase()
              .split(/\s+/)
              .filter(Boolean),
          );
          relTokens.add("noopener");
          relTokens.add("noreferrer");
          nextAttribs.rel = Array.from(relTokens).join(" ");
        } else if (target === "_self") {
          nextAttribs.target = "_self";
        } else {
          delete nextAttribs.target;
        }
      }
      return { tagName, attribs: nextAttribs };
    },
    img: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      if (nextAttribs.srcset) {
        const cleanSrcset = sanitizeSrcset(nextAttribs.srcset);
        if (cleanSrcset) {
          nextAttribs.srcset = cleanSrcset;
        } else {
          delete nextAttribs.srcset;
        }
      }
      if (!nextAttribs.loading) {
        nextAttribs.loading = "lazy";
      }
      return { tagName, attribs: nextAttribs };
    },
    source: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      if (nextAttribs.srcset) {
        const cleanSrcset = sanitizeSrcset(nextAttribs.srcset);
        if (cleanSrcset) {
          nextAttribs.srcset = cleanSrcset;
        } else {
          delete nextAttribs.srcset;
        }
      }
      return { tagName, attribs: nextAttribs };
    },
  },
};

/**
 * Neutralizes raw Shopify Liquid delimiters (`{{`, `}}`, `{%`, `%}`) in untrusted
 * merchant content so Shopify's App Proxy Liquid renderer cannot execute arbitrary
 * Liquid tags (SSTI), while preserving single-brace merge placeholders such as
 * `{customer.firstName}` and `{shop.name}`.
 */
export function escapeLiquidDelimiters(input: string): string {
  return (input || "")
    .replaceAll("{{", "&#123;&#123;")
    .replaceAll("}}", "&#125;&#125;")
    .replaceAll("{%", "&#123;%")
    .replaceAll("%}", "%&#125;");
}

/**
 * Parser-based HTML sanitizer for merchant Custom Pages CMS content.
 * Strips XSS/mXSS vectors, dangerous tags, inline event handlers, unsafe URL schemes,
 * unsafe inline CSS, DOM-clobbering IDs, and raw Liquid template syntax.
 */
export function sanitizeCustomPageHtml(dirty: string): string {
  if (!dirty) return "";
  const cleaned = sanitizeHtmlLib(dirty, CUSTOM_PAGE_SANITIZE_OPTIONS);
  return escapeLiquidDelimiters(cleaned);
}

/**
 * Hardens merchant Custom CSS before embedding inside `<style id="portal-custom-css">`
 * in an `application/liquid` App Proxy response.
 * Prevents `</style>` HTML breakout, `<script>` injection, external `@import`,
 * legacy scriptable CSS (`expression()`, `behavior`, `-moz-binding`, `javascript:` URLs),
 * and Liquid template injection.
 */
export function sanitizeCustomCss(dirty: string): string {
  if (!dirty) return "";
  return dirty
    .replace(/\0/g, "")
    // Strip complete <script> blocks (tag + payload) and prevent closing <style>
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
    .replace(/<\s*\/?\s*style\b[^>]*>/gi, "")
    .replace(/<\s*\/?\s*script\b[^>]*>/gi, "")
    .replace(/<\/style/gi, "")
    .replace(/<!--|-->/g, "")
    // Strip external CSS imports and legacy CSS execution vectors
    .replace(/@import\b[^;]*(?:;|$)/gi, "")
    .replace(/expression\s*\(/gi, "/* blocked */(")
    .replace(/-moz-binding\s*:/gi, "/* blocked */:")
    .replace(/behavior\s*:/gi, "/* blocked */:")
    .replace(/url\(\s*(['"]?)\s*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, "url($1about:blank#")
    // Break Liquid delimiters while preserving valid CSS nested braces (e.g. @media { .a { } })
    .replaceAll("{{", "{ {")
    .replaceAll("}}", "} }")
    .replaceAll("{%", "{ %")
    .replaceAll("%}", "% }");
}
