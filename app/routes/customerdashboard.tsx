import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { authenticate, unauthenticated } from "../shopify.server";
import prisma from "../db.server";
import { getPortalConfig, getEnabledCustomPages } from "../services/portal.server";
import {
  getCachedLiquidTemplate,
  setCachedLiquidTemplate,
  getCachedOrderTracking,
  setCachedOrderTracking,
  invalidateShopPortalCache,
} from "../services/portal-cache.server";
import {
  sanitizeCustomCss,
  sanitizeCustomPageHtml,
} from "../services/sanitize.server";
import {
  buildCompleteThemePalette,
  buildPortalCssVariables,
  getAllowedCountries,
  isCountryAllowed,
  parsePortalSettingsJson,
  resolvePortalThemeTokens,
  scopePortalCustomCss,
  type DetectedThemePalette,
} from "../utils/portal-theme";
import {
  detectShopThemePalette,
  invalidateThemePaletteCache,
} from "../services/theme-colors.server";
import {
  FLATICON_UICONS_CSS_URL,
  renderFlaticonHtml,
} from "../utils/flaticon";

function compactDashboardStyles(html: string): string {
  return html.replace(/<style>([\s\S]*?)<\/style>/i, (_match, css: string) => {
    const compacted = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ")
      .replace(/\s*([{};,])\s*/g, "$1")
      .replace(/;}/g, "}")
      .trim();
    return `<style>${compacted}</style>`;
  });
}

type MenuItem = {
  label: string;
  icon?: string | null;
  destination: string;
  linkType?: string | null;
  badgeText?: string | null;
  badgeTone?: string | null;
  isEnabled?: boolean | null;
  openInNewTab?: boolean | null;
};

function isProtectedDataWarning(msg: string): boolean {
  if (!msg) return false;
  const lower = msg.toLowerCase();
  return (
    lower.includes("not approved to access the customer object") ||
    lower.includes("not approved to access the mailingaddress object") ||
    lower.includes("protected-customer-data") ||
    lower.includes("not approved to access")
  );
}

function extractGraphQLError(resJson: any): string | null {
  if (resJson?.errors && Array.isArray(resJson.errors) && resJson.errors.length > 0) {
    const realErrors = resJson.errors
      .map((e: any) => e?.message || "")
      .filter((msg: string) => !isProtectedDataWarning(msg));

    if (realErrors.length === 0) {
      return null;
    }

    const raw = realErrors.join(", ");
    if (
      raw.includes("Invalid API key") ||
      raw.includes("unrecognized login") ||
      raw.includes("wrong password")
    ) {
      return "Store authentication session has expired. Please open the Customer Account Portal app once in Shopify Admin (Apps > Customer Account Portal) to refresh authorization.";
    }
    return raw;
  }
  return null;
}

function extractUserErrors(userErrors: any[] = []): string | null {
  if (!userErrors || !Array.isArray(userErrors) || userErrors.length === 0) {
    return null;
  }
  const realErrors = userErrors
    .map((e: any) => e?.message || "")
    .filter((msg: string) => !isProtectedDataWarning(msg));

  if (realErrors.length === 0) {
    return null;
  }
  return realErrors.join(", ");
}

const COUNTRY_DIAL_CODES: Array<{
  code: string;
  iso: string;
  label: string;
  names: string[];
}> = [
    { code: "+91", iso: "IN", label: "IN (+91)", names: ["india"] },
    { code: "+1", iso: "US", label: "US/CA (+1)", names: ["united states", "usa", "canada"] },
    { code: "+44", iso: "GB", label: "UK (+44)", names: ["united kingdom", "uk", "great britain"] },
    { code: "+61", iso: "AU", label: "AU (+61)", names: ["australia"] },
    { code: "+971", iso: "AE", label: "AE (+971)", names: ["united arab emirates", "uae"] },
    { code: "+49", iso: "DE", label: "DE (+49)", names: ["germany"] },
    { code: "+33", iso: "FR", label: "FR (+33)", names: ["france"] },
    { code: "+39", iso: "IT", label: "IT (+39)", names: ["italy"] },
    { code: "+34", iso: "ES", label: "ES (+34)", names: ["spain"] },
    { code: "+31", iso: "NL", label: "NL (+31)", names: ["netherlands"] },
    { code: "+65", iso: "SG", label: "SG (+65)", names: ["singapore"] },
    { code: "+81", iso: "JP", label: "JP (+81)", names: ["japan"] },
    { code: "+82", iso: "KR", label: "KR (+82)", names: ["south korea", "korea"] },
    { code: "+86", iso: "CN", label: "CN (+86)", names: ["china"] },
    { code: "+966", iso: "SA", label: "SA (+966)", names: ["saudi arabia"] },
    { code: "+64", iso: "NZ", label: "NZ (+64)", names: ["new zealand"] },
    { code: "+27", iso: "ZA", label: "ZA (+27)", names: ["south africa"] },
    { code: "+55", iso: "BR", label: "BR (+55)", names: ["brazil"] },
    { code: "+52", iso: "MX", label: "MX (+52)", names: ["mexico"] },
    { code: "+41", iso: "CH", label: "CH (+41)", names: ["switzerland"] },
    { code: "+46", iso: "SE", label: "SE (+46)", names: ["sweden"] },
    { code: "+47", iso: "NO", label: "NO (+47)", names: ["norway"] },
    { code: "+45", iso: "DK", label: "DK (+45)", names: ["denmark"] },
    { code: "+353", iso: "IE", label: "IE (+353)", names: ["ireland"] },
    { code: "+60", iso: "MY", label: "MY (+60)", names: ["malaysia"] },
    { code: "+62", iso: "ID", label: "ID (+62)", names: ["indonesia"] },
    { code: "+63", iso: "PH", label: "PH (+63)", names: ["philippines"] },
    { code: "+66", iso: "TH", label: "TH (+66)", names: ["thailand"] },
    { code: "+92", iso: "PK", label: "PK (+92)", names: ["pakistan"] },
    { code: "+880", iso: "BD", label: "BD (+880)", names: ["bangladesh"] },
    { code: "+94", iso: "LK", label: "LK (+94)", names: ["sri lanka"] },
    { code: "+977", iso: "NP", label: "NP (+977)", names: ["nepal"] },
    { code: "+974", iso: "QA", label: "QA (+974)", names: ["qatar"] },
    { code: "+965", iso: "KW", label: "KW (+965)", names: ["kuwait"] },
    { code: "+968", iso: "OM", label: "OM (+968)", names: ["oman"] },
    { code: "+973", iso: "BH", label: "BH (+973)", names: ["bahrain"] },
    { code: "+20", iso: "EG", label: "EG (+20)", names: ["egypt"] },
    { code: "+234", iso: "NG", label: "NG (+234)", names: ["nigeria"] },
    { code: "+254", iso: "KE", label: "KE (+254)", names: ["kenya"] },
    { code: "+90", iso: "TR", label: "TR (+90)", names: ["turkey"] },
    { code: "+48", iso: "PL", label: "PL (+48)", names: ["poland"] },
    { code: "+351", iso: "PT", label: "PT (+351)", names: ["portugal"] },
    { code: "+32", iso: "BE", label: "BE (+32)", names: ["belgium"] },
    { code: "+43", iso: "AT", label: "AT (+43)", names: ["austria"] },
    { code: "+852", iso: "HK", label: "HK (+852)", names: ["hong kong"] },
    { code: "+886", iso: "TW", label: "TW (+886)", names: ["taiwan"] },
  ];

function resolveDialCodeFromCountry(countryOrIso?: string | null): string {
  const val = (countryOrIso || "").trim().toLowerCase();
  if (!val) return "+91";
  const match = COUNTRY_DIAL_CODES.find(
    (c) => c.iso.toLowerCase() === val || c.names.includes(val),
  );
  return match ? match.code : "+91";
}

function formatPhoneWithCountryCode(
  rawPhone: string,
  rawCountryCode?: string | null,
  fallbackCountry?: string | null,
): string {
  const cleaned = (rawPhone || "").trim();
  if (!cleaned) return "";

  const compact = cleaned.replace(/[\s\-().]/g, "");
  if (compact.startsWith("+")) {
    const digits = compact.slice(1).replace(/\D/g, "");
    return digits ? `+${digits}` : "";
  }
  if (compact.startsWith("00")) {
    const digits = compact.slice(2).replace(/\D/g, "");
    return digits ? `+${digits}` : "";
  }

  const localDigits = compact.replace(/\D/g, "").replace(/^0+/, "");
  if (!localDigits) return "";

  const normalizedCode = (rawCountryCode || "").trim().replace(/[^\d+]/g, "");
  const dialCode = normalizedCode.startsWith("+")
    ? normalizedCode
    : normalizedCode
      ? `+${normalizedCode}`
      : resolveDialCodeFromCountry(fallbackCountry);

  return `${dialCode}${localDigits}`;
}

function renderCountryCodeOptionsHtml(): string {
  return COUNTRY_DIAL_CODES.map(
    (item) => `<option value="${item.code}">${item.label}</option>`,
  ).join("");
}

function toCustomerAddressGid(rawAddressId: string): string {
  const trimmed = (rawAddressId || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("gid://shopify/MailingAddress/")) {
    return trimmed.includes("model_name=")
      ? trimmed
      : `${trimmed}${trimmed.includes("?") ? "&" : "?"}model_name=CustomerAddress`;
  }
  const digits = trimmed.replace(/\D/g, "");
  return digits
    ? `gid://shopify/MailingAddress/${digits}?model_name=CustomerAddress`
    : trimmed;
}

async function isSubmittedCountryAllowed(shop: string, country: string): Promise<boolean> {
  const shopCfg = await getPortalConfig(shop);
  const allowedCountries = getAllowedCountries(parsePortalSettingsJson((shopCfg as any)?.baseFontSize));
  return isCountryAllowed(country, allowedCountries);
}

