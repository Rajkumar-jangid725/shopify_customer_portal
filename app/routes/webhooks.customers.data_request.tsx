import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

/**
 * Mandatory Shopify Compliance Webhook: customers/data_request
 * Triggered when a customer requests their data from the merchant (GDPR / CCPA).
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload, topic } = await authenticate.webhook(request);

  console.log(`[GDPR Compliance] Received ${topic} for store: ${shop}`);

  // Customer Account Portal queries Shopify directly for customer orders & addresses.
  // No secondary customer PII is stored in the local database.
  const customerId = (payload as any)?.customer?.id;

  return new Response(
    JSON.stringify({
      success: true,
      shop,
      customerId,
      message: "No persistent secondary PII stored by Customer Portal app.",
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
};
