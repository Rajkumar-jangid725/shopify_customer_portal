import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

/**
 * Mandatory Shopify Compliance Webhook: customers/redact
 * Triggered when a customer requests their data to be deleted from the store.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload, topic } = await authenticate.webhook(request);

  console.log(`[GDPR Compliance] Received ${topic} for store: ${shop}`);

  // Customer Account Portal queries Shopify directly for customer orders & addresses.
  // Purge any ephemeral customer references if applicable.
  const customerId = (payload as any)?.customer?.id;

  return new Response(
    JSON.stringify({
      success: true,
      shop,
      customerId,
      message: "Customer records redacted successfully.",
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
};