/**
 * App Proxy Dashboard Action
 * Handles live customer session actions:
 * - update_profile (firstName, lastName, email, phone)
 * - create_address
 * - update_address
 * - delete_address
 * - set_default_address
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const isJson =
    request.headers.get("accept")?.includes("application/json") ||
    request.headers.get("x-requested-with") === "XMLHttpRequest";
  const shop = session?.shop || url.searchParams.get("shop");
  if (!shop) {
    if (isJson) {
      return json({ success: false, error: "Missing required shop parameter." }, { status: 400 });
    }
    throw new Response("Missing required shop parameter.", { status: 400 });
  }
  const rawPathPrefix =
    url.searchParams.get("path_prefix") || "/apps/customerdashboard";
  let pathPrefix = rawPathPrefix.startsWith("/") ? rawPathPrefix : `/${rawPathPrefix}`;
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refUrl = new URL(referer);
      const match = refUrl.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i);
      if (match && !pathPrefix.startsWith(match[0])) {
        pathPrefix = `/${match[1]}${pathPrefix}`;
      }
    } catch (e) { }
  }
  const urlMatch = url.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i);
  if (urlMatch && !pathPrefix.startsWith(urlMatch[0])) {
    pathPrefix = `/${urlMatch[1]}${pathPrefix}`;
  }
  pathPrefix = pathPrefix.replace(/\/+/g, "/");
  const loggedInCustomerId = url.searchParams.get("logged_in_customer_id");
  const tab = (url.searchParams.get("tab") || "details").toLowerCase();

  // Read formData early so lightweight theme palette sync works for any authenticated App Proxy request
  const formData = await request.formData();
  const actionType = (formData.get("action_type") as string) || "";

  if (actionType === "sync_theme_palette") {
    try {
      const palette = buildCompleteThemePalette({
        source: "live_storefront",
        background: (formData.get("background") as string) || undefined,
        surfaceBg: (formData.get("surface_bg") as string) || undefined,
        text: (formData.get("text") as string) || undefined,
        primary: (formData.get("primary") as string) || undefined,
        primaryText: (formData.get("primary_text") as string) || undefined,
        secondary: (formData.get("secondary") as string) || undefined,
        secondaryText: (formData.get("secondary_text") as string) || undefined,
      });

      const existing = await prisma.portalConfig.findUnique({
        where: { shop },
        select: { id: true, baseFontSize: true },
      });
      if (existing) {
        const currentSettings = parsePortalSettingsJson(existing.baseFontSize);
        const prev = currentSettings.detectedThemePalette || {};
        const changed =
          prev.source !== "live_storefront" ||
          prev.fullContainerBg !== palette.fullContainerBg ||
          prev.foregroundText !== palette.foregroundText ||
          prev.primaryBtnBg !== palette.primaryBtnBg ||
          prev.primaryBtnText !== palette.primaryBtnText;

        if (changed) {
          currentSettings.detectedThemePalette = palette;
          await prisma.portalConfig.update({
            where: { shop },
            data: { baseFontSize: JSON.stringify(currentSettings) },
          });
          invalidateShopPortalCache(shop);
          invalidateThemePaletteCache(shop);
        }
      }
      return json({ success: true, palette });
    } catch (e) {
      return json({ success: false }, { status: 200 });
    }
  }

  if (!loggedInCustomerId) {
    const errorMsg = "Please log in to your store account to save details.";
    if (isJson) {
      return json({ success: false, error: errorMsg }, { status: 401 });
    }
    return redirect(
      `${pathPrefix}?tab=${encodeURIComponent(tab)}&error=${encodeURIComponent(errorMsg)}`,
    );
  }

  // Get Admin API client
  let adminClient = admin;
  if (!adminClient) {
    try {
      const { admin: fallbackAdmin } = await unauthenticated.admin(shop);
      adminClient = fallbackAdmin;
    } catch (e) {
      console.error("Failed to load fallback admin client:", e);
    }
  }

  if (!adminClient) {
    const errorMsg =
      "Store authentication token is missing. Please open the app in Shopify admin once to authorize write_customers access.";
    if (isJson) {
      return json({ success: false, error: errorMsg }, { status: 500 });
    }
    return redirect(
      `${pathPrefix}?tab=${encodeURIComponent(tab)}&error=${encodeURIComponent(errorMsg)}`,
    );
  }

  const customerGid = `gid://shopify/Customer/${loggedInCustomerId.replace(/\D/g, "")}`;

  try {
    // 1. UPDATE PROFILE
    if (actionType === "update_profile") {
      const firstName = ((formData.get("first_name") as string) || "").trim();
      const lastName = ((formData.get("last_name") as string) || "").trim();
      const email = ((formData.get("email") as string) || "").trim();
      const rawPhone = ((formData.get("phone") as string) || "").trim();
      const phoneCountryCode = (
        (formData.get("phone_country_code") as string) || ""
      ).trim();
      const phone = formatPhoneWithCountryCode(rawPhone, phoneCountryCode);

      let activeCustomFields: CustomProfileField[] = [];
      try {
        const portalCfg = await getPortalConfig(shop);
        const parsedCfgSettings = parsePortalSettingsJson(portalCfg?.baseFontSize);
        activeCustomFields = getActiveCustomFields(parsedCfgSettings);
      } catch (e) { }

      const metafieldsToSet: Array<{
        namespace: string;
        key: string;
        type: string;
        value: string;
      }> = [];
      const metafieldsToDelete: Array<{
        ownerId: string;
        namespace: string;
        key: string;
      }> = [];

      for (const cf of activeCustomFields) {
        const mfKey = toCustomFieldMetafieldKey(cf.id);
        const formKey = `custom_field_${mfKey}`;
        if (!formData.has(formKey)) continue;
        const val = ((formData.get(formKey) as string) || "").trim();
        if (cf.required && !val) {
          const reqMsg = `${cf.label} is required.`;
          if (isJson) {
            return json({ success: false, error: reqMsg }, { status: 400 });
          }
          return redirect(
            `${pathPrefix}?tab=details&error=${encodeURIComponent(reqMsg)}`,
          );
        }
        if (val) {
          metafieldsToSet.push({
            namespace: "amolih_portal",
            key: mfKey,
            type: "single_line_text_field",
            value: val,
          });
        } else {
          metafieldsToDelete.push({
            ownerId: customerGid,
            namespace: "amolih_portal",
            key: mfKey,
          });
        }
      }

      const input: Record<string, any> = {
        id: customerGid,
        firstName,
        lastName,
      };
      if (email) input.email = email;
      if (phone) input.phone = phone;
      if (metafieldsToSet.length > 0) input.metafields = metafieldsToSet;

      const response = await adminClient.graphql(
        `#graphql
        mutation customerUpdate($input: CustomerInput!) {
          customerUpdate(input: $input) {
            userErrors {
              field
              message
            }
          }
        }`,
        { variables: { input } },
      );

      const resJson = await response.json();
      const rootError = extractGraphQLError(resJson);
      if (rootError) {
        if (isJson) {
          return json({ success: false, error: rootError }, { status: 403 });
        }
        return redirect(
          `${pathPrefix}?tab=details&error=${encodeURIComponent(rootError)}`,
        );
      }
      const userErrors = resJson.data?.customerUpdate?.userErrors || [];
      const userErrorMsg = extractUserErrors(userErrors);
      if (userErrorMsg) {
        if (isJson) {
          return json({ success: false, error: userErrorMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=details&error=${encodeURIComponent(userErrorMsg)}`,
        );
      }

      if (metafieldsToDelete.length > 0) {
        try {
          await adminClient.graphql(
            `#graphql
            mutation metafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
              metafieldsDelete(metafields: $metafields) {
                userErrors {
                  field
                  message
                }
              }
            }`,
            { variables: { metafields: metafieldsToDelete } },
          );
        } catch (e) { }
      }

      if (isJson) {
        return json({
          success: true,
          message: "Profile details updated successfully!",
        });
      }
      return redirect(
        `${pathPrefix}?tab=details&success=${encodeURIComponent("Profile details updated successfully!")}`,
      );
    }

    // 2. CREATE ADDRESS
    if (actionType === "create_address") {
      const addressInput: Record<string, any> = {
        firstName: ((formData.get("first_name") as string) || "").trim(),
        lastName: ((formData.get("last_name") as string) || "").trim(),
        company: ((formData.get("company") as string) || "").trim(),
        address1: ((formData.get("address1") as string) || "").trim(),
        address2: ((formData.get("address2") as string) || "").trim(),
        city: ((formData.get("city") as string) || "").trim(),
        province: ((formData.get("province") as string) || "").trim(),
        zip: ((formData.get("zip") as string) || "").trim(),
        country: ((formData.get("country") as string) || "").trim(),
      };
      if (!(await isSubmittedCountryAllowed(shop, addressInput.country))) {
        const errMsg = "Selected country is not allowed.";
        if (isJson) {
          return json({ success: false, error: errMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(errMsg)}`,
        );
      }
      const rawPhone = ((formData.get("phone") as string) || "").trim();
      const phoneCountryCode = (
        (formData.get("phone_country_code") as string) || ""
      ).trim();
      const phone = formatPhoneWithCountryCode(
        rawPhone,
        phoneCountryCode,
        addressInput.country,
      );
      if (phone) addressInput.phone = phone;

      const isDefault =
        formData.get("is_default") === "true" ||
        formData.get("is_default") === "on";

      const response = await adminClient.graphql(
        `#graphql
        mutation customerAddressCreate($customerId: ID!, $address: MailingAddressInput!) {
          customerAddressCreate(customerId: $customerId, address: $address) {
            address {
              id
            }
            userErrors {
              field
              message
            }
          }
        }`,
        { variables: { customerId: customerGid, address: addressInput } },
      );

      const resJson = await response.json();
      const rootError = extractGraphQLError(resJson);
      if (rootError) {
        if (isJson) {
          return json({ success: false, error: rootError }, { status: 403 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(rootError)}`,
        );
      }
      const userErrors =
        resJson.data?.customerAddressCreate?.userErrors || [];
      const userErrorMsg = extractUserErrors(userErrors);
      if (userErrorMsg) {
        if (isJson) {
          return json({ success: false, error: userErrorMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(userErrorMsg)}`,
        );
      }

      const newAddressId =
        resJson.data?.customerAddressCreate?.customerAddress?.id ||
        resJson.data?.customerAddressCreate?.address?.id;
      if (isDefault && newAddressId) {
        try {
          await adminClient.graphql(
            `#graphql
            mutation customerUpdateDefaultAddress($addressId: ID!, $customerId: ID!) {
              customerUpdateDefaultAddress(addressId: $addressId, customerId: $customerId) {
                userErrors { field message }
              }
            }`,
            {
              variables: {
                addressId: toCustomerAddressGid(newAddressId),
                customerId: customerGid,
              },
            },
          );
        } catch (e) { }
      }

      if (isJson) {
        return json({
          success: true,
          message: "New address added successfully!",
        });
      }
      return redirect(
        `${pathPrefix}?tab=addresses&success=${encodeURIComponent("New address added successfully!")}`,
      );
    }

    // 3. UPDATE ADDRESS
    if (actionType === "update_address") {
      const rawAddressId = (formData.get("address_id") as string) || "";
      const addressGid = toCustomerAddressGid(rawAddressId);

      const addressInput: Record<string, any> = {
        firstName: ((formData.get("first_name") as string) || "").trim(),
        lastName: ((formData.get("last_name") as string) || "").trim(),
        company: ((formData.get("company") as string) || "").trim(),
        address1: ((formData.get("address1") as string) || "").trim(),
        address2: ((formData.get("address2") as string) || "").trim(),
        city: ((formData.get("city") as string) || "").trim(),
        province: ((formData.get("province") as string) || "").trim(),
        zip: ((formData.get("zip") as string) || "").trim(),
        country: ((formData.get("country") as string) || "").trim(),
      };
      if (!(await isSubmittedCountryAllowed(shop, addressInput.country))) {
        const errMsg = "Selected country is not allowed.";
        if (isJson) {
          return json({ success: false, error: errMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(errMsg)}`,
        );
      }
      const rawPhone = ((formData.get("phone") as string) || "").trim();
      const phoneCountryCode = (
        (formData.get("phone_country_code") as string) || ""
      ).trim();
      const phone = formatPhoneWithCountryCode(
        rawPhone,
        phoneCountryCode,
        addressInput.country,
      );
      if (phone) addressInput.phone = phone;

      const isDefault =
        formData.get("is_default") === "true" ||
        formData.get("is_default") === "on";

      const response = await adminClient.graphql(
        `#graphql
        mutation customerAddressUpdate($customerId: ID!, $addressId: ID!, $address: MailingAddressInput!) {
          customerAddressUpdate(customerId: $customerId, addressId: $addressId, address: $address) {
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            customerId: customerGid,
            addressId: addressGid,
            address: addressInput,
          },
        },
      );

      const resJson = await response.json();
      const rootError = extractGraphQLError(resJson);
      if (rootError) {
        if (isJson) {
          return json({ success: false, error: rootError }, { status: 403 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(rootError)}`,
        );
      }
      const userErrors =
        resJson.data?.customerAddressUpdate?.userErrors || [];
      const userErrorMsg = extractUserErrors(userErrors);
      if (userErrorMsg) {
        if (isJson) {
          return json({ success: false, error: userErrorMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(userErrorMsg)}`,
        );
      }

      if (isDefault) {
        try {
          await adminClient.graphql(
            `#graphql
            mutation customerUpdateDefaultAddress($addressId: ID!, $customerId: ID!) {
              customerUpdateDefaultAddress(addressId: $addressId, customerId: $customerId) {
                userErrors { field message }
              }
            }`,
            { variables: { addressId: addressGid, customerId: customerGid } },
          );
        } catch (e) { }
      }

      if (isJson) {
        return json({
          success: true,
          message: "Address updated successfully!",
        });
      }
      return redirect(
        `${pathPrefix}?tab=addresses&success=${encodeURIComponent("Address updated successfully!")}`,
      );
    }

    // 4. DELETE ADDRESS
    if (actionType === "delete_address") {
      const rawAddressId = (formData.get("address_id") as string) || "";
      const addressGid = toCustomerAddressGid(rawAddressId);

      const response = await adminClient.graphql(
        `#graphql
        mutation customerAddressDelete($addressId: ID!, $customerId: ID!) {
          customerAddressDelete(addressId: $addressId, customerId: $customerId) {
            deletedAddressId
            userErrors {
              field
              message
            }
          }
        }`,
        { variables: { addressId: addressGid, customerId: customerGid } },
      );

      const resJson = await response.json();
      const rootError = extractGraphQLError(resJson);
      if (rootError) {
        if (isJson) {
          return json({ success: false, error: rootError }, { status: 403 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(rootError)}`,
        );
      }
      const userErrors =
        resJson.data?.customerAddressDelete?.userErrors || [];
      const userErrorMsg = extractUserErrors(userErrors);
      if (userErrorMsg) {
        if (isJson) {
          return json({ success: false, error: userErrorMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(userErrorMsg)}`,
        );
      }

      if (isJson) {
        return json({
          success: true,
          message: "Address deleted successfully!",
        });
      }
      return redirect(
        `${pathPrefix}?tab=addresses&success=${encodeURIComponent("Address deleted successfully!")}`,
      );
    }

    // 5. SET DEFAULT ADDRESS
    if (actionType === "set_default_address") {
      const rawAddressId = (formData.get("address_id") as string) || "";
      const addressGid = toCustomerAddressGid(rawAddressId);

      const response = await adminClient.graphql(
        `#graphql
        mutation customerUpdateDefaultAddress($addressId: ID!, $customerId: ID!) {
          customerUpdateDefaultAddress(addressId: $addressId, customerId: $customerId) {
            userErrors {
              field
              message
            }
          }
        }`,
        { variables: { addressId: addressGid, customerId: customerGid } },
      );

      const resJson = await response.json();
      const rootError = extractGraphQLError(resJson);
      if (rootError) {
        if (isJson) {
          return json({ success: false, error: rootError }, { status: 403 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(rootError)}`,
        );
      }
      const userErrors =
        resJson.data?.customerUpdateDefaultAddress?.userErrors || [];
      const userErrorMsg = extractUserErrors(userErrors);
      if (userErrorMsg) {
        if (isJson) {
          return json({ success: false, error: userErrorMsg }, { status: 400 });
        }
        return redirect(
          `${pathPrefix}?tab=addresses&error=${encodeURIComponent(userErrorMsg)}`,
        );
      }

      if (isJson) {
        return json({
          success: true,
          message: "Default address updated successfully!",
        });
      }
      return redirect(
        `${pathPrefix}?tab=addresses&success=${encodeURIComponent("Default address updated successfully!")}`,
      );
    }

    return redirect(`${pathPrefix}?tab=${encodeURIComponent(tab)}`);
  } catch (error: any) {
    let errorMsg = error?.message || "An unexpected error occurred while saving.";
    console.error("Dashboard action execution error:", errorMsg);
    if (
      errorMsg.includes("Invalid API key") ||
      errorMsg.includes("unrecognized login") ||
      errorMsg.includes("wrong password") ||
      errorMsg.includes("401")
    ) {
      errorMsg = "Store authentication session has expired. Please open the Customer Account Portal app once in Shopify Admin (Apps > Customer Account Portal) to refresh authorization.";
    } else if (errorMsg.includes("not approved to access")) {
      errorMsg = "Protected Customer Data access is not yet enabled for this app in the Shopify Partner Dashboard.";
    }
    if (isJson) {
      return json({ success: false, error: errorMsg }, { status: 500 });
    }
    return redirect(
      `${pathPrefix}?tab=${encodeURIComponent(tab)}&error=${encodeURIComponent(errorMsg)}`,
    );
  }
};

/**
 * App Proxy Dashboard Loader
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const reqStartMs = performance.now();
  const { liquid, session, admin } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = session?.shop || url.searchParams.get("shop");
  if (!shop) {
    throw new Response("Missing required shop parameter.", { status: 400 });
  }

  const noStoreJsonHeaders: Record<string, string> = {
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
    Pragma: "no-cache",
    Expires: "0",
  };

  // Live Portal Config + Scoped Custom CSS JSON endpoint (same-origin App Proxy for Embed Mode)
  if (url.searchParams.get("portal_action") === "portal_config") {
    const cfg = await getPortalConfig(shop);
    const parsedSettings = parsePortalSettingsJson((cfg as any)?.baseFontSize);
    const detectedThemePalette = await detectShopThemePalette(shop, {
      existingDetectedPalette: parsedSettings?.detectedThemePalette || null,
    });
    const tokens = resolvePortalThemeTokens(cfg, parsedSettings, undefined, detectedThemePalette);
    const cleanCustomCss = sanitizeCustomCss((cfg as any)?.customCss || "");
    const embedCustomCss = scopePortalCustomCss(cleanCustomCss, "embed");
    const storefrontCustomCss = scopePortalCustomCss(cleanCustomCss, "storefront");
    return json(
      {
        success: true,
        config: cfg,
        tokens,
        embedCustomCss,
        storefrontCustomCss,
      },
      { status: 200, headers: noStoreJsonHeaders },
    );
  }

  // Live Order & Courier Scan Tracking JSON endpoint (authenticated via Shopify App Proxy)
  if (url.searchParams.get("portal_action") === "order_tracking") {
    const noStoreHeaders: Record<string, string> = noStoreJsonHeaders;
    const loggedInCustomerId = url.searchParams.get("logged_in_customer_id");
    const rawOrderId = (url.searchParams.get("order_id") || "").trim();
    const orderDigits = rawOrderId.replace(/\D/g, "");
    const customerDigits = (loggedInCustomerId || "").replace(/\D/g, "");
    const forceRefresh = url.searchParams.get("refresh") === "1";

    if (!customerDigits || !orderDigits) {
      return json(
        { success: false, fallback: true, error: "Missing authentication or order ID." },
        { status: customerDigits ? 400 : 401, headers: noStoreHeaders },
      );
    }

    if (!forceRefresh) {
      const cachedTracking = getCachedOrderTracking(shop, customerDigits, orderDigits);
      if (cachedTracking) {
        const durMs = (performance.now() - reqStartMs).toFixed(2);
        return json(
          { success: true, tracking: cachedTracking },
          {
            status: 200,
            headers: {
              ...noStoreHeaders,
              "Server-Timing": `tracking;dur=${durMs}, cache;desc="HIT"`,
            },
          },
        );
      }
    }

    let adminClient = admin;
    if (!adminClient) {
      try {
        const { admin: fallbackAdmin } = await unauthenticated.admin(shop);
        adminClient = fallbackAdmin;
      } catch (e) {
        console.error("Failed to load fallback admin client for tracking:", e);
      }
    }

    if (!adminClient) {
      return json(
        { success: false, fallback: true },
        { status: 200, headers: noStoreHeaders },
      );
    }

    try {
      const orderGid = `gid://shopify/Order/${orderDigits}`;
      const expectedCustomerGid = `gid://shopify/Customer/${loggedInCustomerId.replace(/\D/g, "")}`;

      const response = await adminClient.graphql(
        `#graphql
        query getOrderCourierTracking($orderId: ID!) {
          order(id: $orderId) {
            id
            name
            createdAt
            processedAt
            cancelledAt
            cancelReason
            confirmed
            displayFulfillmentStatus
            displayFinancialStatus
            paymentGatewayNames
            customer {
              id
            }
            fulfillments(first: 10) {
              id
              status
              displayStatus
              createdAt
              updatedAt
              inTransitAt
              deliveredAt
              estimatedDeliveryAt
              trackingInfo(first: 5) {
                company
                number
                url
              }
              events(first: 25, reverse: true) {
                nodes {
                  id
                  status
                  message
                  happenedAt
                  estimatedDeliveryAt
                  city
                  province
                  country
                  zip
                  latitude
                  longitude
                }
              }
              fulfillmentLineItems(first: 20) {
                nodes {
                  quantity
                  lineItem {
                    title
                    variantTitle
                    sku
                  }
                }
              }
            }
          }
        }`,
        { variables: { orderId: orderGid } },
      );

      const resJson = await response.json();
      const orderNode = resJson?.data?.order;

      if (!orderNode) {
        return json(
          { success: false, fallback: true },
          { status: 200, headers: noStoreHeaders },
        );
      }

      // Strict customer ownership verification
      if (!orderNode.customer?.id || orderNode.customer.id !== expectedCustomerGid) {
        return json(
          { success: false, fallback: true, error: "Unauthorized order access." },
          { status: 403, headers: noStoreHeaders },
        );
      }

      const fulfillments = (orderNode.fulfillments || []).map((f: any) => ({
        id: f.id,
        status: f.status || "",
        displayStatus: f.displayStatus || f.status || "",
        createdAt: f.createdAt || null,
        updatedAt: f.updatedAt || null,
        inTransitAt: f.inTransitAt || null,
        deliveredAt: f.deliveredAt || null,
        estimatedDeliveryAt: f.estimatedDeliveryAt || null,
        trackingInfo: (f.trackingInfo || []).map((t: any) => ({
          company: t.company || "",
          number: t.number || "",
          url: t.url || "",
        })),
        events: (f.events?.nodes || []).map((ev: any) => ({
          id: ev.id,
          status: ev.status || "",
          message: ev.message || "",
          happenedAt: ev.happenedAt || null,
          estimatedDeliveryAt: ev.estimatedDeliveryAt || null,
          city: ev.city || "",
          province: ev.province || "",
          country: ev.country || "",
          zip: ev.zip || "",
          latitude: ev.latitude ?? null,
          longitude: ev.longitude ?? null,
        })),
        items: (f.fulfillmentLineItems?.nodes || []).map((fli: any) => ({
          quantity: fli.quantity || 1,
          title: fli.lineItem?.title || "",
          variantTitle: fli.lineItem?.variantTitle || "",
          sku: fli.lineItem?.sku || "",
        })),
      }));

      const trackingPayload = {
        id: orderNode.id,
        name: orderNode.name,
        createdAt: orderNode.createdAt || null,
        processedAt: orderNode.processedAt || null,
        cancelledAt: orderNode.cancelledAt || null,
        cancelReason: orderNode.cancelReason || null,
        confirmed: orderNode.confirmed ?? true,
        displayFulfillmentStatus: orderNode.displayFulfillmentStatus || "",
        displayFinancialStatus: orderNode.displayFinancialStatus || "",
        paymentGatewayNames: orderNode.paymentGatewayNames || [],
        fulfillments,
      };
      setCachedOrderTracking(shop, customerDigits, orderDigits, trackingPayload);

      const durMs = (performance.now() - reqStartMs).toFixed(2);
      return json(
        {
          success: true,
          tracking: trackingPayload,
        },
        {
          status: 200,
          headers: {
            ...noStoreHeaders,
            "Server-Timing": `tracking;dur=${durMs}, cache;desc="MISS"`,
          },
        },
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes("not approved to access")) {
        console.warn(
          `[order_tracking] Protected Customer Data access for Order is not enabled for ${shop}; falling back to Liquid order data.`,
        );
      } else {
        console.error("Error fetching live order tracking:", errMsg);
      }
      return json(
        { success: false, fallback: true },
        { status: 200, headers: noStoreHeaders },
      );
    }
  }

  const pathPrefix =
    url.searchParams.get("path_prefix") || "/apps/customerdashboard";
  const tab = (url.searchParams.get("tab") || "details").toLowerCase();
  const successMessage = url.searchParams.get("success") || "";
  const errorMessage = url.searchParams.get("error") || "";

  // Fetch config & enabled custom pages in parallel (with per-shop TTL caching)
  const [config, customPages] = await Promise.all([
    getPortalConfig(shop),
    getEnabledCustomPages(shop),
  ]);

  let appSettings: any = {};
  try {
    if (config.baseFontSize && config.baseFontSize.startsWith("{")) {
      appSettings = JSON.parse(config.baseFontSize);
    }
  } catch (e) { }

  const isAppActive = appSettings.general?.appStatus !== false;
  if (!isAppActive) {
    // When App status is false, return customer to Shopify's default account page
    return liquid(`
      <script>
        try { sessionStorage.setItem("portal_disabled", "true"); } catch(e) {}
        window.location.replace("{{ routes.root_url }}/account?portal_disabled=1");
      </script>
      <div style="text-align:center; padding: 64px 16px; font-family: sans-serif;">
        <p>Redirecting to default account...</p>
      </div>
    `);
  }

  const menuItems = (config.menuItems || []).filter(
    (item: MenuItem) => item.isEnabled !== false,
  );
  const circlePageUrl =
    (config as any).circlePageUrl || "vip-rewards";
  const activeTab = resolveActiveTab(tab, menuItems, circlePageUrl);

  const canUseTemplateCache = !successMessage && !errorMessage;
  let renderedLiquid = canUseTemplateCache
    ? getCachedLiquidTemplate(shop, activeTab, pathPrefix)
    : undefined;
  const templateCacheStatus = renderedLiquid ? "HIT" : "MISS";

  if (!renderedLiquid) {
    const detectedThemePalette = await detectShopThemePalette(shop, {
      existingDetectedPalette: appSettings?.detectedThemePalette || null,
    });
    renderedLiquid = compactDashboardStyles(
      renderDashboardHtml({
        config,
        menuItems,
        activeTab,
        pathPrefix,
        circlePageUrl,
        successMessage,
        errorMessage,
        customPages,
        detectedThemePalette,
      }),
    );
    if (canUseTemplateCache) {
      setCachedLiquidTemplate(shop, activeTab, pathPrefix, renderedLiquid);
    }
  }

  const totalDurMs = (performance.now() - reqStartMs).toFixed(2);
  return liquid(renderedLiquid, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "Server-Timing": `app;dur=${totalDurMs}, cache;desc="${templateCacheStatus}"`,
    },
  });
};

function isCircleTab(tab: string, circlePageUrl?: string | null) {
  const norm = (tab || "").toLowerCase().trim();
  const circleNorm = (circlePageUrl || "vip-rewards")
    .toLowerCase()
    .trim()
    .replace(/^\/pages\//, "")
    .replace(/^\//, "");
  return (
    norm === "circle" ||
    norm === "vip-rewards" ||
    norm === circleNorm ||
    norm.includes("progress-bar") ||
    norm.includes("circle")
  );
}

function resolveActiveTab(
  tab: string,
  menuItems: MenuItem[],
  circlePageUrl?: string | null,
) {
  const norm = tab.toLowerCase().trim();
  if (isCircleTab(norm, circlePageUrl)) {
    const circleItem = menuItems.find((item) =>
      isCircleTab((item.destination || "").toLowerCase(), circlePageUrl),
    );
    if (circleItem) {
      return (circleItem.destination || "vip-rewards").toLowerCase();
    }
    return "vip-rewards";
  }

  const enabledInternal = menuItems
    .filter((item) => !isExternalItem(item))
    .map((item) => (item.destination || "details").toLowerCase());

  if (enabledInternal.includes(norm)) return norm;
  return enabledInternal[0] || "details";
}

function isExternalItem(item: MenuItem) {
  const type = item.linkType || "";
  if (
    type === "EXTERNAL_URL" ||
    type === "SUPPORT_ACTION" ||
    type === "SHOPIFY_STORE"
  ) {
    return true;
  }
  const destination = item.destination || "";
  return /^https?:\/\//i.test(destination) || destination.startsWith("/");
}

function renderDashboardHtml({
  config,
  menuItems,
  activeTab,
  pathPrefix,
  circlePageUrl,
  successMessage,
  errorMessage,
  customPages = [],
  detectedThemePalette = null,
}: {
  config: {
    portalTitle?: string | null;
    welcomeMessage?: string | null;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    sidebarBgColor?: string | null;
    cardBgColor?: string | null;
    borderColor?: string | null;
    textColor?: string | null;
    headingColor?: string | null;
    fontFamily?: string | null;
    borderRadius?: string | null;
    inheritThemeColors?: boolean | null;
    currencyDisplayMode?: string | null;
    addressFormStyle?: string | null;
    customAddressTitle?: string | null;
    customAddressSubtitle?: string | null;
    supportUrl?: string | null;
    circleTierTitle?: string | null;
    circlePageUrl?: string | null;
    baseFontSize?: string | null;
    customCss?: string | null;
  };
  menuItems: MenuItem[];
  activeTab: string;
  pathPrefix: string;
  circlePageUrl: string;
  successMessage: string;
  errorMessage: string;
  customPages?: any[];
  detectedThemePalette?: DetectedThemePalette | null;
}) {
  const appSettings = parsePortalSettingsJson(config.baseFontSize);
  const tokens = resolvePortalThemeTokens(config, appSettings, undefined, detectedThemePalette);
  const scopedCustomCss = scopePortalCustomCss(
    sanitizeCustomCss((config as any).customCss || ""),
    "storefront",
  );
  const isInheritingTheme = tokens.isInheritingTheme;
  const savedLivePalette = appSettings?.detectedThemePalette || null;
  const savedLiveSig =
    savedLivePalette && savedLivePalette.source === "live_storefront"
      ? `${savedLivePalette.fullContainerBg || ""}|${savedLivePalette.foregroundText || ""}|${savedLivePalette.primaryBtnBg || ""}|${savedLivePalette.primaryBtnText || ""}`
      : "";

  const title = escapeHtml(config.portalTitle || "Customer Account Portal");
  const welcome = escapeHtml(config.welcomeMessage || "Welcome back");
  const supportUrl = config.supportUrl || "";
  const circleTitle = escapeHtml(
    config.circleTierTitle || "VIP Tier Progress",
  );

  // Non-blocking Google Fonts & Flaticon UIcons (matches Live Storefront Preview 1:1)
  const baseFontHref = escapeHtml(tokens.googleFontsHref);
  const googleFontLink = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://cdn-uicons.flaticon.com">
<link rel="stylesheet" href="${baseFontHref}" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="${baseFontHref}"></noscript>
<link rel="stylesheet" href="${FLATICON_UICONS_CSS_URL}">`;

  const effectiveTab = isCircleTab(activeTab, circlePageUrl)
    ? "vip-rewards"
    : (activeTab || "orders").toLowerCase();
  const mobileNavStyle = tokens.mobileStyle;
  const activeMenuEntry = menuItems.find((item) => {
    let d = (item.destination || "details").toLowerCase();
    if (d.includes("circle") || d.includes("progress")) d = "vip-rewards";
    return !isExternalItem(item) && (d === effectiveTab || (isCircleTab(d, circlePageUrl) && effectiveTab === "vip-rewards"));
  }) || menuItems[0];
  const activeMenuLabel = escapeHtml((activeMenuEntry?.label || "Account Menu").trim());
  const activeMenuIcon = renderFlaticonHtml(activeMenuEntry?.icon, { fallback: "fi-rr-menu-burger" });

  const menuHtml = menuItems
    .map((item) => {
      let rawDest = (item.destination || "details").toLowerCase();
      if (rawDest.includes("circle") || rawDest.includes("progress")) {
        rawDest = "vip-rewards";
      }
      const destination = rawDest;
      const external = isExternalItem(item);
      const isCircle = isCircleTab(destination, circlePageUrl);
      const tabKey = isCircle ? "vip-rewards" : destination;
      const active =
        (!external && destination === effectiveTab) ||
        (!external && isCircle && effectiveTab === "vip-rewards");

      let cleanLabel = (item.label || "").trim();
      if (!cleanLabel || cleanLabel.toLowerCase().startsWith("circle")) {
        cleanLabel = "VIP Tier Progress";
      }

      const href = external
        ? escapeHtml(resolveExternalHref(item, supportUrl))
        : `{{ localized_proxy_path }}?tab=${encodeURIComponent(destination)}`;
      const target = item.openInNewTab ? ' target="_blank" rel="noopener"' : "";
      const badge = renderMenuBadge(destination, item.badgeText);
      const dataAttr = !external ? ` data-portal-tab="${escapeHtml(tabKey)}"` : "";

      return `<a class="portal-menu-item${active ? " is-active" : ""}" href="${href}"${target}${dataAttr}>
        <span class="portal-menu-label"><span class="portal-icon">${renderFlaticonHtml(item.icon, { fallback: "fi-rr-sparkles" })}</span><span class="portal-menu-text">${escapeHtml(cleanLabel)}</span></span>
        ${badge}
      </a>`;
    })
    .join("");

  const ordersPanelHtml = renderOrdersPanel(pathPrefix, supportUrl, appSettings);
  const addressesPanelHtml = renderAddressesPanel(config, pathPrefix, appSettings);
  const detailsPanelHtml = renderDetailsPanel(config, supportUrl, pathPrefix, appSettings);
  const vipRewardsPanelHtml = renderVipRewardsPanel(circleTitle, circlePageUrl);

  const customPagePanelsHtml = (customPages || [])
    .map((cp: any) => {
      const slug = (cp.slug || "").toLowerCase().trim();
      const isActive = effectiveTab === slug;
      return `<div class="portal-tab-panel" id="portal-tab-panel-${escapeHtml(slug)}" data-tab="${escapeHtml(slug)}" style="${isActive ? "display:block;" : "display:none;"}">
        ${renderCustomPagePanel(cp)}
      </div>`;
    })
    .join("\n");

  const standardDestinations = new Set(["orders", "addresses", "details", "vip-rewards", "circle"]);
  const customSlugs = new Set((customPages || []).map((cp: any) => (cp.slug || "").toLowerCase().trim()));

  const fallbackPanelsHtml = menuItems
    .filter((item) => {
      if (isExternalItem(item)) return false;
      const dest = (item.destination || "details").toLowerCase().trim();
      if (standardDestinations.has(dest)) return false;
      if (isCircleTab(dest, circlePageUrl)) return false;
      if (customSlugs.has(dest)) return false;
      return true;
    })
    .map((item) => {
      const dest = (item.destination || "details").toLowerCase().trim();
      const isActive = effectiveTab === dest;
      return `<div class="portal-tab-panel" id="portal-tab-panel-${escapeHtml(dest)}" data-tab="${escapeHtml(dest)}" style="${isActive ? "display:block;" : "display:none;"}">
        ${renderFallbackCustomPanel(item)}
      </div>`;
    })
    .join("\n");

  return `
{% assign market_prefix = routes.root_url %}
{% if market_prefix == '/' or market_prefix == blank %}
  {% if request.locale.root_url != blank and request.locale.root_url != '/' %}
    {% assign market_prefix = request.locale.root_url %}
  {% else %}
    {% assign market_prefix = '' %}
  {% endif %}
{% endif %}
{% if market_prefix == '/' %}
  {% assign market_prefix = '' %}
{% endif %}
{% assign localized_proxy_path = market_prefix | append: '${pathPrefix}' %}
${googleFontLink}
<style>
  :root,
  .portal-page-outer {
    ${buildPortalCssVariables(tokens)}
  }

  html, body {
    overflow-x: hidden;
    max-width: 100vw;
  }

  .portal-page-outer {
    background-color: var(--portal-container-bg);
    width: 100%;
    min-height: 70vh;
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  /* SPA Tab Panels & Instant Transitions */
  .portal-tab-panel {
    width: 100%;
  }
  .portal-tab-panel.is-active-tab {
    animation: portalTabFade 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  @keyframes portalTabFade {
    0% {
      opacity: 0;
      transform: translateY(3px);
    }
    100% {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .portal-page-outer .portal-dashboard {
    font-family: var(--portal-font-family);
    font-size: var(--portal-body-size);
    text-align: left;
    color: var(--portal-text);
    background: transparent;
    width: 100%;
    max-width: 1220px;
    margin: 0 auto;
    padding: 32px 20px 64px;
    line-height: 1.55;
    overflow-x: clip;
    box-sizing: border-box;
    -webkit-text-size-adjust: 100%;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
  .portal-dashboard * {
    box-sizing: border-box;
  }
  .portal-dashboard h1,
  .portal-dashboard h2,
  .portal-dashboard h3,
  .portal-dashboard h4,
  .portal-dashboard .portal-serif {
    font-family: var(--portal-heading-font);
    font-weight: 400;
    color: var(--portal-heading);
    letter-spacing: 0.015em;
  }
  .portal-dashboard h1 { margin: 0; font-size: var(--portal-hero-size); line-height: 1.15; }
  .portal-dashboard h2 { margin: 0 0 6px; font-size: var(--portal-heading-size); line-height: 1.25; }
  .portal-dashboard h3 { margin: 0 0 6px; font-size: 20px; font-family: var(--portal-font-editorial); }
  .portal-dashboard input,
  .portal-dashboard button,
  .portal-dashboard select,
  .portal-dashboard textarea,
  .portal-dashboard label,
  .portal-dashboard a {
    font-family: var(--portal-font-family);
  }

  /* Hero Customer Header */
  .portal-dashboard .portal-hero-banner {
    background: var(--portal-foreground);
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-lg);
    padding: 28px 32px;
    margin-bottom: 32px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 24px;
    flex-wrap: wrap;
    position: relative;
    overflow: hidden;
    box-shadow: var(--portal-shadow);
  }
  .portal-dashboard .portal-hero-watermark {
    position: absolute;
    left: 20px;
    right: 20px;
    bottom: 4px;
    display: flex;
    justify-content: flex-end;
    align-items: flex-end;
    overflow: hidden;
    pointer-events: none;
    user-select: none;
    line-height: 0.95;
  }
  .portal-dashboard .portal-hero-watermark-text {
    display: inline-block;
    font-family: var(--portal-heading-font);
    font-size: clamp(20px, 6vw, 72px);
    font-weight: 700;
    color: var(--portal-foreground-text);
    opacity: 0.05;
    letter-spacing: 0.1em;
    white-space: nowrap;
    line-height: 0.95;
  }
  .portal-dashboard .portal-hero-tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--portal-label);
    background: var(--portal-card-bg);
    border: 1px solid var(--portal-border);
    padding: 4px 12px;
    border-radius: 999px;
    margin-bottom: 8px;
  }
  .portal-dashboard .portal-hero-title {
    font-family: var(--portal-heading-font);
    font-size: var(--portal-hero-size);
    color: var(--portal-heading);
    margin: 0;
    line-height: 1.2;
    position: relative;
    z-index: 1;
  }
  .portal-dashboard .portal-hero-sub {
    color: var(--portal-text);
    opacity: 0.8;
    font-size: 15px;
    margin: 6px 0 0;
    font-family: var(--portal-font-family);
    letter-spacing: 0.01em;
    position: relative;
    z-index: 1;
  }
  .portal-dashboard .portal-hero-stats {
    display: flex;
    align-items: center;
    gap: 24px;
    position: relative;
    z-index: 1;
  }
  .portal-dashboard .portal-avatar-circle {
    width: 54px;
    height: 54px;
    border-radius: 50%;
    background: var(--portal-card-bg);
    border: 2px solid var(--portal-primary);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--portal-heading-font);
    font-size: 22px;
    color: var(--portal-primary);
    font-weight: 500;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
    flex-shrink: 0;
  }

  /* Layout Structure */
  .portal-dashboard .portal-layout {
    display: grid;
    grid-template-columns: minmax(240px, 280px) minmax(0, 1fr);
    gap: 32px;
    align-items: start;
  }

  /* Sidebar & Linear Navigation */
  .portal-dashboard .portal-sidebar {
    background: var(--portal-sidebar);
    border: 1px solid var(--portal-nav-border);
    border-radius: var(--portal-radius-lg);
    padding: 14px;
    box-shadow: var(--portal-shadow);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .portal-dashboard .portal-nav-scroll-wrapper {
    position: relative;
    width: 100%;
  }
  .portal-dashboard .portal-nav-scroll-track {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }
  .portal-dashboard .portal-sidebar-profile {
    padding: 14px 14px 16px;
    background: var(--portal-nav-header-bg);
    border-bottom: 1px solid var(--portal-nav-border);
    border-radius: var(--portal-radius-sm);
    margin-bottom: 8px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .portal-dashboard .portal-sidebar-name {
    font-family: var(--portal-font-editorial);
    font-size: 18px;
    font-weight: 600;
    color: var(--portal-nav-customer-name);
    line-height: 1.25;
  }
  .portal-dashboard .portal-sidebar-email {
    font-size: 12px;
    color: var(--portal-text-muted);
    word-break: break-all;
    font-family: var(--portal-font-family);
    margin-top: 2px;
  }
  .portal-dashboard .portal-menu-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 13px 16px;
    border-radius: var(--portal-radius-sm);
    text-decoration: none;
    color: var(--portal-nav-item-text);
    font-size: var(--portal-menu-size);
    font-weight: 500;
    font-family: var(--portal-font-family);
    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    position: relative;
  }
  .portal-dashboard .portal-menu-item:not(.is-active):hover {
    background: var(--portal-nav-hover-bg);
    color: var(--portal-nav-hover-text);
    transform: translateX(2px);
  }
  .portal-dashboard .portal-menu-item:not(.is-active):hover .portal-menu-label,
  .portal-dashboard .portal-menu-item:not(.is-active):hover .portal-icon,
  .portal-dashboard .portal-menu-item:not(.is-active):hover span:not(.portal-badge) {
    color: var(--portal-nav-hover-text);
  }
  .portal-dashboard .portal-menu-item.is-active {
    background: var(--portal-nav-active-bg);
    color: var(--portal-nav-active-text);
    font-weight: 600;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
  }
  .portal-dashboard .portal-menu-item.is-active .portal-menu-label,
  .portal-dashboard .portal-menu-item.is-active .portal-icon,
  .portal-dashboard .portal-menu-item.is-active span:not(.portal-badge) {
    color: var(--portal-nav-active-text);
    fill: var(--portal-nav-active-text);
  }
  .portal-dashboard i.fi { display: inline-flex; align-items: center; justify-content: center; line-height: 1; vertical-align: middle; font-style: normal; font-weight: 400; }
  .portal-dashboard i.fi::before { display: block; line-height: 1 !important; }
  .portal-dashboard .portal-menu-label { display: inline-flex; align-items: center; gap: 12px; }
  .portal-dashboard .portal-icon { width: 22px; display: inline-flex; align-items: center; justify-content: center; text-align: center; font-size: 16px; }
  .portal-dashboard .portal-badge {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    background: #E2E8F0;
    color: #1E293B;
    font-size: 12px;
    padding: 3px 10px;
    white-space: nowrap;
    font-weight: 600;
    letter-spacing: 0.04em;
  }
  .portal-dashboard .portal-menu-item.is-active .portal-badge {
    background: rgba(255, 255, 255, 0.22);
    color: var(--portal-nav-active-text) !important;
  }

  /* Sidebar Support Card (Desktop) */
  .portal-dashboard .portal-sidebar-concierge {
    margin-top: 16px;
    padding: 16px;
    background: var(--portal-card-bg);
    border: 1px solid var(--portal-nav-border);
    border-radius: var(--portal-radius-sm);
    text-align: center;
  }
  .portal-dashboard .portal-concierge-title {
    font-family: var(--portal-font-editorial);
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 4px;
    color: var(--portal-heading);
  }
  .portal-dashboard .portal-concierge-desc {
    font-size: 12px;
    color: var(--portal-text-muted);
    margin: 0 0 10px;
  }
  .portal-dashboard .portal-concierge-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    padding: 10px 14px;
    background: var(--portal-btn-bg);
    color: var(--portal-btn-text) !important;
    border-radius: var(--portal-radius-sm);
    text-decoration: none;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.02em;
    transition: background 0.15s ease, opacity 0.15s ease;
  }
  .portal-dashboard .portal-concierge-btn:hover { background: var(--portal-btn-hover); }
  .portal-dashboard .portal-sidebar-logout {
    margin-top: 8px;
    padding: 12px 16px;
    border-top: 1px solid var(--portal-nav-border);
  }
  .portal-dashboard .portal-logout-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: #94A3B8;
    text-decoration: none;
    transition: color 0.15s;
  }
  .portal-dashboard .portal-logout-link:hover { color: #DC2626; }

  /* Mobile Footer Actions (Concierge & Logout) - Hidden on desktop */
  .portal-mobile-footer-strip {
    display: none;
  }

  /* Fully Responsive & Linear Horizontal Nav for Mobile */
  @media (max-width: 860px) {
    .portal-dashboard {
      padding: 20px 16px 56px;
      width: 100%;
      max-width: 100%;
      overflow-x: clip;
    }
    .portal-hero-banner {
      padding: 20px 20px;
      margin-bottom: 20px;
      flex-direction: row;
      justify-content: space-between;
      align-items: center;
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
    }
    .portal-hero-title {
      font-size: 27px;
    }
    .portal-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      width: 100%;
      max-width: 100%;
      min-width: 0;
      gap: 20px;
    }

    /* Transform Sidebar into Linear Horizontal Scrollable Pill Bar (No outer border box) */
    .portal-sidebar {
      position: sticky;
      top: 10px;
      z-index: 45;
      background: transparent;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      border: none;
      border-radius: 0;
      padding: 0;
      box-shadow: none;
      gap: 0;
      margin-bottom: 8px;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      overflow: hidden;
    }
    .portal-sidebar-profile,
    .portal-sidebar-concierge,
    .portal-sidebar-logout {
      display: none !important;
    }

    .portal-nav-scroll-wrapper {
      position: relative;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      overflow: hidden;
    }
    .portal-nav-scroll-track {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      display: flex;
      flex-direction: row;
      align-items: center;
      overflow-x: auto;
      overflow-y: hidden;
      white-space: nowrap;
      gap: 8px;
      padding: 2px 2px;
      -webkit-overflow-scrolling: touch;
      touch-action: pan-x;
      overscroll-behavior-x: contain;
      overscroll-behavior: contain;
      scrollbar-width: none;
      -ms-overflow-style: none;
      scroll-snap-type: x proximity;
    }
    .portal-nav-scroll-track::-webkit-scrollbar {
      display: none;
    }
    .portal-main-pane {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }

    .portal-dashboard .portal-menu-item {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 9px 18px;
      border-radius: 999px;
      background: var(--portal-sidebar);
      border: 1px solid var(--portal-nav-border);
      font-size: var(--portal-menu-size);
      font-weight: 500;
      color: var(--portal-nav-item-text);
      scroll-snap-align: center;
      white-space: nowrap;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
      transition: all 0.2s ease;
    }
    .portal-dashboard .portal-menu-item:not(.is-active):hover {
      transform: none;
      background: var(--portal-nav-hover-bg);
      color: var(--portal-nav-hover-text);
    }
    .portal-dashboard .portal-menu-item.is-active {
      background: var(--portal-nav-active-bg);
      color: var(--portal-nav-active-text);
      border-color: var(--portal-nav-active-bg);
      box-shadow: 0 3px 12px rgba(0, 0, 0, 0.16);
      font-weight: 600;
    }
    .portal-dashboard .portal-menu-item.is-active .portal-menu-label,
    .portal-dashboard .portal-menu-item.is-active .portal-icon,
    .portal-dashboard .portal-menu-item.is-active span:not(.portal-badge) {
      color: var(--portal-nav-active-text);
      fill: var(--portal-nav-active-text);
    }
    .portal-menu-label {
      gap: 6px;
    }
    .portal-icon {
      width: auto;
      font-size: 15px;
    }
    .portal-badge {
      font-size: 11px;
      padding: 2px 8px;
    }

    /* Mobile Toggle (Accordion Dropdown) Mode */
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"] {
      padding: 0;
      background: var(--portal-sidebar);
      border: 1px solid var(--portal-nav-border);
      border-radius: var(--portal-radius-lg);
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"] .portal-mobile-toggle-btn {
      display: flex !important;
      width: 100%;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 13px 16px;
      background: var(--portal-nav-header-bg);
      border: none;
      color: var(--portal-nav-customer-name);
      font-size: var(--portal-menu-size);
      font-weight: 600;
      cursor: pointer;
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"] .portal-mobile-toggle-chevron {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.05);
      font-size: 13px;
      transition: transform 0.2s ease;
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"].is-mobile-open .portal-mobile-toggle-chevron {
      transform: rotate(180deg);
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"] .portal-nav-scroll-wrapper {
      display: none;
      border-top: 1px solid var(--portal-nav-border);
      background: var(--portal-sidebar);
      padding: 8px;
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"].is-mobile-open .portal-nav-scroll-wrapper {
      display: block;
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"] .portal-nav-scroll-track {
      flex-direction: column;
      align-items: stretch;
      overflow-x: visible;
      white-space: normal;
      gap: 4px;
      padding: 0;
    }
    .portal-dashboard .portal-sidebar[data-mobile-style="toggle"] .portal-menu-item {
      width: 100%;
      justify-content: space-between;
      border-radius: var(--portal-radius-sm);
      border: none;
      background: transparent;
      box-shadow: none;
      padding: 11px 14px;
    }

    /* Mobile Footer Actions (Concierge & Logout) */
    .portal-mobile-footer-strip {
      display: flex;
      flex-direction: column;
      gap: 16px;
      margin-top: 28px;
    }
    .portal-mobile-concierge-card {
      background: #FFFFFF;
      border: 1px solid var(--portal-border);
      border-radius: var(--portal-radius);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      text-align: center;
      align-items: center;
      box-shadow: var(--portal-shadow-sm);
    }
  }

  @media (max-width: 640px) {
    .portal-dashboard {
      padding: 14px 12px 48px;
    }
    .portal-hero-banner {
      padding: 18px 16px;
      margin-bottom: 16px;
      flex-direction: column;
      align-items: flex-start;
      gap: 16px;
    }
    .portal-hero-title {
      font-size: 25px;
    }
    .portal-hero-stats {
      width: 100%;
      justify-content: flex-start;
    }
    .portal-metrics-grid {
      grid-template-columns: repeat(2, 1fr) !important;
      gap: 10px !important;
      margin-bottom: 20px !important;
    }
    .portal-metric-card {
      padding: 14px 15px !important;
    }
    .portal-metric-val {
      font-size: 22px !important;
    }
    .portal-metric-label {
      font-size: 10px !important;
    }
    .portal-panel {
      padding: 20px 16px !important;
      border-radius: var(--portal-radius) !important;
    }
    .portal-pane-title {
      font-size: 23px !important;
    }
    .portal-order-card {
      padding: 16px 16px !important;
    }
    .portal-order-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
    }
    .portal-order-price {
      font-size: 20px !important;
    }
  }

  @media (max-width: 380px) {
    .portal-metrics-grid {
      grid-template-columns: 1fr !important;
    }
    .portal-menu-item {
      padding: 8px 15px;
      font-size: 13px;
    }
  }

  /* Main Display Panel */
  .portal-dashboard .portal-panel {
    background: var(--portal-card-bg);
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-lg);
    padding: 36px 36px;
    box-shadow: var(--portal-shadow);
  }
  @media (max-width: 640px) {
    .portal-dashboard .portal-panel { padding: 24px 18px; }
  }

  .portal-dashboard .portal-panel-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: nowrap;
    gap: 16px;
    margin-bottom: 8px;
  }
  .portal-dashboard .portal-panel-header > div:first-child {
    flex: 1 1 auto;
    min-width: 0;
  }
  .portal-dashboard .portal-panel-header > .portal-button,
  .portal-dashboard .portal-panel-header > .portal-button-secondary,
  .portal-dashboard .portal-panel-header > button,
  .portal-dashboard .portal-panel-header > a {
    flex: 0 0 auto;
    width: auto;
    white-space: nowrap;
    margin-left: auto;
  }
  @media (max-width: 560px) {
    .portal-dashboard .portal-panel-header {
      flex-wrap: wrap;
    }
    .portal-dashboard .portal-panel-header > .portal-button,
    .portal-dashboard .portal-panel-header > .portal-button-secondary,
    .portal-dashboard .portal-panel-header > button,
    .portal-dashboard .portal-panel-header > a {
      margin-left: 0;
    }
  }
  .portal-dashboard .portal-pane-title {
    font-family: var(--portal-heading-font);
    font-size: var(--portal-heading-size);
    font-weight: 400;
    color: var(--portal-heading);
    margin: 0;
    line-height: 1.2;
    letter-spacing: 0.02em;
  }
  .portal-dashboard .portal-pane-subtitle {
    color: var(--portal-text);
    opacity: 0.8;
    font-size: var(--portal-body-size);
    margin: 4px 0 0;
    font-family: var(--portal-font-family);
  }
  .portal-dashboard .portal-divider {
    border: 0;
    border-bottom: 1px solid var(--portal-border);
    background: transparent;
    height: 0;
    margin: 20px 0 28px;
  }

  /* Metric Stat Cards Grid */
  .portal-dashboard .portal-metrics-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 16px;
    margin-bottom: 28px;
  }
  .portal-dashboard .portal-metric-card {
    background: var(--portal-foreground);
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius);
    padding: 18px 20px;
    min-height: 112px;
    position: relative;
    overflow: hidden;
    color: var(--portal-foreground-text);
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }
  @media (max-width: 640px) {
    .portal-dashboard .portal-metric-card { min-height: auto; }
  }
  .portal-dashboard .portal-metric-card:hover {
    transform: translateY(-2px);
    box-shadow: var(--portal-shadow);
  }
  .portal-dashboard .portal-metric-label {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--portal-label);
    margin-bottom: 6px;
    font-family: var(--portal-font-family);
  }
  .portal-dashboard .portal-metric-val {
    font-family: var(--portal-heading-font);
    font-size: 30px;
    font-weight: 400;
    color: var(--portal-foreground-text);
    line-height: 1.15;
  }
  .portal-dashboard .portal-metric-sub {
    font-size: 12px;
    color: var(--portal-text-muted);
    margin-top: 4px;
  }

  /* Folio Profile Fields */
  .portal-dashboard .portal-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }
  @media (max-width: 600px) {
    .portal-dashboard .portal-fields { grid-template-columns: 1fr; }
  }
  .portal-dashboard .portal-field-box {
    background: var(--portal-foreground);
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    padding: 16px 18px;
    min-height: 78px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    transition: border-color 0.15s ease;
  }
  .portal-dashboard .portal-field-box label {
    display: block;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.35;
    min-height: 16px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--portal-label);
    margin: 0 0 5px 0;
    padding: 0;
  }
  .portal-dashboard .portal-field-val {
    font-size: var(--portal-body-size);
    font-weight: 500;
    line-height: 1.4;
    min-height: 22px;
    color: var(--portal-foreground-text);
    word-break: break-word;
    font-family: var(--portal-font-family);
  }
  .portal-span-2 { grid-column: 1 / -1; }

  /* Order Folio Cards */
  .portal-dashboard .portal-order-card {
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius);
    padding: 22px 24px;
    background: var(--portal-foreground);
    color: var(--portal-foreground-text);
    margin-bottom: 20px;
    box-shadow: var(--portal-shadow-sm);
    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .portal-dashboard .portal-order-card:hover {
    border-color: var(--portal-primary);
    box-shadow: var(--portal-shadow);
  }
  .portal-dashboard .portal-order-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 10px;
  }
  .portal-dashboard .portal-order-name {
    font-family: var(--portal-heading-font);
    font-size: 22px;
    font-weight: 400;
    color: var(--portal-heading);
    letter-spacing: 0.02em;
  }
  .portal-dashboard .portal-order-meta {
    font-size: 14px;
    color: var(--portal-text-muted);
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }
  .portal-dashboard .portal-order-price {
    font-family: var(--portal-heading-font);
    font-size: 22px;
    font-weight: 400;
    color: var(--portal-primary);
  }
  .portal-status-pill {
    padding: 4px 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    text-transform: capitalize;
    letter-spacing: 0.04em;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .portal-status-pill.fulfilled {
    background: #ECFDF5;
    color: #065F46;
    border: 1px solid #A7F3D0;
  }
  .portal-status-pill.unfulfilled {
    background: #FFFBEB;
    color: #92400E;
    border: 1px solid #FDE68A;
  }
  .portal-status-pill.paid {
    background: #F0FDF4;
    color: #166534;
    border: 1px solid #BBF7D0;
  }

  /* Line Items Container */
  .portal-order-items {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px dashed var(--portal-border);
    font-size: 15px;
  }
  .portal-line-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 6px 0;
    color: var(--portal-text);
  }
  .portal-line-item-title {
    font-family: var(--portal-font-editorial);
    font-size: 17px;
    font-weight: 500;
  }

  /* In-App Invoice View (Exact Shopify Default Invoice Template) */
  .portal-order-invoice-detail {
    margin-top: 8px;
    display: none;
  }
  .portal-order-invoice-detail.is-active {
    display: block !important;
  }
  .portal-invoice-nav-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20px;
    flex-wrap: wrap;
    gap: 10px;
  }
  .portal-invoice-paper {
    background: #FFFFFF;
    border: 1px solid #E1E3E5;
    border-radius: 4px;
    padding: 40px 44px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
    color: #222222;
    position: relative;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
    font-size: 14px;
    line-height: 1.5;
    max-width: 820px;
    margin: 0 auto;
  }
  .portal-invoice-paper,
  .portal-invoice-paper * {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
    box-sizing: border-box;
  }
  @media (max-width: 640px) {
    .portal-invoice-paper {
      padding: 24px 18px;
    }
  }
  .shopify-inv-columns {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 24px;
    flex-wrap: wrap;
  }
  .shopify-inv-title {
    font-size: 28px !important;
    font-weight: 700 !important;
    color: #111111 !important;
    margin: 0 !important;
    line-height: 1.2 !important;
    letter-spacing: -0.01em !important;
  }
  .shopify-inv-order-meta {
    text-align: right;
    margin: 0;
    font-size: 14px;
    line-height: 1.55;
    color: #222222;
  }
  .shopify-inv-order-meta strong {
    font-weight: 600;
    color: #111111;
  }
  .shopify-inv-addresses {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 24px;
    margin-top: 24px;
  }
  @media (max-width: 640px) {
    .shopify-inv-addresses {
      grid-template-columns: 1fr;
      gap: 16px;
    }
    .shopify-inv-order-meta {
      text-align: left;
    }
  }
  .shopify-inv-address {
    font-size: 13.5px;
    line-height: 1.55;
    color: #222222;
    word-break: break-word;
  }
  .shopify-inv-address strong {
    display: block;
    font-size: 13.5px;
    font-weight: 700;
    color: #111111;
    margin-bottom: 4px;
  }
  .shopify-inv-hr {
    border: 0;
    border-top: 1px solid #E5E5E5;
    margin: 24px 0;
    height: 0;
    background: transparent;
  }
  .shopify-inv-section-title {
    font-size: 16px !important;
    font-weight: 600 !important;
    color: #111111 !important;
    margin: 0 0 12px 0 !important;
    line-height: 1.3 !important;
    letter-spacing: 0 !important;
  }
  .shopify-inv-table-wrap {
    overflow-x: auto;
    margin: 0 0 24px 0;
  }
  table.shopify-inv-table.table-tabular {
    width: 100%;
    border-collapse: collapse;
    border-spacing: 0;
    margin: 0;
    text-align: left;
  }
  table.shopify-inv-table.table-tabular th {
    background: transparent;
    border-top: none;
    border-bottom: 1.5px solid #222222;
    padding: 8px 10px 10px 0;
    font-size: 13px;
    font-weight: 600;
    color: #111111;
    text-transform: none;
    letter-spacing: 0;
    vertical-align: bottom;
  }
  table.shopify-inv-table.table-tabular th:last-child,
  table.shopify-inv-table.table-tabular td:last-child {
    padding-right: 0;
    text-align: right;
  }
  table.shopify-inv-table.table-tabular td {
    padding: 12px 10px 12px 0;
    border-bottom: 1px solid #E5E5E5;
    font-size: 14px;
    color: #222222;
    vertical-align: top;
  }
  .shopify-inv-item-title {
    font-size: 14px;
    font-weight: 500;
    color: #111111;
    line-height: 1.4;
  }
  .shopify-inv-subdued,
  .subduedText {
    color: #666666;
    font-size: 12.5px;
    line-height: 1.45;
  }
  .shopify-inv-summary-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 28px;
    margin-top: 8px;
  }
  .shopify-inv-notes-col {
    flex: 1 1 46%;
    min-width: 200px;
    font-size: 13.5px;
    color: #222222;
    line-height: 1.55;
  }
  .shopify-inv-totals-col {
    flex: 1 1 48%;
    max-width: 340px;
    margin-left: auto;
  }
  @media (max-width: 640px) {
    .shopify-inv-summary-row {
      flex-direction: column;
      gap: 20px;
    }
    .shopify-inv-totals-col {
      width: 100%;
      max-width: 100%;
      margin-left: 0;
    }
  }
  .shopify-inv-sub-title {
    font-size: 14px !important;
    font-weight: 600 !important;
    color: #111111 !important;
    margin: 0 0 6px 0 !important;
    line-height: 1.3 !important;
  }
  .shopify-inv-note-text {
    margin: 0 0 14px 0;
    font-size: 13.5px;
    color: #333333;
    line-height: 1.5;
  }
  table.shopify-inv-totals-table {
    width: 100%;
    border-collapse: collapse;
    margin: 0;
  }
  table.shopify-inv-totals-table td {
    padding: 4px 0;
    font-size: 13.5px;
    color: #222222;
    vertical-align: top;
    border: none;
  }
  table.shopify-inv-totals-table td:first-child {
    text-align: left;
    padding-right: 16px;
    color: #444444;
  }
  table.shopify-inv-totals-table td:last-child {
    text-align: right;
    white-space: nowrap;
    color: #111111;
  }
  table.shopify-inv-totals-table tr.shopify-inv-total-line td {
    border-top: 1.5px solid #222222;
    padding-top: 10px;
    padding-bottom: 6px;
    margin-top: 6px;
    font-size: 15px;
    font-weight: 700;
    color: #111111;
  }
  table.shopify-inv-totals-table tr.shopify-inv-paid-line td {
    padding-top: 4px;
    font-size: 13.5px;
    color: #444444;
  }
  .shopify-inv-footer {
    border-top: 1px solid #E5E5E5;
    margin-top: 32px;
    padding-top: 16px;
    text-align: center;
    font-size: 13px;
    color: #666666;
    line-height: 1.5;
  }
  .shopify-inv-footer a,
  .shopify-inv-footer u {
    color: #222222;
    text-decoration: underline;
  }

  /* In-App Shopify-Default Style Courier Tracking & Order Status Screen */
  .portal-order-track-detail {
    margin-top: 8px;
    display: none;
  }
  .portal-order-track-detail.is-active {
    display: block !important;
    animation: portalTabFade 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  .portal-track-topbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 18px;
  }
  .portal-track-hero-card {
    background: #FFFFFF;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius);
    padding: 20px 24px;
    margin-bottom: 18px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 14px;
    box-shadow: var(--portal-shadow-sm);
  }
  .portal-track-hero-left {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .portal-track-check-badge {
    width: 46px;
    height: 46px;
    border-radius: 50%;
    background: var(--portal-primary-light, rgba(53, 94, 89, 0.1));
    border: 2px solid var(--portal-primary);
    color: var(--portal-primary);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .portal-track-check-badge.is-delivered {
    background: #ECFDF5;
    border-color: #10B981;
    color: #059669;
  }
  .portal-track-check-badge.is-cancelled {
    background: #FEF2F2;
    border-color: #EF4444;
    color: #DC2626;
  }
  .portal-track-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
    gap: 20px;
    align-items: start;
  }
  @media (max-width: 860px) {
    .portal-track-grid {
      grid-template-columns: 1fr;
    }
  }
  .portal-track-col {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
  }
  .portal-track-card {
    background: #FFFFFF;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius);
    padding: 22px 24px;
    box-shadow: var(--portal-shadow-sm);
  }
  @media (max-width: 640px) {
    .portal-track-card,
    .portal-track-hero-card {
      padding: 16px;
    }
  }
  .portal-track-card-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 14px;
  }
  .portal-track-card-title {
    font-family: var(--portal-heading-font);
    font-size: 21px;
    font-weight: 400;
    color: var(--portal-text);
    margin: 0;
    line-height: 1.25;
  }
  .portal-track-status-sub {
    font-size: 13.5px;
    color: var(--portal-text-muted);
    margin: 4px 0 0;
    line-height: 1.5;
  }
  /* 4-Step Shopify Default Progress Stepper */
  .portal-track-stepper {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    position: relative;
    margin: 22px 0 6px;
  }
  .portal-track-step {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    z-index: 1;
  }
  .portal-track-step::before,
  .portal-track-step::after {
    content: "";
    position: absolute;
    top: 15px;
    height: 3px;
    width: 50%;
    background: #E2E8F0;
    z-index: -1;
    transition: background 0.25s ease;
  }
  .portal-track-step::before {
    left: 0;
  }
  .portal-track-step::after {
    right: 0;
  }
  .portal-track-step:first-child::before,
  .portal-track-step:last-child::after {
    display: none;
  }
  .portal-track-step.is-done::before,
  .portal-track-step.is-done::after,
  .portal-track-step.is-current::before {
    background: var(--portal-primary);
  }
  .portal-track-step-dot {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: #FFFFFF;
    border: 2px solid #CBD5E1;
    color: #94A3B8;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 700;
    margin-bottom: 8px;
    transition: all 0.25s ease;
  }
  .portal-track-step.is-done .portal-track-step-dot {
    background: var(--portal-primary);
    border-color: var(--portal-primary);
    color: #FFFFFF;
  }
  .portal-track-step.is-current .portal-track-step-dot {
    background: var(--portal-primary);
    border-color: var(--portal-primary);
    color: #FFFFFF;
    box-shadow: 0 0 0 5px rgba(53, 94, 89, 0.18);
  }
  .portal-track-step-label {
    font-size: 12.5px;
    font-weight: 600;
    color: #64748B;
    line-height: 1.25;
  }
  .portal-track-step.is-done .portal-track-step-label,
  .portal-track-step.is-current .portal-track-step-label {
    color: var(--portal-text);
  }
  .portal-track-step-date {
    font-size: 11px;
    color: var(--portal-text-muted);
    margin-top: 2px;
  }
  @media (max-width: 520px) {
    .portal-track-stepper {
      grid-template-columns: 1fr;
      gap: 0;
      margin: 16px 0 4px;
    }
    .portal-track-step {
      flex-direction: row;
      align-items: flex-start;
      text-align: left;
      gap: 12px;
      padding-bottom: 16px;
    }
    .portal-track-step:last-child {
      padding-bottom: 0;
    }
    .portal-track-step::before {
      display: none !important;
    }
    .portal-track-step::after {
      top: 32px;
      left: 14px;
      right: auto;
      width: 3px;
      height: calc(100% - 28px);
    }
    .portal-track-step-dot {
      margin-bottom: 0;
      flex-shrink: 0;
    }
  }
  /* Carrier & Shipment Info Box */
  .portal-track-shipment-box {
    background: #FAF7F2;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    padding: 16px 18px;
    margin-bottom: 14px;
  }
  .portal-track-shipment-box:last-child {
    margin-bottom: 0;
  }
  .portal-track-shipment-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--portal-border);
  }
  .portal-track-number-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: #FFFFFF;
    border: 1px solid var(--portal-border);
    border-radius: 8px;
    padding: 6px 10px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13px;
    font-weight: 600;
    color: var(--portal-text);
    word-break: break-all;
  }
  .portal-track-copy-btn {
    background: #F8FAFC;
    border: 1px solid var(--portal-border);
    border-radius: 6px;
    padding: 3px 9px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--portal-primary);
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
  }
  .portal-track-copy-btn:hover {
    background: var(--portal-primary);
    color: #FFFFFF;
    border-color: var(--portal-primary);
  }
  /* Carrier Scan Timeline */
  .portal-track-timeline {
    position: relative;
    margin: 14px 0 0;
    padding: 0;
    list-style: none;
  }
  .portal-track-event {
    position: relative;
    padding-left: 26px;
    padding-bottom: 18px;
  }
  .portal-track-event:last-child {
    padding-bottom: 0;
  }
  .portal-track-event::before {
    content: "";
    position: absolute;
    left: 5px;
    top: 6px;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: #CBD5E1;
    border: 2px solid #FFFFFF;
    box-shadow: 0 0 0 1px #CBD5E1;
    z-index: 1;
  }
  .portal-track-event.is-latest::before {
    background: var(--portal-primary);
    box-shadow: 0 0 0 3px rgba(53, 94, 89, 0.22);
  }
  .portal-track-event::after {
    content: "";
    position: absolute;
    left: 10px;
    top: 19px;
    bottom: -4px;
    width: 2px;
    background: #E2E8F0;
  }
  .portal-track-event:last-child::after {
    display: none;
  }
  .portal-track-event-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--portal-text);
    line-height: 1.35;
  }
  .portal-track-event-msg {
    font-size: 13px;
    color: #475569;
    margin-top: 2px;
    line-height: 1.45;
  }
  .portal-track-event-meta {
    font-size: 12px;
    color: var(--portal-text-muted);
    margin-top: 3px;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .portal-track-sync-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--portal-text-muted);
    background: #F8FAFC;
    border: 1px solid var(--portal-border);
    border-radius: 999px;
    padding: 3px 10px;
  }
  /* Order Details 2x2 Grid (Shopify Default Style) */
  .portal-track-details-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px 20px;
  }
  @media (max-width: 560px) {
    .portal-track-details-grid {
      grid-template-columns: 1fr;
    }
  }
  .portal-track-detail-label {
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--portal-gold-dark);
    margin-bottom: 5px;
  }
  .portal-track-detail-val {
    font-size: 13.5px;
    color: var(--portal-text);
    line-height: 1.55;
    word-break: break-word;
  }
  /* Order Summary Sidebar with Shopify-style Thumbnail + Qty Badge */
  .portal-track-summary-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 0;
    border-bottom: 1px solid var(--portal-border-light);
  }
  .portal-track-summary-item:last-of-type {
    border-bottom: none;
  }
  .portal-track-thumb-wrap {
    position: relative;
    width: 56px;
    height: 56px;
    border-radius: 8px;
    border: 1px solid var(--portal-border);
    background: #FAF7F2;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .portal-track-thumb-wrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 7px;
  }
  .portal-track-qty-badge {
    position: absolute;
    top: -7px;
    right: -7px;
    min-width: 21px;
    height: 21px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--portal-primary);
    color: #FFFFFF;
    font-size: 11px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 5px rgba(0,0,0,0.18);
  }
  .portal-track-summary-totals {
    margin-top: 14px;
    padding-top: 14px;
    border-top: 1px solid var(--portal-border);
  }
  .portal-track-summary-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13.5px;
    color: var(--portal-text-muted);
    margin-bottom: 7px;
  }
  .portal-track-summary-grand {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--portal-gold-border);
    font-weight: 700;
    color: var(--portal-text);
  }

  @media print {
    @page {
      size: portrait;
      margin: 10mm 12mm;
    }
    html, body {
      background: #FFFFFF !important;
      color: #000000 !important;
      margin: 0 !important;
      padding: 0 !important;
      height: auto !important;
      min-height: 0 !important;
    }
    /* Hide ALL theme and page elements */
    header, footer, nav, aside,
    .header, .footer, .announcement-bar,
    #shopify-section-header, #shopify-section-footer, .shopify-section,
    .portal-sidebar, #portal-sidebar,
    .portal-hero-banner,
    .portal-nav-menu,
    .portal-nav-scroll-wrapper,
    .portal-sidebar-profile,
    .portal-sidebar-logout,
    .portal-mobile-nav,
    .portal-mobile-footer-strip,
    .portal-panel-header,
    .portal-divider,
    .portal-order-card,
    .portal-order-track-detail,
    .portal-invoice-nav-bar,
    .portal-btn-sm,
    .portal-button,
    .portal-button-secondary {
      display: none !important;
      visibility: hidden !important;
    }
    #portal-portal-container,
    .portal-dashboard,
    .portal-layout,
    .portal-main-pane,
    .portal-main-content,
    .portal-panel,
    #portal-orders-list-view {
      display: block !important;
      margin: 0 !important;
      padding: 0 !important;
      border: none !important;
      background: transparent !important;
      box-shadow: none !important;
      max-width: 100% !important;
      width: 100% !important;
    }
    .portal-order-invoice-detail {
      display: none !important;
    }
    .portal-order-invoice-detail.is-active {
      display: block !important;
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
    }
    body.portal-printing-invoice * {
      visibility: hidden;
    }
    body.portal-printing-invoice .portal-order-invoice-detail.is-active,
    body.portal-printing-invoice .portal-order-invoice-detail.is-active * {
      visibility: visible;
    }
    body.portal-printing-invoice .portal-order-invoice-detail.is-active {
      position: absolute;
      left: 0;
      top: 0;
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    body.portal-printing-invoice .portal-invoice-nav-bar,
    body.portal-printing-invoice .portal-invoice-nav-bar * {
      display: none !important;
      visibility: hidden !important;
    }
    .portal-invoice-paper {
      box-shadow: none !important;
      border: none !important;
      border-radius: 0 !important;
      padding: 0 !important;
      margin: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      background: #FFFFFF !important;
      color: #000000 !important;
    }
    .shopify-inv-addresses {
      grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
      gap: 16px !important;
      margin-top: 18px !important;
    }
    .shopify-inv-hr {
      margin: 16px 0 !important;
      border-top-color: #CCCCCC !important;
    }
    table.shopify-inv-table.table-tabular th {
      border-bottom: 1.5px solid #000000 !important;
      padding: 6px 8px 8px 0 !important;
      font-size: 12px !important;
    }
    table.shopify-inv-table.table-tabular td {
      padding: 8px 8px 8px 0 !important;
      font-size: 12.5px !important;
      border-bottom: 1px solid #E5E5E5 !important;
    }
    .shopify-inv-summary-row {
      flex-direction: row !important;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .shopify-inv-footer {
      margin-top: 20px !important;
      padding-top: 12px !important;
      page-break-inside: avoid;
      break-inside: avoid;
    }
  }

  /* Buttons */
  .portal-dashboard .portal-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: var(--portal-btn-bg);
    color: var(--portal-btn-text);
    text-decoration: none;
    padding: 12px 24px;
    border-radius: var(--portal-radius-sm);
    font-size: 15px;
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: 0.03em;
    border: none;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14);
    transition: all 0.2s ease;
  }
  .portal-dashboard .portal-button:hover {
    background: var(--portal-btn-hover);
    color: var(--portal-btn-text);
    transform: translateY(-1px);
    box-shadow: 0 6px 16px rgba(15, 23, 42, 0.2);
  }
  .portal-dashboard .portal-button-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: var(--portal-secondary-bg);
    color: var(--portal-secondary-text);
    text-decoration: none;
    padding: 10px 20px;
    border-radius: var(--portal-radius-sm);
    font-size: 14px;
    font-weight: 500;
    line-height: 1;
    border: 1px solid var(--portal-border);
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .portal-dashboard .portal-button-secondary:hover {
    background: var(--portal-foreground);
    border-color: var(--portal-primary);
    color: var(--portal-primary);
  }
  .portal-dashboard .portal-btn-sm {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    font-size: 13px;
    border-radius: var(--portal-radius-sm);
    border: 1px solid var(--portal-border);
    background: var(--portal-secondary-bg);
    color: var(--portal-secondary-text);
    cursor: pointer;
    text-decoration: none;
    font-weight: 500;
    transition: all 0.15s;
  }
  .portal-dashboard .portal-btn-sm:hover {
    background: var(--portal-foreground);
    border-color: var(--portal-primary);
  }
  .portal-dashboard .portal-btn-danger {
    color: #DC2626 !important;
    border-color: #FECACA !important;
  }
  .portal-dashboard .portal-btn-danger:hover {
    background: #FEF2F2 !important;
  }

  /* Form Grid & Inputs */
  .portal-dashboard .portal-form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    align-items: stretch;
  }
  @media (max-width: 600px) {
    .portal-dashboard .portal-form-grid { grid-template-columns: 1fr; }
  }
  .portal-dashboard .portal-form-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .portal-dashboard .portal-form-group > label:not(.portal-checkbox-label) {
    display: flex;
    align-items: flex-end;
    flex: 1 0 auto;
    margin: 0;
    padding: 0;
    min-height: 18px;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.35;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--portal-label);
  }
  .portal-dashboard .portal-form-group label.portal-checkbox-label {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 0;
    cursor: pointer;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.4;
    text-transform: none;
    letter-spacing: normal;
    color: var(--portal-foreground-text);
  }
  .portal-dashboard .portal-form-group label.portal-checkbox-label input[type="checkbox"] {
    width: 16px;
    height: 16px;
    min-height: 16px;
    margin: 0;
    flex-shrink: 0;
    accent-color: var(--portal-primary);
    cursor: pointer;
  }
  .portal-dashboard .portal-input,
  .portal-dashboard input.portal-input,
  .portal-dashboard select.portal-input {
    box-sizing: border-box;
    width: 100%;
    height: var(--portal-input-height, 46px);
    min-height: var(--portal-input-height, 46px);
    max-height: var(--portal-input-height, 46px);
    margin: 0;
    padding: 0 15px;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    font-size: 15px;
    line-height: 1.4;
    vertical-align: middle;
    background-color: var(--portal-input-bg);
    color: var(--portal-foreground-text);
    -webkit-appearance: none;
    appearance: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .portal-dashboard textarea.portal-input {
    height: auto;
    min-height: calc(var(--portal-input-height, 46px) * 2);
    max-height: none;
    padding: 12px 15px;
  }
  .portal-dashboard select.portal-input {
    padding: 0 36px 0 15px;
    background-image: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='12'%20height='12'%20viewBox='0%200%2012%2012'%20fill='none'%3E%3Cpath%20d='M2.5%204.5L6%208L9.5%204.5'%20stroke='%2364748B'%20stroke-width='1.5'%20stroke-linecap='round'%20stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 12px center;
    background-size: 12px 12px;
    cursor: pointer;
  }
  .portal-dashboard .portal-input:focus {
    outline: none;
    border-color: var(--portal-primary);
    box-shadow: 0 0 0 3px rgba(53, 94, 89, 0.12);
  }
  .portal-help-text {
    font-size: 12px;
    color: var(--portal-text-muted);
  }
  .portal-form-actions {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-top: 24px;
  }

  .portal-dashboard .portal-phone-group {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
  }
  .portal-dashboard .portal-phone-group .portal-country-code-select {
    width: 138px;
    min-width: 120px;
    flex: 0 0 138px;
    padding: 0 30px 0 12px;
    background-position: right 10px center;
    cursor: pointer;
  }
  .portal-dashboard .portal-phone-group .portal-phone-input {
    width: auto;
    flex: 1 1 auto;
    min-width: 0;
  }

  /* Alerts - Automatically visible for 2 seconds then smoothly hidden */
  .portal-alert {
    padding: 15px 20px;
    border-radius: var(--portal-radius-sm);
    margin-bottom: 24px;
    font-size: 15px;
    display: flex;
    align-items: center;
    gap: 12px;
    max-height: 200px;
    overflow: hidden;
    animation: portalAlertAutoDismiss 2.35s ease forwards;
  }
  @keyframes portalAlertAutoDismiss {
    0%, 85% {
      opacity: 1;
      transform: translateY(0);
      max-height: 200px;
      margin-bottom: 24px;
      padding-top: 15px;
      padding-bottom: 15px;
    }
    100% {
      opacity: 0;
      transform: translateY(-6px);
      max-height: 0;
      margin-bottom: 0;
      padding-top: 0;
      padding-bottom: 0;
      border-width: 0;
      pointer-events: none;
    }
  }
  .portal-alert-success {
    background: #ECFDF5;
    border: 1px solid #A7F3D0;
    color: #065F46;
  }
  .portal-alert-error {
    background: #FEF2F2;
    border: 1px solid #FECACA;
    color: #991B1B;
  }

  /* Seamless Circle Content (no excessive top spacing) */
  #portal-circle-container,
  #portal-circle-container .rte,
  #portal-circle-fetched-content {
    margin-top: 0 !important;
    padding-top: 0 !important;
  }
  #portal-circle-container .rte > *:first-child,
  #portal-circle-fetched-content > *:first-child,
  #portal-circle-fetched-content .section:first-child,
  #portal-circle-fetched-content .shopify-section:first-child {
    margin-top: 0 !important;
    padding-top: 0 !important;
  }

  .portal-spinner {
    display: inline-block;
    width: 28px;
    height: 28px;
    border: 3px solid #E2E8F0;
    border-top-color: var(--portal-primary);
    border-radius: 50%;
    animation: portal-spin 0.8s linear infinite;
  }
  @keyframes portal-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
