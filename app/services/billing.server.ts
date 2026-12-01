import { BillingInterval } from "@shopify/shopify-app-remix/server";
import shopify, { authenticate } from "../shopify.server";

export const PRO_PLAN = "Pro Monthly";
export const ANNUAL_PRO_PLAN = "Pro Annual";

export const BILLING_PLANS = {
  [PRO_PLAN]: {
    amount: 19.0,
    currencyCode: "USD",
    interval: BillingInterval.Every30Days,
    trialDays: 14,
  },
  [ANNUAL_PRO_PLAN]: {
    amount: 190.0,
    currencyCode: "USD",
    interval: BillingInterval.Annual,
    trialDays: 14,
  },
};

/**
 * Check if the active store has an active paid subscription
 */
export async function checkStoreSubscription(request: Request) {
  try {
    const { billing, session } = await authenticate.admin(request);
    const hasPayment = await billing.check({
      plans: [PRO_PLAN, ANNUAL_PRO_PLAN],
      isTest: process.env.NODE_ENV !== "production",
    });

    return {
      hasActivePlan: hasPayment.hasActivePayment,
      activeSubscriptions: hasPayment.appSubscriptions || [],
    };
  } catch (error) {
    console.error("Billing check error:", error);
    // Allow graceful access or report free tier
    return {
      hasActivePlan: false,
      activeSubscriptions: [],
    };
  }
}

/**
 * Guard route: redirects merchant to Shopify subscription approval if not subscribed
 */
export async function requireStoreSubscription(request: Request) {
  const { billing } = await authenticate.admin(request);
  return await billing.require({
    plans: [PRO_PLAN, ANNUAL_PRO_PLAN],
    isTest: process.env.NODE_ENV !== "production",
    onFailure: async () => billing.request({
      plan: PRO_PLAN,
      isTest: process.env.NODE_ENV !== "production",
    }),
  });
}
