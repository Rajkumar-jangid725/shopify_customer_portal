import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  Text,
  Button,
  Badge,
  BlockStack,
  InlineStack,
  Divider,
  Box,
  Banner,
  List,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { checkStoreSubscription } from "../services/billing.server";

const PRO_PLAN = "Pro Monthly";
const ANNUAL_PRO_PLAN = "Pro Annual";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const subscriptionInfo = await checkStoreSubscription(request);

  return json({
    shop: session.shop,
    hasActivePlan: subscriptionInfo.hasActivePlan,
    activeSubscriptions: subscriptionInfo.activeSubscriptions,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent") as string;
  const isTest = process.env.NODE_ENV !== "production";

  try {
    if (intent === "upgrade") {
      const plan = (formData.get("plan") as string) || PRO_PLAN;

      return await billing.request({
        plan,
        isTest,
        returnUrl: `https://${session.shop}/admin/apps/${process.env.SHOPIFY_API_KEY}/app/billing`,
      });
    }

    if (intent === "cancel") {
      const subscriptionId = formData.get("subscriptionId") as string;
      if (subscriptionId) {
        await billing.cancel({
          subscriptionId,
          isTest,
        });
        return json({ success: true, message: "Subscription cancelled." });
      }
    }

    return json({ success: false, error: "Invalid intent" }, { status: 400 });
  } catch (error: any) {
    console.error("Billing action error:", error);
    return json({ success: false, error: error.message || "Billing operation failed" }, { status: 500 });
  }
};

export default function BillingRoute() {
  const { shop, hasActivePlan, activeSubscriptions } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const handleUpgrade = (plan: string) => {
    fetcher.submit(
      {
        intent: "upgrade",
        plan,
      },
      { method: "POST" }
    );
  };

  const handleCancel = (subscriptionId: string) => {
    if (confirm("Are you sure you want to cancel your Pro subscription?")) {
      fetcher.submit(
        {
          intent: "cancel",
          subscriptionId,
        },
        { method: "POST" }
      );
    }
  };

  const activeSubName = activeSubscriptions[0]?.name || (hasActivePlan ? "Pro Plan" : "Free Starter");

  return (
    <Page
      title="Plans & Subscription"
      subtitle="Transparent pricing for high-converting customer portals. Upgrade or cancel anytime via official Shopify Billing."
    >
      <BlockStack gap="500">
        {/* Status Banner */}
        {hasActivePlan ? (
          <Banner title={`Active Plan: ${activeSubName}`} tone="success">
            <p>
              Your store is subscribed to <strong>{activeSubName}</strong>. All premium features
              including unlimited custom pages, dynamic multi-currency converter, and store pickup fulfillment
              are active.
            </p>
          </Banner>
        ) : (
          <Banner title="Free Starter Plan Active" tone="info">
            <p>
              You are currently using the <strong>Free Starter</strong> tier. Upgrade to Pro with a{" "}
              <strong>14-day free trial</strong> to unlock unlimited custom CMS pages, multi-currency
              formatting, and advanced layout customization.
            </p>
          </Banner>
        )}

        {/* Pricing Cards */}
        <Layout>
          {/* Free Tier */}
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">
                    Free Starter
                  </Text>
                  {!hasActivePlan && <Badge tone="info">Current Plan</Badge>}
                </InlineStack>

                <BlockStack gap="100">
                  <Text as="p" variant="heading2xl">
                    $0
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    Forever free for new stores
                  </Text>
                </BlockStack>

                <Divider />

                <List type="bullet">
                  <List.Item>Standard Customer Portal Layout</List.Item>
                  <List.Item>Default Order History & Invoices</List.Item>
                  <List.Item>Saved Shipping Addresses</List.Item>
                  <List.Item>Single Store Currency Support</List.Item>
                  <List.Item>Up to 1 Custom Page Tab</List.Item>
                  <List.Item>Community & Documentation Support</List.Item>
                </List>

                <Box minHeight="40px" />

                <Button disabled={!hasActivePlan} fullWidth>
                  {!hasActivePlan ? "Active Free Tier" : "Downgrade to Free"}
                </Button>
              </BlockStack>
            </Card>
          </Layout.Section>

          {/* Pro Monthly */}
          <Layout.Section variant="oneThird">
            <Card background="bg-surface-secondary">
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">
                    Pro Monthly
                  </Text>
                  <Badge tone="success">Popular</Badge>
                </InlineStack>

                <BlockStack gap="100">
                  <InlineStack align="start" blockAlign="baseline" gap="100">
                    <Text as="p" variant="heading2xl">
                      $19
                    </Text>
                    <Text as="span" variant="bodyMd" tone="subdued">
                      / month
                    </Text>
                  </InlineStack>
                  <Text as="p" variant="bodySm" tone="success">
                    14-Day Free Trial Included
                  </Text>
                </BlockStack>

                <Divider />

                <List type="bullet">
                  <List.Item>Everything in Free Starter</List.Item>
                  <List.Item>
                    <strong>Unlimited Custom Pages CMS</strong>
                  </List.Item>
                  <List.Item>
                    <strong>Multi-Currency ISO 4217 Engine</strong>
                  </List.Item>
                  <List.Item>Local Store Pickup & Tracking</List.Item>
                  <List.Item>Complete Theme Color & Radius Engine</List.Item>
                  <List.Item>Customer Variable Tag Personalization</List.Item>
                  <List.Item>Priority 24/7 Support</List.Item>
                </List>

                <Box minHeight="12px" />

                {activeSubName === PRO_PLAN ? (
                  <Button
                    tone="critical"
                    fullWidth
                    onClick={() => activeSubscriptions[0]?.id && handleCancel(activeSubscriptions[0].id)}
                  >
                    Cancel Subscription
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    fullWidth
                    loading={fetcher.state === "submitting"}
                    onClick={() => handleUpgrade(PRO_PLAN)}
                  >
                    Start 14-Day Free Trial
                  </Button>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>

          {/* Pro Annual */}
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">
                    Pro Annual
                  </Text>
                  <Badge tone="magic">Save 17%</Badge>
                </InlineStack>

                <BlockStack gap="100">
                  <InlineStack align="start" blockAlign="baseline" gap="100">
                    <Text as="p" variant="heading2xl">
                      $190
                    </Text>
                    <Text as="span" variant="bodyMd" tone="subdued">
                      / year (~$15.80/mo)
                    </Text>
                  </InlineStack>
                  <Text as="p" variant="bodySm" tone="success">
                    2 Months Free + 14-Day Trial
                  </Text>
                </BlockStack>

                <Divider />

                <List type="bullet">
                  <List.Item>All Pro Monthly features</List.Item>
                  <List.Item>
                    <strong>2 Months Free ($38 annual savings)</strong>
                  </List.Item>
                  <List.Item>Dedicated Theme Integration Call</List.Item>
                  <List.Item>Custom CSS Styling Assistance</List.Item>
                  <List.Item>Early Access to Beta Features</List.Item>
                  <List.Item>Dedicated Partner Success Manager</List.Item>
                </List>

                <Box minHeight="40px" />

                {activeSubName === ANNUAL_PRO_PLAN ? (
                  <Button
                    tone="critical"
                    fullWidth
                    onClick={() => activeSubscriptions[0]?.id && handleCancel(activeSubscriptions[0].id)}
                  >
                    Cancel Subscription
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    fullWidth
                    loading={fetcher.state === "submitting"}
                    onClick={() => handleUpgrade(ANNUAL_PRO_PLAN)}
                  >
                    Subscribe Annually ($190/yr)
                  </Button>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Billing FAQ */}
        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              Billing Frequently Asked Questions
            </Text>
            <Divider />

            <BlockStack gap="300">
              <BlockStack gap="100">
                <Text as="p" variant="headingSm">
                  How does Shopify App Billing work?
                </Text>
                <Text as="p" variant="bodyMd" tone="subdued">
                  All subscription charges are processed safely through Shopify's official billing system
                  and will appear consolidated on your regular monthly Shopify invoice.
                </Text>
              </BlockStack>

              <BlockStack gap="100">
                <Text as="p" variant="headingSm">
                  What happens when my 14-day free trial ends?
                </Text>
                <Text as="p" variant="bodyMd" tone="subdued">
                  You will not be billed during the 14-day trial period. If you do not cancel before the
                  trial expires, your subscription will continue automatically at the chosen plan rate.
                </Text>
              </BlockStack>

              <BlockStack gap="100">
                <Text as="p" variant="headingSm">
                  Can I cancel or change plans at any time?
                </Text>
                <Text as="p" variant="bodyMd" tone="subdued">
                  Yes, you can upgrade, downgrade, or cancel your plan at any time directly from this page
                  or from your Shopify store admin. There are no long-term contracts or cancellation fees.
                </Text>
              </BlockStack>

              <BlockStack gap="100">
                <Text as="p" variant="headingSm">
                  Are Shopify Partner development stores charged?
                </Text>
                <Text as="p" variant="bodyMd" tone="subdued">
                  No. Development and partner test stores operate in test billing mode and will never incur
                  real credit card charges.
                </Text>
              </BlockStack>
            </BlockStack>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