</style>

<div class="portal-page-outer">
<section class="portal-dashboard">
  <!-- Customer Portal Hero Banner -->
  <div class="portal-hero-banner" id="portal-hero-banner">
    <div class="portal-hero-watermark" aria-hidden="true">
      <span class="portal-hero-watermark-text" id="portal-hero-watermark-text">{{ shop.name | escape }}</span>
    </div>
    <div>
      {% if customer %}
        <h1 class="portal-hero-title">${welcome}, {{ customer.first_name | default: customer.email | escape }}</h1>
      {% else %}
        <h1 class="portal-hero-title">${title}</h1>
      {% endif %}
    </div>

    {% if customer %}
      <div class="portal-hero-stats">
        <div class="portal-avatar-circle" title="{{ customer.name | escape }}">
          {{ customer.first_name | slice: 0 | upcase }}{{ customer.last_name | slice: 0 | upcase }}
        </div>
      </div>
    {% endif %}
  </div>

  ${successMessage ? `<div class="portal-alert portal-alert-success" role="status"><i class="fi fi-rr-check" aria-hidden="true"></i> <span>${escapeHtml(successMessage)}</span></div>` : ""}
  ${errorMessage ? `<div class="portal-alert portal-alert-error" role="alert"><i class="fi fi-rr-exclamation" aria-hidden="true"></i> <span>${escapeHtml(errorMessage)}</span></div>` : ""}
  ${successMessage || errorMessage ? `<script>
    (function() {
      try {
        var u = new URL(window.location.href);
        if (u.searchParams.has("success") || u.searchParams.has("error")) {
          u.searchParams.delete("success");
          u.searchParams.delete("error");
          window.history.replaceState(window.history.state, "", u.toString());
        }
      } catch(e) {}
      setTimeout(function() {
        document.querySelectorAll(".portal-alert").forEach(function(el) {
          el.style.display = "none";
          if (el.parentNode) el.parentNode.removeChild(el);
        });
      }, 2350);
    })();
  </script>` : ""}

  <div class="portal-layout">
    <!-- Left Navigation Sidebar -->
    <aside class="portal-sidebar" id="portal-sidebar-nav" data-mobile-style="${mobileNavStyle}">
      <button type="button" class="portal-mobile-toggle-btn" id="portal-mobile-toggle-btn" style="display:none;" aria-expanded="false" onclick="var sb=document.getElementById('portal-sidebar-nav'); if(sb){ var open=sb.classList.toggle('is-mobile-open'); this.setAttribute('aria-expanded', open ? 'true' : 'false'); }">
        <span style="display:inline-flex; align-items:center; gap:8px;">
          <span id="portal-mobile-toggle-icon">${activeMenuIcon}</span>
          <span id="portal-mobile-toggle-label">${activeMenuLabel}</span>
        </span>
        <span class="portal-mobile-toggle-chevron"><i class="fi fi-rr-angle-small-down" aria-hidden="true"></i></span>
      </button>
      {% if customer %}
        <div class="portal-sidebar-profile">
          <div class="portal-avatar-circle" style="width:40px; height:40px; font-size:17px;">
            {{ customer.first_name | slice: 0 | upcase }}{{ customer.last_name | slice: 0 | upcase }}
          </div>
          <div style="min-width:0;">
            <div class="portal-sidebar-name">{{ customer.first_name | default: "Valued" | escape }} {{ customer.last_name | default: "Client" | escape }}</div>
            <div class="portal-sidebar-email">{{ customer.email | escape }}</div>
          </div>
        </div>
      {% endif %}

      <div class="portal-nav-scroll-wrapper">
        <nav class="portal-nav-scroll-track" aria-label="Account Navigation">
          ${menuHtml}
        </nav>
      </div>

      <div class="portal-sidebar-logout">
        <a href="{{ market_prefix }}/account/logout" class="portal-logout-link">
          <i class="fi fi-rr-sign-out-alt" aria-hidden="true"></i> <span>Sign out of account</span>
        </a>
      </div>
    </aside>

    <!-- Main Content Area -->
    <main class="portal-main-pane">
      {% unless customer %}
        <div class="portal-panel" style="text-align:center; padding:56px 24px;">
          <div style="font-size:44px; margin-bottom:16px; color:var(--portal-primary);"><i class="fi fi-rr-sparkles" aria-hidden="true"></i></div>
          <h2 class="portal-pane-title">Sign in Required</h2>
          <p class="portal-pane-subtitle" style="max-width:440px; margin:8px auto 24px;">
            Please sign in to view your orders, saved shipping addresses, and account details.
          </p>
          <div>
            <a class="portal-button" href="{{ market_prefix }}/account/login?return_to={{ localized_proxy_path | url_encode }}">Sign In to Your Account</a>
          </div>
        </div>
      {% else %}
        <!-- 1. Orders History Tab Panel -->
        <div class="portal-tab-panel" id="portal-tab-panel-orders" data-tab="orders" style="${effectiveTab === 'orders' ? 'display:block;' : 'display:none;'}">
          ${ordersPanelHtml}
        </div>

        <!-- 2. Saved Shipping Addresses Tab Panel -->
        <div class="portal-tab-panel" id="portal-tab-panel-addresses" data-tab="addresses" style="${effectiveTab === 'addresses' ? 'display:block;' : 'display:none;'}">
          ${addressesPanelHtml}
        </div>

        <!-- 3. Profile Details Tab Panel -->
        <div class="portal-tab-panel" id="portal-tab-panel-details" data-tab="details" style="${effectiveTab === 'details' ? 'display:block;' : 'display:none;'}">
          ${detailsPanelHtml}
        </div>

        <!-- 4. VIP Tier Rewards Tab Panel -->
        <div class="portal-tab-panel" id="portal-tab-panel-vip-rewards" data-tab="vip-rewards" style="${effectiveTab === 'vip-rewards' ? 'display:block;' : 'display:none;'}">
          ${vipRewardsPanelHtml}
        </div>

        <!-- 5. Merchant Custom Pages CMS Panels -->
        ${customPagePanelsHtml}

        <!-- 6. Fallback Custom Tab Panels -->
        ${fallbackPanelsHtml}

        <!-- Mobile Concierge & Sign-out Strip (Visible only on mobile) -->
        <div class="portal-mobile-footer-strip">
          <div style="text-align:center; padding:8px 0 16px;">
            <a href="{{ market_prefix }}/account/logout" class="portal-logout-link" style="justify-content:center;">
              <i class="fi fi-rr-sign-out-alt" aria-hidden="true"></i> <span>Sign out of account</span>
            </a>
          </div>
        </div>
      {% endunless %}
    </main>
  </div>
