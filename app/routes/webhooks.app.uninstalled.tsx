import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { invalidateShopPortalCache } from "../services/portal-cache.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`[Lifecycle Webhook] Received ${topic} webhook for ${shop}`);

  try {
    // 1. Invalidate and purge all active sessions for the uninstalled store
    if (shop) {
      const deletedSessions = await db.session.deleteMany({
        where: { shop },
      });
      console.log(`[Lifecycle Webhook] Purged ${deletedSessions.count} sessions for ${shop}`);
      invalidateShopPortalCache(shop);
    }

    // 2. Note: Complete merchant data erasure (CustomPage, PortalConfig) is scheduled
    // 48 hours post-uninstall via mandatory shop/redact webhook per Shopify compliance rules.
  } catch (error) {
    console.error(`[Lifecycle Webhook] Error during uninstall processing for ${shop}:`, error);
  }

  return new Response(null, { status: 200 });
};
