import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { invalidateShopPortalCache } from "../services/portal-cache.server";

/**
 * Mandatory Shopify Compliance Webhook: shop/redact
 * Triggered 48 hours after app uninstallation to permanently erase store-scoped data.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`[GDPR Compliance] Received ${topic} for store: ${shop}`);

  try {
    // 1. Delete all custom pages created for this store
    await db.customPage.deleteMany({ where: { shop } });

    // 2. Delete portal configuration and cascaded menu items
    await db.portalConfig.deleteMany({ where: { shop } });

    // 3. Delete active and offline sessions
    await db.session.deleteMany({ where: { shop } });

    invalidateShopPortalCache(shop);
    console.log(`[GDPR Compliance] Completed full shop redaction for ${shop}`);
  } catch (err) {
    console.error(`[GDPR Compliance] Error redacting data for ${shop}:`, err);
  }

  return new Response(null, { status: 200 });
};