</section>
</div>

${scopedCustomCss ? `<style id="portal-custom-css">
${scopedCustomCss}
</style>` : ""}

<script>
  (function() {
    try { sessionStorage.removeItem("portal_disabled"); } catch(e) {}

    // ─── COUNTRY CODE PHONE HELPERS (ALWAYS SHOW & SAVE WITH COUNTRY CODE) ───
    var PORTAL_DIAL_CODES = ["+977","+974","+973","+971","+968","+966","+965","+886","+880","+852","+353","+351","+254","+234","+94","+92","+91","+90","+86","+82","+81","+66","+65","+64","+63","+62","+61","+60","+55","+52","+49","+48","+47","+46","+45","+44","+43","+41","+39","+34","+33","+32","+31","+27","+20","+1"];
    var PORTAL_ISO_TO_DIAL = {
      IN: "+91", US: "+1", CA: "+1", GB: "+44", UK: "+44", AU: "+61", AE: "+971",
      DE: "+49", FR: "+33", IT: "+39", ES: "+34", NL: "+31", SG: "+65", JP: "+81",
      KR: "+82", CN: "+86", SA: "+966", NZ: "+64", ZA: "+27", BR: "+55", MX: "+52",
      CH: "+41", SE: "+46", NO: "+47", DK: "+45", IE: "+353", MY: "+60", ID: "+62",
      PH: "+63", TH: "+66", PK: "+92", BD: "+880", LK: "+94", NP: "+977", QA: "+974",
      KW: "+965", OM: "+968", BH: "+973", EG: "+20", NG: "+234", KE: "+254", TR: "+90",
      PL: "+48", PT: "+351", BE: "+32", AT: "+43", HK: "+852", TW: "+886"
    };
    var PORTAL_CURR_TO_DIAL = {
      INR: "+91", USD: "+1", CAD: "+1", GBP: "+44", AUD: "+61", AED: "+971",
      SGD: "+65", JPY: "+81", SAR: "+966", NZD: "+64", ZAR: "+27", EUR: "+49"
    };
    var PORTAL_NAME_TO_DIAL = {
      "india": "+91", "united states": "+1", "usa": "+1", "canada": "+1",
      "united kingdom": "+44", "uk": "+44", "australia": "+61",
      "united arab emirates": "+971", "uae": "+971", "germany": "+49",
      "france": "+33", "italy": "+39", "spain": "+34", "netherlands": "+31",
      "singapore": "+65", "japan": "+81", "south korea": "+82", "china": "+86",
      "saudi arabia": "+966", "new zealand": "+64", "south africa": "+27",
      "brazil": "+55", "mexico": "+52", "switzerland": "+41", "sweden": "+46",
      "norway": "+47", "denmark": "+45", "ireland": "+353", "malaysia": "+60",
      "indonesia": "+62", "philippines": "+63", "thailand": "+66", "pakistan": "+92",
      "bangladesh": "+880", "sri lanka": "+94", "nepal": "+977", "qatar": "+974",
      "kuwait": "+965", "oman": "+968", "bahrain": "+973", "egypt": "+20",
      "nigeria": "+234", "kenya": "+254", "turkey": "+90", "poland": "+48",
      "portugal": "+351", "belgium": "+32", "austria": "+43", "hong kong": "+852",
      "taiwan": "+886"
    };

    function getDefaultDialCode(countryAttr, currencyAttr) {
      var c = String(countryAttr || "").trim();
      if (c) {
        var upper = c.toUpperCase();
        if (PORTAL_ISO_TO_DIAL[upper]) return PORTAL_ISO_TO_DIAL[upper];
        var lower = c.toLowerCase();
        if (PORTAL_NAME_TO_DIAL[lower]) return PORTAL_NAME_TO_DIAL[lower];
      }
      var curr = String(currencyAttr || "").trim().toUpperCase();
      if (curr && PORTAL_CURR_TO_DIAL[curr]) return PORTAL_CURR_TO_DIAL[curr];
      return "+91";
    }

    function splitPhoneWithDialCode(rawPhone, fallbackDial) {
      var s = String(rawPhone || "").trim();
      if (!s || s.toLowerCase() === "not added") {
        return { dialCode: fallbackDial || "+91", localNumber: "" };
      }
      var compact = s.replace(/[\\s\\-().]/g, "");
      if (compact.indexOf("00") === 0) {
        compact = "+" + compact.slice(2);
      }
      if (compact.charAt(0) === "+") {
        for (var i = 0; i < PORTAL_DIAL_CODES.length; i++) {
          var code = PORTAL_DIAL_CODES[i];
          if (compact.indexOf(code) === 0) {
            return {
              dialCode: code,
              localNumber: compact.slice(code.length).replace(/\\D/g, "")
            };
          }
        }
        return { dialCode: fallbackDial || "+91", localNumber: compact };
      }
      return {
        dialCode: fallbackDial || "+91",
        localNumber: compact.replace(/\\D/g, "").replace(/^0+/, "")
      };
    }

    function initPortalPhoneFields() {
      // 1. Ensure all displayed phone numbers include their country code
      document.querySelectorAll(".portal-phone-display").forEach(function(el) {
        var raw = (el.textContent || "").trim();
        if (!raw || raw.toLowerCase() === "not added") return;
        var fallback = getDefaultDialCode(el.getAttribute("data-country-code"), el.getAttribute("data-currency"));
        var parts = splitPhoneWithDialCode(raw, fallback);
        if (parts.localNumber) {
          if (parts.localNumber.charAt(0) === "+") {
            el.textContent = parts.localNumber;
          } else {
            el.textContent = parts.dialCode + " " + parts.localNumber;
          }
        }
      });

      // 2. Initialize country code dropdown + local input pairs in profile & address forms
      document.querySelectorAll(".portal-phone-group").forEach(function(group) {
        var select = group.querySelector("select.portal-country-code-select");
        var input = group.querySelector("input.portal-phone-input");
        if (!select || !input) return;
        if (group.getAttribute("data-phone-init") === "1") return;
        group.setAttribute("data-phone-init", "1");

        var fallback = getDefaultDialCode(group.getAttribute("data-country-code"), group.getAttribute("data-currency"));
        var parts = splitPhoneWithDialCode(input.value, fallback);

        if (parts.dialCode) {
          var matchedOpt = Array.prototype.slice.call(select.options).some(function(opt) {
            return opt.value === parts.dialCode;
          });
          if (matchedOpt) select.value = parts.dialCode;
        }
        if (input.value && parts.localNumber && parts.localNumber.charAt(0) !== "+") {
          input.value = parts.localNumber;
        }
      });

      // 3. Keep Add Address country dropdown synced with phone country code when phone is empty
      var addrCountrySelect = document.getElementById("address_country_new");
      var addrDialSelect = document.getElementById("address_phone_country_new");
      var addrPhoneInput = document.getElementById("address_phone_new");
      if (addrCountrySelect && addrDialSelect) {
        var syncNewAddrDial = function() {
          if (addrPhoneInput && addrPhoneInput.value.trim()) return;
          if (!addrCountrySelect.value) return;
          var dial = getDefaultDialCode(addrCountrySelect.value, "");
          if (dial) addrDialSelect.value = dial;
        };
        if (!addrCountrySelect.getAttribute("data-dial-init")) {
          addrCountrySelect.setAttribute("data-dial-init", "1");
          addrCountrySelect.addEventListener("change", syncNewAddrDial);
        }
        syncNewAddrDial();
      }

      // 4. Pre-select current country in Edit Address country dropdowns
      document.querySelectorAll("select.portal-edit-country-select").forEach(function(sel) {
        if (sel.getAttribute("data-country-init") === "1") return;
        sel.setAttribute("data-country-init", "1");
        var current = (sel.getAttribute("data-current-country") || "").trim().toLowerCase().replace(/\s*&\s*/g, " and ").replace(/\s+/g, " ");
        if (!current) return;
        for (var i = 0; i < sel.options.length; i++) {
          var optVal = (sel.options[i].value || "").trim().toLowerCase().replace(/\s*&\s*/g, " and ").replace(/\s+/g, " ");
          var optText = (sel.options[i].text || "").trim().toLowerCase().replace(/\s*&\s*/g, " and ").replace(/\s+/g, " ");
          if (optVal === current || optText === current) {
            sel.selectedIndex = i;
            break;
          }
        }
      });
    }

    initPortalPhoneFields();
    document.addEventListener("DOMContentLoaded", initPortalPhoneFields);

    // Expose invoice & tracking handlers immediately upon script execution
    window.openOrderInvoice = openOrderInvoice;
    window.closeOrderInvoice = closeOrderInvoice;
    window.openOrderTracking = openOrderTracking;
    window.closeOrderTracking = closeOrderTracking;
    window.printOrderInvoiceDoc = printOrderInvoiceDoc;

    // ─── INSTANT ZERO-RELOAD SPA TAB SWITCHER ───
    function switchPortalTab(targetTab, updateHistory) {
      if (!targetTab) return false;
      var normTab = targetTab.toLowerCase().trim();
      if (normTab === "circle" || normTab.indexOf("vip") !== -1) {
        normTab = "vip-rewards";
      }

      var targetPanel = document.getElementById("portal-tab-panel-" + normTab) ||
                        document.querySelector('.portal-tab-panel[data-tab="' + normTab + '"]');

      if (!targetPanel) {
        targetPanel = document.querySelector('.portal-tab-panel[id*="' + normTab + '"]');
      }

      if (!targetPanel) return false;

      // 1. Reset any active invoice back to full orders list whenever switching or clicking tabs
      if (window.hideInvoiceDetail) {
        try { window.hideInvoiceDetail(); } catch(e) {}
      }

      // 2. Hide all tab panels
      var allPanels = document.querySelectorAll(".portal-tab-panel");
      allPanels.forEach(function(panel) {
        panel.style.display = "none";
        panel.classList.remove("is-active-tab");
      });

      // 3. Display target panel with smooth animation
      targetPanel.style.display = "block";
      void targetPanel.offsetWidth;
      targetPanel.classList.add("is-active-tab");

      // 4. Update active states on all navigation items (desktop sidebar & mobile scroller)
      var allMenuLinks = document.querySelectorAll(".portal-menu-item");
      allMenuLinks.forEach(function(link) {
        var tabAttr = link.getAttribute("data-portal-tab");
        if (!tabAttr) {
          var href = link.getAttribute("href") || "";
          var match = href.match(/[?&]tab=([^&#]+)/i);
          if (match) tabAttr = decodeURIComponent(match[1]).toLowerCase();
        }
        if (tabAttr) {
          if (tabAttr === "circle" || tabAttr.indexOf("vip") !== -1) tabAttr = "vip-rewards";
          if (tabAttr === normTab) {
            link.classList.add("is-active");
            var tIcon = document.getElementById("portal-mobile-toggle-icon");
            var tLabel = document.getElementById("portal-mobile-toggle-label");
            var iconSpan = link.querySelector(".portal-icon");
            if (tIcon && iconSpan) tIcon.innerHTML = iconSpan.innerHTML;
            if (tLabel) {
              var textSpan = link.querySelector(".portal-menu-text");
              var cleanTxt = textSpan ? (textSpan.textContent || "").trim() : "";
              if (!cleanTxt) {
                var lblClone = link.querySelector(".portal-menu-label");
                if (lblClone) {
                  cleanTxt = (lblClone.textContent || "").trim();
                }
              }
              if (cleanTxt) tLabel.textContent = cleanTxt;
            }
            var sbNav = document.getElementById("portal-sidebar-nav");
            if (sbNav && sbNav.classList.contains("is-mobile-open")) {
              sbNav.classList.remove("is-mobile-open");
              var tBtn = document.getElementById("portal-mobile-toggle-btn");
              if (tBtn) tBtn.setAttribute("aria-expanded", "false");
            }
            try {
              link.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
            } catch(e) {}
          } else {
            link.classList.remove("is-active");
          }
        }
      });

      // 5. Update browser URL & history without reloading the page
      if (updateHistory !== false) {
        try {
          var currentUrl = new URL(window.location.href);
          currentUrl.searchParams.set("tab", normTab);
          if (normTab !== "orders" && (window.location.hash.indexOf("#invoice-") === 0 || window.location.hash.indexOf("#track-") === 0)) {
            currentUrl.hash = "";
          }
          window.history.pushState({ portalTab: normTab }, "", currentUrl.toString());
        } catch(err) {
          try {
            var cleanSearch = window.location.search.replace(/[?&]tab=[^&]*/g, "");
            var sep = cleanSearch.indexOf("?") === -1 ? "?" : "&";
            var newUrl = window.location.pathname + cleanSearch + sep + "tab=" + encodeURIComponent(normTab);
            window.history.pushState({ portalTab: normTab }, "", newUrl);
          } catch(e) {}
        }
      }

      // 6. Smooth scroll on mobile to main pane
      try {
        if (window.innerWidth <= 768) {
          var mainPane = document.querySelector(".portal-main-pane");
          if (mainPane) {
            var offset = mainPane.getBoundingClientRect().top + window.pageYOffset - 70;
            window.scrollTo({ top: Math.max(0, offset), behavior: "smooth" });
          }
        }
      } catch(e) {}

      return true;
    }

    window.switchPortalTab = switchPortalTab;

    // Intercept internal navigation clicks in capture phase to prevent page reloads
    document.addEventListener("click", function(e) {
      var target = e.target;
      if (target && target.nodeType === 3) target = target.parentElement;
      if (!target || !target.closest) return;

      var link = target.closest("a.portal-menu-item, a[data-portal-tab], a[href*='tab=']");
      if (!link) return;

      // Do not intercept external links, new tabs, or logout
      if (link.target === "_blank" || link.classList.contains("portal-logout-link")) return;

      var href = link.getAttribute("href") || "";
      if (href.startsWith("http://") || href.startsWith("https://") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) {
        try {
          var parsed = new URL(href, window.location.origin);
          if (parsed.origin !== window.location.origin) return;
        } catch(err) {
          return;
        }
      }

      var tabAttr = link.getAttribute("data-portal-tab");
      if (!tabAttr) {
        var match = href.match(/[?&]tab=([^&#]+)/i);
        if (match) tabAttr = decodeURIComponent(match[1]);
      }

      if (tabAttr) {
        if (switchPortalTab(tabAttr, true)) {
          e.preventDefault();
          e.stopPropagation();
          return false;
        }
      }
    }, true);

    // Handle browser Back / Forward buttons seamlessly
    window.addEventListener("popstate", function(e) {
      var tabToRestore = null;
      if (e.state && e.state.portalTab) {
        tabToRestore = e.state.portalTab;
      } else {
        var match = window.location.search.match(/[?&]tab=([^&#]+)/i);
        if (match) tabToRestore = decodeURIComponent(match[1]);
        else tabToRestore = "orders";
      }
      if (tabToRestore) {
        switchPortalTab(tabToRestore, false);
      }
    });

    // Check initial tab sync
    try {
      var initParams = new URLSearchParams(window.location.search);
      var initTab = initParams.get("tab");
      if (initTab) {
        switchPortalTab(initTab, false);
      }
    } catch(e) {}
    // Auto-fit store name watermark inside hero banner width
    (function() {
      function fitHeroWatermark() {
        var hero = document.getElementById("portal-hero-banner");
        var wm = document.getElementById("portal-hero-watermark-text");
        if (!hero || !wm) return;
        var txtLen = (wm.textContent || "").trim().length;
        var isMob = window.innerWidth <= 768;
        var maxSize = isMob ? 36 : 72;
        var minSize = 14;
        var ls = txtLen > 18 ? "0.06em" : (txtLen > 12 ? "0.12em" : "0.18em");
        var avail = Math.max(120, hero.clientWidth - 40);
        wm.style.letterSpacing = ls;
        wm.style.fontSize = maxSize + "px";
        var measured = wm.scrollWidth;
        if (measured > avail && measured > 0) {
          wm.style.fontSize = Math.max(minSize, Math.floor((maxSize * avail) / measured)) + "px";
        }
      }
      fitHeroWatermark();
      window.addEventListener("resize", fitHeroWatermark);
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(fitHeroWatermark).catch(function() {});
      }
    })();
    // 0. Live Storefront Theme Palette Detection & Inheritance Sync
    try {
      sessionStorage.removeItem("portal_theme_tokens");
      var isInheritingTheme = ${isInheritingTheme ? "true" : "false"};
      var savedLiveSig = ${JSON.stringify(savedLiveSig)};

      function toHexColor(raw) {
        if (!raw) return "";
        var s = String(raw).trim();
        if (!s || s === "transparent" || s === "inherit" || s === "initial" || s === "none") return "";
        if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
        if (/^#[0-9a-fA-F]{3}$/.test(s)) {
          return ("#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
        }
        var m = s.match(/^(?:rgba?\\(\\s*)?(\\d{1,3})\\s*[,\\s]\\s*(\\d{1,3})\\s*[,\\s]\\s*(\\d{1,3})(?:\\s*[,/]\\s*([\\d.]+))?/i);
        if (m) {
          if (m[4] !== undefined && parseFloat(m[4]) === 0) return "";
          var h = function(n) { return Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, "0"); };
          return ("#" + h(m[1]) + h(m[2]) + h(m[3])).toUpperCase();
        }
        return "";
      }

      function hexToRgbArr(hex) {
        var c = toHexColor(hex);
        if (!c) return null;
        return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
      }

      function blendColors(hexA, hexB, w) {
        var a = hexToRgbArr(hexA);
        var b = hexToRgbArr(hexB);
        if (!a || !b) return hexA;
        var h = function(v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"); };
        return ("#" + h(a[0]*(1-w)+b[0]*w) + h(a[1]*(1-w)+b[1]*w) + h(a[2]*(1-w)+b[2]*w)).toUpperCase();
      }

      function getLum(hex) {
        var rgb = hexToRgbArr(hex);
        if (!rgb) return 1;
        var lin = function(c) { var s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
        return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
      }

      function getRatio(hexA, hexB) {
        var l1 = getLum(hexA);
        var l2 = getLum(hexB);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }

      function contrastText(bgHex) {
        return getLum(bgHex) > 0.34 ? "#111827" : "#FFFFFF";
      }

      function ensureContrast(pref, bgHex, minRatio) {
        var c = toHexColor(pref);
        if (c && getRatio(c, bgHex) >= (minRatio || 4.5)) return c;
        return getRatio("#111827", bgHex) >= getRatio("#FFFFFF", bgHex) ? "#111827" : "#FFFFFF";
      }

      var csRoot = window.getComputedStyle(document.documentElement);
      var csBody = document.body ? window.getComputedStyle(document.body) : csRoot;
      var readThemeVar = function(names) {
        for (var i = 0; i < names.length; i++) {
          var v = (csRoot.getPropertyValue(names[i]) || csBody.getPropertyValue(names[i]) || "").trim();
          var hex = toHexColor(v);
          if (hex) return hex;
        }
        return "";
      };

      var tBg = readThemeVar(["--color-background", "--color-base-background-1", "--color-bg"]) || toHexColor(csBody.backgroundColor) || "#F4F5F7";
      var tSurface = readThemeVar(["--color-base-background-2", "--color-background-secondary"]);
      var tText = readThemeVar(["--color-foreground", "--color-base-text", "--color-text"]) || toHexColor(csBody.color) || contrastText(tBg);
      var tPrimary = readThemeVar(["--color-button", "--color-base-accent-1", "--color-primary", "--color-accent"]) || "#1E4D4B";
      var tPrimaryText = readThemeVar(["--color-button-text", "--color-base-solid-button-labels", "--color-primary-text"]) || contrastText(tPrimary);
      var tSecondary = readThemeVar(["--color-secondary-button", "--color-base-accent-2"]);
      var tSecondaryText = readThemeVar(["--color-secondary-button-text", "--color-base-outline-button-labels"]);

      if (tBg || tText || tPrimary) {
        var liveSig = tBg + "|" + tText + "|" + tPrimary + "|" + tPrimaryText;

        // If tenant is inheriting store theme colors, apply live computed theme colors via a <style>
        // inserted BEFORE #portal-custom-css (never inline styles) so merchant Custom CSS always wins.
        if (isInheritingTheme) {
          var isDark = getLum(tBg) < 0.25;
          var safeText = ensureContrast(tText, tBg, 7.0);
          var card = isDark ? blendColors(tBg, "#FFFFFF", 0.05) : "#FFFFFF";
          var surfOk = tSurface && (isDark ? getLum(tSurface) <= 0.25 : getLum(tSurface) >= 0.78) && getRatio(safeText, tSurface) >= 6.0;
          var surf = surfOk ? tSurface : (isDark ? blendColors(tBg, "#FFFFFF", 0.08) : blendColors(tBg, safeText, 0.03));
          var safePrimary = tPrimary;
          if (getRatio(safePrimary, card) < 3.0 && getRatio(safePrimary, surf) < 3.0) {
            safePrimary = isDark ? "#38BDF8" : "#1E4D4B";
          }
          var safePrimaryText = ensureContrast(tPrimaryText, safePrimary, 4.5);
          var bord = blendColors(tBg, safeText, isDark ? 0.18 : 0.12);
          var lbl = blendColors(safeText, surf, 0.42);
          if (getRatio(lbl, surf) < 4.5 || getRatio(lbl, card) < 4.5) {
            lbl = blendColors(safeText, surf, 0.25);
          }
          var safeMuted = ensureContrast(lbl, surf, 4.5);
          var pHov = blendColors(safePrimary, isDark ? "#FFFFFF" : "#000000", 0.14);
          var secOk = tSecondary && (isDark ? getLum(tSecondary) <= 0.3 : getLum(tSecondary) >= 0.7);
          var secBg = secOk ? tSecondary : card;
          var secTxt = ensureContrast(tSecondaryText || safePrimary, secBg, 4.5);
          var navItemTxt = ensureContrast(safeText, card, 6.0);
          var navHovBg = blendColors(card, safePrimary, isDark ? 0.16 : 0.08);
          var navHovTxt = ensureContrast(safePrimary, navHovBg, 4.5);
          var liveThemeStyle = document.getElementById("portal-live-theme-vars");
          if (!liveThemeStyle) {
            liveThemeStyle = document.createElement("style");
            liveThemeStyle.id = "portal-live-theme-vars";
          }
          liveThemeStyle.textContent =
            ":root, .portal-page-outer {" +
            "--portal-container-bg:" + tBg + ";" +
            "--portal-card-bg:" + card + ";" +
            "--portal-bg:" + card + ";" +
            "--portal-half-container-bg:" + card + ";" +
            "--portal-foreground:" + surf + ";" +
            "--portal-foreground-text:" + ensureContrast(safeText, surf, 7.0) + ";" +
            "--portal-primary:" + safePrimary + ";" +
            "--portal-primary-dark:" + pHov + ";" +
            "--portal-btn-bg:" + safePrimary + ";" +
            "--portal-btn-text:" + safePrimaryText + ";" +
            "--portal-btn-hover:" + pHov + ";" +
            "--portal-secondary:" + secBg + ";" +
            "--portal-secondary-bg:" + secBg + ";" +
            "--portal-secondary-text:" + secTxt + ";" +
            "--portal-text:" + ensureContrast(blendColors(safeText, card, 0.16), card, 6.0) + ";" +
            "--portal-heading:" + ensureContrast(safeText, card, 7.0) + ";" +
            "--portal-label:" + safeMuted + ";" +
            "--portal-text-muted:" + safeMuted + ";" +
            "--portal-input-bg:" + card + ";" +
            "--portal-border:" + bord + ";" +
            "--portal-border-light:" + bord + ";" +
            "--portal-gold-border:" + bord + ";" +
            "--portal-gold-dark:" + safeMuted + ";" +
            "--portal-nav-border:" + bord + ";" +
            "--portal-nav-customer-name:" + ensureContrast(safeText, surf, 7.0) + ";" +
            "--portal-nav-header-bg:" + surf + ";" +
            "--portal-sidebar:" + card + ";" +
            "--portal-nav-item-text:" + navItemTxt + ";" +
            "--portal-nav-active-bg:" + safePrimary + ";" +
            "--portal-nav-active-text:" + safePrimaryText + ";" +
            "--portal-nav-hover-bg:" + navHovBg + ";" +
            "--portal-nav-hover-text:" + navHovTxt + ";" +
            "}";
          var customCssNode = document.getElementById("portal-custom-css");
          if (customCssNode && customCssNode.parentNode) {
            customCssNode.parentNode.insertBefore(liveThemeStyle, customCssNode);
          } else if (document.body) {
            document.body.appendChild(liveThemeStyle);
          } else if (document.head) {
            document.head.appendChild(liveThemeStyle);
          }
        }

        // Always keep merchant Custom CSS at the very end of document.body so it beats theme & embed stylesheets
        try {
          var moveCustomCssLast = function() {
            var cNode = document.getElementById("portal-custom-css");
            if (cNode && document.body && document.body.lastElementChild !== cNode) {
              document.body.appendChild(cNode);
            }
          };
          moveCustomCssLast();
          if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", moveCustomCssLast);
          }
          setTimeout(moveCustomCssLast, 150);
        } catch(cssOrderErr) {}

        // Sync live rendered Shopify theme palette to app backend once per session when changed
        var syncKey = "portal_theme_synced_" + liveSig;
        if (liveSig !== savedLiveSig && !sessionStorage.getItem(syncKey)) {
          sessionStorage.setItem(syncKey, "1");
          var fd = new FormData();
          fd.append("action_type", "sync_theme_palette");
          if (tBg) fd.append("background", tBg);
          if (tSurface) fd.append("surface_bg", tSurface);
          if (tText) fd.append("text", tText);
          if (tPrimary) fd.append("primary", tPrimary);
          if (tPrimaryText) fd.append("primary_text", tPrimaryText);
          if (tSecondary) fd.append("secondary", tSecondary);
          if (tSecondaryText) fd.append("secondary_text", tSecondaryText);
          var syncPath = window.location.pathname + window.location.search;
          fetch(syncPath, {
            method: "POST",
            body: fd,
            credentials: "same-origin",
            headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" }
          }).catch(function() {});
        }
      }
    } catch(e) {}

    // 0. Dynamic Market Prefix Resolution
    var serverMarketPrefix = "{{ market_prefix }}";
    window.portalShopName = "{{ shop.name | escape }}" || "Customer Portal";
    var rootUrl = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || serverMarketPrefix;
    if (rootUrl === "/") rootUrl = "";
    if (rootUrl && rootUrl.endsWith("/")) rootUrl = rootUrl.slice(0, -1);
    var activeMarketPrefix = rootUrl;

    // Capture and ensure all internal anchor links retain the active market prefix
    document.querySelectorAll("a[href]").forEach(function(a) {
      var href = a.getAttribute("href");
      if (activeMarketPrefix && href && href.startsWith("/") && !href.startsWith(activeMarketPrefix)) {
        a.setAttribute("href", activeMarketPrefix + href);
      }
    });

    // Capture and ensure all internal anchor links retain the market prefix
    document.addEventListener("click", function(evt) {
      var a = evt.target && evt.target.closest ? evt.target.closest("a") : null;
      if (!a) return;
      var href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("tel:") || href.startsWith("mailto:") || href.startsWith("http://") || href.startsWith("https://") || a.target === "_blank") {
        return;
      }
      if (activeMarketPrefix && href.startsWith("/") && !href.startsWith(activeMarketPrefix)) {
        a.setAttribute("href", activeMarketPrefix + href);
      }
    }, true);
    // 0. Horizontal Scroll & Gesture Containment (prevents whole screen from moving on swipe)
    var track = document.querySelector(".portal-nav-scroll-track");
    if (track) {
      var startX = 0;
      var startY = 0;
      track.addEventListener("touchstart", function(e) {
        if (e.touches && e.touches.length === 1) {
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
        }
      }, { passive: true });

      track.addEventListener("touchmove", function(e) {
        if (e.touches && e.touches.length === 1) {
          var dx = Math.abs(e.touches[0].clientX - startX);
          var dy = Math.abs(e.touches[0].clientY - startY);
          if (dx > dy && dx > 3) {
            // Isolate horizontal swipe inside navbar, stopping screen navigation / drawer dragging
            e.stopPropagation();
          }
        }
      }, { passive: false });

      // Mouse drag-to-scroll support for desktop / dev simulation
      var isDown = false;
      var mouseStartX = 0;
      var scrollInitial = 0;
      track.addEventListener("mousedown", function(e) {
        isDown = true;
        mouseStartX = e.pageX - track.offsetLeft;
        scrollInitial = track.scrollLeft;
      });
      window.addEventListener("mouseup", function() { isDown = false; });
      track.addEventListener("mousemove", function(e) {
        if (!isDown) return;
        e.preventDefault();
        var x = e.pageX - track.offsetLeft;
        var walk = (x - mouseStartX) * 1.5;
        track.scrollLeft = scrollInitial - walk;
      });
    }

    // Auto-center Active Menu Item in Horizontal Linear Nav (Mobile View)
    var activeMenuItem = document.querySelector(".portal-nav-scroll-track .portal-menu-item.is-active");
    if (activeMenuItem) {
      setTimeout(function() {
        activeMenuItem.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      }, 150);
    }
    // 1. Profile Edit & Address Global Toggles (Rock-solid Multi-tenant Architecture)
    function showEditProfile(e) {
      if (e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
      }
      var pView = document.getElementById("portal-profile-view");
      var pEdit = document.getElementById("portal-profile-edit");
      var pBtn = document.getElementById("portal-toggle-edit-profile");
      if (pView) pView.style.setProperty("display", "none", "important");
      if (pEdit) pEdit.style.setProperty("display", "block", "important");
      if (pBtn) pBtn.style.setProperty("display", "none", "important");
      var firstInput = document.getElementById("prof_first_name");
      if (firstInput) {
        try { firstInput.focus(); } catch(err) {}
      }
      return false;
    }

    function hideEditProfile(e) {
      if (e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
      }
      var pView = document.getElementById("portal-profile-view");
      var pEdit = document.getElementById("portal-profile-edit");
      var pBtn = document.getElementById("portal-toggle-edit-profile");
      if (pEdit) pEdit.style.setProperty("display", "none", "important");
      if (pView) pView.style.setProperty("display", "block", "important");
      if (pBtn) pBtn.style.setProperty("display", "inline-flex", "important");
      return false;
    }

    function openAddAddress(e) {
      if (e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
      }
      var box = document.getElementById("portal-add-address-box");
      var btn = document.getElementById("portal-open-add-address-btn");
      if (box) box.style.setProperty("display", "block", "important");
      if (btn) btn.style.setProperty("display", "none", "important");
      return false;
    }

    function closeAddAddress(e) {
      if (e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
      }
      var box = document.getElementById("portal-add-address-box");
      var btn = document.getElementById("portal-open-add-address-btn");
      if (box) box.style.setProperty("display", "none", "important");
      if (btn) btn.style.setProperty("display", "inline-flex", "important");
      return false;
    }

    function toggleEditAddress(addrId, e) {
      if (e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
      }
      if (!addrId) return false;
      var form = document.getElementById("addr-edit-form-" + addrId);
      if (form) {
        var isHidden = form.style.display === "none" || !form.style.display;
        if (isHidden) {
          form.style.setProperty("display", "block", "important");
        } else {
          form.style.setProperty("display", "none", "important");
        }
      }
      return false;
    }

    function toggleSampleInvoice(e) {
      if (e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
      }
      var box = document.getElementById("portal-sample-invoice-wrapper");
      if (box) {
        var isHidden = box.style.display === "none" || !box.style.display;
        box.style.setProperty("display", isHidden ? "block" : "none", "important");
        if (isHidden) {
          try {
            window.scrollTo({ top: box.offsetTop - 30, behavior: "smooth" });
          } catch(err) {}
        }
      }
      return false;
    }

    // Expose toggles globally for direct inline onclick invocations
    window.showEditProfile = showEditProfile;
    window.hideEditProfile = hideEditProfile;
    window.openAddAddress = openAddAddress;
    window.closeAddAddress = closeAddAddress;
    window.toggleEditAddress = toggleEditAddress;
    window.toggleSampleInvoice = toggleSampleInvoice;

    // Direct event listener binders with multi-pass attachment
    function portalBindToggles() {
      var editProfBtn = document.getElementById("portal-toggle-edit-profile");
      var cancelProfBtn = document.getElementById("portal-cancel-edit-profile");
      if (editProfBtn) editProfBtn.onclick = showEditProfile;
      if (cancelProfBtn) cancelProfBtn.onclick = hideEditProfile;

      var openAddAddrBtn = document.getElementById("portal-open-add-address-btn");
      var closeAddAddrBtn = document.getElementById("portal-close-add-address-btn");
      if (openAddAddrBtn) openAddAddrBtn.onclick = openAddAddress;
      if (closeAddAddrBtn) closeAddAddrBtn.onclick = closeAddAddress;

      var sampleInvBtn = document.getElementById("portal-toggle-sample-invoice-btn");
      if (sampleInvBtn) sampleInvBtn.onclick = toggleSampleInvoice;

      document.querySelectorAll(".portal-btn-edit-addr").forEach(function(btn) {
        btn.onclick = function(ev) {
          var id = this.getAttribute("data-id");
          return toggleEditAddress(id, ev);
        };
      });

      document.querySelectorAll(".portal-cancel-addr-edit").forEach(function(btn) {
        btn.onclick = function(ev) {
          var id = this.getAttribute("data-id");
          return toggleEditAddress(id, ev);
        };
      });
    }

    portalBindToggles();
    document.addEventListener("DOMContentLoaded", portalBindToggles);
    setTimeout(portalBindToggles, 100);
    setTimeout(portalBindToggles, 500);

    // 4. Enhanced Dynamic Form Action & Submission Normalization (MOD-04)
    var forms = document.querySelectorAll("#portal-profile-form, .portal-ajax-form, form[action*='tab=']");
    forms.forEach(function(form) {
      try {
        var currentAction = form.getAttribute("action");
        if (currentAction && !currentAction.startsWith("http")) {
          currentAction = currentAction.replace(/\\/+/g, "/");
          var currentPath = window.location.pathname;
          var marketMatch = currentPath.match(/^\\/([a-z]{2}(?:-[a-z]{2})?)(?:\\/|$)/i);
          if (marketMatch && !currentAction.startsWith(marketMatch[0])) {
            var prefix = marketMatch[1];
            currentAction = "/" + prefix + (currentAction.startsWith("/") ? currentAction : "/" + currentAction);
            currentAction = currentAction.replace(/\\/+/g, "/");
          }

          // Ensure all Shopify App Proxy query parameters (shop, logged_in_customer_id, signature, etc.) are preserved
          if (window.location.search) {
            try {
              var proxyParams = new URLSearchParams(window.location.search);
              var actionUrl = new URL(currentAction, window.location.origin);
              proxyParams.forEach(function(val, key) {
                if (!actionUrl.searchParams.has(key)) {
                  actionUrl.searchParams.set(key, val);
                }
              });
              currentAction = actionUrl.pathname + actionUrl.search;
            } catch(e) {}
          }
          form.setAttribute("action", currentAction);
        }
      } catch (err) { }

      form.addEventListener("submit", function(e) {
        if (e.defaultPrevented) return;
        var submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.setAttribute("data-orig-text", submitBtn.innerHTML);
          submitBtn.innerHTML = "Saving...";
          setTimeout(function() {
            submitBtn.disabled = true;
          }, 30);
        }
      });
    });

    // 5. Dynamic Currency and Price Number Formatting (ISO 4217 Compliant)
    function getCurrencyFractionDigits(currency) {
      if (!currency) return 2;
      var c = String(currency).toUpperCase().trim();
      // Zero-decimal currencies (ISO 4217 minor unit = 0)
      if (['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'PYG', 'UGX', 'RWF', 'BIF', 'DJF', 'GNF', 'KMF'].indexOf(c) !== -1) {
        return 0;
      }
      // Three-decimal currencies (ISO 4217 minor unit = 3)
      if (['BHD', 'KWD', 'OMR', 'JOD', 'TND', 'LYD', 'IQD'].indexOf(c) !== -1) {
        return 3;
      }
      // Standard 2 decimal places
      return 2;
    }

    function formatMoneyNumber(rawVal, currency) {
      if (rawVal === undefined || rawVal === null || rawVal === "") return "";
      var clean = String(rawVal).replace(/[^0-9.-]/g, "");
      var num = parseFloat(clean);
      if (isNaN(num)) return String(rawVal);
      var c = String(currency || "USD").toUpperCase().trim();
      var decimals = getCurrencyFractionDigits(c);
      var locale = "en-US";
      if (c === "INR") locale = "en-IN";
      else if (c === "GBP") locale = "en-GB";
      else if (c === "EUR") locale = "de-DE";
      else if (c === "JPY") locale = "ja-JP";
      else if (c === "CAD") locale = "en-CA";
      else if (c === "AUD") locale = "en-AU";
      return num.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }

    document.querySelectorAll(".portal-order-total-price, .portal-line-price").forEach(function(el) {
      var curr = el.getAttribute("data-currency");
      var sym = el.getAttribute("data-symbol");
      var rawAmt = el.getAttribute("data-amount");
      if (curr && sym && rawAmt) {
        var formattedNum = formatMoneyNumber(rawAmt, curr);
        el.textContent = sym + formattedNum;
      }
    });

    // 6. In-App Invoice Navigation & Print Logic (Robust Sibling & Delegated Architecture)
    function openOrderInvoice(btnOrId) {
      try {
        var inv = null;
        var btn = (btnOrId && btnOrId.nodeType) ? btnOrId : null;
        var cleanTarget = (!btn && btnOrId) ? String(btnOrId).trim() : "";

        // 1. Direct sibling lookup if button element is passed
        if (btn) {
          var card = btn.closest ? btn.closest(".portal-order-card") : null;
          if (card) {
            var next = card.nextElementSibling;
            while (next) {
              if (next.classList && next.classList.contains("portal-order-invoice-detail")) {
                inv = next;
                break;
              }
              next = next.nextElementSibling;
            }
          }
        }

        // 2. Data attributes iteration lookup
        if (!inv) {
          var targetId = cleanTarget || (btn && btn.getAttribute ? btn.getAttribute("data-order-id") : "");
          var targetName = (btn && btn.getAttribute ? btn.getAttribute("data-order-name") : "");
          var targetNum = (btn && btn.getAttribute ? btn.getAttribute("data-order-number") : "");
          var targetIdx = (btn && btn.getAttribute ? btn.getAttribute("data-order-index") : "");

          var allInvs = document.querySelectorAll(".portal-order-invoice-detail");
          for (var i = 0; i < allInvs.length; i++) {
            var item = allInvs[i];
            var iId = (item.getAttribute("data-order-id") || "").trim();
            var iName = (item.getAttribute("data-order-name") || "").trim();
            var iNum = (item.getAttribute("data-order-number") || "").trim();
            var iIdx = (item.getAttribute("data-order-index") || "").trim();

            if (targetId && (iId === targetId || item.id === "portal-invoice-view-" + targetId)) { inv = item; break; }
            if (targetName && iName.toLowerCase() === targetName.toLowerCase()) { inv = item; break; }
            if (targetNum && (iNum === targetNum || iId.replace(/\\D/g, "") === targetNum)) { inv = item; break; }
            if (targetIdx && iIdx === targetIdx) { inv = item; break; }
            if (cleanTarget && (iId === cleanTarget || iNum === cleanTarget || item.id.indexOf(cleanTarget) !== -1)) { inv = item; break; }
          }
        }

        // 3. Fallback to first invoice if present
        if (!inv) {
          inv = document.querySelector(".portal-order-invoice-detail");
        }

        if (inv) {
          document.querySelectorAll(".portal-order-card").forEach(function(c) {
            c.style.setProperty("display", "none", "important");
          });
          document.querySelectorAll(".portal-order-invoice-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });
          document.querySelectorAll(".portal-order-track-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });
          inv.style.setProperty("display", "block", "important");
          inv.classList.add("is-active");

          var ordersContainer = document.getElementById("portal-orders-container") || document.getElementById("portal-orders-list-view");
          if (ordersContainer) ordersContainer.classList.add("in-invoice-mode");

          window.scrollTo({ top: 0, behavior: "smooth" });

          var ref = (btn && btn.getAttribute ? btn.getAttribute("data-order-id") : "") || cleanTarget;
          if (ref) {
            try { history.pushState({ invoiceOrderId: ref }, "", "#invoice-" + encodeURIComponent(ref)); } catch(e){}
          }
        }
      } catch(err) {
        console.error("openOrderInvoice error:", err);
      }
      return false;
    }

    function closeOrderInvoice() {
      try {
        document.querySelectorAll(".portal-order-invoice-detail").forEach(function(el) {
          el.style.setProperty("display", "none", "important");
          el.classList.remove("is-active");
        });
        document.querySelectorAll(".portal-order-track-detail").forEach(function(el) {
          el.style.setProperty("display", "none", "important");
          el.classList.remove("is-active");
        });
        document.querySelectorAll(".portal-order-card").forEach(function(c) {
          c.style.setProperty("display", "block", "important");
        });

        var ordersContainer = document.getElementById("portal-orders-container") || document.getElementById("portal-orders-list-view");
        if (ordersContainer) ordersContainer.classList.remove("in-invoice-mode");

        window.scrollTo({ top: 0, behavior: "smooth" });

        try {
          var cleanUrl = window.location.pathname + window.location.search.replace(/[?&](invoice|track)=[^&]*/g, "");
          history.pushState(null, "", cleanUrl);
        } catch(e){}
      } catch(err) {
        console.error("closeOrderInvoice error:", err);
      }
      return false;
    }

    // 6B. In-App Shopify-Default Style Courier Tracking & Live Carrier Scans
    var portalTrackingCache = {};

    function escTrackHtml(str) {
      return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function isShopifyOrderStatusUrl(url) {
      if (!url) return true;
      var u = String(url).toLowerCase();
      return u.indexOf("/orders/") !== -1 && (u.indexOf("myshopify.com") !== -1 || u.indexOf("shopify.com") !== -1 || u.indexOf("/authenticate") !== -1 || u.indexOf(window.location.hostname.toLowerCase()) !== -1);
    }

    function formatTrackDateTime(isoStr, includeTime) {
      if (!isoStr) return "";
      try {
        var d = new Date(isoStr);
        if (isNaN(d.getTime())) return String(isoStr);
        var opts = { month: "short", day: "numeric", year: "numeric" };
        if (includeTime) {
          opts.hour = "numeric";
          opts.minute = "2-digit";
        }
        return d.toLocaleString(undefined, opts);
      } catch(e) {
        return String(isoStr);
      }
    }

    function mapTrackingStatusInfo(displayStatus, fulfillmentStatus, isCancelled) {
      var st = String(displayStatus || "").toUpperCase().trim();
      var fst = String(fulfillmentStatus || "").toUpperCase().trim();
      if (isCancelled || st === "CANCELED" || st === "CANCELLED") {
        return { step: 0, badge: "Cancelled", headline: "Your order has been cancelled", sub: "If you have any questions about this cancellation or refund, please reach out to our support team.", pillClass: "unfulfilled", isCancelled: true, isDelivered: false, isPickup: false };
      }
      if (st === "PICKED_UP") {
        return { step: 4, badge: "Picked Up", headline: "Your order has been picked up", sub: "Thank you for collecting your order from our store.", pillClass: "fulfilled", isCancelled: false, isDelivered: true, isPickup: true };
      }
      if (st === "READY_FOR_PICKUP") {
        return { step: 3, badge: "Ready for Pickup", headline: "Your order is ready for pickup", sub: "Please visit the pickup location with your order confirmation.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: true };
      }
      if (st === "DELIVERED") {
        return { step: 4, badge: "Delivered", headline: "Your order has been delivered", sub: "Your package has arrived at the shipping destination.", pillClass: "fulfilled", isCancelled: false, isDelivered: true, isPickup: false };
      }
      if (st === "OUT_FOR_DELIVERY") {
        return { step: 3, badge: "Out for Delivery", headline: "Your order is out for delivery", sub: "Your courier is on the way to deliver your shipment today.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (st === "ATTEMPTED_DELIVERY") {
        return { step: 3, badge: "Attempted Delivery", headline: "Delivery was attempted", sub: "The carrier attempted delivery. Check the latest scan update below for next steps.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (st === "DELAYED") {
        return { step: 2, badge: "Delayed", headline: "Shipment delayed in transit", sub: "The carrier reported a transit delay. Review the latest courier scan details below.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (st === "FAILURE" || st === "NOT_DELIVERED") {
        return { step: 2, badge: "Delivery Issue", headline: "Carrier reported a delivery issue", sub: "Please review the courier scan updates below or contact our support team.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (st === "IN_TRANSIT" || st === "CARRIER_PICKED_UP") {
        return { step: 2, badge: "In Transit", headline: "Your order is on its way", sub: "Your shipment has been handed to the courier and is moving toward your destination.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (st === "LABEL_PRINTED" || st === "LABEL_PURCHASED" || st === "SUBMITTED" || st === "FULFILLED" || st === "MARKED_AS_FULFILLED" || fst === "FULFILLED") {
        return { step: 2, badge: st === "LABEL_PRINTED" || st === "LABEL_PURCHASED" ? "Label Created" : "Shipped", headline: "Your order is on its way", sub: "Your shipment has been packed and dispatched. Carrier scan updates will appear here as the package moves.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (fst === "PARTIAL" || fst === "PARTIALLY_FULFILLED") {
        return { step: 2, badge: "Partially Shipped", headline: "Part of your order is on its way", sub: "Some items have been dispatched while remaining items are being prepared.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      return { step: 1, badge: "Confirmed", headline: "Your order is confirmed", sub: "We have received your order and are preparing it for dispatch. Tracking details will update once shipped.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
    }

    function formatEventStatusLabel(status) {
      var map = {
        CONFIRMED: "Shipment Confirmed",
        LABEL_PRINTED: "Shipping Label Created",
        LABEL_PURCHASED: "Shipping Label Purchased",
        CARRIER_PICKED_UP: "Picked Up by Carrier",
        IN_TRANSIT: "In Transit",
        OUT_FOR_DELIVERY: "Out for Delivery",
        ATTEMPTED_DELIVERY: "Delivery Attempted",
        DELAYED: "In Transit — Delayed",
        DELIVERED: "Delivered",
        READY_FOR_PICKUP: "Ready for Pickup",
        PICKED_UP: "Picked Up",
        FAILURE: "Delivery Exception",
        NOT_DELIVERED: "Not Delivered",
        SUBMITTED: "Submitted to Carrier",
        FULFILLED: "Order Shipped"
      };
      var key = String(status || "").toUpperCase().trim();
      if (map[key]) return map[key];
      return key ? key.replace(/_/g, " ").toLowerCase().replace(/(^|\\s)\\S/g, function(c) { return c.toUpperCase(); }) : "Shipment Update";
    }

    function copyPortalTrackingNumber(trackingNum, btn) {
      if (!trackingNum) return false;
      function markCopied() {
        if (!btn) return;
        var orig = btn.getAttribute("data-orig-label") || btn.textContent;
        btn.setAttribute("data-orig-label", orig);
        btn.innerHTML = '<i class="fi fi-rr-check" aria-hidden="true"></i> Copied';
        setTimeout(function() {
          btn.textContent = orig;
        }, 1800);
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(trackingNum).then(markCopied).catch(function() {
            fallbackCopy(trackingNum);
            markCopied();
          });
        } else {
          fallbackCopy(trackingNum);
          markCopied();
        }
      } catch(e) {
        fallbackCopy(trackingNum);
        markCopied();
      }
      function fallbackCopy(val) {
        var ta = document.createElement("textarea");
        ta.value = val;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch(err) {}
        document.body.removeChild(ta);
      }
      return false;
    }

    function hydrateOrderTrackingView(trackEl, tracking) {
      if (!trackEl || !tracking) return;
      var fulfillments = Array.isArray(tracking.fulfillments) ? tracking.fulfillments : [];
      var primaryFulfillment = fulfillments.length > 0 ? fulfillments[0] : null;
      var isCancelled = Boolean(tracking.cancelledAt);
      var displayStatus = primaryFulfillment ? (primaryFulfillment.displayStatus || primaryFulfillment.status || "") : "";
      var statusInfo = mapTrackingStatusInfo(displayStatus, tracking.displayFulfillmentStatus, isCancelled);

      // 1. Update Hero Status Pill, Badge & Headline
      var statusPillEl = trackEl.querySelector("[data-track-status-pill]");
      if (statusPillEl) {
        statusPillEl.className = "portal-status-pill " + statusInfo.pillClass;
        statusPillEl.textContent = "● " + statusInfo.badge;
      }
      var checkBadgeEl = trackEl.querySelector("[data-track-check-badge]");
      if (checkBadgeEl) {
        checkBadgeEl.classList.remove("is-delivered", "is-cancelled");
        if (statusInfo.isDelivered) {
          checkBadgeEl.classList.add("is-delivered");
          checkBadgeEl.innerHTML = '<i class="fi fi-rr-check" aria-hidden="true"></i>';
        } else if (statusInfo.isCancelled) {
          checkBadgeEl.classList.add("is-cancelled");
          checkBadgeEl.innerHTML = '<i class="fi fi-rr-cross-small" aria-hidden="true"></i>';
        } else {
          checkBadgeEl.innerHTML = statusInfo.step >= 2 ? '<i class="fi fi-rr-truck-side" aria-hidden="true"></i>' : '<i class="fi fi-rr-check" aria-hidden="true"></i>';
        }
      }
      var headlineEl = trackEl.querySelector("[data-track-headline]");
      if (headlineEl) headlineEl.textContent = statusInfo.headline;

      var subEl = trackEl.querySelector("[data-track-sub]");
      if (subEl) {
        var subText = statusInfo.sub;
        if (primaryFulfillment && primaryFulfillment.deliveredAt) {
          subText = "Delivered on " + formatTrackDateTime(primaryFulfillment.deliveredAt, true) + ".";
        } else if (primaryFulfillment && primaryFulfillment.estimatedDeliveryAt) {
          subText = "Estimated delivery: " + formatTrackDateTime(primaryFulfillment.estimatedDeliveryAt, false) + ". " + statusInfo.sub;
        }
        subEl.textContent = subText;
      }

      // 2. Update 4-Step Visual Stepper
      var stepperEl = trackEl.querySelector("[data-track-stepper]");
      if (stepperEl) {
        var stepLabels = statusInfo.isPickup
          ? ["Confirmed", "Preparing", "Ready for pickup", "Picked up"]
          : ["Confirmed", "On its way", "Out for delivery", "Delivered"];
        var stepDates = [
          formatTrackDateTime(tracking.createdAt, false),
          primaryFulfillment ? formatTrackDateTime(primaryFulfillment.inTransitAt || primaryFulfillment.createdAt, false) : "",
          "",
          primaryFulfillment && primaryFulfillment.deliveredAt ? formatTrackDateTime(primaryFulfillment.deliveredAt, false) : (primaryFulfillment && primaryFulfillment.estimatedDeliveryAt ? "Est. " + formatTrackDateTime(primaryFulfillment.estimatedDeliveryAt, false) : "")
        ];
        if (primaryFulfillment && Array.isArray(primaryFulfillment.events)) {
          primaryFulfillment.events.forEach(function(ev) {
            var est = String(ev.status || "").toUpperCase();
            if ((est === "OUT_FOR_DELIVERY" || est === "READY_FOR_PICKUP") && !stepDates[2]) {
              stepDates[2] = formatTrackDateTime(ev.happenedAt, false);
            }
            if ((est === "DELIVERED" || est === "PICKED_UP") && !stepDates[3]) {
              stepDates[3] = formatTrackDateTime(ev.happenedAt, false);
            }
          });
        }

        if (statusInfo.isCancelled) {
          stepperEl.innerHTML = '<div style="grid-column:1/-1;padding:12px 16px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#991B1B;font-size:13.5px;font-weight:500;display:flex;align-items:center;gap:6px;"><i class="fi fi-rr-cross-small" aria-hidden="true"></i><span>This order was cancelled' + (tracking.cancelledAt ? ' on ' + escTrackHtml(formatTrackDateTime(tracking.cancelledAt, false)) : '') + (tracking.cancelReason ? ' (' + escTrackHtml(String(tracking.cancelReason).replace(/_/g, ' ').toLowerCase()) + ')' : '') + '.</span></div>';
        } else {
          var stepsHtml = "";
          for (var s = 1; s <= 4; s++) {
            var cls = "portal-track-step";
            var dotContent = String(s);
            if (s < statusInfo.step || (s === 4 && statusInfo.step === 4)) {
              cls += " is-done";
              dotContent = '<i class="fi fi-rr-check" aria-hidden="true"></i>';
            } else if (s === statusInfo.step) {
              cls += " is-current";
              dotContent = s === 1 ? '<i class="fi fi-rr-check" aria-hidden="true"></i>' : String(s);
            }
            stepsHtml += '<div class="' + cls + '">' +
              '<div class="portal-track-step-dot">' + dotContent + '</div>' +
              '<div>' +
                '<div class="portal-track-step-label">' + escTrackHtml(stepLabels[s - 1]) + '</div>' +
                (stepDates[s - 1] ? '<div class="portal-track-step-date">' + escTrackHtml(stepDates[s - 1]) + '</div>' : '') +
              '</div>' +
            '</div>';
          }
          stepperEl.innerHTML = stepsHtml;
        }
      }

      // 3. Update Payment Gateway info if available
      if (tracking.paymentGatewayNames && tracking.paymentGatewayNames.length > 0) {
        var payEl = trackEl.querySelector("[data-track-payment-gateway]");
        if (payEl) {
          payEl.textContent = tracking.paymentGatewayNames.join(", ");
        }
      }

      // 4. Render Live Shipments & Carrier Scan Events
      var shipmentsContainer = trackEl.querySelector("[data-track-shipments-body]");
      if (shipmentsContainer && fulfillments.length > 0) {
        var shipmentsHtml = "";
        fulfillments.forEach(function(f, idx) {
          var fInfo = mapTrackingStatusInfo(f.displayStatus || f.status, tracking.displayFulfillmentStatus, isCancelled);
          var tList = Array.isArray(f.trackingInfo) ? f.trackingInfo : [];
          var primaryTrack = tList.length > 0 ? tList[0] : null;
          var carrierName = (primaryTrack && primaryTrack.company) ? primaryTrack.company : "Assigned Courier";
          var trackingNum = (primaryTrack && primaryTrack.number) ? primaryTrack.number : "";
          var carrierUrl = (primaryTrack && primaryTrack.url && !isShopifyOrderStatusUrl(primaryTrack.url)) ? primaryTrack.url : "";

          shipmentsHtml += '<div class="portal-track-shipment-box">';
          shipmentsHtml += '<div class="portal-track-shipment-head">';
          shipmentsHtml += '<div>' +
            '<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--portal-gold-dark);">' +
              (fulfillments.length > 1 ? 'Shipment ' + (idx + 1) + ' of ' + fulfillments.length : 'Courier Shipment') +
            '</div>' +
            '<div style="font-size:15px;font-weight:600;color:var(--portal-text);margin-top:2px;display:inline-flex;align-items:center;gap:6px;"><i class="fi fi-rr-truck-side" aria-hidden="true"></i> ' + escTrackHtml(carrierName) + '</div>' +
          '</div>';
          shipmentsHtml += '<span class="portal-status-pill ' + fInfo.pillClass + '">● ' + escTrackHtml(fInfo.badge) + '</span>';
          shipmentsHtml += '</div>';

          if (tList.length > 0) {
            tList.forEach(function(ti) {
              if (!ti.number && !ti.url) return;
              var extUrl = (ti.url && !isShopifyOrderStatusUrl(ti.url)) ? ti.url : "";
              shipmentsHtml += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px;">';
              if (ti.number) {
                shipmentsHtml += '<div class="portal-track-number-pill">' +
                  '<span style="font-family:var(--portal-font-modern);font-size:11.5px;font-weight:600;color:var(--portal-text-muted);text-transform:uppercase;">Tracking #</span>' +
                  '<span>' + escTrackHtml(ti.number) + '</span>' +
                  '<button type="button" class="portal-track-copy-btn portal-btn-copy-tracking" data-tracking-number="' + escTrackHtml(ti.number) + '">Copy</button>' +
                '</div>';
              }
              if (extUrl) {
                shipmentsHtml += '<a href="' + escTrackHtml(extUrl) + '" target="_blank" rel="noopener noreferrer" class="portal-btn-sm" style="color:var(--portal-primary);font-weight:600;">Track on ' + escTrackHtml(ti.company || carrierName) + ' <i class="fi fi-rr-arrow-up-right-from-square" aria-hidden="true"></i></a>';
              }
              shipmentsHtml += '</div>';
            });
          } else if (trackingNum || carrierUrl) {
            shipmentsHtml += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px;">';
            if (trackingNum) {
              shipmentsHtml += '<div class="portal-track-number-pill"><span>' + escTrackHtml(trackingNum) + '</span><button type="button" class="portal-track-copy-btn portal-btn-copy-tracking" data-tracking-number="' + escTrackHtml(trackingNum) + '">Copy</button></div>';
            }
            if (carrierUrl) {
              shipmentsHtml += '<a href="' + escTrackHtml(carrierUrl) + '" target="_blank" rel="noopener noreferrer" class="portal-btn-sm" style="color:var(--portal-primary);font-weight:600;">Track on Carrier Site <i class="fi fi-rr-arrow-up-right-from-square" aria-hidden="true"></i></a>';
            }
            shipmentsHtml += '</div>';
          }

          if (f.estimatedDeliveryAt && !f.deliveredAt) {
            shipmentsHtml += '<div style="font-size:13px;color:#065F46;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:6px;padding:7px 11px;margin-bottom:10px;font-weight:500;display:inline-flex;align-items:center;gap:6px;"><i class="fi fi-rr-calendar" aria-hidden="true"></i> Estimated Delivery: <strong>' + escTrackHtml(formatTrackDateTime(f.estimatedDeliveryAt, false)) + '</strong></div>';
          }

          if (f.items && f.items.length > 0 && fulfillments.length > 1) {
            shipmentsHtml += '<div style="font-size:12px;color:var(--portal-text-muted);margin-bottom:10px;"><strong>Items in this package:</strong> ' +
              f.items.map(function(it) { return escTrackHtml(it.title) + ' (&times;' + (it.quantity || 1) + ')'; }).join(', ') +
            '</div>';
          }

          // Carrier Scan Events Timeline
          var events = Array.isArray(f.events) ? f.events : [];
          shipmentsHtml += '<div style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--portal-border);">';
          shipmentsHtml += '<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--portal-gold-dark);margin-bottom:8px;">Courier Scan &amp; Shipment Updates</div>';
          shipmentsHtml += '<ul class="portal-track-timeline">';

          if (events.length > 0) {
            events.forEach(function(ev, evIdx) {
              var locParts = [ev.city, ev.province, ev.country].filter(Boolean);
              var locStr = locParts.join(", ");
              shipmentsHtml += '<li class="portal-track-event' + (evIdx === 0 ? ' is-latest' : '') + '">' +
                '<div class="portal-track-event-title">' + escTrackHtml(formatEventStatusLabel(ev.status)) + '</div>' +
                (ev.message ? '<div class="portal-track-event-msg">' + escTrackHtml(ev.message) + '</div>' : '') +
                '<div class="portal-track-event-meta">' +
                  (ev.happenedAt ? '<span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> ' + escTrackHtml(formatTrackDateTime(ev.happenedAt, true)) + '</span>' : '') +
                  (locStr ? '<span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-marker" aria-hidden="true"></i> ' + escTrackHtml(locStr) + '</span>' : '') +
                '</div>' +
              '</li>';
            });
          } else {
            if (f.deliveredAt) {
              shipmentsHtml += '<li class="portal-track-event is-latest"><div class="portal-track-event-title">Delivered</div><div class="portal-track-event-msg">Shipment delivered to recipient address.</div><div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> ' + escTrackHtml(formatTrackDateTime(f.deliveredAt, true)) + '</span></div></li>';
            }
            if (f.inTransitAt) {
              shipmentsHtml += '<li class="portal-track-event' + (!f.deliveredAt ? ' is-latest' : '') + '"><div class="portal-track-event-title">In Transit</div><div class="portal-track-event-msg">Package is in transit with ' + escTrackHtml(carrierName) + '.</div><div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> ' + escTrackHtml(formatTrackDateTime(f.inTransitAt, true)) + '</span></div></li>';
            }
            shipmentsHtml += '<li class="portal-track-event' + (!f.deliveredAt && !f.inTransitAt ? ' is-latest' : '') + '"><div class="portal-track-event-title">Dispatched via ' + escTrackHtml(carrierName) + '</div><div class="portal-track-event-msg">' + (trackingNum ? 'Tracking reference ' + escTrackHtml(trackingNum) + ' assigned.' : 'Your shipment has been fulfilled and dispatched.') + '</div>' + (f.createdAt ? '<div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> ' + escTrackHtml(formatTrackDateTime(f.createdAt, true)) + '</span></div>' : '') + '</li>';
          }

          // Always append initial Order Confirmed milestone at bottom
          if (tracking.createdAt) {
            shipmentsHtml += '<li class="portal-track-event"><div class="portal-track-event-title">Order Confirmed</div><div class="portal-track-event-msg">Order ' + escTrackHtml(tracking.name || "") + ' was confirmed and queued for fulfillment.</div><div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> ' + escTrackHtml(formatTrackDateTime(tracking.createdAt, true)) + '</span></div></li>';
          }

          shipmentsHtml += '</ul></div></div>';
        });
        shipmentsContainer.innerHTML = shipmentsHtml;
      }

      var syncBadge = trackEl.querySelector("[data-track-sync-status]");
      if (syncBadge) {
        syncBadge.innerHTML = '<span style="color:#10B981;">●</span> Live synced';
      }
    }

    function fetchLiveOrderTracking(orderId, trackEl, forceRefresh) {
      if (!orderId || !trackEl) return;
      var syncBadge = trackEl.querySelector("[data-track-sync-status]");
      if (!forceRefresh && portalTrackingCache[orderId]) {
        hydrateOrderTrackingView(trackEl, portalTrackingCache[orderId]);
        return;
      }
      if (syncBadge) {
        syncBadge.innerHTML = '<i class="fi fi-rr-hourglass-end" aria-hidden="true"></i> Syncing live scans...';
      }
      try {
        var fetchUrl = window.location.pathname + "?portal_action=order_tracking&order_id=" + encodeURIComponent(orderId) + (forceRefresh ? "&refresh=1" : "");
        fetch(fetchUrl, {
          method: "GET",
          credentials: "same-origin",
          headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" }
        })
          .then(function(r) { return r.json(); })
          .then(function(data) {
            if (data && data.success && data.tracking) {
              portalTrackingCache[orderId] = data.tracking;
              hydrateOrderTrackingView(trackEl, data.tracking);
            } else if (syncBadge) {
              syncBadge.innerHTML = '<span style="color:var(--portal-primary);">●</span> Order synced';
            }
          })
          .catch(function() {
            if (syncBadge) {
              syncBadge.innerHTML = '<span style="color:var(--portal-primary);">●</span> Order synced';
            }
          });
      } catch(e) {
        if (syncBadge) {
          syncBadge.innerHTML = '<span style="color:var(--portal-primary);">●</span> Order synced';
        }
      }
    }

    function openOrderTracking(btnOrId) {
      try {
        var trackEl = null;
        var btn = (btnOrId && btnOrId.nodeType) ? btnOrId : null;
        var cleanTarget = (!btn && btnOrId) ? String(btnOrId).trim() : "";
        var targetId = cleanTarget || (btn && btn.getAttribute ? btn.getAttribute("data-order-id") : "");
        var targetName = (btn && btn.getAttribute ? btn.getAttribute("data-order-name") : "");
        var targetNum = (btn && btn.getAttribute ? btn.getAttribute("data-order-number") : "");
        var targetIdx = (btn && btn.getAttribute ? btn.getAttribute("data-order-index") : "");

        if (targetId) {
          trackEl = document.getElementById("portal-track-view-" + targetId);
        }
        if (!trackEl) {
          var allTracks = document.querySelectorAll(".portal-order-track-detail");
          for (var i = 0; i < allTracks.length; i++) {
            var item = allTracks[i];
            var iId = (item.getAttribute("data-order-id") || "").trim();
            var iName = (item.getAttribute("data-order-name") || "").trim();
            var iNum = (item.getAttribute("data-order-number") || "").trim();
            var iIdx = (item.getAttribute("data-order-index") || "").trim();
            if (targetId && (iId === targetId || item.id === "portal-track-view-" + targetId)) { trackEl = item; break; }
            if (targetName && iName.toLowerCase() === targetName.toLowerCase()) { trackEl = item; break; }
            if (targetNum && (iNum === targetNum || iId.replace(/\\D/g, "") === targetNum)) { trackEl = item; break; }
            if (targetIdx && iIdx === targetIdx) { trackEl = item; break; }
            if (cleanTarget && (iId === cleanTarget || iNum === cleanTarget || item.id.indexOf(cleanTarget) !== -1)) { trackEl = item; break; }
          }
        }
        if (!trackEl) {
          trackEl = document.querySelector(".portal-order-track-detail");
        }

        if (trackEl) {
          // Ensure Orders tab is visible if triggered from another tab or deep link
          var ordersPanel = document.getElementById("portal-tab-panel-orders");
          if (ordersPanel && ordersPanel.style.display === "none") {
            switchPortalTab("orders", false);
          }

          document.querySelectorAll(".portal-order-card").forEach(function(c) {
            c.style.setProperty("display", "none", "important");
          });
          document.querySelectorAll(".portal-order-invoice-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });
          document.querySelectorAll(".portal-order-track-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });

          trackEl.style.setProperty("display", "block", "important");
          trackEl.classList.add("is-active");

          var ordersContainer = document.getElementById("portal-orders-container") || document.getElementById("portal-orders-list-view");
          if (ordersContainer) ordersContainer.classList.add("in-invoice-mode");

          window.scrollTo({ top: 0, behavior: "smooth" });

          var ref = (trackEl.getAttribute("data-order-id") || targetId || cleanTarget || "").trim();
          if (ref) {
            try { history.pushState({ trackOrderId: ref }, "", "#track-" + encodeURIComponent(ref)); } catch(e){}
            fetchLiveOrderTracking(ref, trackEl, false);
          }
        }
      } catch(err) {
        console.error("openOrderTracking error:", err);
      }
      return false;
    }

    function closeOrderTracking() {
      return closeOrderInvoice();
    }

    function printOrderInvoiceDoc(btn) {
      if (window.__portalPrintInProgress) {
        return false;
      }
      window.__portalPrintInProgress = true;

      var prevTitle = document.title;
      var cleanedUp = false;
      var fallbackTimer = null;

      function finishPrintCleanup() {
        if (cleanedUp) return;
        cleanedUp = true;
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        try { window.removeEventListener("afterprint", finishPrintCleanup); } catch(e) {}
        document.body.classList.remove("portal-printing-invoice");
        try { document.title = prevTitle; } catch(e) {}
        setTimeout(function() {
          window.__portalPrintInProgress = false;
        }, 400);
      }

      try {
        var inv = (btn && btn.closest) ? btn.closest(".portal-order-invoice-detail") : null;
        if (!inv) {
          inv = document.querySelector(".portal-order-invoice-detail.is-active") ||
                document.querySelector(".portal-order-invoice-detail");
        }
        if (inv) {
          document.querySelectorAll(".portal-order-card").forEach(function(c) {
            c.style.setProperty("display", "none", "important");
          });
          document.querySelectorAll(".portal-order-track-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });
          document.querySelectorAll(".portal-order-invoice-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });
          inv.style.setProperty("display", "block", "important");
          inv.classList.add("is-active");
        }

        var docEl = inv ? inv.querySelector(".portal-invoice-paper") : null;
        var orderName = docEl ? (docEl.getAttribute("data-order-name") || "") : "";
        if (orderName) {
          try { document.title = "Invoice " + orderName + " - " + (window.portalShopName || document.title); } catch(e){}
        }

        document.body.classList.add("portal-printing-invoice");
        try { window.addEventListener("afterprint", finishPrintCleanup); } catch(e) {}

        try {
          window.print();
        } catch(err) {
          console.error("window.print error:", err);
          finishPrintCleanup();
        }

        if (!cleanedUp) {
          fallbackTimer = setTimeout(finishPrintCleanup, 1200);
        }
      } catch(err) {
        console.error("printOrderInvoiceDoc error:", err);
        finishPrintCleanup();
      }
      return false;
    }

    // Expose both new and legacy function names on window for inline handlers
    window.openOrderInvoice = openOrderInvoice;
    window.closeOrderInvoice = closeOrderInvoice;
    window.openOrderTracking = openOrderTracking;
    window.closeOrderTracking = closeOrderTracking;
    window.copyPortalTrackingNumber = copyPortalTrackingNumber;
    window.refreshOrderTracking = function(orderId, btn) {
      var trackEl = (btn && btn.closest) ? btn.closest(".portal-order-track-detail") : document.getElementById("portal-track-view-" + orderId);
      if (trackEl) fetchLiveOrderTracking(orderId || trackEl.getAttribute("data-order-id"), trackEl, true);
      return false;
    };
    window.printOrderInvoiceDoc = printOrderInvoiceDoc;
    window.showInvoiceDetail = function(orderId, orderName, orderIndex, btn) {
      return openOrderInvoice(btn || orderId);
    };
    window.hideInvoiceDetail = closeOrderInvoice;
    window.printOrderInvoice = function(orderId, orderIndex) {
      return printOrderInvoiceDoc(null);
    };

    // Direct button listener binder
    function portalBindButtons() {
      document.querySelectorAll(".portal-btn-view-invoice").forEach(function(btn) {
        btn.onclick = function(e) {
          return openOrderInvoice(this);
        };
      });
      document.querySelectorAll(".portal-btn-track-order").forEach(function(btn) {
        btn.onclick = function(e) {
          return openOrderTracking(this);
        };
      });
      document.querySelectorAll(".portal-btn-back-to-orders").forEach(function(btn) {
        btn.onclick = function(e) {
          return closeOrderInvoice();
        };
      });
      document.querySelectorAll(".portal-btn-print-invoice").forEach(function(btn) {
        // Handled exclusively by the capture-phase delegated click listener to avoid duplicate print dialogs
        btn.removeAttribute("onclick");
        btn.onclick = null;
      });
      var sampleBtn = document.getElementById("portal-toggle-sample-invoice-btn");
      if (sampleBtn) {
        sampleBtn.onclick = function(e) {
          toggleSampleInvoice(e);
          return false;
        };
      }
    }

    portalBindButtons();
    document.addEventListener("DOMContentLoaded", portalBindButtons);
    setTimeout(portalBindButtons, 100);
    setTimeout(portalBindButtons, 500);

    // Delegated Global Event Listeners in CAPTURE phase (prevents theme scripts from blocking click)
    document.addEventListener("click", function(e) {
      var el = e.target;
      if (el && el.nodeType === 3) el = el.parentElement;
      if (!el || !el.closest) return;

      var editProf = el.closest("#portal-toggle-edit-profile, .portal-btn-edit-profile");
      if (editProf) {
        showEditProfile(e);
        return false;
      }

      var cancelProf = el.closest("#portal-cancel-edit-profile, .portal-cancel-edit-profile");
      if (cancelProf) {
        hideEditProfile(e);
        return false;
      }

      var addAddrBtn = el.closest("#portal-open-add-address-btn");
      if (addAddrBtn) {
        openAddAddress(e);
        return false;
      }

      var closeAddrBtn = el.closest("#portal-close-add-address-btn");
      if (closeAddrBtn) {
        closeAddAddress(e);
        return false;
      }

      var editAddrBtn = el.closest(".portal-btn-edit-addr");
      if (editAddrBtn) {
        var aId = editAddrBtn.getAttribute("data-id");
        toggleEditAddress(aId, e);
        return false;
      }

      var cancelAddrBtn = el.closest(".portal-cancel-addr-edit");
      if (cancelAddrBtn) {
        var aId = cancelAddrBtn.getAttribute("data-id");
        toggleEditAddress(aId, e);
        return false;
      }

      var viewBtn = el.closest(".portal-btn-view-invoice");
      if (viewBtn) {
        if (e.preventDefault) e.preventDefault();
        openOrderInvoice(viewBtn);
        return false;
      }

      var trackBtn = el.closest(".portal-btn-track-order");
      if (trackBtn) {
        if (e.preventDefault) e.preventDefault();
        openOrderTracking(trackBtn);
        return false;
      }

      var copyTrackBtn = el.closest(".portal-btn-copy-tracking");
      if (copyTrackBtn) {
        if (e.preventDefault) e.preventDefault();
        copyPortalTrackingNumber(copyTrackBtn.getAttribute("data-tracking-number"), copyTrackBtn);
        return false;
      }

      var refreshTrackBtn = el.closest(".portal-btn-refresh-tracking");
      if (refreshTrackBtn) {
        if (e.preventDefault) e.preventDefault();
        var tEl = refreshTrackBtn.closest(".portal-order-track-detail");
        if (tEl) fetchLiveOrderTracking(tEl.getAttribute("data-order-id"), tEl, true);
        return false;
      }

      var backBtn = el.closest(".portal-btn-back-to-orders");
      if (backBtn) {
        if (e.preventDefault) e.preventDefault();
        closeOrderInvoice();
        return false;
      }

      var printBtn = el.closest(".portal-btn-print-invoice");
      if (printBtn) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        printOrderInvoiceDoc(printBtn);
        return false;
      }

      var sampleBtn = el.closest("#portal-toggle-sample-invoice-btn");
      if (sampleBtn) {
        toggleSampleInvoice(e);
        return false;
      }
    }, true);

    function checkInvoiceHash() {
      if (window.location.hash && window.location.hash.indexOf("#track-") === 0) {
        var trackHashVal = decodeURIComponent(window.location.hash.replace("#track-", "")).trim();
        openOrderTracking(trackHashVal);
      } else if (window.location.hash && window.location.hash.indexOf("#invoice-") === 0) {
        var hashVal = decodeURIComponent(window.location.hash.replace("#invoice-", "")).trim();
        showInvoiceDetail(hashVal, hashVal, hashVal);
      } else {
        var urlParams = new URLSearchParams(window.location.search);
        var qTrackId = urlParams.get("track");
        var qOrderId = urlParams.get("order_id") || urlParams.get("invoice");
        if (qTrackId) {
          openOrderTracking(qTrackId);
        } else if (qOrderId) {
          showInvoiceDetail(qOrderId, qOrderId, qOrderId);
        }
      }
    }

    window.addEventListener("hashchange", checkInvoiceHash);
    window.addEventListener("popstate", function() {
      if (window.location.hash && (window.location.hash.indexOf("#invoice-") === 0 || window.location.hash.indexOf("#track-") === 0)) {
        checkInvoiceHash();
      } else {
        hideInvoiceDetail();
      }
    });

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", checkInvoiceHash);
    } else {
      setTimeout(checkInvoiceHash, 60);
    }
  })();
</script>`;
}

function renderOrdersPanel(pathPrefix: string, supportUrl = "", appSettings: any = {}) {
  const safeSupportUrl = supportUrl ? escapeHtml(supportUrl) : "";
  const showInvoice = appSettings?.general?.downloadInvoice !== false;
  return `<div class="portal-panel">
  <div class="portal-panel-header">
    <div>
      <h2 class="portal-pane-title">Orders History</h2>
      <p class="portal-pane-subtitle">{{ customer.orders.size }} {% if customer.orders.size == 1 %}order{% else %}orders{% endif %} recorded in your account.</p>
    </div>
    {% if customer.orders.size > 0 %}
      <a href="{{ market_prefix }}/collections/all" class="portal-button-secondary" style="font-size:13px; padding:8px 16px;">
        Explore New Arrivals <i class="fi fi-rr-arrow-up-right-from-square" aria-hidden="true"></i>
      </a>
    {% endif %}
  </div>
  <hr class="portal-divider" />

  {% if customer.orders.size == 0 %}
    <div style="text-align:center; padding:56px 24px; background:var(--portal-foreground); border:1px dashed var(--portal-border); border-radius:var(--portal-radius);">
      <div style="font-size:44px; margin-bottom:12px; color:var(--portal-primary);"><i class="fi fi-rr-box-open" aria-hidden="true"></i></div>
      <h3 style="font-family:var(--portal-heading-font); font-size:26px; margin:0 0 8px; font-weight:400;">No Orders Placed Yet</h3>
      <p class="portal-pane-subtitle" style="max-width:420px; margin:0 auto 24px;">
        When you make purchases, your order tracking, details, and invoice receipts will be displayed here.
      </p>
      <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
        <a href="{{ routes.all_products_collection_url | default: '/collections/all' }}" class="portal-button">Start Shopping</a>
        <button type="button" class="portal-button-secondary" id="portal-toggle-sample-invoice-btn" onclick="var box=document.getElementById('portal-sample-invoice-wrapper'); if(box){ var isH=box.style.display==='none'||!box.style.display; box.style.setProperty('display',isH?'block':'none','important'); } if(window.toggleSampleInvoice){ window.toggleSampleInvoice(event); }" style="cursor:pointer; font-size:14px; padding:8px 16px;">
          <i class="fi fi-rr-document" aria-hidden="true"></i> Preview Sample Tax Invoice
        </button>
      </div>
    </div>

    <!-- Sample Tax Invoice Preview (For testing and zero-order accounts) -->
    <div id="portal-sample-invoice-wrapper" style="display:block; margin-top:24px;">
      <div class="portal-invoice-nav-bar" style="margin-bottom:16px;">
        <button type="button" class="portal-button-secondary" onclick="var box=document.getElementById('portal-sample-invoice-wrapper'); if(box){ var isH=box.style.display==='none'||!box.style.display; box.style.setProperty('display',isH?'none':'none','important'); } if(window.toggleSampleInvoice){ window.toggleSampleInvoice(event); }" style="font-weight:600; font-size:14px; padding:9px 18px; cursor:pointer;">
          <i class="fi fi-rr-arrow-small-left" aria-hidden="true"></i> Hide Sample Preview
        </button>
        <button type="button" class="portal-button portal-btn-print-invoice" style="font-size:14px; padding:9px 18px; gap:6px; cursor:pointer;">
          <i class="fi fi-rr-print" aria-hidden="true"></i> Download / Print Invoice
        </button>
      </div>

      <div class="portal-order-invoice-detail" id="portal-invoice-view-sample" data-order-id="sample" style="display:block;">
        <div class="portal-invoice-paper" id="portal-invoice-doc-sample" data-order-id="sample" data-order-name="#SAMPLE-1001" data-order-index="1">
          <!-- Shopify Default Invoice Header -->
          <div class="shopify-inv-columns">
            <h1 class="shopify-inv-title">Invoice</h1>
            <div>
              <p class="shopify-inv-order-meta">
                <strong>Order #SAMPLE-1001</strong><br />
                {{ 'now' | date: "%B %e, %Y" }}
              </p>
            </div>
          </div>

          <!-- From / Bill to / Ship to -->
          <div class="shopify-inv-addresses">
            <div class="shopify-inv-address">
              <strong>From</strong>
              {{ shop.name | escape }}<br />
              {% if shop.address %}
                {% if shop.address.address1 != blank %}{{ shop.address.address1 | escape }}<br />{% endif %}
                {% if shop.address.address2 != blank %}{{ shop.address.address2 | escape }}<br />{% endif %}
                {% if shop.address.city != blank %}{{ shop.address.city | escape }}{% if shop.address.province_code != blank %}, {{ shop.address.province_code | escape }}{% elsif shop.address.province != blank %}, {{ shop.address.province | escape }}{% endif %}{% if shop.address.zip != blank %} {{ shop.address.zip | upcase | escape }}{% endif %}<br />{% endif %}
                {% if shop.address.country != blank %}{{ shop.address.country | escape }}<br />{% endif %}
              {% endif %}
              {% if shop.phone != blank %}{{ shop.phone | escape }}<br />{% endif %}
              {% if shop.email != blank %}{{ shop.email | escape }}{% endif %}
            </div>

            <div class="shopify-inv-address">
              <strong>Bill to</strong>
              {{ customer.name | default: "Valued Customer" | escape }}<br />
              {% if customer.default_address %}
                {% if customer.default_address.company != blank %}{{ customer.default_address.company | escape }}<br />{% endif %}
                {% if customer.default_address.address1 != blank %}{{ customer.default_address.address1 | escape }}<br />{% endif %}
                {% if customer.default_address.address2 != blank %}{{ customer.default_address.address2 | escape }}<br />{% endif %}
                {% if customer.default_address.city != blank %}{{ customer.default_address.city | escape }}{% if customer.default_address.province_code != blank %}, {{ customer.default_address.province_code | escape }}{% elsif customer.default_address.province != blank %}, {{ customer.default_address.province | escape }}{% endif %}{% if customer.default_address.zip != blank %} {{ customer.default_address.zip | upcase | escape }}{% endif %}<br />{% endif %}
                {% if customer.default_address.country != blank %}{{ customer.default_address.country | escape }}{% endif %}
              {% else %}
                {{ customer.email | default: "customer@example.com" | escape }}
              {% endif %}
            </div>

            <div class="shopify-inv-address">
              <strong>Ship to</strong>
              {{ customer.name | default: "Valued Customer" | escape }}<br />
              {% if customer.default_address %}
                {% if customer.default_address.company != blank %}{{ customer.default_address.company | escape }}<br />{% endif %}
                {% if customer.default_address.address1 != blank %}{{ customer.default_address.address1 | escape }}<br />{% endif %}
                {% if customer.default_address.address2 != blank %}{{ customer.default_address.address2 | escape }}<br />{% endif %}
                {% if customer.default_address.city != blank %}{{ customer.default_address.city | escape }}{% if customer.default_address.province_code != blank %}, {{ customer.default_address.province_code | escape }}{% elsif customer.default_address.province != blank %}, {{ customer.default_address.province | escape }}{% endif %}{% if customer.default_address.zip != blank %} {{ customer.default_address.zip | upcase | escape }}{% endif %}<br />{% endif %}
                {% if customer.default_address.country != blank %}{{ customer.default_address.country | escape }}<br />{% endif %}
                {% if customer.default_address.phone != blank %}{{ customer.default_address.phone | escape }}{% endif %}
              {% else %}
                {{ shop.address.city | default: "Primary City" | escape }}, {{ shop.address.country | default: "Store Region" | escape }}
              {% endif %}
            </div>
          </div>

          <hr class="shopify-inv-hr" />

          <h2 class="shopify-inv-section-title">Order Details</h2>

          <div class="shopify-inv-table-wrap">
            <table class="shopify-inv-table table-tabular">
              <thead>
                <tr>
                  <th scope="col" style="width: 15%;">Quantity</th>
                  <th scope="col" style="width: 55%;">Item</th>
                  <th scope="col" style="width: 30%; text-align: right;">Price</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td scope="row">1</td>
                  <td>
                    <div class="shopify-inv-item-title">{{ shop.name | escape }} Signature Item (Sample)</div>
                    <div class="shopify-inv-subdued">SKU: ITEM-01</div>
                  </td>
                  <td style="text-align: right;">{{ 120000 | money }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="shopify-inv-summary-row">
            <div class="shopify-inv-notes-col">
              <h3 class="shopify-inv-sub-title">Payment Details</h3>
              <p class="shopify-inv-note-text" style="margin-bottom: 0;">
                Payment status: Paid<br />
                Shipping method: Standard Shipping
              </p>
            </div>

            <div class="shopify-inv-totals-col">
              <table class="shopify-inv-totals-table">
                <tbody>
                  <tr>
                    <td>Subtotal:</td>
                    <td>{{ 120000 | money }}</td>
                  </tr>
                  <tr>
                    <td>Shipping (Standard Shipping):</td>
                    <td>{{ 0 | money }}</td>
                  </tr>
                  <tr>
                    <td>Total tax:</td>
                    <td>{{ 0 | money }}</td>
                  </tr>
                  <tr class="shopify-inv-total-line">
                    <td>Total:</td>
                    <td>{{ 120000 | money }}</td>
                  </tr>
                  <tr class="shopify-inv-paid-line">
                    <td>Total paid:</td>
                    <td>{{ 120000 | money }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="shopify-inv-footer portal-invoice-footer-strip">
            {% if shop.email != blank %}
              If you have any questions, please send an email to <u>{{ shop.email | escape }}</u>
            {% else %}
              Thank you for shopping with {{ shop.name | escape }}.
            {% endif %}
          </div>
        </div>
      </div>
    </div>
  {% else %}
    <div id="portal-orders-list-view">
      {% for order in customer.orders limit: 25 %}
        {% assign order_curr = order.total_price_set.presentment_money.currency_code | default: order.currency | default: shop.currency | upcase %}
        {% case order_curr %}
          {% when 'INR' %}
            {% assign curr_symbol = '₹' %}
          {% when 'GBP' %}
            {% assign curr_symbol = '£' %}
          {% when 'USD' %}
            {% assign curr_symbol = '$' %}
          {% when 'EUR' %}
            {% assign curr_symbol = '€' %}
          {% when 'CAD' %}
            {% assign curr_symbol = 'CA$' %}
          {% when 'AUD' %}
            {% assign curr_symbol = 'AU$' %}
          {% when 'JPY' %}
            {% assign curr_symbol = '¥' %}
          {% when 'AED' %}
            {% assign curr_symbol = 'AED ' %}
          {% when 'SAR' %}
            {% assign curr_symbol = 'SAR ' %}
          {% else %}
            {% assign curr_symbol = order_curr | append: ' ' %}
        {% endcase %}
        {% if order.total_price_set.presentment_money.amount != blank %}
          {% assign order_total = order.total_price_set.presentment_money.amount %}
        {% else %}
          {% assign order_total = order.total_price | money_without_currency %}
        {% endif %}

        <article class="portal-order-card" id="portal-order-card-{{ order.id }}" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" data-order-currency="{{ order_curr }}">
          <div class="portal-order-header">
            <div>
              <div class="portal-order-name">{{ order.name | escape }}</div>
              <div class="portal-order-meta">
                <span>Placed on {{ order.created_at | date: "%B %d, %Y" }}</span>
                <span>&bull;</span>
                <span>{{ order.line_items.size }} item{% if order.line_items.size != 1 %}s{% endif %}</span>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              {% if order.financial_status == 'paid' %}
                <span class="portal-status-pill paid">● Paid</span>
              {% else %}
                <span class="portal-status-pill unfulfilled">{{ order.financial_status | escape }}</span>
              {% endif %}
              {% if order.fulfillment_status == 'fulfilled' %}
                <span class="portal-status-pill fulfilled">● Fulfilled</span>
              {% else %}
                <span class="portal-status-pill unfulfilled">● {{ order.fulfillment_status | default: "Processing" | escape }}</span>
              {% endif %}
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; margin:12px 0 8px; flex-wrap:wrap; gap:8px;">
            <div style="font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color:var(--portal-gold-dark); font-weight:600;">
              Order Investment Total
            </div>
            <div class="portal-order-total-price" style="font-family:var(--portal-heading-font); font-size:23px; font-weight:400; color:var(--portal-primary);" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ order_total }}">
              {{ curr_symbol }}{{ order_total }}
            </div>
          </div>

          <!-- Line items -->
          <div class="portal-order-items">
            {% for line in order.line_items limit: 50 %}
              {% if line.final_price_set.presentment_money.amount != blank %}
                {% assign line_price = line.final_price_set.presentment_money.amount %}
              {% elsif line.price_set.presentment_money.amount != blank %}
                {% assign line_price = line.price_set.presentment_money.amount %}
              {% elsif line.original_line_price_set.presentment_money.amount != blank %}
                {% assign line_price = line.original_line_price_set.presentment_money.amount %}
              {% elsif line.final_price != blank %}
                {% assign line_price = line.final_price | money_without_currency %}
              {% else %}
                {% assign line_price = line.price | money_without_currency %}
              {% endif %}
              <div class="portal-line-item">
                <div>
                  <span class="portal-line-item-title">{{ line.title | escape }}</span>
                  <span style="font-size:12px; color:var(--portal-text-muted); margin-left:6px;">&times; {{ line.quantity }}</span>
                </div>
                <span class="portal-line-price" style="font-weight:600; font-size:15px;" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ line_price }}">{{ curr_symbol }}{{ line_price }}</span>
              </div>
            {% endfor %}
          </div>

          <!-- Action Strip -->
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:20px; padding-top:14px; border-top:1px solid var(--portal-border-light); flex-wrap:wrap; gap:10px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${showInvoice ? `<button type="button" class="portal-button portal-btn-view-invoice" onclick="(function(btn){ var card=btn.closest('.portal-order-card'); var inv=card?card.nextElementSibling:null; while(inv&&!inv.classList.contains('portal-order-invoice-detail')){inv=inv.nextElementSibling;} if(!inv){inv=document.getElementById('portal-invoice-view-{{ order.id }}');} if(inv){ document.querySelectorAll('.portal-order-card').forEach(function(c){c.style.setProperty('display','none','important');}); document.querySelectorAll('.portal-order-invoice-detail').forEach(function(el){el.style.setProperty('display','none','important');el.classList.remove('is-active');}); inv.style.setProperty('display','block','important'); inv.classList.add('is-active'); window.scrollTo({top:0,behavior:'smooth'}); } if(window.openOrderInvoice){try{window.openOrderInvoice(btn);}catch(e){}} })(this); return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" style="font-size:13px; padding:7px 15px; font-weight:600; cursor:pointer;">
                <i class="fi fi-rr-document" aria-hidden="true"></i> View Invoice & Details
              </button>` : ""}
              <button type="button" class="portal-button-secondary portal-btn-track-order" onclick="(function(btn){ var t=document.getElementById('portal-track-view-{{ order.id }}'); if(t){ document.querySelectorAll('.portal-order-card').forEach(function(c){c.style.setProperty('display','none','important');}); document.querySelectorAll('.portal-order-invoice-detail,.portal-order-track-detail').forEach(function(el){el.style.setProperty('display','none','important');el.classList.remove('is-active');}); t.style.setProperty('display','block','important'); t.classList.add('is-active'); window.scrollTo({top:0,behavior:'smooth'}); } if(window.openOrderTracking){try{window.openOrderTracking(btn);}catch(e){}} })(this); return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" style="font-size:13px; padding:7px 14px; cursor:pointer;">
                <i class="fi fi-rr-truck-side" aria-hidden="true"></i> Track Courier
              </button>
              ${safeSupportUrl ? `<a href="${safeSupportUrl}" target="_blank" rel="noopener" class="portal-button-secondary" style="font-size:13px; padding:7px 14px;"><i class="fi fi-rr-comment-alt" aria-hidden="true"></i> Contact Support</a>` : ""}
            </div>
            {% if order.shipping_address %}
              <div style="font-size:13px; color:var(--portal-text-muted);">
                Shipping to: {{ order.shipping_address.city | escape }}, {{ order.shipping_address.country | escape }}
              </div>
            {% endif %}
          </div>
        </article>
      {% assign order_curr = order.total_price_set.presentment_money.currency_code | default: order.currency | default: shop.currency | default: 'USD' | upcase %}
      {% case order_curr %}
        {% when 'INR' %}
          {% assign curr_symbol = '₹' %}
        {% when 'GBP' %}
          {% assign curr_symbol = '£' %}
        {% when 'USD' %}
          {% assign curr_symbol = '$' %}
        {% when 'EUR' %}
          {% assign curr_symbol = '€' %}
        {% when 'CAD' %}
          {% assign curr_symbol = 'CA$' %}
        {% when 'AUD' %}
          {% assign curr_symbol = 'AU$' %}
        {% when 'JPY' %}
          {% assign curr_symbol = '¥' %}
        {% when 'AED' %}
          {% assign curr_symbol = 'AED ' %}
        {% when 'SAR' %}
          {% assign curr_symbol = 'SAR ' %}
        {% else %}
          {% assign curr_symbol = order_curr | append: ' ' %}
      {% endcase %}
      {% if order.total_price_set.presentment_money.amount != blank %}
        {% assign order_total = order.total_price_set.presentment_money.amount %}
      {% else %}
        {% assign order_total = order.total_price | money_without_currency %}
      {% endif %}
      {% if order.subtotal_price_set.presentment_money.amount != blank %}
        {% assign calc_subtotal = order.subtotal_price_set.presentment_money.amount %}
      {% elsif order.subtotal_price != blank %}
        {% assign calc_subtotal = order.subtotal_price | money_without_currency %}
      {% else %}
        {% assign calc_subtotal = order_total %}
      {% endif %}
      {% if order.total_discounts_set.presentment_money.amount != blank %}
        {% assign calc_discounts = order.total_discounts_set.presentment_money.amount %}
      {% elsif order.total_discounts != blank %}
        {% assign calc_discounts = order.total_discounts | money_without_currency %}
      {% else %}
        {% assign calc_discounts = "0.00" %}
      {% endif %}
      {% if order.shipping_price != blank %}
        {% assign calc_shipping = order.shipping_price | money_without_currency %}
      {% else %}
        {% assign calc_shipping = "0.00" %}
      {% endif %}
      {% if order.tax_price != blank %}
        {% assign calc_tax = order.tax_price | money_without_currency %}
      {% else %}
        {% assign calc_tax = "0.00" %}
      {% endif %}

      <div id="portal-invoice-view-{{ order.id }}" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" class="portal-order-invoice-detail" style="display:none;">
        <!-- Top Navigation / Action Bar -->
        <div class="portal-invoice-nav-bar">
          <button type="button" class="portal-button-secondary portal-btn-back-to-orders" onclick="(function(){ document.querySelectorAll('.portal-order-invoice-detail').forEach(function(el){el.style.setProperty('display','none','important');el.classList.remove('is-active');}); document.querySelectorAll('.portal-order-card').forEach(function(c){c.style.setProperty('display','block','important');}); window.scrollTo({top:0,behavior:'smooth'}); if(window.closeOrderInvoice){try{window.closeOrderInvoice();}catch(e){}} })(); return false;" style="font-weight:600; font-size:14px; padding:9px 18px; gap:6px; cursor:pointer;">
            <i class="fi fi-rr-arrow-small-left" aria-hidden="true"></i> Back to All Orders
          </button>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="portal-button portal-btn-print-invoice" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-index="{{ forloop.index }}" style="font-size:14px; padding:9px 18px; gap:6px; cursor:pointer;">
              <i class="fi fi-rr-print" aria-hidden="true"></i> Download / Print Invoice
            </button>
            <button type="button" class="portal-button-secondary portal-btn-track-order" onclick="if(window.openOrderTracking){window.openOrderTracking(this);} return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" style="font-size:14px; padding:9px 16px; cursor:pointer;">
              <i class="fi fi-rr-truck-side" aria-hidden="true"></i> Track Courier
            </button>
          </div>
        </div>

        <!-- Exact Shopify Default Printable Invoice Sheet -->
        <div class="portal-invoice-paper" id="portal-invoice-doc-{{ order.id }}" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-index="{{ forloop.index }}">
          <!-- Header -->
          <div class="shopify-inv-columns">
            <h1 class="shopify-inv-title">Invoice</h1>
            <div>
              <p class="shopify-inv-order-meta">
                <strong>Order {{ order.name | escape }}</strong><br />
                {{ order.created_at | date: "%B %e, %Y" }}
              </p>
            </div>
          </div>

          <!-- From / Bill to / Ship to -->
          <div class="shopify-inv-addresses">
            <div class="shopify-inv-address">
              <strong>From</strong>
              {{ shop.name | escape }}<br />
              {% if shop.address %}
                {% if shop.address.address1 != blank %}{{ shop.address.address1 | escape }}<br />{% endif %}
                {% if shop.address.address2 != blank %}{{ shop.address.address2 | escape }}<br />{% endif %}
                {% if shop.address.city != blank %}{{ shop.address.city | escape }}{% if shop.address.province_code != blank %}, {{ shop.address.province_code | escape }}{% elsif shop.address.province != blank %}, {{ shop.address.province | escape }}{% endif %}{% if shop.address.zip != blank %} {{ shop.address.zip | upcase | escape }}{% endif %}<br />{% endif %}
                {% if shop.address.country != blank %}{{ shop.address.country | escape }}<br />{% endif %}
              {% endif %}
              {% if shop.phone != blank %}{{ shop.phone | escape }}<br />{% endif %}
              {% if shop.email != blank %}{{ shop.email | escape }}{% endif %}
            </div>

            <div class="shopify-inv-address">
              <strong>Bill to</strong>
              {% if order.billing_address %}
                {% if order.billing_address.name != blank %}{{ order.billing_address.name | escape }}<br />{% else %}{{ customer.name | escape }}<br />{% endif %}
                {% if order.billing_address.company != blank %}{{ order.billing_address.company | escape }}<br />{% endif %}
                {% if order.billing_address.address1 != blank %}{{ order.billing_address.address1 | escape }}<br />{% endif %}
                {% if order.billing_address.address2 != blank %}{{ order.billing_address.address2 | escape }}<br />{% endif %}
                {% if order.billing_address.city != blank %}{{ order.billing_address.city | escape }}{% if order.billing_address.province_code != blank %}, {{ order.billing_address.province_code | escape }}{% elsif order.billing_address.province != blank %}, {{ order.billing_address.province | escape }}{% endif %}{% if order.billing_address.zip != blank %} {{ order.billing_address.zip | upcase | escape }}{% endif %}<br />{% endif %}
                {% if order.billing_address.country != blank %}{{ order.billing_address.country | escape }}<br />{% endif %}
                {% if order.billing_address.phone != blank %}{{ order.billing_address.phone | escape }}{% endif %}
              {% else %}
                {{ customer.name | escape }}<br />
                {{ customer.email | escape }}
              {% endif %}
            </div>

            {% if order.shipping_address %}
              <div class="shopify-inv-address">
                <strong>Ship to</strong>
                {% if order.shipping_address.name != blank %}{{ order.shipping_address.name | escape }}<br />{% else %}{{ customer.name | escape }}<br />{% endif %}
                {% if order.shipping_address.company != blank %}{{ order.shipping_address.company | escape }}<br />{% endif %}
                {% if order.shipping_address.address1 != blank %}{{ order.shipping_address.address1 | escape }}<br />{% endif %}
                {% if order.shipping_address.address2 != blank %}{{ order.shipping_address.address2 | escape }}<br />{% endif %}
                {% if order.shipping_address.city != blank %}{{ order.shipping_address.city | escape }}{% if order.shipping_address.province_code != blank %}, {{ order.shipping_address.province_code | escape }}{% elsif order.shipping_address.province != blank %}, {{ order.shipping_address.province | escape }}{% endif %}{% if order.shipping_address.zip != blank %} {{ order.shipping_address.zip | upcase | escape }}{% endif %}<br />{% endif %}
                {% if order.shipping_address.country != blank %}{{ order.shipping_address.country | escape }}<br />{% endif %}
                {% if order.shipping_address.phone != blank %}{{ order.shipping_address.phone | escape }}{% endif %}
              </div>
            {% endif %}
          </div>

          <hr class="shopify-inv-hr" />

          <h2 class="shopify-inv-section-title">Order Details</h2>

          <!-- Line Items Table (Shopify Default table-tabular) -->
          <div class="shopify-inv-table-wrap">
            <table class="shopify-inv-table table-tabular">
              <thead>
                <tr>
                  <th scope="col" style="width: 15%;">Quantity</th>
                  <th scope="col" style="width: 55%;">Item</th>
                  <th scope="col" style="width: 30%; text-align: right;">Price</th>
                </tr>
              </thead>
              <tbody>
                {% for line in order.line_items limit: 50 %}
                  {% if line.original_line_price_set.presentment_money.amount != blank %}
                    {% assign inv_orig_sub = line.original_line_price_set.presentment_money.amount %}
                  {% elsif line.original_line_price != blank %}
                    {% assign inv_orig_sub = line.original_line_price | money_without_currency %}
                  {% else %}
                    {% assign inv_orig_sub = "" %}
                  {% endif %}
                  {% if line.final_line_price_set.presentment_money.amount != blank %}
                    {% assign inv_sub = line.final_line_price_set.presentment_money.amount %}
                  {% elsif line.original_line_price_set.presentment_money.amount != blank %}
                    {% assign inv_sub = line.original_line_price_set.presentment_money.amount %}
                  {% elsif line.final_line_price != blank %}
                    {% assign inv_sub = line.final_line_price | money_without_currency %}
                  {% elsif line.price != blank %}
                    {% assign inv_sub = line.price | money_without_currency %}
                  {% else %}
                    {% assign inv_sub = "0.00" %}
                  {% endif %}
                  <tr>
                    <td scope="row">{{ line.quantity }}</td>
                    <td>
                      <div class="shopify-inv-item-title">{{ line.title | escape }}</div>
                      {% if line.variant_title and line.variant_title != 'Default Title' %}
                        <div class="shopify-inv-subdued">{{ line.variant_title | escape }}</div>
                      {% endif %}
                      {% if line.sku != blank %}
                        <div class="shopify-inv-subdued">SKU: {{ line.sku | escape }}</div>
                      {% endif %}
                      {% if line.line_level_discount_allocations.size > 0 %}
                        <div class="shopify-inv-subdued">
                          {% for discount_allocation in line.line_level_discount_allocations %}
                            {{ discount_allocation.discount_application.title | escape }} (-{{ discount_allocation.amount | money }}){% unless forloop.last %}<br />{% endunless %}
                          {% endfor %}
                        </div>
                      {% endif %}
                    </td>
                    <td style="text-align: right; white-space: nowrap;">
                      {% if inv_orig_sub != blank and inv_orig_sub != inv_sub %}
                        <span class="shopify-inv-subdued" style="margin-right: 6px;"><s class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ inv_orig_sub }}">{{ curr_symbol }}{{ inv_orig_sub }}</s></span>
                      {% endif %}
                      <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ inv_sub }}">{{ curr_symbol }}{{ inv_sub }}</span>
                    </td>
                  </tr>
                {% endfor %}
              </tbody>
            </table>
          </div>

          <!-- Note / Payment Details & Financial Totals -->
          <div class="shopify-inv-summary-row">
            <div class="shopify-inv-notes-col">
              {% if order.note != blank %}
                <h3 class="shopify-inv-sub-title">Note</h3>
                <p class="shopify-inv-note-text">{{ order.note | escape }}</p>
              {% endif %}

              <h3 class="shopify-inv-sub-title">Payment Details</h3>
              <p class="shopify-inv-note-text" style="margin-bottom: 0;">
                Payment status: {{ order.financial_status_label | default: order.financial_status | capitalize | escape }}<br />
                {% if order.transactions.size > 0 and order.transactions.first.gateway_display_name != blank %}
                  Payment method: {{ order.transactions.first.gateway_display_name | escape }}<br />
                {% endif %}
                {% if order.shipping_methods.size > 0 %}
                  Shipping method: {{ order.shipping_methods.first.title | escape }}
                {% endif %}
              </p>
            </div>

            <div class="shopify-inv-totals-col">
              <table class="shopify-inv-totals-table">
                <tbody>
                  <tr>
                    <td>Subtotal:</td>
                    <td>
                      <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ calc_subtotal }}">{{ curr_symbol }}{{ calc_subtotal }}</span>
                    </td>
                  </tr>

                  {% if order.cart_level_discount_applications.size > 0 %}
                    {% for discount_application in order.cart_level_discount_applications %}
                      <tr>
                        <td>Discount ({{ discount_application.title | escape }}):</td>
                        <td>-{{ discount_application.total_allocated_amount | money }}</td>
                      </tr>
                    {% endfor %}
                  {% elsif calc_discounts != "0.00" and calc_discounts != "0" %}
                    <tr>
                      <td>Discount{% if order.discount_applications.size > 0 %} ({{ order.discount_applications.first.title | escape }}){% endif %}:</td>
                      <td>-<span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ calc_discounts }}">{{ curr_symbol }}{{ calc_discounts }}</span></td>
                    </tr>
                  {% endif %}

                  {% if order.shipping_methods.size > 0 %}
                    {% for shipping_method in order.shipping_methods %}
                      <tr>
                        <td>Shipping ({{ shipping_method.title | escape }}):</td>
                        <td>{{ shipping_method.price | money }}</td>
                      </tr>
                    {% endfor %}
                  {% elsif order.shipping_address %}
                    <tr>
                      <td>Shipping:</td>
                      <td>
                        <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ calc_shipping }}">{{ curr_symbol }}{{ calc_shipping }}</span>
                      </td>
                    </tr>
                  {% endif %}

                  {% if order.tax_lines.size > 0 %}
                    {% for tax_line in order.tax_lines %}
                      <tr>
                        <td>{{ tax_line.title | escape }} ({{ tax_line.rate_percentage }}%):</td>
                        <td>{{ tax_line.price | money }}</td>
                      </tr>
                    {% endfor %}
                  {% elsif calc_tax != "0.00" and calc_tax != "0" %}
                    <tr>
                      <td>Total tax:</td>
                      <td>
                        <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ calc_tax }}">{{ curr_symbol }}{{ calc_tax }}</span>
                      </td>
                    </tr>
                  {% endif %}

                  <tr class="shopify-inv-total-line">
                    <td>Total:</td>
                    <td>
                      <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ order_total }}">{{ curr_symbol }}{{ order_total }}</span>
                    </td>
                  </tr>

                  {% if order.total_refunded_amount and order.total_refunded_amount > 0 %}
                    <tr class="shopify-inv-paid-line">
                      <td>Refunded:</td>
                      <td>-{{ order.total_refunded_amount | money }}</td>
                    </tr>
                  {% endif %}

                  {% if order.financial_status == 'paid' %}
                    <tr class="shopify-inv-paid-line">
                      <td>Total paid:</td>
                      <td>
                        <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ order_total }}">{{ curr_symbol }}{{ order_total }}</span>
                      </td>
                    </tr>
                  {% endif %}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Shopify Default Invoice Footer -->
          <div class="shopify-inv-footer portal-invoice-footer-strip">
            {% if shop.email != blank %}
              If you have any questions, please send an email to <u>{{ shop.email | escape }}</u>
            {% else %}
              Thank you for shopping with {{ shop.name | escape }}.
            {% endif %}
          </div>
        </div>
      </div>

      <!-- In-App Shopify-Default Style Courier Tracking & Order Status View -->
      {% assign tr_company = '' %}
      {% assign tr_number = '' %}
      {% assign tr_url = '' %}
      {% assign tr_shipped_at = '' %}
      {% assign tr_is_pickup = false %}
      {% if order.fulfillments.size > 0 %}
        {% assign tr_f = order.fulfillments.first %}
        {% assign tr_company = tr_f.tracking_company | default: '' %}
        {% assign tr_number = tr_f.tracking_number | default: '' %}
        {% assign tr_url = tr_f.tracking_url | default: '' %}
        {% assign tr_shipped_at = tr_f.created_at | date: "%b %d, %Y" %}
        {% if tr_f.fulfillment_type == 'pickup' or order.pickup_in_store or tr_f.service == 'pickup' %}
          {% assign tr_is_pickup = true %}
        {% endif %}
      {% else %}
        {% for li in order.line_items %}
          {% if li.fulfillment %}
            {% if tr_company == blank and li.fulfillment.tracking_company != blank %}
              {% assign tr_company = li.fulfillment.tracking_company %}
            {% endif %}
            {% if tr_number == blank and li.fulfillment.tracking_number != blank %}
              {% assign tr_number = li.fulfillment.tracking_number %}
            {% endif %}
            {% if tr_url == blank and li.fulfillment.tracking_url != blank %}
              {% assign tr_url = li.fulfillment.tracking_url %}
            {% endif %}
            {% if tr_shipped_at == blank and li.fulfillment.created_at != blank %}
              {% assign tr_shipped_at = li.fulfillment.created_at | date: "%b %d, %Y" %}
            {% endif %}
          {% endif %}
        {% endfor %}
      {% endif %}

      {% assign tr_step = 1 %}
      {% assign tr_badge = 'Confirmed' %}
      {% assign tr_headline = 'Your order is confirmed' %}
      {% assign tr_sub = 'We have received your order and are preparing it for dispatch. Courier tracking updates will appear here.' %}
      {% if order.cancelled %}
        {% assign tr_step = 0 %}
        {% assign tr_badge = 'Cancelled' %}
        {% assign tr_headline = 'Your order has been cancelled' %}
        {% assign tr_sub = 'If you have questions about this cancellation or refund, please contact our support team.' %}
      {% elsif tr_is_pickup and order.fulfillment_status == 'fulfilled' %}
        {% assign tr_step = 3 %}
        {% assign tr_badge = 'Ready for Pickup' %}
        {% assign tr_headline = 'Your order is ready for pickup' %}
        {% assign tr_sub = 'Please visit the store pickup location with your order confirmation.' %}
      {% elsif order.fulfillment_status == 'fulfilled' %}
        {% assign tr_step = 2 %}
        {% assign tr_badge = 'On its way' %}
        {% assign tr_headline = 'Your order is on its way' %}
        {% assign tr_sub = 'Your shipment has been packed and dispatched. Live courier scan updates are displayed below.' %}
      {% elsif order.fulfillment_status == 'partial' %}
        {% assign tr_step = 2 %}
        {% assign tr_badge = 'Partially Shipped' %}
        {% assign tr_headline = 'Part of your order is on its way' %}
        {% assign tr_sub = 'Some items in your order have shipped while the remaining items are being prepared.' %}
      {% endif %}

      <div id="portal-track-view-{{ order.id }}" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" class="portal-order-track-detail" style="display:none;">
        <!-- Top Action Bar -->
        <div class="portal-track-topbar">
          <button type="button" class="portal-button-secondary portal-btn-back-to-orders" onclick="if(window.closeOrderTracking){window.closeOrderTracking();} return false;" style="font-weight:600; font-size:14px; padding:9px 18px; gap:6px; cursor:pointer;">
            <i class="fi fi-rr-arrow-small-left" aria-hidden="true"></i> Back to All Orders
          </button>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <span class="portal-track-sync-pill" data-track-sync-status>
              <span style="color:var(--portal-primary);">●</span> Ready
            </span>
            <button type="button" class="portal-button-secondary portal-btn-refresh-tracking" onclick="if(window.refreshOrderTracking){window.refreshOrderTracking('{{ order.id }}', this);} return false;" style="font-size:13px; padding:8px 13px; cursor:pointer;" title="Refresh live courier scans">
              <i class="fi fi-rr-refresh" aria-hidden="true"></i> Refresh
            </button>
            <button type="button" class="portal-button portal-btn-view-invoice" onclick="if(window.openOrderInvoice){window.openOrderInvoice(this);} return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" style="font-size:13px; padding:8px 15px; font-weight:600; cursor:pointer;">
              <i class="fi fi-rr-document" aria-hidden="true"></i> View Invoice
            </button>
          </div>
        </div>

        <!-- Shopify-Style Order Confirmation & Status Header -->
        <div class="portal-track-hero-card">
          <div class="portal-track-hero-left">
            <div class="portal-track-check-badge{% if order.cancelled %} is-cancelled{% endif %}" data-track-check-badge>
              {% if order.cancelled %}<i class="fi fi-rr-cross-small" aria-hidden="true"></i>{% elsif tr_step >= 2 %}<i class="fi fi-rr-truck-side" aria-hidden="true"></i>{% else %}<i class="fi fi-rr-check" aria-hidden="true"></i>{% endif %}
            </div>
            <div>
              <div style="font-size:12px; color:var(--portal-text-muted); font-weight:500;">
                Confirmation {{ order.name | escape }} &bull; Placed {{ order.created_at | date: "%B %d, %Y" }}
              </div>
              <div style="font-family:var(--portal-heading-font); font-size:26px; font-weight:400; color:var(--portal-text); line-height:1.15; margin-top:2px;">
                Thank you, {{ customer.first_name | default: order.shipping_address.first_name | default: "Valued Customer" | escape }}!
              </div>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            {% if order.financial_status == 'paid' %}
              <span class="portal-status-pill paid">● Paid</span>
            {% else %}
              <span class="portal-status-pill unfulfilled">● {{ order.financial_status_label | default: order.financial_status | capitalize | escape }}</span>
            {% endif %}
            <span class="portal-status-pill {% if order.cancelled %}unfulfilled{% elsif tr_step >= 2 %}fulfilled{% else %}unfulfilled{% endif %}" data-track-status-pill>
              ● {{ tr_badge }}
            </span>
          </div>
        </div>

        <!-- 2-Column Shopify Default Order Status Grid -->
        <div class="portal-track-grid">
          <!-- Left Main Column: Progress Stepper, Courier & Scans, Order Details -->
          <div class="portal-track-col">
            <!-- 1. Live Delivery Status & 4-Step Progress Stepper -->
            <div class="portal-track-card">
              <h3 class="portal-track-card-title" data-track-headline>{{ tr_headline }}</h3>
              <p class="portal-track-status-sub" data-track-sub>{{ tr_sub }}</p>

              <div class="portal-track-stepper" data-track-stepper>
                {% if order.cancelled %}
                  <div style="grid-column:1/-1; padding:12px 16px; background:#FEF2F2; border:1px solid #FECACA; border-radius:8px; color:#991B1B; font-size:13.5px; font-weight:500; display:flex; align-items:center; gap:6px;">
                    <i class="fi fi-rr-cross-small" aria-hidden="true"></i>
                    <span>This order was cancelled{% if order.cancelled_at %} on {{ order.cancelled_at | date: "%B %d, %Y" }}{% endif %}{% if order.cancel_reason_label %} ({{ order.cancel_reason_label | escape }}){% endif %}.</span>
                  </div>
                {% else %}
                  <div class="portal-track-step {% if tr_step > 1 %}is-done{% elsif tr_step == 1 %}is-current{% endif %}">
                    <div class="portal-track-step-dot"><i class="fi fi-rr-check" aria-hidden="true"></i></div>
                    <div>
                      <div class="portal-track-step-label">Confirmed</div>
                      <div class="portal-track-step-date">{{ order.created_at | date: "%b %d" }}</div>
                    </div>
                  </div>
                  <div class="portal-track-step {% if tr_step > 2 %}is-done{% elsif tr_step == 2 %}is-current{% endif %}">
                    <div class="portal-track-step-dot">{% if tr_step > 2 %}<i class="fi fi-rr-check" aria-hidden="true"></i>{% else %}2{% endif %}</div>
                    <div>
                      <div class="portal-track-step-label">{% if tr_is_pickup %}Preparing{% else %}On its way{% endif %}</div>
                      {% if tr_shipped_at != blank %}<div class="portal-track-step-date">{{ tr_shipped_at }}</div>{% endif %}
                    </div>
                  </div>
                  <div class="portal-track-step {% if tr_step > 3 %}is-done{% elsif tr_step == 3 %}is-current{% endif %}">
                    <div class="portal-track-step-dot">{% if tr_step > 3 %}<i class="fi fi-rr-check" aria-hidden="true"></i>{% else %}3{% endif %}</div>
                    <div>
                      <div class="portal-track-step-label">{% if tr_is_pickup %}Ready for pickup{% else %}Out for delivery{% endif %}</div>
                    </div>
                  </div>
                  <div class="portal-track-step {% if tr_step >= 4 %}is-done{% endif %}">
                    <div class="portal-track-step-dot">{% if tr_step >= 4 %}<i class="fi fi-rr-check" aria-hidden="true"></i>{% else %}4{% endif %}</div>
                    <div>
                      <div class="portal-track-step-label">{% if tr_is_pickup %}Picked up{% else %}Delivered{% endif %}</div>
                    </div>
                  </div>
                {% endif %}
              </div>
            </div>

            <!-- 2. Courier Tracking & Scan History Timeline -->
            <div class="portal-track-card">
              <div class="portal-track-card-header">
                <div>
                  <h3 class="portal-track-card-title">Courier &amp; Shipment Tracking</h3>
                  <p class="portal-track-status-sub" style="margin-top:2px;">Live carrier reference and delivery scan updates</p>
                </div>
              </div>

              <div data-track-shipments-body>
                {% if tr_is_pickup %}
                  <div class="portal-track-shipment-box" style="background:#F0FDF4; border-color:#BBF7D0;">
                    <div style="font-size:15px; font-weight:700; color:#166534; display:inline-flex; align-items:center; gap:6px;"><i class="fi fi-rr-shop" aria-hidden="true"></i> Local Store Pickup</div>
                    {% if order.fulfillments.first.location %}
                      <div style="font-size:13.5px; color:#15803D; margin-top:4px;"><strong>Location:</strong> {{ order.fulfillments.first.location.name | escape }}</div>
                      {% if order.fulfillments.first.location.address %}
                        <div style="font-size:13px; color:#166534; margin-top:2px;">{{ order.fulfillments.first.location.address.address1 | escape }}{% if order.fulfillments.first.location.address.city %}, {{ order.fulfillments.first.location.address.city | escape }}{% endif %}</div>
                      {% endif %}
                    {% endif %}
                  </div>
                {% elsif tr_number != blank or tr_company != blank or order.fulfillment_status == 'fulfilled' or order.fulfillment_status == 'partial' %}
                  <div class="portal-track-shipment-box">
                    <div class="portal-track-shipment-head">
                      <div>
                        <div style="font-size:11.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--portal-gold-dark);">Courier Shipment</div>
                        <div style="font-size:15px; font-weight:600; color:var(--portal-text); margin-top:2px; display:inline-flex; align-items:center; gap:6px;">
                          <i class="fi fi-rr-truck-side" aria-hidden="true"></i> {{ tr_company | default: order.shipping_methods.first.title | default: "Assigned Courier" | escape }}
                        </div>
                      </div>
                      <span class="portal-status-pill fulfilled">● {{ tr_badge }}</span>
                    </div>

                    {% if tr_number != blank or tr_url != blank %}
                      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:10px;">
                        {% if tr_number != blank %}
                          <div class="portal-track-number-pill">
                            <span style="font-family:var(--portal-font-modern); font-size:11.5px; font-weight:600; color:var(--portal-text-muted); text-transform:uppercase;">Tracking #</span>
                            <span>{{ tr_number | escape }}</span>
                            <button type="button" class="portal-track-copy-btn portal-btn-copy-tracking" data-tracking-number="{{ tr_number | escape }}" onclick="if(window.copyPortalTrackingNumber){window.copyPortalTrackingNumber('{{ tr_number | escape }}', this);} return false;">Copy</button>
                          </div>
                        {% endif %}
                        {% if tr_url != blank %}
                          {% unless tr_url contains '/orders/' %}
                            <a href="{{ tr_url }}" target="_blank" rel="noopener noreferrer" class="portal-btn-sm" style="color:var(--portal-primary); font-weight:600;">
                              Track on {{ tr_company | default: "Carrier Site" | escape }} <i class="fi fi-rr-arrow-up-right-from-square" aria-hidden="true"></i>
                            </a>
                          {% endunless %}
                        {% endif %}
                      </div>
                    {% endif %}

                    <div style="margin-top:12px; padding-top:12px; border-top:1px dashed var(--portal-border);">
                      <div style="font-size:11.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--portal-gold-dark); margin-bottom:8px;">
                        Courier Scan &amp; Shipment Updates
                      </div>
                      <ul class="portal-track-timeline">
                        <li class="portal-track-event is-latest">
                          <div class="portal-track-event-title">Dispatched via {{ tr_company | default: "Courier Partner" | escape }}</div>
                          <div class="portal-track-event-msg">
                            {% if tr_number != blank %}Tracking number {{ tr_number | escape }} has been assigned to your package.{% else %}Your order has been fulfilled and dispatched.{% endif %}
                          </div>
                          {% if tr_shipped_at != blank %}
                            <div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> {{ tr_shipped_at }}</span></div>
                          {% endif %}
                        </li>
                        <li class="portal-track-event">
                          <div class="portal-track-event-title">Order Confirmed</div>
                          <div class="portal-track-event-msg">Order {{ order.name | escape }} was confirmed and queued for packing.</div>
                          <div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> {{ order.created_at | date: "%b %d, %Y at %I:%M %p" }}</span></div>
                        </li>
                      </ul>
                    </div>
                  </div>
                {% else %}
                  <div class="portal-track-shipment-box">
                    <div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">
                      <span style="font-size:20px; color:var(--portal-primary);"><i class="fi fi-rr-box-open" aria-hidden="true"></i></span>
                      <div>
                        <div style="font-size:14.5px; font-weight:600; color:var(--portal-text);">Preparing Shipment</div>
                        <div style="font-size:13px; color:var(--portal-text-muted);">Tracking number and courier scan updates will appear automatically once your order is dispatched.</div>
                      </div>
                    </div>
                    <div style="margin-top:12px; padding-top:12px; border-top:1px dashed var(--portal-border);">
                      <div style="font-size:11.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--portal-gold-dark); margin-bottom:8px;">
                        Order Timeline
                      </div>
                      <ul class="portal-track-timeline">
                        {% if order.cancelled %}
                          <li class="portal-track-event is-latest">
                            <div class="portal-track-event-title">Order Cancelled</div>
                            <div class="portal-track-event-msg">{{ order.cancel_reason_label | default: "Order was cancelled." | escape }}</div>
                            {% if order.cancelled_at %}<div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> {{ order.cancelled_at | date: "%b %d, %Y at %I:%M %p" }}</span></div>{% endif %}
                          </li>
                        {% endif %}
                        <li class="portal-track-event{% unless order.cancelled %} is-latest{% endunless %}">
                          <div class="portal-track-event-title">Order Confirmed</div>
                          <div class="portal-track-event-msg">We received your order {{ order.name | escape }} and notified our fulfillment team.</div>
                          <div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;"><i class="fi fi-rr-clock" aria-hidden="true"></i> {{ order.created_at | date: "%b %d, %Y at %I:%M %p" }}</span></div>
                        </li>
                      </ul>
                    </div>
                  </div>
                {% endif %}
              </div>
            </div>

            <!-- 3. Order Details (Shopify Default 2x2 Grid) -->
            <div class="portal-track-card">
              <div class="portal-track-card-header" style="margin-bottom:16px;">
                <h3 class="portal-track-card-title">Order Details</h3>
              </div>
              <div class="portal-track-details-grid">
                <div>
                  <div class="portal-track-detail-label">Contact Information</div>
                  <div class="portal-track-detail-val">
                    <div>{{ order.email | default: customer.email | escape }}</div>
                    {% if order.phone != blank or order.shipping_address.phone != blank or customer.phone != blank %}
                      <div style="color:var(--portal-text-muted); margin-top:2px;">
                        {{ order.phone | default: order.shipping_address.phone | default: customer.phone | escape }}
                      </div>
                    {% endif %}
                  </div>
                </div>

                <div>
                  <div class="portal-track-detail-label">Payment</div>
                  <div class="portal-track-detail-val">
                    <div><strong>{{ order.financial_status_label | default: order.financial_status | capitalize | escape }}</strong> &mdash; <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ order_total }}">{{ curr_symbol }}{{ order_total }}</span></div>
                    <div style="color:var(--portal-text-muted); margin-top:2px;" data-track-payment-gateway>
                      {% if order.transactions.size > 0 %}
                        {{ order.transactions.first.gateway_display_name | default: "Online Payment" | escape }}
                      {% else %}
                        Online Payment
                      {% endif %}
                    </div>
                  </div>
                </div>

                <div>
                  <div class="portal-track-detail-label">Shipping Address</div>
                  <div class="portal-track-detail-val" style="color:var(--portal-text-muted);">
                    {% if order.shipping_address %}
                      <strong style="color:var(--portal-text);">{{ order.shipping_address.name | default: customer.name | escape }}</strong><br/>
                      {% if order.shipping_address.company != blank %}{{ order.shipping_address.company | escape }}<br/>{% endif %}
                      {{ order.shipping_address.address1 | escape }}<br/>
                      {% if order.shipping_address.address2 != blank %}{{ order.shipping_address.address2 | escape }}<br/>{% endif %}
                      {{ order.shipping_address.city | escape }}{% if order.shipping_address.province != blank %}, {{ order.shipping_address.province | escape }}{% endif %} {{ order.shipping_address.zip | escape }}<br/>
                      {{ order.shipping_address.country | escape }}
                    {% else %}
                      No physical shipping address recorded
                    {% endif %}
                  </div>
                </div>

                <div>
                  <div class="portal-track-detail-label">Billing Address</div>
                  <div class="portal-track-detail-val" style="color:var(--portal-text-muted);">
                    {% if order.billing_address %}
                      <strong style="color:var(--portal-text);">{{ order.billing_address.name | default: customer.name | escape }}</strong><br/>
                      {% if order.billing_address.company != blank %}{{ order.billing_address.company | escape }}<br/>{% endif %}
                      {{ order.billing_address.address1 | escape }}<br/>
                      {% if order.billing_address.address2 != blank %}{{ order.billing_address.address2 | escape }}<br/>{% endif %}
                      {{ order.billing_address.city | escape }}{% if order.billing_address.province != blank %}, {{ order.billing_address.province | escape }}{% endif %} {{ order.billing_address.zip | escape }}<br/>
                      {{ order.billing_address.country | escape }}
                    {% else %}
                      Same as shipping address
                    {% endif %}
                  </div>
                </div>

                <div style="grid-column: 1 / -1; padding-top:10px; border-top:1px solid var(--portal-border-light);">
                  <div class="portal-track-detail-label">Shipping Method</div>
                  <div class="portal-track-detail-val">
                    {{ order.shipping_methods.first.title | default: "Standard Delivery" | escape }}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right Sidebar: Shopify-Default Order Summary -->
          <div class="portal-track-col">
            <div class="portal-track-card">
              <div class="portal-track-card-header" style="margin-bottom:10px;">
                <h3 class="portal-track-card-title">Order Summary</h3>
                <span style="font-size:12.5px; color:var(--portal-text-muted);">{{ order.line_items.size }} item{% if order.line_items.size != 1 %}s{% endif %}</span>
              </div>

              <div>
                {% for line in order.line_items limit: 50 %}
                  {% if line.final_line_price_set.presentment_money.amount != blank %}
                    {% assign tr_line_sub = line.final_line_price_set.presentment_money.amount %}
                  {% elsif line.original_line_price_set.presentment_money.amount != blank %}
                    {% assign tr_line_sub = line.original_line_price_set.presentment_money.amount %}
                  {% elsif line.final_line_price != blank %}
                    {% assign tr_line_sub = line.final_line_price | money_without_currency %}
                  {% else %}
                    {% assign tr_line_sub = line.price | money_without_currency %}
                  {% endif %}
                  <div class="portal-track-summary-item">
                    <div style="display:flex; align-items:center; gap:12px; min-width:0;">
                      <div class="portal-track-thumb-wrap">
                        {% if line.image %}
                          <img src="{{ line.image | image_url: width: 120 }}" alt="{{ line.title | escape }}" loading="lazy" />
                        {% else %}
                          <span style="font-size:20px; color:var(--portal-primary);"><i class="fi fi-rr-box-open" aria-hidden="true"></i></span>
                        {% endif %}
                        <span class="portal-track-qty-badge">{{ line.quantity }}</span>
                      </div>
                      <div style="min-width:0;">
                        <div style="font-size:14px; font-weight:600; color:var(--portal-text); line-height:1.35; word-break:break-word;">
                          {{ line.title | escape }}
                        </div>
                        {% if line.variant_title and line.variant_title != 'Default Title' %}
                          <div style="font-size:12px; color:var(--portal-text-muted); margin-top:2px;">
                            {{ line.variant_title | escape }}
                          </div>
                        {% endif %}
                      </div>
                    </div>
                    <div class="portal-order-total-price" style="font-size:14px; font-weight:600; color:var(--portal-text); white-space:nowrap;" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ tr_line_sub }}">
                      {{ curr_symbol }}{{ tr_line_sub }}
                    </div>
                  </div>
                {% endfor %}
              </div>

              <div class="portal-track-summary-totals">
                <div class="portal-track-summary-row">
                  <span>Subtotal</span>
                  <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ calc_subtotal }}">{{ curr_symbol }}{{ calc_subtotal }}</span>
                </div>
                {% if calc_discounts != "0.00" and calc_discounts != "0" %}
                  <div class="portal-track-summary-row" style="color:#166534;">
                    <span>Discounts</span>
                    <span>-{{ curr_symbol }}{{ calc_discounts }}</span>
                  </div>
                {% endif %}
                <div class="portal-track-summary-row">
                  <span>Shipping</span>
                  <span>{% if calc_shipping != "0.00" and calc_shipping != "0" %}{{ curr_symbol }}{{ calc_shipping }}{% else %}Free{% endif %}</span>
                </div>
                <div class="portal-track-summary-row">
                  <span>Taxes</span>
                  <span>{% if calc_tax != "0.00" and calc_tax != "0" %}{{ curr_symbol }}{{ calc_tax }}{% else %}Included{% endif %}</span>
                </div>
                <div class="portal-track-summary-grand">
                  <span style="font-size:15px;">Total <span style="font-size:11.5px; font-weight:500; color:var(--portal-text-muted);">({{ order_curr }})</span></span>
                  <span class="portal-order-total-price" style="font-family:var(--portal-heading-font); font-size:23px; font-weight:400; color:var(--portal-primary);" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ order_total }}">
                    {{ curr_symbol }}{{ order_total }}
                  </span>
                </div>
              </div>

              <div style="margin-top:16px; padding-top:14px; border-top:1px dashed var(--portal-border); display:flex; flex-direction:column; gap:8px;">
                <button type="button" class="portal-button-secondary portal-btn-view-invoice" onclick="if(window.openOrderInvoice){window.openOrderInvoice(this);} return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" style="width:100%; justify-content:center; font-size:13px; padding:9px 14px; cursor:pointer;">
                  <i class="fi fi-rr-document" aria-hidden="true"></i> Open Tax Invoice &amp; Receipt
                </button>
                ${safeSupportUrl ? `<a href="${safeSupportUrl}" target="_blank" rel="noopener" class="portal-button-secondary" style="width:100%; justify-content:center; font-size:13px; padding:9px 14px;"><i class="fi fi-rr-comment-alt" aria-hidden="true"></i> Need Help? Contact Support</a>` : ""}
              </div>
            </div>
          </div>
        </div>
      </div>
    {% endfor %}
    </div>
  {% endif %}
