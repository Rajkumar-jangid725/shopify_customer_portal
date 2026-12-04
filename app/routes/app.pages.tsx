import { useState, useCallback } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher, useSubmit } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  Text,
  Button,
  Badge,
  IndexTable,
  Modal,
  TextField,
  Select,
  Checkbox,
  BlockStack,
  InlineStack,
  Banner,
  EmptyState,
  Box,
  Divider,
  ButtonGroup,
  Tooltip,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { invalidateShopPortalCache } from "../services/portal-cache.server";
import { sanitizeCustomPageHtml } from "../services/sanitize.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const pages = await db.customPage.findMany({
    where: { shop },
    orderBy: { position: "asc" },
    include: {
      menuItems: {
        select: { id: true, label: true, isEnabled: true },
      },
    },
  });

  const config = await db.portalConfig.findUnique({
    where: { shop },
    select: { portalTitle: true },
  });

  return json({
    pages,
    shop,
    portalTitle: config?.portalTitle || "Customer Account Portal",
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  try {
    if (intent === "create_page") {
      const title = ((formData.get("title") as string) || "").trim();
      let slug = ((formData.get("slug") as string) || "").trim();
      if (!slug) {
        slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      } else {
        slug = slug
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      }
      const content = sanitizeCustomPageHtml((formData.get("content") as string) || "");
      const pageType = (formData.get("pageType") as string) || "RICH_TEXT";
      const visibility = (formData.get("visibility") as string) || "ALL";
      const isEnabled = formData.get("isEnabled") === "true";
      const metaTitle = (formData.get("metaTitle") as string) || title;
      const metaDescription = (formData.get("metaDescription") as string) || "";
      const addToMenu = formData.get("addToMenu") === "true";

      const pageCount = await db.customPage.count({ where: { shop } });

      const newPage = await db.customPage.create({
        data: {
          shop,
          title,
          slug,
          content,
          pageType,
          visibility,
          isEnabled,
          metaTitle,
          metaDescription,
          position: pageCount,
        },
      });

      if (addToMenu) {
        const config = await db.portalConfig.findUnique({ where: { shop } });
        if (config) {
          const menuCount = await db.menuItem.count({
            where: { configId: config.id },
          });
          let icon = "fi-rr-document";
          if (pageType === "EMBEDDED_FORM") icon = "fi-rr-edit";
          else if (pageType === "DYNAMIC_WIDGET") icon = "fi-rr-bolt";
          else if (slug.includes("vip") || slug.includes("reward")) icon = "fi-rr-sparkles";

          await db.menuItem.create({
            data: {
              configId: config.id,
              pageId: newPage.id,
              label: title,
              icon,
              destination: slug,
              linkType: "INTERNAL_PAGE",
              position: menuCount,
              isEnabled: true,
              visibility,
            },
          });
        }
      }

      invalidateShopPortalCache(shop);
      return json({ success: true, page: newPage });
    }

    if (intent === "update_page") {
      const id = formData.get("id") as string;
      const title = ((formData.get("title") as string) || "").trim();
      let slug = ((formData.get("slug") as string) || "").trim();
      slug = slug
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const content = sanitizeCustomPageHtml((formData.get("content") as string) || "");
      const pageType = (formData.get("pageType") as string) || "RICH_TEXT";
      const visibility = (formData.get("visibility") as string) || "ALL";
      const isEnabled = formData.get("isEnabled") === "true";
      const metaTitle = (formData.get("metaTitle") as string) || "";
      const metaDescription = (formData.get("metaDescription") as string) || "";

      const updatedPage = await db.customPage.update({
        where: { id, shop },
        data: {
          title,
          slug,
          content,
          pageType,
          visibility,
          isEnabled,
          metaTitle,
          metaDescription,
        },
      });

      // Synchronize associated menuItem label & destination
      await db.menuItem.updateMany({
        where: { pageId: id },
        data: {
          label: title,
          destination: slug,
          visibility,
        },
      });

      invalidateShopPortalCache(shop);
      return json({ success: true, page: updatedPage });
    }

    if (intent === "toggle_status") {
      const id = formData.get("id") as string;
      const isEnabled = formData.get("isEnabled") === "true";

      const updatedPage = await db.customPage.update({
        where: { id, shop },
        data: { isEnabled },
      });

      invalidateShopPortalCache(shop);
      return json({ success: true, page: updatedPage });
    }

    if (intent === "delete_page") {
      const id = formData.get("id") as string;

      await db.customPage.delete({
        where: { id, shop },
      });

      invalidateShopPortalCache(shop);
      return json({ success: true });
    }

    return json({ success: false, error: "Invalid action intent" }, { status: 400 });
  } catch (error: any) {
    console.error("Custom pages action error:", error);
    return json({ success: false, error: error.message || "Operation failed" }, { status: 500 });
  }
};

export default function CustomPagesRoute() {
  const { pages, shop, portalTitle } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);

  // Form states
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [content, setContent] = useState("");
  const [pageType, setPageType] = useState("RICH_TEXT");
  const [visibility, setVisibility] = useState("ALL");
  const [isEnabled, setIsEnabled] = useState(true);
  const [addToMenu, setAddToMenu] = useState(true);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingPageId(null);
    setTitle("");
    setSlug("");
    setContent("");
    setPageType("RICH_TEXT");
    setVisibility("ALL");
    setIsEnabled(true);
    setAddToMenu(true);
    setMetaTitle("");
    setMetaDescription("");
  };

  const handleOpenCreate = () => {
    resetForm();
    setModalOpen(true);
  };

  const handleOpenEdit = (page: (typeof pages)[0]) => {
    setEditingPageId(page.id);
    setTitle(page.title);
    setSlug(page.slug);
    setContent(page.content);
    setPageType(page.pageType);
    setVisibility(page.visibility);
    setIsEnabled(page.isEnabled);
    setAddToMenu(false);
    setMetaTitle(page.metaTitle || "");
    setMetaDescription(page.metaDescription || "");
    setModalOpen(true);
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!editingPageId && (!slug || slug === title.toLowerCase().replace(/[^a-z0-9]+/g, "-"))) {
      setSlug(
        val
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
      );
    }
  };

  const handleSave = () => {
    if (!title.trim()) return;

    fetcher.submit(
      {
        intent: editingPageId ? "update_page" : "create_page",
        id: editingPageId || "",
        title,
        slug,
        content,
        pageType,
        visibility,
        isEnabled: String(isEnabled),
        addToMenu: String(addToMenu),
        metaTitle,
        metaDescription,
      },
      { method: "POST" }
    );

    setModalOpen(false);
    resetForm();
  };

  const handleToggleStatus = (id: string, current: boolean) => {
    fetcher.submit(
      {
        intent: "toggle_status",
        id,
        isEnabled: String(!current),
      },
      { method: "POST" }
    );
  };

  const handleDelete = (id: string) => {
    fetcher.submit(
      {
        intent: "delete_page",
        id,
      },
      { method: "POST" }
    );
    setDeleteConfirmId(null);
  };

  const insertVariable = (tag: string) => {
    setContent((prev) => prev + " " + tag);
  };

  const pageTypeOptions = [
    { label: "Rich Text & Visual Layout (HTML)", value: "RICH_TEXT" },
    { label: "Embedded Form (Surveys / Feedback)", value: "EMBEDDED_FORM" },
    { label: "Dynamic Storefront Widget", value: "DYNAMIC_WIDGET" },
    { label: "External Embed / Iframe", value: "EXTERNAL_IFRAME" },
  ];

  const visibilityOptions = [
    { label: "All Store Visitors", value: "ALL" },
    { label: "Logged-in Customers Only", value: "LOGGED_IN" },
    { label: "VIP Tier Members Only", value: "VIP_ONLY" },
  ];

  const totalPages = pages.length;
  const activePages = pages.filter((p) => p.isEnabled).length;
  const draftPages = totalPages - activePages;

  return (
    <Page
      title="Custom Pages & CMS"
      subtitle="Publish bespoke custom tabs, loyalty guides, size charts, or member perks inside your customer portal."
      primaryAction={{
        content: "Create Custom Page",
        onAction: handleOpenCreate,
      }}
      secondaryActions={[
        {
          content: "View Storefront Portal",
          url: `https://${shop}/apps/customerdashboard`,
          target: "_blank",
        },
      ]}
    >
      <BlockStack gap="500">
        {/* KPI Metrics */}
        <Layout>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="100">
                <Text as="p" variant="bodySm" tone="subdued">
                  Total Custom Pages
                </Text>
                <Text as="p" variant="headingLg">
                  {totalPages}
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="100">
                <Text as="p" variant="bodySm" tone="subdued">
                  Active in Portal
                </Text>
                <Text as="p" variant="headingLg">
                  <span style={{ color: "#166534" }}>{activePages}</span>
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="100">
                <Text as="p" variant="bodySm" tone="subdued">
                  Draft / Inactive
                </Text>
                <Text as="p" variant="headingLg">
                  <span style={{ color: "#854D0E" }}>{draftPages}</span>
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Content Table or Empty State */}
        <Card padding="0">
          {pages.length === 0 ? (
            <Box padding="600">
              <EmptyState
                heading="Create your first custom portal page"
                action={{
                  content: "Create Custom Page",
                  onAction: handleOpenCreate,
                }}
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>
                  Add dynamic tabs to {portalTitle} such as VIP Loyalty Perks, Returns Policy, Size
                  Guides, or Support FAQs without writing any Liquid theme code.
                </p>
              </EmptyState>
            </Box>
          ) : (
            <IndexTable
              resourceName={{ singular: "custom page", plural: "custom pages" }}
              itemCount={pages.length}
              headings={[
                { title: "Page Title" },
                { title: "Tab Slug / URL" },
                { title: "Type" },
                { title: "Visibility" },
                { title: "Menu Link" },
                { title: "Status" },
                { title: "Actions" },
              ]}
              selectable={false}
            >
              {pages.map((page, index) => (
                <IndexTable.Row id={page.id} key={page.id} position={index}>
                  <IndexTable.Cell>
                    <Text variant="bodyMd" fontWeight="bold" as="span">
                      {page.title}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <code style={{ background: "#F1F5F9", padding: "2px 6px", borderRadius: "4px" }}>
                      ?tab={page.slug}
                    </code>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Badge
                      tone={
                        page.pageType === "EMBEDDED_FORM"
                          ? "info"
                          : page.pageType === "DYNAMIC_WIDGET"
                          ? "magic"
                          : "neutral"
                      }
                    >
                      {page.pageType.replace("_", " ")}
                    </Badge>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Badge
                      tone={
                        page.visibility === "VIP_ONLY"
                          ? "warning"
                          : page.visibility === "LOGGED_IN"
                          ? "success"
                          : "neutral"
                      }
                    >
                      {page.visibility === "VIP_ONLY"
                        ? "VIP Only"
                        : page.visibility === "LOGGED_IN"
                        ? "Logged In"
                        : "All Visitors"}
                    </Badge>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {page.menuItems && page.menuItems.length > 0 ? (
                      <Badge tone="success">Linked in Menu</Badge>
                    ) : (
                      <Text as="span" variant="bodySm" tone="subdued">
                        Unlinked
                      </Text>
                    )}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button
                      variant="plain"
                      onClick={() => handleToggleStatus(page.id, page.isEnabled)}
                    >
                      <Badge tone={page.isEnabled ? "success" : "attention"}>
                        {page.isEnabled ? "Active" : "Draft"}
                      </Badge>
                    </Button>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <ButtonGroup>
                      <Button size="slim" onClick={() => handleOpenEdit(page)}>
                        Edit
                      </Button>
                      <Button
                        size="slim"
                        tone="critical"
                        onClick={() => setDeleteConfirmId(page.id)}
                      >
                        Delete
                      </Button>
                    </ButtonGroup>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
      </BlockStack>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingPageId ? `Edit Custom Page: ${title}` : "Create Custom Portal Page"}
        primaryAction={{
          content: editingPageId ? "Save Changes" : "Publish Page",
          onAction: handleSave,
          disabled: !title.trim(),
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: () => setModalOpen(false),
          },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            <TextField
              label="Page Title"
              value={title}
              onChange={handleTitleChange}
              placeholder="e.g. VIP Club Rewards & Privileges"
              autoComplete="off"
              helpText="This title appears in the navigation sidebar and tab header."
            />

            <TextField
              label="Tab Slug (URL Parameter)"
              value={slug}
              onChange={setSlug}
              prefix="?tab="
              placeholder="vip-rewards"
              autoComplete="off"
              helpText={`Storefront link: https://${shop}/apps/customerdashboard?tab=${slug || "page-slug"}`}
            />

            <InlineStack gap="400">
              <Box minWidth="200px">
                <Select
                  label="Page Type"
                  options={pageTypeOptions}
                  value={pageType}
                  onChange={setPageType}
                />
              </Box>
              <Box minWidth="200px">
                <Select
                  label="Customer Visibility"
                  options={visibilityOptions}
                  value={visibility}
                  onChange={setVisibility}
                />
              </Box>
            </InlineStack>

            <Checkbox
              label="Active (Visible on Customer Portal storefront)"
              checked={isEnabled}
              onChange={setIsEnabled}
            />

            {!editingPageId && (
              <Checkbox
                label="Automatically create a Portal Sidebar Menu item for this page"
                checked={addToMenu}
                onChange={setAddToMenu}
              />
            )}

            <Divider />

            <BlockStack gap="200">
              <InlineStack align="space-between">
                <Text as="p" variant="headingSm">
                  Page Content & HTML Layout
                </Text>
                <InlineStack gap="100">
                  <Text as="span" variant="bodySm" tone="subdued">
                    Insert:
                  </Text>
                  <Button
                    size="micro"
                    variant="plain"
                    onClick={() => insertVariable("{customer.firstName}")}
                  >
                    {"{firstName}"}
                  </Button>
                  <Button
                    size="micro"
                    variant="plain"
                    onClick={() => insertVariable("{customer.email}")}
                  >
                    {"{email}"}
                  </Button>
                  <Button
                    size="micro"
                    variant="plain"
                    onClick={() => insertVariable("{customer.ordersCount}")}
                  >
                    {"{ordersCount}"}
                  </Button>
                  <Button
                    size="micro"
                    variant="plain"
                    onClick={() => insertVariable("{customer.totalSpent}")}
                  >
                    {"{totalSpent}"}
                  </Button>
                  <Button
                    size="micro"
                    variant="plain"
                    onClick={() => insertVariable("{shop.name}")}
                  >
                    {"{shop.name}"}
                  </Button>
                </InlineStack>
              </InlineStack>

              <TextField
                label="Content"
                labelHidden
                value={content}
                onChange={setContent}
                multiline={8}
                placeholder="<h2>Welcome to our VIP Rewards</h2><p>Hello {customer.firstName}, you have completed {customer.ordersCount} orders with us!</p>"
                autoComplete="off"
                helpText="Supports HTML, inline CSS styling, and personalized customer merge tags."
              />
            </BlockStack>

            <Divider />

            <BlockStack gap="200">
              <Text as="p" variant="headingSm">
                SEO & Tab Meta
              </Text>
              <TextField
                label="Meta Title (Browser Tab Title)"
                value={metaTitle}
                onChange={setMetaTitle}
                placeholder="VIP Club Rewards | My Store"
                autoComplete="off"
              />
              <TextField
                label="Meta Description"
                value={metaDescription}
                onChange={setMetaDescription}
                multiline={2}
                placeholder="Exclusive rewards and VIP perks for our valued customers."
                autoComplete="off"
              />
            </BlockStack>
          </BlockStack>
        </Modal.Section>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteConfirmId)}
        onClose={() => setDeleteConfirmId(null)}
        title="Delete Custom Page?"
        primaryAction={{
          content: "Delete Page",
          destructive: true,
          onAction: () => deleteConfirmId && handleDelete(deleteConfirmId),
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: () => setDeleteConfirmId(null),
          },
        ]}
      >
        <Modal.Section>
          <Text as="p">
            Are you sure you want to delete this custom page? Any menu items pointing to this page
            will become unlinked. This action cannot be undone.
          </Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
