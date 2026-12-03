import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { getPortalConfig } from "../services/portal.server";
import { getCachedPortalConfig } from "../services/portal-cache.server";
import { sanitizeCustomCss } from "../services/sanitize.server";
import {
  parsePortalSettingsJson,
  resolvePortalThemeTokens,
  scopePortalCustomCss,
} from "../utils/portal-theme";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const startMs = performance.now();
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");

  if (!shop) {
    return json(
      { success: false, error: "Missing required 'shop' parameter" },
      {
        status: 400,
        headers: {
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }

  const wasCached = Boolean(getCachedPortalConfig(shop));
  const config = await getPortalConfig(shop);
  const parsedSettings = parsePortalSettingsJson((config as any)?.baseFontSize);
  const tokens = resolvePortalThemeTokens(config, parsedSettings);
  const cleanCustomCss = sanitizeCustomCss((config as any)?.customCss || "");
  const embedCustomCss = scopePortalCustomCss(cleanCustomCss, "embed");
  const storefrontCustomCss = scopePortalCustomCss(cleanCustomCss, "storefront");
  const durMs = (performance.now() - startMs).toFixed(2);

  return json(
    {
      success: true,
      config,
      tokens,
      embedCustomCss,
      storefrontCustomCss,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Server-Timing": `config;dur=${durMs}, cache;desc="${wasCached ? "HIT" : "MISS"}"`,
      },
    }
  );
};