</div>`;
}

function renderAddressesPanel(config: any, pathPrefix: string, appSettings: any = {}) {
  const addressTitle = escapeHtml(config?.customAddressTitle || "Saved Shipping Addresses");
  const addressSub = escapeHtml(config?.customAddressSubtitle || "Manage your verified shipping destinations and primary delivery address.");
  const reqFields = appSettings?.address?.fields || {};
  const reqFirst = reqFields.firstName === true;
  const reqLast = reqFields.lastName === true;
  const reqCompany = reqFields.company === true;
  const reqAddress = reqFields.address !== false;
  const reqApt = reqFields.apartment === true;
  const reqCity = reqFields.city !== false;
  const reqZip = reqFields.zip !== false;
  const reqPhone = reqFields.phone === true;
  const allowedCountries = getAllowedCountries(appSettings);
  const countryOptionsHtml =
    allowedCountries.length > 0
      ? `${allowedCountries.length > 1 ? '<option value="">Select a country</option>' : ""}${allowedCountries
          .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
          .join("")}`
      : "{{ all_country_option_tags }}";
  const addressCardHtml = `
        <article class="portal-order-card" id="addr-card-{{ address.id }}" style="margin-bottom:0; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
              <span style="font-family:var(--portal-font-editorial); font-size:20px; font-weight:600; color:var(--portal-text);">
                {{ address.name | default: "Shipping Address" | escape }}
              </span>
              {% if is_default_addr %}
                <span class="portal-status-pill fulfilled" style="font-size:11px;"><i class="fi fi-rr-sparkles" aria-hidden="true"></i> Default</span>
              {% endif %}
            </div>

            <div style="color:#475569; font-size:15px; line-height:1.6; font-family:var(--portal-font-modern);">
              {% if address.country_code == 'JP' %}
                <!-- Localized Japanese Postal Format (MOD-11) -->
                <div>〒{{ address.zip | escape }}</div>
                <div>{{ address.province | escape }} {{ address.city | escape }}</div>
                <div>{{ address.address1 | escape }}{% if address.address2 != blank %} {{ address.address2 | escape }}{% endif %}</div>
                {% if address.company != blank %}<div>{{ address.company | escape }}</div>{% endif %}
                <div style="font-weight:600; margin-top:3px; color:var(--portal-heading, #0F172A);">{{ address.last_name | escape }} {{ address.first_name | escape }} 様</div>
              {% elsif address.country_code == 'DE' or address.country_code == 'AT' %}
                <!-- Localized German/Austrian Postal Format (MOD-11) -->
                <div style="font-weight:600; color:var(--portal-heading, #0F172A);">{{ address.name | escape }}</div>
                {% if address.company != blank %}<div>{{ address.company | escape }}</div>{% endif %}
                <div>{{ address.address1 | escape }}{% if address.address2 != blank %} {{ address.address2 | escape }}{% endif %}</div>
                <div>{{ address.zip | escape }} {{ address.city | escape }}</div>
                <div>{{ address.country | escape }}</div>
              {% else %}
                <!-- Universal International Standard Format (MOD-11) -->
                {% if address.company != blank %}
                  <div>{{ address.company | escape }}</div>
                {% endif %}
                <div>{{ address.address1 | escape }}</div>
                {% if address.address2 != blank %}
                  <div>{{ address.address2 | escape }}</div>
                {% endif %}
                <div>
                  {% if address.city != blank %}{{ address.city | escape }}{% endif %}{% if address.province != blank or address.province_code != blank %}{% if address.city != blank %}, {% endif %}{{ address.province_code | default: address.province | escape }}{% endif %}{% if address.zip != blank %} {{ address.zip | escape }}{% endif %}
                </div>
                {% if address.country != blank %}
                  <div>{{ address.country | escape }}</div>
                {% endif %}
              {% endif %}
              {% if address.phone != blank %}
                <div style="font-size:13px; color:var(--portal-text-muted); margin-top:6px; display:inline-flex; align-items:center; gap:5px;">
                  <i class="fi fi-rr-phone-call" aria-hidden="true"></i> <span class="portal-phone-display" data-country-code="{{ address.country_code | default: address.country | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">{{ address.phone | escape }}</span>
                </div>
              {% endif %}
            </div>
          </div>

          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:20px; padding-top:14px; border-top:1px solid var(--portal-border-light);">
            <button type="button" class="portal-btn-sm portal-btn-edit-addr" data-id="{{ address.id }}" onclick="var f=document.getElementById('addr-edit-form-{{ address.id }}'); if(f){ var isH=f.style.display==='none'||!f.style.display; f.style.setProperty('display',isH?'block':'none','important'); } if(window.toggleEditAddress){ window.toggleEditAddress('{{ address.id }}',event); }"><i class="fi fi-rr-pencil" aria-hidden="true"></i> Edit</button>
            {% unless is_default_addr %}
              <form method="post" action="{{ localized_proxy_path }}?tab=addresses" style="display:inline;">
                <input type="hidden" name="action_type" value="set_default_address" />
                <input type="hidden" name="address_id" value="{{ address.id }}" />
                <button type="submit" class="portal-btn-sm"><i class="fi fi-rr-star" aria-hidden="true"></i> Make Default</button>
              </form>
            {% endunless %}
            <form method="post" action="{{ localized_proxy_path }}?tab=addresses" style="display:inline;" onsubmit="return confirm('Delete this saved location?');">
              <input type="hidden" name="action_type" value="delete_address" />
              <input type="hidden" name="address_id" value="{{ address.id }}" />
              <button type="submit" class="portal-btn-sm portal-btn-danger">Delete</button>
            </form>
          </div>

          <!-- Inline Edit Form -->
          <div id="addr-edit-form-{{ address.id }}" style="display:none; margin-top:16px; padding-top:16px; border-top:1px dashed var(--portal-gold-border);">
            <form method="post" action="{{ localized_proxy_path }}?tab=addresses" class="portal-ajax-form">
              <input type="hidden" name="action_type" value="update_address" />
              <input type="hidden" name="address_id" value="{{ address.id }}" />
              <div class="portal-form-grid">
                <div class="portal-form-group">
                  <label>First Name</label>
                  <input type="text" name="first_name" value="{{ address.first_name | escape }}" class="portal-input" />
                </div>
                <div class="portal-form-group">
                  <label>Last Name</label>
                  <input type="text" name="last_name" value="{{ address.last_name | escape }}" class="portal-input" />
                </div>
                <div class="portal-form-group portal-span-2">
                  <label>Company (Optional)</label>
                  <input type="text" name="company" value="{{ address.company | escape }}" class="portal-input" />
                </div>
                <div class="portal-form-group portal-span-2">
                  <label>Street Address *</label>
                  <input type="text" name="address1" value="{{ address.address1 | escape }}" required class="portal-input" />
                </div>
                <div class="portal-form-group portal-span-2">
                  <label>Apartment, suite (Optional)</label>
                  <input type="text" name="address2" value="{{ address.address2 | escape }}" class="portal-input" />
                </div>
                <div class="portal-form-group">
                  <label>City *</label>
                  <input type="text" name="city" value="{{ address.city | escape }}" required class="portal-input" />
                </div>
                <div class="portal-form-group">
                  <label>State / Province</label>
                  <input type="text" name="province" value="{{ address.province | escape }}" class="portal-input" />
                </div>
                <div class="portal-form-group">
                  <label>Postal / ZIP *</label>
                  <input type="text" name="zip" value="{{ address.zip | escape }}" required class="portal-input" />
                </div>
                <div class="portal-form-group">
                  <label>Country *</label>
                  <select name="country" class="portal-input portal-edit-country-select" data-current-country="{{ address.country | escape }}" required>
                    ${countryOptionsHtml}
                  </select>
                </div>
                <div class="portal-form-group portal-span-2">
                  <label>Phone</label>
                  <div class="portal-phone-group" data-country-code="{{ address.country_code | default: address.country | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">
                    <select name="phone_country_code" class="portal-input portal-country-code-select" aria-label="Country dial code">
                      ${renderCountryCodeOptionsHtml()}
                    </select>
                    <input type="tel" name="phone" value="{{ address.phone | escape }}" placeholder="Phone number" class="portal-input portal-phone-input" autocomplete="tel-national" />
                  </div>
                </div>
                {% unless is_default_addr %}
                  <div class="portal-form-group portal-span-2">
                    <label class="portal-checkbox-label">
                      <input type="checkbox" name="is_default" value="true" />
                      <span>Set as my primary delivery address</span>
                    </label>
                  </div>
                {% endunless %}
              </div>
              <div class="portal-form-actions">
                <button type="submit" class="portal-button">Update Address</button>
                <button type="button" class="portal-button-secondary portal-cancel-addr-edit" data-id="{{ address.id }}" onclick="var f=document.getElementById('addr-edit-form-{{ address.id }}'); if(f){ f.style.setProperty('display','none','important'); } if(window.toggleEditAddress){ window.toggleEditAddress('{{ address.id }}',event); }">Cancel</button>
              </div>
            </form>
          </div>
        </article>`;
  return `<div class="portal-panel">
  <div class="portal-panel-header">
    <div>
      <h2 class="portal-pane-title">${addressTitle}</h2>
      <p class="portal-pane-subtitle">${addressSub}</p>
    </div>
    <button type="button" class="portal-button" id="portal-open-add-address-btn" onclick="var box=document.getElementById('portal-add-address-box'); if(box){ box.style.setProperty('display','block','important'); } this.style.setProperty('display','none','important'); if(window.openAddAddress){ window.openAddAddress(event); }" style="cursor: pointer;">
      + Add New Address
    </button>
  </div>
  <hr class="portal-divider" />

  <!-- Add New Address Form -->
  <div id="portal-add-address-box" style="display:none; margin-bottom:32px; padding:28px; border:1px solid var(--portal-border); border-radius:var(--portal-radius); background:var(--portal-foreground);">
    <h3 style="margin:0 0 20px; font-size:22px; font-family:var(--portal-heading-font);">Add New Shipping Address</h3>
    <form method="post" action="{{ localized_proxy_path }}?tab=addresses" class="portal-ajax-form">
      <input type="hidden" name="action_type" value="create_address" />
      <div class="portal-form-grid">
        <div class="portal-form-group">
          <label>First Name${reqFirst ? " *" : ""}</label>
          <input type="text" name="first_name" value="{{ customer.first_name | escape }}"${reqFirst ? " required" : ""} class="portal-input" placeholder="First Name" />
        </div>
        <div class="portal-form-group">
          <label>Last Name${reqLast ? " *" : ""}</label>
          <input type="text" name="last_name" value="{{ customer.last_name | escape }}"${reqLast ? " required" : ""} class="portal-input" placeholder="Last Name" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label>Company / Apartment Suite${reqCompany ? " *" : " (Optional)"}</label>
          <input type="text" name="company"${reqCompany ? " required" : ""} placeholder="Apartment / Villa / Suite / Business" class="portal-input" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label>Street Address${reqAddress ? " *" : ""}</label>
          <input type="text" name="address1"${reqAddress ? " required" : ""} placeholder="Street address or P.O. Box" class="portal-input" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label>Apartment, suite, unit${reqApt ? " *" : " (Optional)"}</label>
          <input type="text" name="address2"${reqApt ? " required" : ""} placeholder="Apartment, suite, unit, building, floor" class="portal-input" />
        </div>
        <div class="portal-form-group">
          <label>City${reqCity ? " *" : ""}</label>
          <input type="text" name="city"${reqCity ? " required" : ""} class="portal-input" placeholder="City" />
        </div>
        <div class="portal-form-group">
          <label>State / Province</label>
          <input type="text" name="province" class="portal-input" placeholder="State / Province / Region" />
        </div>
        <div class="portal-form-group">
          <label>Postal / ZIP Code${reqZip ? " *" : ""}</label>
          <input type="text" name="zip"${reqZip ? " required" : ""} class="portal-input" placeholder="Postal / ZIP Code" />
        </div>
        <div class="portal-form-group">
          <label>Country *</label>
          <select name="country" id="address_country_new" class="portal-input" required>
            ${countryOptionsHtml}
          </select>
        </div>
        <div class="portal-form-group portal-span-2">
          <label for="address_phone_new">Recipient Contact Phone${reqPhone ? " *" : ""}</label>
          <div class="portal-phone-group" data-country-code="{{ customer.default_address.country_code | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">
            <select id="address_phone_country_new" name="phone_country_code" class="portal-input portal-country-code-select" aria-label="Country dial code">
              ${renderCountryCodeOptionsHtml()}
            </select>
            <input type="tel" id="address_phone_new" name="phone"${reqPhone ? " required" : ""} placeholder="Phone number" class="portal-input portal-phone-input" autocomplete="tel-national" />
          </div>
        </div>
        <div class="portal-form-group portal-span-2">
          <label class="portal-checkbox-label">
            <input type="checkbox" name="is_default" value="true" />
            <span>Set as my default shipping address</span>
          </label>
        </div>
      </div>
      <div class="portal-form-actions">
        <button type="submit" class="portal-button">Save Shipping Address</button>
        <button type="button" class="portal-button-secondary" id="portal-close-add-address-btn" onclick="var box=document.getElementById('portal-add-address-box'); if(box){ box.style.setProperty('display','none','important'); } var b=document.getElementById('portal-open-add-address-btn'); if(b){ b.style.setProperty('display','inline-flex','important'); } if(window.closeAddAddress){ window.closeAddAddress(event); }" style="cursor: pointer;">Cancel</button>
      </div>
    </form>
  </div>

  <!-- Address Cards Grid -->
  {% if customer.addresses.size == 0 %}
    <div style="text-align:center; padding:56px 24px; background:var(--portal-foreground); border:1px dashed var(--portal-border); border-radius:var(--portal-radius);">
      <div style="font-size:44px; margin-bottom:12px; color:var(--portal-primary);"><i class="fi fi-rr-marker" aria-hidden="true"></i></div>
      <h3 style="font-family:var(--portal-heading-font); font-size:26px; margin:0 0 8px; font-weight:400;">No Shipping Addresses Saved</h3>
      <p class="portal-pane-subtitle" style="max-width:420px; margin:0 auto 24px;">
        ${addressSub}
      </p>
    </div>
  {% else %}
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:20px;">
      {% assign default_addr_id = customer.default_address.id %}
      {% for address in customer.addresses %}
        {% assign is_default_addr = false %}
        {% if address == customer.default_address %}
          {% assign is_default_addr = true %}
        {% elsif default_addr_id != blank and address.id == default_addr_id %}
          {% assign is_default_addr = true %}
        {% endif %}
        {% if is_default_addr %}
          ${addressCardHtml}
        {% endif %}
      {% endfor %}
      {% for address in customer.addresses %}
        {% assign is_default_addr = false %}
        {% if address == customer.default_address %}
          {% assign is_default_addr = true %}
        {% elsif default_addr_id != blank and address.id == default_addr_id %}
          {% assign is_default_addr = true %}
        {% endif %}
        {% unless is_default_addr %}
          ${addressCardHtml}
        {% endunless %}
      {% endfor %}
    </div>
  {% endif %}
</div>`;
}

function renderVipRewardsPanel(circleTitle: string, circlePageUrl: string) {
  const cleanHandle = (circlePageUrl || "vip-rewards")
    .trim()
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/?pages\//i, "")
    .replace(/^\/+|\/+$/g, "")
    .split("?")[0]
    .split("#")[0] || "vip-rewards";
  const targetUrl = `/pages/${cleanHandle}`;

  return `<div class="portal-panel">
  {% assign circle_page = pages['${escapeHtml(cleanHandle)}'] %}
  <div class="portal-panel-header" style="align-items: center;">
    <div style="display: flex; align-items: center;">
      <h2 class="portal-pane-title" style="margin: 0; line-height: 1.2;">
        {% if circle_page and circle_page.title != blank %}
          {{ circle_page.title | escape }}
        {% else %}
          ${circleTitle}
        {% endif %}
      </h2>
    </div>
    <a href="{{ market_prefix }}${escapeHtml(targetUrl)}" target="_blank" rel="noopener" class="portal-button-secondary" style="font-size:14px; padding:7px 14px; text-decoration:none;">
      Open Full Page <i class="fi fi-rr-arrow-up-right-from-square" aria-hidden="true"></i>
    </a>
  </div>
  <hr class="portal-divider" style="margin-top: 16px; margin-bottom: 0;" />

  <div id="portal-circle-container" class="portal-page-container" style="margin-top: 0; padding-top: 0;">
    {% if circle_page and circle_page.content != blank %}
      <div class="portal-page-rte rte">
        {{ circle_page.content }}
      </div>
    {% else %}
      <div id="portal-circle-loader" style="text-align:center; padding:48px 16px; color:#64748B;">
        <div class="portal-spinner"></div>
        <p style="margin:10px 0 0; font-size:15px;">Loading content from /pages/${escapeHtml(cleanHandle)}...</p>
      </div>
      <div id="portal-circle-fetched-content" class="portal-page-rte rte" style="display:none;"></div>
      <iframe
        id="portal-circle-frame"
        src="{{ market_prefix }}${escapeHtml(targetUrl)}"
        style="display:none; width:100%; min-height:650px; border:1px solid var(--portal-border); border-radius:var(--portal-radius);"
        loading="lazy"
      ></iframe>
    {% endif %}
  </div>

  <script>
    (function() {
      var loader = document.getElementById("portal-circle-loader");
      var fetched = document.getElementById("portal-circle-fetched-content");
      var frame = document.getElementById("portal-circle-frame");

      function reapplyPortalCustomCss(targetFrame) {
        try {
          var customStyle = document.getElementById("portal-custom-css");
          if (!customStyle || !customStyle.textContent.trim()) return;
          // Move custom CSS to the very end of document.body so it overrides all theme & fetched section <style> tags
          if (document.body) {
            document.body.appendChild(customStyle);
          }
          // Also inject custom CSS (and portal CSS vars) at the end of same-origin iframe <body> if displayed
          if (targetFrame) {
            var injectIntoFrame = function() {
              try {
                var fDoc = targetFrame.contentDocument || (targetFrame.contentWindow && targetFrame.contentWindow.document);
                if (!fDoc || (!fDoc.body && !fDoc.head)) return;
                var targetParent = fDoc.body || fDoc.head;
                var existing = fDoc.getElementById("portal-custom-css-iframe");
                if (!existing) {
                  existing = fDoc.createElement("style");
                  existing.id = "portal-custom-css-iframe";
                }
                var rootCs = window.getComputedStyle(document.documentElement);
                var pVar = (rootCs.getPropertyValue("--portal-primary") || "").trim();
                var navBgVar = (rootCs.getPropertyValue("--portal-nav-active-bg") || pVar).trim();
                var navTxtVar = (rootCs.getPropertyValue("--portal-nav-active-text") || "#FFFFFF").trim();
                var varHeader = ":root{--portal-primary:" + (pVar || "#008060") + ";--portal-nav-active-bg:" + (navBgVar || "#008060") + ";--portal-nav-active-text:" + navTxtVar + ";} ";
                existing.textContent = varHeader + customStyle.textContent;
                targetParent.appendChild(existing);
              } catch(e) {}
            };
            targetFrame.addEventListener("load", injectIntoFrame);
            injectIntoFrame();
            setTimeout(injectIntoFrame, 300);
          }
        } catch(e) {}
      }

      function executeInjectedScripts(container) {
        try {
          var loadedSrcs = {};
          var existingScripts = document.scripts || [];
          for (var j = 0; j < existingScripts.length; j++) {
            if (existingScripts[j].src) loadedSrcs[existingScripts[j].src] = true;
          }
          var scripts = container.querySelectorAll("script");
          for (var k = 0; k < scripts.length; k++) {
            try {
              var oldScript = scripts[k];
              var sType = (oldScript.getAttribute("type") || "").trim().toLowerCase();
              if (sType && sType !== "text/javascript" && sType !== "application/javascript" && sType !== "module") {
                continue;
              }
              var srcAttr = oldScript.getAttribute("src");
              if (srcAttr) {
                var absSrc = new URL(srcAttr, window.location.origin).href;
                if (loadedSrcs[absSrc]) continue;
                loadedSrcs[absSrc] = true;
              }
              var newScript = document.createElement("script");
              Array.prototype.slice.call(oldScript.attributes).forEach(function(attr) {
                newScript.setAttribute(attr.name, attr.value);
              });
              if (!srcAttr && oldScript.textContent) {
                newScript.textContent = oldScript.textContent;
              }
              if (oldScript.parentNode) {
                oldScript.parentNode.replaceChild(newScript, oldScript);
              }
            } catch(innerErr) {}
          }
        } catch(e) {}
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function() { reapplyPortalCustomCss(null); });
      }

      if (!loader) {
        reapplyPortalCustomCss(null);
        setTimeout(function() { reapplyPortalCustomCss(null); }, 250);
        return;
      }

      fetch("{{ market_prefix }}${escapeHtml(targetUrl)}")
        .then(function(res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.text();
        })
        .then(function(html) {
          var parser = new DOMParser();
          var doc = parser.parseFromString(html, "text/html");

          var selectors = [
            "#MainContent .rte",
            "main .rte",
            ".page-content",
            ".main-page-content",
            "#MainContent",
            "main",
            ".main-content"
          ];
          var extracted = null;
          for (var i = 0; i < selectors.length; i++) {
            var el = doc.querySelector(selectors[i]);
            if (el && el.innerHTML.trim().length > 0) {
              extracted = el;
              break;
            }
          }

          if (extracted) {
            var unwanted = extracted.querySelectorAll("header, footer, nav, .announcement-bar, #shopify-section-header, #shopify-section-footer, .header-wrapper, .footer");
            unwanted.forEach(function(u) { u.remove(); });

            if (extracted.textContent.trim().length > 10 || extracted.querySelector("img, svg, video, form, table, [class*='loyalty'], [class*='progress'], [class*='tier']")) {
              fetched.innerHTML = extracted.innerHTML;
              loader.style.display = "none";
              fetched.style.display = "block";
              var firstChild = fetched.firstElementChild;
              if (firstChild) {
                firstChild.style.setProperty("margin-top", "0", "important");
                firstChild.style.setProperty("padding-top", "0", "important");
              }
              executeInjectedScripts(fetched);
              reapplyPortalCustomCss(null);
              setTimeout(function() { reapplyPortalCustomCss(null); }, 250);
              return;
            }
          }

          loader.style.display = "none";
          if (frame) {
            frame.style.display = "block";
            reapplyPortalCustomCss(frame);
          }
        })
        .catch(function() {
          loader.style.display = "none";
          if (frame) {
            frame.style.display = "block";
            reapplyPortalCustomCss(frame);
          }
        });
    })();
  </script>
</div>`;
}

type CustomProfileField = {
  id: string;
  label: string;
  type?: string;
  required?: boolean;
};

function getActiveCustomFields(appSettings: any = {}): CustomProfileField[] {
  if (!Array.isArray(appSettings?.customFields)) return [];
  return appSettings.customFields.filter(
    (cf: any) =>
      cf &&
      typeof cf.id === "string" &&
      cf.id !== "cf-1" &&
      cf.id !== "cf-2" &&
      typeof cf.label === "string" &&
      cf.label.trim().length > 0,
  );
}

function toCustomFieldMetafieldKey(rawId: string): string {
  const cleaned = String(rawId || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 64);
  if (cleaned.length >= 3) return cleaned;
  return `cf_${cleaned}`.padEnd(3, "_");
}

function renderDetailsPanel(config: any, supportUrl: string, pathPrefix: string, appSettings: any = {}) {
  const showEditProfile = appSettings?.general?.editProfile !== false;
  const customFields = getActiveCustomFields(appSettings);
  const customFieldsViewHtml = customFields
    .map((cf) => {
      const mfKey = toCustomFieldMetafieldKey(cf.id);
      const reqMark = cf.required ? " *" : "";
      return `
      <div class="portal-field-box">
        <label>${escapeHtml(cf.label.trim())}${reqMark}</label>
        <div class="portal-field-val">{{ customer.metafields.amolih_portal['${mfKey}'].value | default: "Not added" | escape }}</div>
      </div>`;
    })
    .join("");
  const customFieldsEditHtml = customFields
    .map((cf) => {
      const mfKey = toCustomFieldMetafieldKey(cf.id);
      const inputId = `prof_cf_${mfKey}`;
      const inputName = `custom_field_${mfKey}`;
      const rawType = String(cf.type || "text").toLowerCase();
      const inputType = rawType === "number" ? "number" : rawType === "date" ? "date" : "text";
      const reqAttr = cf.required ? " required" : "";
      const reqMark = cf.required ? " *" : "";
      return `
        <div class="portal-form-group">
          <label for="${escapeHtml(inputId)}">${escapeHtml(cf.label.trim())}${reqMark}</label>
          <input type="${inputType}" id="${escapeHtml(inputId)}" name="${escapeHtml(inputName)}" value="{{ customer.metafields.amolih_portal['${mfKey}'].value | escape }}"${reqAttr} class="portal-input" placeholder="${escapeHtml(cf.label.trim())}" />
        </div>`;
    })
    .join("");
  return `<div class="portal-panel">
  <div class="portal-panel-header" style="align-items: center;">
    <div style="display: flex; align-items: center;">
      <h2 class="portal-pane-title" style="margin: 0; line-height: 1.2; position: relative; top: 3px;">Profile Details</h2>
    </div>
    ${showEditProfile ? `<button type="button" class="portal-button-secondary portal-btn-edit-profile" id="portal-toggle-edit-profile" onclick="var pView=document.getElementById('portal-profile-view'); var pEdit=document.getElementById('portal-profile-edit'); if(pView) pView.style.setProperty('display','none','important'); if(pEdit) pEdit.style.setProperty('display','block','important'); this.style.setProperty('display','none','important'); var f=document.getElementById('prof_first_name'); if(f){ try{f.focus();}catch(e){} } if(window.showEditProfile){ window.showEditProfile(event); }" style="margin: 0; display: inline-flex; align-items: center; justify-content: center; line-height: 1; cursor: pointer;">
      <i class="fi fi-rr-pencil" aria-hidden="true"></i> Edit Profile
    </button>` : ""}
  </div>
  <hr class="portal-divider" />

  <!-- View Mode -->
  <div id="portal-profile-view">
    <div class="portal-fields">
      <div class="portal-field-box">
        <label>First Name</label>
        <div class="portal-field-val">{{ customer.first_name | default: "Not added" | escape }}</div>
      </div>
      <div class="portal-field-box">
        <label>Last Name</label>
        <div class="portal-field-val">{{ customer.last_name | default: "Not added" | escape }}</div>
      </div>
      <div class="portal-field-box portal-span-2">
        <label>Email Address</label>
        <div class="portal-field-val">{{ customer.email | default: "Not added" | escape }}</div>
      </div>
      <div class="portal-field-box portal-span-2">
        <label>Contact Phone</label>
        <div class="portal-field-val portal-phone-display" data-country-code="{{ customer.default_address.country_code | default: customer.default_address.country | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">{{ customer.phone | default: "Not added" | escape }}</div>
      </div>${customFieldsViewHtml}
    </div>
  </div>

  <!-- Edit Mode Form -->
  <div id="portal-profile-edit" style="display:none; margin-top:8px;">
    <form method="post" action="{{ localized_proxy_path }}?tab=details" id="portal-profile-form" class="portal-ajax-form">
      <input type="hidden" name="action_type" value="update_profile" />
      <div class="portal-form-grid">
        <div class="portal-form-group">
          <label for="prof_first_name">First Name *</label>
          <input type="text" id="prof_first_name" name="first_name" value="{{ customer.first_name | escape }}" required class="portal-input" placeholder="First Name" />
        </div>
        <div class="portal-form-group">
          <label for="prof_last_name">Last Name *</label>
          <input type="text" id="prof_last_name" name="last_name" value="{{ customer.last_name | escape }}" required class="portal-input" placeholder="Last Name" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label for="prof_email">Email Address *</label>
          <input type="email" id="prof_email" name="email" value="{{ customer.email | escape }}" required class="portal-input" placeholder="Email Address" />
          <small class="portal-help-text">Primary contact for order confirmations and receipts.</small>
        </div>
        <div class="portal-form-group portal-span-2">
          <label for="prof_phone">Contact Phone</label>
          <div class="portal-phone-group" data-country-code="{{ customer.default_address.country_code | default: customer.default_address.country | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">
            <select id="prof_phone_country_code" name="phone_country_code" class="portal-input portal-country-code-select" aria-label="Country dial code">
              ${renderCountryCodeOptionsHtml()}
            </select>
            <input type="tel" id="prof_phone" name="phone" value="{{ customer.phone | escape }}" placeholder="Phone number" class="portal-input portal-phone-input" autocomplete="tel-national" />
          </div>
          <small class="portal-help-text">Country dial code is automatically included for courier & shipment tracking updates.</small>
        </div>${customFieldsEditHtml}
      </div>
      <div class="portal-form-actions">
        <button type="submit" class="portal-button">Save Changes</button>
        <button type="button" class="portal-button-secondary portal-cancel-edit-profile" id="portal-cancel-edit-profile" onclick="var pEdit=document.getElementById('portal-profile-edit'); var pView=document.getElementById('portal-profile-view'); if(pEdit) pEdit.style.setProperty('display','none','important'); if(pView) pView.style.setProperty('display','block','important'); var b=document.getElementById('portal-toggle-edit-profile'); if(b) b.style.setProperty('display','inline-flex','important'); if(window.hideEditProfile){ window.hideEditProfile(event); }" style="cursor: pointer;">Cancel</button>
      </div>
    </form>
  </div>
</div>`;
}

function renderCustomPagePanel(customPage: any) {
  const rawContent = customPage.content || "";
  const safeContent = sanitizeCustomPageHtml(rawContent)
    .replaceAll("{customer.firstName}", "{{ customer.first_name | escape }}")
    .replaceAll("{customer.lastName}", "{{ customer.last_name | escape }}")
    .replaceAll("{customer.fullName}", "{{ customer.name | escape }}")
    .replaceAll("{customer.name}", "{{ customer.name | escape }}")
    .replaceAll("{customer.email}", "{{ customer.email | escape }}")
    .replaceAll("{customer.phone}", "{{ customer.phone | escape }}")
    .replaceAll("{customer.ordersCount}", "{{ customer.orders.size }}")
    .replaceAll("{customer.totalSpent}", "{{ customer.total_spent | money }}")
    .replaceAll("{customer.city}", "{{ customer.default_address.city | escape }}")
    .replaceAll("{customer.country}", "{{ customer.default_address.country | escape }}")
    .replaceAll("{shop.name}", "{{ shop.name | escape }}")
    .replaceAll("{shop.currency}", "{{ shop.currency }}");

  return `<div class="portal-panel">
  <div class="portal-panel-header">
    <div>
      <h2 class="portal-pane-title">${escapeHtml(customPage.title)}</h2>
      ${customPage.metaDescription ? `<p class="portal-pane-subtitle">${escapeHtml(customPage.metaDescription)}</p>` : ""}
    </div>
  </div>
  <hr class="portal-divider" />
  <div class="portal-custom-page-content" style="font-size:15px; line-height:1.7; color:var(--portal-text, #1A1A1A);">
    ${safeContent}
  </div>
</div>`;
}

function renderFallbackCustomPanel(item?: MenuItem) {
  return `<div class="portal-panel">
  <h2 class="portal-pane-title">${escapeHtml(item?.label || "Account")}</h2>
  <p class="portal-pane-subtitle">This section is being updated.</p>
</div>`;
}

function renderMenuBadge(destination: string, badgeText?: string | null) {
  if (destination === "orders") {
    return `{% if customer and customer.orders.size > 0 %}<span class="portal-badge">{{ customer.orders.size }}</span>{% endif %}`;
  }
  if (destination === "addresses") {
    return `{% if customer and customer.addresses.size > 0 %}<span class="portal-badge">{{ customer.addresses.size }} Saved</span>{% endif %}`;
  }
  if (badgeText) {
    return `<span class="portal-badge">${escapeHtml(badgeText)}</span>`;
  }
  return "";
}

function resolveExternalHref(item: MenuItem, supportUrl: string) {
  const destination = item.destination || "";
  if (/^https?:\/\//i.test(destination) || destination.startsWith("/")) {
    return destination;
  }
  if ((item.linkType || "") === "SUPPORT_ACTION") {
    return supportUrl;
  }
  return destination || supportUrl;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
