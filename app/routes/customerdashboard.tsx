import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { authenticate, unauthenticated } from "../shopify.server";
import { getPortalConfig } from "../services/portal.server";
import prisma from "../db.server";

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

  const formData = await request.formData();
  const actionType = (formData.get("action_type") as string) || "";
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

      const input: Record<string, any> = {
        id: customerGid,
        firstName,
        lastName,
      };
      if (email) input.email = email;
      if (phone) input.phone = phone;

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
        } catch(e) {}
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
        } catch(e) {}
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
    console.error("Dashboard action execution error:", error);
    let errorMsg = error?.message || "An unexpected error occurred while saving.";
    if (
      errorMsg.includes("Invalid API key") ||
      errorMsg.includes("unrecognized login") ||
      errorMsg.includes("wrong password") ||
      errorMsg.includes("401")
    ) {
      errorMsg = "Store authentication session has expired. Please open the Customer Account Portal app once in Shopify Admin (Apps > Customer Account Portal) to refresh authorization.";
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
  const { liquid, session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = session?.shop || url.searchParams.get("shop");
  if (!shop) {
    throw new Response("Missing required shop parameter.", { status: 400 });
  }
  const pathPrefix =
    url.searchParams.get("path_prefix") || "/apps/customerdashboard";
  const tab = (url.searchParams.get("tab") || "details").toLowerCase();
  const successMessage = url.searchParams.get("success") || "";
  const errorMessage = url.searchParams.get("error") || "";

  const config = await getPortalConfig(shop);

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

  let customPages: any[] = [];
  try {
    customPages = await prisma.customPage.findMany({
      where: {
        shop,
        isEnabled: true,
      },
      orderBy: { position: "asc" },
    });
  } catch (e) {
    console.error("Error loading custom pages:", e);
  }

  return liquid(
    renderDashboardHtml({
      config,
      menuItems,
      activeTab,
      pathPrefix,
      circlePageUrl,
      successMessage,
      errorMessage,
      customPages,
    }),
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
      },
    },
  );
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

function sanitizeHtml(dirty: string): string {
  return (dirty || "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, "")
    .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, "")
    .replace(/on\w+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "blocked-javascript:");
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
  };
  menuItems: MenuItem[];
  activeTab: string;
  pathPrefix: string;
  circlePageUrl: string;
  successMessage: string;
  errorMessage: string;
  customPages?: any[];
}) {
  let appSettings: any = {};
  try {
    if (config.baseFontSize && config.baseFontSize.startsWith("{")) {
      appSettings = JSON.parse(config.baseFontSize);
    }
  } catch (e) { }

  const title = escapeHtml(config.portalTitle || "Customer Account Portal");
  const welcome = escapeHtml(config.welcomeMessage || "Welcome back");
  const primary = escapeHtml(
    appSettings?.navigationStyle?.activeItemBg ||
    appSettings?.colorTypography?.primaryBtnBg ||
    config.primaryColor ||
    "#008060"
  );
  const secondaryColor = escapeHtml(
    (config as any).secondaryColor || "#F1F5F9"
  );
  const cardBgColor = escapeHtml(
    (config as any).cardBgColor || "#FFFFFF"
  );
  const borderColor = escapeHtml(
    (config as any).borderColor || "#E2E8F0"
  );
  const headingColor = escapeHtml(
    (config as any).headingColor || "#0F172A"
  );
  const borderRadius = escapeHtml(
    (config as any).borderRadius || "8px"
  );
  const sidebarBg = escapeHtml(
    appSettings?.navigationStyle?.itemsBg ||
    appSettings?.colorTypography?.halfContainerBg ||
    config.sidebarBgColor ||
    "#F8FAFC"
  );
  const textColor = escapeHtml(
    appSettings?.colorTypography?.headingColor ||
    config.textColor ||
    "#1A1A1A"
  );
  const rawFontFamily = config.fontFamily || "inherit";
  const supportUrl =
    config.supportUrl ||
    "";
  const circleTitle = escapeHtml(
    config.circleTierTitle || "VIP Tier Progress",
  );

  // PORTAL TYPOGRAPHY ARCHITECTURE:
  // Storefront font stack:
  // Headings/Serifs: 'Bellefair', 'Cormorant Garamond' (Editorial Luxury)
  // Interface/Body: 'Inter', 'Open Sans' (Modern Clean Sans)
  const isInheritTheme =
    !rawFontFamily ||
    rawFontFamily === "inherit" ||
    rawFontFamily === "bellefair" ||
    rawFontFamily.toLowerCase().includes("inherit") ||
    rawFontFamily.toLowerCase().includes("bellefair") ||
    rawFontFamily.toLowerCase().includes("theme");

  // Always preload and load Google Fonts for Bellefair, Cormorant Garamond, Inter, and Open Sans
  let googleFontLink = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bellefair&family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400;1,600&family=Inter:wght@300;400;500;600;700&family=Open+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">`;

  let bodyFontFamily =
    "var(--font-body-family, 'Inter', 'Open Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)";
  let headingFontFamily =
    "var(--font-heading-family, 'Bellefair', 'Cormorant Garamond', Garamond, Georgia, serif)";

  if (!isInheritTheme) {
    const fontName = rawFontFamily.split(",")[0].replace(/['"]/g, "").trim();
    if (
      fontName &&
      !fontName.startsWith("-apple-system") &&
      fontName !== "sans-serif" &&
      fontName !== "serif"
    ) {
      googleFontLink += `
<link href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(fontName)}:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400;1,600&display=swap" rel="stylesheet">`;
      bodyFontFamily = `'${fontName}', var(--font-body-family, 'Inter', sans-serif)`;
      headingFontFamily = `'${fontName}', var(--font-heading-family, 'Bellefair', serif)`;
    } else {
      bodyFontFamily = escapeHtml(rawFontFamily);
      headingFontFamily = escapeHtml(rawFontFamily);
    }
  }

  const effectiveTab = isCircleTab(activeTab, circlePageUrl)
    ? "vip-rewards"
    : (activeTab || "orders").toLowerCase();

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
        <span class="portal-menu-label"><span class="portal-icon">${escapeHtml(item.icon || "✦")}</span>${escapeHtml(cleanLabel)}</span>
        ${badge}
      </a>`;
    })
    .join("");

  const ordersPanelHtml = renderOrdersPanel(pathPrefix);
  const addressesPanelHtml = renderAddressesPanel(config, pathPrefix);
  const detailsPanelHtml = renderDetailsPanel(config, supportUrl, pathPrefix);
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
  :root {
    --portal-primary: ${primary};
    --portal-secondary: ${secondaryColor};
    --portal-bg: ${cardBgColor};
    --portal-sidebar: ${sidebarBg};
    --portal-card-bg: ${cardBgColor};
    --portal-border: ${borderColor};
    --portal-text: ${textColor};
    --portal-heading: ${headingColor};
    --portal-radius: ${borderRadius};
    --portal-radius-sm: calc(${borderRadius} / 2);

    /* Secondary and supporting palette variables */
    --portal-primary-dark: ${primary};
    --portal-primary-light: rgba(66, 110, 109, 0.08);
    --portal-gold: ${primary};
    --portal-gold-dark: ${primary};
    --portal-gold-light: #FBF8F3;
    --portal-gold-border: ${borderColor};
    --portal-text-muted: #64748B;
    --portal-border-light: #F4EFEB;
    --portal-font-luxury: 'Bellefair', 'Cormorant Garamond', Garamond, Georgia, serif;
    --portal-font-editorial: 'Cormorant Garamond', 'Bellefair', Garamond, Georgia, serif;
    --portal-font-modern: 'Inter', 'Open Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --portal-font-family: ${bodyFontFamily};
    --portal-heading-font: ${headingFontFamily};
    --portal-radius-lg: 16px;
    --portal-shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.04);
    --portal-shadow: 0 4px 20px -2px rgba(53, 94, 89, 0.06), 0 2px 6px -1px rgba(0, 0, 0, 0.04);
    --portal-shadow-hover: 0 10px 25px -4px rgba(53, 94, 89, 0.12), 0 4px 10px -2px rgba(0, 0, 0, 0.06);
    --portal-btn-bg: ${escapeHtml(appSettings?.colorTypography?.primaryBtnBg || primary)};
    --portal-btn-text: ${escapeHtml(appSettings?.colorTypography?.primaryBtnText || "#FFFFFF")};
    --portal-btn-hover: ${escapeHtml(appSettings?.colorTypography?.primaryBtnHover || "#24423E")};
    --portal-container-bg: ${escapeHtml(appSettings?.colorTypography?.fullContainerBg || "#FAF7F2")};
    --portal-half-container-bg: ${escapeHtml(appSettings?.colorTypography?.halfContainerBg || "#FFFFFF")};
    --portal-nav-border: ${escapeHtml(appSettings?.navigationStyle?.border || "#E5E5E5")};
    --portal-nav-header-bg: ${escapeHtml(appSettings?.navigationStyle?.headerBg || "#FDF8F3")};
    --portal-nav-active-bg: ${escapeHtml(appSettings?.navigationStyle?.activeItemBg || primary)};
    --portal-nav-active-text: ${escapeHtml(appSettings?.navigationStyle?.activeItemText || "#FFFFFF")};
    --portal-nav-hover-bg: ${escapeHtml(appSettings?.navigationStyle?.hoverItemBg || "#C5A880")};
    --portal-heading-size: ${escapeHtml(appSettings?.colorTypography?.headingSize ? appSettings.colorTypography.headingSize + "px" : "32px")};
    --portal-body-size: ${escapeHtml(appSettings?.colorTypography?.textSize ? appSettings.colorTypography.textSize + "px" : "14px")};
    --portal-menu-size: ${escapeHtml(appSettings?.navigationStyle?.menuTextSize ? appSettings.navigationStyle.menuTextSize + "px" : "14px")};
  }

  html, body {
    overflow-x: hidden;
    max-width: 100vw;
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

  .portal-dashboard {
    font-family: var(--portal-font-family);
    font-size: 16px;
    text-align: left;
    color: var(--portal-text);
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
  .portal-serif {
    font-family: var(--portal-heading-font);
    font-weight: 400;
    color: var(--portal-text);
    letter-spacing: 0.015em;
  }
  .portal-dashboard h1 { margin: 0; font-size: 38px; line-height: 1.15; }
  .portal-dashboard h2 { margin: 0 0 6px; font-size: 25px; line-height: 1.25; }
  .portal-dashboard h3 { margin: 0 0 6px; font-size: 20px; font-family: var(--portal-font-editorial); }
  .portal-dashboard input,
  .portal-dashboard button,
  .portal-dashboard select,
  .portal-dashboard textarea,
  .portal-dashboard label,
  .portal-dashboard a {
    font-family: var(--portal-font-modern);
  }

  /* Luxury Hero Customer Header */
  .portal-hero-banner {
    background: linear-gradient(135deg, #FAF7F2 0%, #F5EFE6 50%, #FAF7F2 100%);
    border: 1px solid var(--portal-gold-border);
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
  .portal-hero-banner::after {
    content: "{{ shop.name | escape }}";
    position: absolute;
    right: 20px;
    bottom: -15px;
    font-family: var(--portal-heading-font);
    font-size: 80px;
    font-weight: 700;
    color: rgba(197, 168, 128, 0.07);
    letter-spacing: 0.25em;
    pointer-events: none;
    user-select: none;
  }
  .portal-hero-tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--portal-gold-dark);
    background: #FFFFFF;
    border: 1px solid var(--portal-gold-border);
    padding: 4px 12px;
    border-radius: 999px;
    margin-bottom: 8px;
  }
  .portal-hero-title {
    font-family: var(--portal-heading-font);
    font-size: 34px;
    color: var(--portal-text);
    margin: 0;
    line-height: 1.2;
  }
  .portal-hero-sub {
    color: var(--portal-text-muted);
    font-size: 15px;
    margin: 6px 0 0;
    font-family: var(--portal-font-modern);
    letter-spacing: 0.01em;
  }
  .portal-hero-stats {
    display: flex;
    align-items: center;
    gap: 24px;
  }
  .portal-avatar-circle {
    width: 54px;
    height: 54px;
    border-radius: 50%;
    background: #FFFFFF;
    border: 2px solid var(--portal-gold);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--portal-heading-font);
    font-size: 22px;
    color: var(--portal-primary);
    font-weight: 500;
    box-shadow: 0 4px 10px rgba(197, 168, 128, 0.2);
  }

  /* Layout Structure */
  .portal-layout {
    display: grid;
    grid-template-columns: minmax(240px, 280px) minmax(0, 1fr);
    gap: 32px;
    align-items: start;
  }

  /* Luxury Sidebar & Linear Navigation */
  .portal-sidebar {
    background: var(--portal-sidebar);
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-lg);
    padding: 14px;
    box-shadow: var(--portal-shadow);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .portal-nav-scroll-wrapper {
    position: relative;
    width: 100%;
  }
  .portal-nav-scroll-track {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }
  .portal-sidebar-profile {
    padding: 16px 16px 18px;
    border-bottom: 1px solid var(--portal-border);
    margin-bottom: 8px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .portal-sidebar-name {
    font-family: var(--portal-font-editorial);
    font-size: 18px;
    font-weight: 600;
    color: var(--portal-text);
    line-height: 1.25;
  }
  .portal-sidebar-email {
    font-size: 12px;
    color: var(--portal-text-muted);
    word-break: break-all;
    font-family: var(--portal-font-modern);
    margin-top: 2px;
  }
  .portal-menu-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px;
    border-radius: var(--portal-radius-sm);
    text-decoration: none;
    color: var(--portal-text);
    font-size: 15px;
    font-weight: 500;
    font-family: var(--portal-font-modern);
    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    position: relative;
  }
  .portal-menu-item:hover {
    background: rgba(53, 94, 89, 0.05);
    color: var(--portal-primary);
    transform: translateX(2px);
  }
  .portal-menu-item.is-active {
    background: var(--portal-nav-active-bg, var(--portal-primary, #426E6D)) !important;
    color: var(--portal-nav-active-text, #FFFFFF) !important;
    font-weight: 600;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
  }
  .portal-menu-item.is-active .portal-menu-label,
  .portal-menu-item.is-active .portal-icon,
  .portal-menu-item.is-active span {
    color: var(--portal-nav-active-text, #FFFFFF) !important;
    fill: var(--portal-nav-active-text, #FFFFFF) !important;
  }
  .portal-menu-label { display: inline-flex; align-items: center; gap: 12px; }
  .portal-icon { width: 22px; text-align: center; font-size: 17px; }
  .portal-badge {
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
  .portal-menu-item.is-active .portal-badge {
    background: rgba(255, 255, 255, 0.22);
    color: #FFFFFF;
  }

  /* Sidebar WhatsApp Concierge Card (Desktop) */
  .portal-sidebar-concierge {
    margin-top: 16px;
    padding: 16px;
    background: #FFFFFF;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    text-align: center;
  }
  .portal-concierge-title {
    font-family: var(--portal-font-editorial);
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 4px;
    color: var(--portal-text);
  }
  .portal-concierge-desc {
    font-size: 12px;
    color: var(--portal-text-muted);
    margin: 0 0 10px;
  }
  .portal-concierge-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    padding: 10px 14px;
    background: var(--portal-primary);
    color: #FFFFFF !important;
    border-radius: var(--portal-radius-sm);
    text-decoration: none;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.02em;
    transition: opacity 0.15s ease;
  }
  .portal-concierge-btn:hover { opacity: 0.92; }
  .portal-sidebar-logout {
    margin-top: 8px;
    padding: 12px 16px;
    border-top: 1px solid var(--portal-border-light);
  }
  .portal-logout-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: #94A3B8;
    text-decoration: none;
    transition: color 0.15s;
  }
  .portal-logout-link:hover { color: #DC2626; }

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

    /* Transform Sidebar into Linear Horizontal Scrollable Pill Bar */
    .portal-sidebar {
      position: sticky;
      top: 10px;
      z-index: 45;
      background: rgba(251, 248, 245, 0.96);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border: 1px solid var(--portal-border);
      border-radius: 16px;
      padding: 6px;
      box-shadow: 0 4px 18px rgba(53, 94, 89, 0.08);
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

    .portal-menu-item {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 9px 18px;
      border-radius: 999px;
      background: #FFFFFF;
      border: 1px solid var(--portal-border);
      font-size: 14px;
      font-weight: 500;
      color: var(--portal-text);
      scroll-snap-align: center;
      white-space: nowrap;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
      transition: all 0.2s ease;
    }
    .portal-menu-item:hover {
      transform: none;
      background: rgba(53, 94, 89, 0.05);
    }
    .portal-menu-item.is-active {
      background: var(--portal-nav-active-bg, var(--portal-primary, #426E6D)) !important;
      color: var(--portal-nav-active-text, #FFFFFF) !important;
      border-color: var(--portal-nav-active-bg, var(--portal-primary, #426E6D)) !important;
      box-shadow: 0 3px 12px rgba(0, 0, 0, 0.18);
      font-weight: 600;
    }
    .portal-menu-item.is-active .portal-menu-label,
    .portal-menu-item.is-active .portal-icon,
    .portal-menu-item.is-active span {
      color: var(--portal-nav-active-text, #FFFFFF) !important;
      fill: var(--portal-nav-active-text, #FFFFFF) !important;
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
  .portal-panel {
    background: var(--portal-card-bg);
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-lg);
    padding: 36px 36px;
    min-height: 520px;
    box-shadow: var(--portal-shadow);
  }
  @media (max-width: 860px) {
    .portal-panel { min-height: auto; }
  }
  @media (max-width: 640px) {
    .portal-panel { padding: 24px 18px; min-height: auto; }
  }

  .portal-panel-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 16px;
    margin-bottom: 8px;
  }
  .portal-pane-title {
    font-family: var(--portal-heading-font);
    font-size: 30px;
    font-weight: 400;
    color: var(--portal-text);
    margin: 0;
    line-height: 1.2;
    letter-spacing: 0.02em;
  }
  .portal-pane-subtitle {
    color: var(--portal-text-muted);
    font-size: 15px;
    margin: 4px 0 0;
    font-family: var(--portal-font-modern);
  }
  .portal-divider {
    border: 0;
    border-bottom: 1px solid var(--portal-border);
    background: transparent;
    height: 0;
    margin: 20px 0 28px;
  }

  /* Metric Stat Cards Grid */
  .portal-metrics-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 16px;
    margin-bottom: 28px;
  }
  .portal-metric-card {
    background: #FAF7F2;
    border: 1px solid var(--portal-gold-border);
    border-radius: var(--portal-radius);
    padding: 18px 20px;
    min-height: 112px;
    position: relative;
    overflow: hidden;
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }
  @media (max-width: 640px) {
    .portal-metric-card { min-height: auto; }
  }
  .portal-metric-card:hover {
    transform: translateY(-2px);
    box-shadow: var(--portal-shadow);
  }
  .portal-metric-label {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--portal-gold-dark);
    margin-bottom: 6px;
    font-family: var(--portal-font-modern);
  }
  .portal-metric-val {
    font-family: var(--portal-heading-font);
    font-size: 30px;
    font-weight: 400;
    color: var(--portal-text);
    line-height: 1.15;
  }
  .portal-metric-sub {
    font-size: 12px;
    color: var(--portal-text-muted);
    margin-top: 4px;
  }

  /* Folio Profile Fields */
  .portal-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }
  @media (max-width: 600px) {
    .portal-fields { grid-template-columns: 1fr; }
  }
  .portal-field-box {
    background: #FAF7F2;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    padding: 16px 18px;
    transition: border-color 0.15s ease;
  }
  .portal-field-box label {
    display: block;
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: #78716C;
    margin-bottom: 5px;
  }
  .portal-field-val {
    font-size: 16px;
    font-weight: 500;
    color: var(--portal-text);
    word-break: break-word;
    font-family: var(--portal-font-modern);
  }
  .portal-span-2 { grid-column: 1 / -1; }

  /* Luxury Order Folio Cards */
  .portal-order-card {
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius);
    padding: 22px 24px;
    background: #FFFFFF;
    margin-bottom: 20px;
    box-shadow: var(--portal-shadow-sm);
    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .portal-order-card:hover {
    border-color: var(--portal-gold);
    box-shadow: var(--portal-shadow);
  }
  .portal-order-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 10px;
  }
  .portal-order-name {
    font-family: var(--portal-heading-font);
    font-size: 22px;
    font-weight: 400;
    color: var(--portal-text);
    letter-spacing: 0.02em;
  }
  .portal-order-meta {
    font-size: 14px;
    color: var(--portal-text-muted);
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }
  .portal-order-price {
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

  /* In-App Invoice View (Official Reference Standard) */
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
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius);
    padding: 36px;
    box-shadow: var(--portal-shadow);
    color: var(--portal-text);
    position: relative;
  }
  @media (max-width: 640px) {
    .portal-invoice-paper {
      padding: 20px 16px;
    }
  }
  .portal-invoice-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 20px;
    padding-bottom: 24px;
    border-bottom: 1px solid var(--portal-gold-border);
  }
  .portal-invoice-brand {
    font-family: var(--portal-heading-font);
    font-size: 35px;
    font-weight: 400;
    color: var(--portal-primary);
    letter-spacing: 0.06em;
    line-height: 1.1;
  }
  .portal-invoice-brand-sub {
    font-size: 13px;
    font-weight: 600;
    color: var(--portal-gold-dark);
    text-transform: uppercase;
    letter-spacing: 0.12em;
    margin-top: 3px;
  }
  .portal-invoice-meta-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 20px;
    margin: 24px 0;
    padding: 20px;
    background: #FAF7F2;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
  }
  .portal-invoice-meta-title {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--portal-gold-dark);
    margin-bottom: 7px;
    font-family: var(--portal-font-modern);
  }
  .portal-invoice-meta-body {
    font-size: 14px;
    color: var(--portal-text);
    line-height: 1.5;
  }
  .portal-invoice-table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
    margin: 24px 0;
  }
  .portal-invoice-table th {
    background: #FAF7F2;
    border-top: 1px solid var(--portal-border);
    border-bottom: 1px solid var(--portal-border);
    padding: 12px 14px;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--portal-gold-dark);
    font-family: var(--portal-font-modern);
  }
  .portal-invoice-table td {
    padding: 15px 14px;
    border-bottom: 1px solid var(--portal-border-light);
    font-size: 14px;
    vertical-align: middle;
  }
  .portal-invoice-calc-box {
    width: 100%;
    max-width: 380px;
    background: #FAF7F2;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    padding: 20px;
  }
  .portal-invoice-calc-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 14px;
    color: var(--portal-text-muted);
    margin-bottom: 8px;
  }
  .portal-invoice-calc-total {
    border-top: 1px solid var(--portal-gold-border);
    padding-top: 10px;
    margin-top: 8px;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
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
      border: 1px solid #D1D5DB !important;
      border-radius: 6px !important;
      padding: 16px 18px !important;
      margin: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      page-break-inside: avoid;
    }
    .portal-invoice-header {
      padding-bottom: 10px !important;
    }
    .portal-invoice-brand {
      font-size: 24px !important;
    }
    .portal-invoice-meta-grid {
      margin: 10px 0 !important;
      padding: 8px 12px !important;
      gap: 10px !important;
      background: #F9FAFB !important;
      border: 1px solid #E5E7EB !important;
    }
    .portal-invoice-meta-title {
      font-size: 9px !important;
      margin-bottom: 2px !important;
    }
    .portal-invoice-meta-body {
      font-size: 11px !important;
      line-height: 1.35 !important;
    }
    .portal-invoice-table {
      margin: 10px 0 !important;
    }
    .portal-invoice-table th {
      padding: 6px 8px !important;
      font-size: 10px !important;
      background: #F3F4F6 !important;
    }
    .portal-invoice-table td {
      padding: 6px 8px !important;
      font-size: 11px !important;
    }
    .portal-invoice-calc-box {
      padding: 8px 12px !important;
      max-width: 290px !important;
      background: #F9FAFB !important;
      border: 1px solid #E5E7EB !important;
    }
    .portal-invoice-calc-row {
      margin-bottom: 3px !important;
      font-size: 11px !important;
    }
    .portal-invoice-calc-total {
      padding-top: 4px !important;
      margin-top: 3px !important;
    }
    .portal-invoice-footer-strip {
      margin-top: 10px !important;
      padding-top: 8px !important;
    }
  }

  /* Luxury Buttons */
  .portal-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: var(--portal-primary);
    color: #FFFFFF !important;
    text-decoration: none;
    padding: 12px 24px;
    border-radius: var(--portal-radius-sm);
    font-size: 15px;
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: 0.03em;
    border: none;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(53, 94, 89, 0.2);
    transition: all 0.2s ease;
  }
  .portal-button:hover {
    background: var(--portal-primary-dark);
    transform: translateY(-1px);
    box-shadow: 0 6px 16px rgba(53, 94, 89, 0.3);
  }
  .portal-button-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: #FFFFFF;
    color: var(--portal-text) !important;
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
  .portal-button-secondary:hover {
    background: #FAF7F2;
    border-color: var(--portal-gold);
    color: var(--portal-primary) !important;
  }
  .portal-btn-sm {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    font-size: 13px;
    border-radius: 6px;
    border: 1px solid var(--portal-border);
    background: #FFFFFF;
    color: var(--portal-text);
    cursor: pointer;
    text-decoration: none;
    font-weight: 500;
    transition: all 0.15s;
  }
  .portal-btn-sm:hover {
    background: #FAF7F2;
    border-color: var(--portal-gold);
  }
  .portal-btn-danger {
    color: #DC2626 !important;
    border-color: #FECACA !important;
  }
  .portal-btn-danger:hover {
    background: #FEF2F2 !important;
  }

  /* Form Grid & Inputs */
  .portal-form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  @media (max-width: 600px) {
    .portal-form-grid { grid-template-columns: 1fr; }
  }
  .portal-form-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .portal-form-group label {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #57534E;
  }
  .portal-input {
    width: 100%;
    padding: 12px 15px;
    border: 1px solid var(--portal-border);
    border-radius: var(--portal-radius-sm);
    font-size: 15px;
    line-height: 1.4;
    background: #FFFFFF;
    color: var(--portal-text);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .portal-input:focus {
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

  .portal-phone-group {
    display: flex;
    align-items: stretch;
    gap: 10px;
    width: 100%;
  }
  .portal-country-code-select {
    width: 138px;
    min-width: 120px;
    flex: 0 0 auto;
    padding-right: 10px;
    cursor: pointer;
  }
  .portal-phone-input {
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

  /* Custom Typography & Global Custom CSS (Configured via App) */
  ${(config as any).customCss || ""}
</style>

<section class="portal-dashboard">
  <!-- Customer Portal Hero Banner -->
  <div class="portal-hero-banner">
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

  ${successMessage ? `<div class="portal-alert portal-alert-success" role="status"><span>✓</span> <span>${escapeHtml(successMessage)}</span></div>` : ""}
  ${errorMessage ? `<div class="portal-alert portal-alert-error" role="alert"><span>⚠</span> <span>${escapeHtml(errorMessage)}</span></div>` : ""}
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
    <aside class="portal-sidebar">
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
          <span>🚪</span> <span>Sign out of account</span>
        </a>
      </div>
    </aside>

    <!-- Main Content Area -->
    <main class="portal-main-pane">
      {% unless customer %}
        <div class="portal-panel" style="text-align:center; padding:56px 24px;">
          <div style="font-size:48px; margin-bottom:16px;">✦</div>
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
              <span>🚪</span> <span>Sign out of account</span>
            </a>
          </div>
        </div>
      {% endunless %}
    </main>
  </div>
</section>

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
        addrCountrySelect.addEventListener("change", function() {
          if (addrPhoneInput && addrPhoneInput.value.trim()) return;
          var dial = getDefaultDialCode(addrCountrySelect.value, "");
          if (dial) addrDialSelect.value = dial;
        });
      }
    }

    initPortalPhoneFields();
    document.addEventListener("DOMContentLoaded", initPortalPhoneFields);

    // Expose invoice handlers immediately upon script execution
    window.openOrderInvoice = openOrderInvoice;
    window.closeOrderInvoice = closeOrderInvoice;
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
          if (normTab !== "orders" && window.location.hash.indexOf("#invoice-") === 0) {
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
    // 0. Auto-Inherit Storefront Theme Colors (MOD-16) with Strict White/Invalid Protection
    try {
      var cachedTokens = sessionStorage.getItem("portal_theme_tokens");
      if (cachedTokens) {
        var tokens = JSON.parse(cachedTokens);
        var r = document.documentElement;

        function isValidColor(c) {
          if (!c) return false;
          var s = String(c).trim().toLowerCase();
          if (s === "#fff" || s === "#ffffff" || s === "white" || s === "transparent" || s === "inherit" || s === "initial") return false;
          if (s.indexOf("255, 255, 255") !== -1 || s.indexOf("255,255,255") !== -1) return false;
          return true;
        }

        if (tokens.primary && isValidColor(tokens.primary)) {
          var p = tokens.primary;
          if (/^\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+$/.test(p)) p = "rgb(" + p + ")";
          r.style.setProperty("--portal-primary", p);
          r.style.setProperty("--portal-nav-active-bg", p);
        } else {
          sessionStorage.removeItem("portal_theme_tokens");
        }

        if (tokens.background && isValidColor(tokens.background)) {
          var bg = tokens.background;
          if (/^\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+$/.test(bg)) bg = "rgb(" + bg + ")";
          r.style.setProperty("--portal-bg", bg);
        }

        if (tokens.text && isValidColor(tokens.text)) {
          var txt = tokens.text;
          if (/^\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+$/.test(txt)) txt = "rgb(" + txt + ")";
          r.style.setProperty("--portal-text", txt);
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

    document.querySelectorAll(".portal-order-total-price, .portal-line-price, .portal-total-spent-val").forEach(function(el) {
      var curr = el.getAttribute("data-currency");
      var sym = el.getAttribute("data-symbol");
      var rawAmt = el.getAttribute("data-amount");
      if (curr && sym && rawAmt) {
        var formattedNum = formatMoneyNumber(rawAmt, curr);
        el.textContent = sym + formattedNum;
      }
    });

    // Multi-Market Currency Pill Click Handler for Lifetime Investment
    document.querySelectorAll(".portal-curr-pill").forEach(function(pill) {
      pill.addEventListener("click", function(e) {
        e.preventDefault();
        e.stopPropagation();
        var card = pill.closest(".portal-metric-card") || document.getElementById("portal-lifetime-card");
        if (!card) return;
        card.querySelectorAll(".portal-curr-pill").forEach(function(p) {
          p.classList.remove("active");
          p.style.borderColor = "var(--portal-border)";
          p.style.backgroundColor = "#F8FAFC";
          p.style.color = "var(--portal-text)";
        });
        pill.classList.add("active");
        pill.style.borderColor = "var(--portal-primary)";
        pill.style.backgroundColor = "var(--portal-primary)";
        pill.style.color = "#FFFFFF";

        var amt = pill.getAttribute("data-amount");
        var curr = pill.getAttribute("data-currency");
        var sym = pill.getAttribute("data-symbol");
        var label = pill.getAttribute("data-label") || curr;

        var displayEl = card.querySelector(".portal-total-spent-val");
        if (displayEl && amt && curr && sym) {
          var formatted = formatMoneyNumber(amt, curr);
          displayEl.textContent = sym + formatted;
          displayEl.setAttribute("data-currency", curr);
          displayEl.setAttribute("data-symbol", sym);
          displayEl.setAttribute("data-amount", amt);
        }
        var subEl = card.querySelector("#portal-total-spent-sub");
        if (subEl) {
          subEl.textContent = "Total spent in " + label;
        }
      });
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
        document.querySelectorAll(".portal-order-card").forEach(function(c) {
          c.style.setProperty("display", "block", "important");
        });

        var ordersContainer = document.getElementById("portal-orders-container") || document.getElementById("portal-orders-list-view");
        if (ordersContainer) ordersContainer.classList.remove("in-invoice-mode");

        window.scrollTo({ top: 0, behavior: "smooth" });

        try {
          var cleanUrl = window.location.pathname + window.location.search.replace(/[?&]invoice=[^&]*/g, "");
          history.pushState(null, "", cleanUrl);
        } catch(e){}
      } catch(err) {
        console.error("closeOrderInvoice error:", err);
      }
      return false;
    }

    function printOrderInvoiceDoc(btn) {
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
          document.querySelectorAll(".portal-order-invoice-detail").forEach(function(el) {
            el.style.setProperty("display", "none", "important");
            el.classList.remove("is-active");
          });
          inv.style.setProperty("display", "block", "important");
          inv.classList.add("is-active");
        }

        var docEl = inv ? inv.querySelector(".portal-invoice-paper") : null;
        var orderName = docEl ? (docEl.getAttribute("data-order-name") || "") : "";
        var prevTitle = document.title;
        if (orderName) {
          try { document.title = "Invoice " + orderName + " - " + (window.portalShopName || document.title); } catch(e){}
        }

        document.body.classList.add("portal-printing-invoice");

        try {
          window.print();
        } catch(err) {
          console.error("window.print error:", err);
        }

        setTimeout(function() {
          document.body.classList.remove("portal-printing-invoice");
          try { document.title = prevTitle; } catch(e){}
        }, 1200);
      } catch(err) {
        console.error("printOrderInvoiceDoc error:", err);
      }
      return false;
    }

    // Expose both new and legacy function names on window for inline handlers
    window.openOrderInvoice = openOrderInvoice;
    window.closeOrderInvoice = closeOrderInvoice;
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
      document.querySelectorAll(".portal-btn-back-to-orders").forEach(function(btn) {
        btn.onclick = function(e) {
          return closeOrderInvoice();
        };
      });
      document.querySelectorAll(".portal-btn-print-invoice").forEach(function(btn) {
        btn.onclick = function(e) {
          return printOrderInvoiceDoc(this);
        };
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

      var backBtn = el.closest(".portal-btn-back-to-orders");
      if (backBtn) {
        if (e.preventDefault) e.preventDefault();
        closeOrderInvoice();
        return false;
      }

      var printBtn = el.closest(".portal-btn-print-invoice");
      if (printBtn) {
        if (e.preventDefault) e.preventDefault();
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
      if (window.location.hash && window.location.hash.indexOf("#invoice-") === 0) {
        var hashVal = decodeURIComponent(window.location.hash.replace("#invoice-", "")).trim();
        showInvoiceDetail(hashVal, hashVal, hashVal);
      } else {
        var urlParams = new URLSearchParams(window.location.search);
        var qOrderId = urlParams.get("order_id") || urlParams.get("invoice");
        if (qOrderId) {
          showInvoiceDetail(qOrderId, qOrderId, qOrderId);
        }
      }
    }

    window.addEventListener("hashchange", checkInvoiceHash);
    window.addEventListener("popstate", function() {
      if (window.location.hash && window.location.hash.indexOf("#invoice-") === 0) {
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

function renderOrdersPanel(pathPrefix: string) {
  return `<div class="portal-panel">
  <div class="portal-panel-header">
    <div>
      <h2 class="portal-pane-title">Orders History</h2>
      <p class="portal-pane-subtitle">{{ customer.orders.size }} {% if customer.orders.size == 1 %}order{% else %}orders{% endif %} recorded in your account.</p>
    </div>
    {% if customer.orders.size > 0 %}
      <a href="{{ market_prefix }}/collections/all" class="portal-button-secondary" style="font-size:13px; padding:8px 16px;">
        Explore New Arrivals ↗
      </a>
    {% endif %}
  </div>
  <hr class="portal-divider" />

  {% if customer.orders.size == 0 %}
    <div style="text-align:center; padding:56px 24px; background:#FAF7F2; border:1px dashed var(--portal-gold-border); border-radius:var(--portal-radius);">
      <div style="font-size:48px; margin-bottom:12px;">📦</div>
      <h3 style="font-family:var(--portal-heading-font); font-size:26px; margin:0 0 8px; font-weight:400;">No Orders Placed Yet</h3>
      <p class="portal-pane-subtitle" style="max-width:420px; margin:0 auto 24px;">
        When you make purchases, your order tracking, details, and invoice receipts will be displayed here.
      </p>
      <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
        <a href="{{ routes.all_products_collection_url | default: '/collections/all' }}" class="portal-button">Start Shopping</a>
        <button type="button" class="portal-button-secondary" id="portal-toggle-sample-invoice-btn" onclick="var box=document.getElementById('portal-sample-invoice-wrapper'); if(box){ var isH=box.style.display==='none'||!box.style.display; box.style.setProperty('display',isH?'block':'none','important'); } if(window.toggleSampleInvoice){ window.toggleSampleInvoice(event); }" style="cursor:pointer; font-size:14px; padding:8px 16px;">
          📄 Preview Sample Tax Invoice
        </button>
      </div>
    </div>

    <!-- Sample Tax Invoice Preview (For testing and zero-order accounts) -->
    <div id="portal-sample-invoice-wrapper" style="display:block; margin-top:24px;">
      <div class="portal-invoice-nav-bar" style="margin-bottom:16px;">
        <button type="button" class="portal-button-secondary" onclick="var box=document.getElementById('portal-sample-invoice-wrapper'); if(box){ var isH=box.style.display==='none'||!box.style.display; box.style.setProperty('display',isH?'none':'none','important'); } if(window.toggleSampleInvoice){ window.toggleSampleInvoice(event); }" style="font-weight:600; font-size:14px; padding:9px 18px; cursor:pointer;">
          ← Hide Sample Preview
        </button>
        <button type="button" class="portal-button portal-btn-print-invoice" onclick="if(window.printOrderInvoice){ window.printOrderInvoice('sample', '1'); } else { window.print(); } return false;" style="font-size:14px; padding:9px 18px; gap:6px; cursor:pointer;">
          🖨️ Download / Print Invoice
        </button>
      </div>

      <div class="portal-order-invoice-detail" id="portal-invoice-view-sample" data-order-id="sample" style="display:block;">
        <div class="portal-invoice-paper" id="portal-invoice-doc-sample" data-order-id="sample" data-order-name="#SAMPLE-1001" data-order-index="1">
          <div class="portal-invoice-header">
            <div>
              <div class="portal-invoice-brand">{{ shop.name | default: "Store Account Portal" | escape }}</div>
              <div style="font-size:13px; color:var(--portal-text-muted); margin-top:4px; font-weight:500;">
                Official Tax Invoice & Order Receipt (Sample Preview)
              </div>
            </div>
            <div style="text-align:right;">
              <div style="display:inline-block; background:#FAF7F2; border:1px solid var(--portal-gold-border); padding:6px 12px; border-radius:6px; font-size:12px; font-weight:700; color:var(--portal-gold-dark); text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">
                Tax Invoice
              </div>
              <div style="font-family:var(--portal-heading-font); font-size:28px; font-weight:400; color:var(--portal-text); line-height:1.15;">
                #SAMPLE-1001
              </div>
              <div style="font-size:13px; color:var(--portal-text-muted); margin-top:4px;">
                Placed on {{ 'now' | date: "%B %d, %Y" }}
              </div>
              <div style="display:flex; gap:6px; justify-content:flex-end; margin-top:8px;">
                <span class="portal-status-pill paid">● Paid</span>
                <span class="portal-status-pill fulfilled">● Fulfilled</span>
              </div>
            </div>
          </div>

          <div class="portal-invoice-meta-grid">
            <div>
              <div class="portal-invoice-meta-title">Billed To</div>
              <div style="font-size:15px; font-weight:600; color:var(--portal-text);">
                {{ customer.name | default: "Valued Customer" | escape }}
              </div>
              <div class="portal-invoice-meta-body" style="color:var(--portal-text-muted); margin-top:3px;">
                {{ customer.email | default: "customer@example.com" | escape }}
              </div>
            </div>
            <div>
              <div class="portal-invoice-meta-title">Shipped To</div>
              <div style="font-size:15px; font-weight:600; color:var(--portal-text);">
                {{ customer.name | default: "Valued Customer" | escape }}
              </div>
              <div class="portal-invoice-meta-body" style="color:var(--portal-text-muted); margin-top:3px;">
                {% if customer.default_address %}
                  {{ customer.default_address.address1 | escape }}<br/>
                  {% if customer.default_address.address2 != blank %}{{ customer.default_address.address2 | escape }}<br/>{% endif %}
                  {{ customer.default_address.city | escape }}, {{ customer.default_address.province | escape }} {{ customer.default_address.zip | escape }}<br/>
                  {{ customer.default_address.country | escape }}
                {% else %}
                  {{ shop.name | escape }} Verified Destination<br/>
                  {{ shop.address.city | default: shop.city | default: "Primary City" | escape }}, {{ shop.address.country | default: shop.country | default: "Store Region" | escape }}
                {% endif %}
              </div>
            </div>
            <div>
              <div class="portal-invoice-meta-title">Dispatch & Payment Details</div>
              <div class="portal-invoice-meta-body">
                <div><strong>Payment Status:</strong> Paid Online</div>
                <div style="margin-top:3px;"><strong>Delivery Method:</strong> Express Delivery</div>
                <div style="margin-top:3px;"><strong>Courier Partner:</strong> Verified Carrier</div>
              </div>
            </div>
          </div>

          <div style="overflow-x:auto;">
            <table class="portal-invoice-table">
              <thead>
                <tr>
                  <th>Item & Specification</th>
                  <th style="text-align:center;">SKU</th>
                  <th style="text-align:right;">Unit Price</th>
                  <th style="text-align:center;">Qty</th>
                  <th style="text-align:right;">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div style="font-family:var(--portal-font-editorial); font-size:16px; font-weight:500; color:var(--portal-text);">
                      {{ shop.name | escape }} Signature Item (Sample)
                    </div>
                    <div style="font-size:12px; color:var(--portal-text-muted); margin-top:2px;">
                      Variant: Default Title
                    </div>
                  </td>
                  <td style="text-align:center; font-size:13px; color:var(--portal-text-muted);">ITEM-01</td>
                  <td style="text-align:right;">{{ 120000 | money }}</td>
                  <td style="text-align:center; font-weight:600;">1</td>
                  <td style="text-align:right; font-weight:600; color:var(--portal-primary);">{{ 120000 | money }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style="display:flex; justify-content:flex-end; margin:16px 0;">
            <div class="portal-invoice-calc-box">
              <div class="portal-invoice-calc-row">
                <span>Subtotal</span>
                <span>{{ 120000 | money }}</span>
              </div>
              <div class="portal-invoice-calc-row">
                <span>Insured Shipping & Handling</span>
                <span>Complimentary (Free)</span>
              </div>
              <div class="portal-invoice-calc-row" style="margin-bottom:12px;">
                <span>Taxes (GST / VAT)</span>
                <span>Included</span>
              </div>
              <div class="portal-invoice-calc-total">
                <span style="font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--portal-gold-dark);">Invoice Grand Total</span>
                <span style="font-family:var(--portal-heading-font); font-size:25px; color:var(--portal-primary);">
                  {{ 120000 | money }}
                </span>
              </div>
              <div class="portal-invoice-calc-row" style="margin-top:8px; padding-top:6px; border-top:1px dashed var(--portal-border-light);">
                <span>Amount Paid</span>
                <span style="font-weight:600; color:var(--portal-text);">{{ 120000 | money }}</span>
              </div>
              <div class="portal-invoice-calc-row" style="margin-top:4px; margin-bottom:0;">
                <span>Balance Remaining</span>
                <span style="font-weight:600; color:#166534;">{{ 0 | money }}</span>
              </div>
            </div>
          </div>

          <div class="portal-invoice-footer-strip" style="border-top:1px dashed var(--portal-gold-border); padding-top:12px; margin-top:16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div style="font-size:12px; color:var(--portal-text-muted); line-height:1.45;">
              Thank you for choosing {{ shop.name | escape }}.
            </div>
            <div style="font-size:12px; color:var(--portal-text-muted); text-align:right;">
              Generated via Customer Account Portal &bull; {{ shop.name | escape }}
            </div>
          </div>
        </div>
      </div>
    </div>
  {% else %}
    <div id="portal-orders-list-view">
      {% for order in customer.orders %}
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
              <button type="button" class="portal-button portal-btn-view-invoice" onclick="(function(btn){ var card=btn.closest('.portal-order-card'); var inv=card?card.nextElementSibling:null; while(inv&&!inv.classList.contains('portal-order-invoice-detail')){inv=inv.nextElementSibling;} if(!inv){inv=document.getElementById('portal-invoice-view-{{ order.id }}');} if(inv){ document.querySelectorAll('.portal-order-card').forEach(function(c){c.style.setProperty('display','none','important');}); document.querySelectorAll('.portal-order-invoice-detail').forEach(function(el){el.style.setProperty('display','none','important');el.classList.remove('is-active');}); inv.style.setProperty('display','block','important'); inv.classList.add('is-active'); window.scrollTo({top:0,behavior:'smooth'}); } if(window.openOrderInvoice){try{window.openOrderInvoice(btn);}catch(e){}} })(this); return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-number="{{ order.order_number }}" data-order-index="{{ forloop.index }}" style="font-size:13px; padding:7px 15px; font-weight:600; cursor:pointer;">
                📄 View Invoice & Details
              </button>
              {% if order.order_status_url %}
                <a href="{{ order.order_status_url }}" target="_blank" rel="noopener" class="portal-button-secondary" style="font-size:13px; padding:7px 14px;">
                  🚚 Track Courier ↗
                </a>
              {% endif %}
              {% if support_url != blank %}
                <a href="{{ support_url }}" target="_blank" rel="noopener" class="portal-button-secondary" style="font-size:13px; padding:7px 14px;">
                  💬 Contact Support
                </a>
              {% endif %}
            </div>
            {% if order.shipping_address %}
              <div style="font-size:13px; color:var(--portal-text-muted);">
                Shipping to: {{ order.shipping_address.city | escape }}, {{ order.shipping_address.country | escape }}
              </div>
            {% endif %}
          </div>
        </article>
      {% assign order_curr = order.total_price_set.presentment_money.currency_code | default: order.currency %}
      {% if order_curr == blank %}
        {% if order.shipping_address.country_code == 'IN' or order.billing_address.country_code == 'IN' %}
          {% assign order_curr = 'INR' %}
        {% elsif order.shipping_address.country_code == 'GB' or order.billing_address.country_code == 'GB' or order.shipping_address.country_code == 'UK' %}
          {% assign order_curr = 'GBP' %}
        {% elsif order.shipping_address.country_code == 'US' or order.billing_address.country_code == 'US' %}
          {% assign order_curr = 'USD' %}
        {% else %}
          {% assign order_curr = shop.currency | default: 'USD' %}
        {% endif %}
      {% endif %}
      {% assign order_curr = order_curr | default: 'USD' | upcase %}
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
            ← Back to All Orders
          </button>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="portal-button portal-btn-print-invoice" onclick="(function(btn){ var inv=btn?btn.closest('.portal-order-invoice-detail'):null; if(!inv){inv=document.getElementById('portal-invoice-view-{{ order.id }}');} if(inv){ document.querySelectorAll('.portal-order-card').forEach(function(c){c.style.setProperty('display','none','important');}); document.querySelectorAll('.portal-order-invoice-detail').forEach(function(el){el.style.setProperty('display','none','important');el.classList.remove('is-active');}); inv.style.setProperty('display','block','important'); inv.classList.add('is-active'); } if(window.printOrderInvoiceDoc){try{window.printOrderInvoiceDoc(btn);return;}catch(e){}} window.print(); })(this); return false;" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-index="{{ forloop.index }}" style="font-size:14px; padding:9px 18px; gap:6px; cursor:pointer;">
              🖨️ Download / Print Invoice
            </button>
            {% if order.order_status_url %}
              <a href="{{ order.order_status_url }}" target="_blank" rel="noopener" class="portal-button-secondary" style="font-size:14px; padding:9px 16px;">
                🚚 Track Courier ↗
              </a>
            {% endif %}
          </div>
        </div>

        <!-- Branded Printable Invoice Sheet -->
        <div class="portal-invoice-paper" id="portal-invoice-doc-{{ order.id }}" data-order-id="{{ order.id }}" data-order-name="{{ order.name | escape }}" data-order-index="{{ forloop.index }}">
          <!-- Header -->
          <div class="portal-invoice-header">
            <div>
              <div class="portal-invoice-brand">{{ shop.name | default: "Store Account Portal" | escape }}</div>
              <div style="font-size:13px; color:var(--portal-text-muted); margin-top:4px; font-weight:500;">
                Official Tax Invoice & Order Receipt
              </div>
            </div>
            <div style="text-align:right;">
              <div style="display:inline-block; background:#FAF7F2; border:1px solid var(--portal-gold-border); padding:6px 12px; border-radius:6px; font-size:12px; font-weight:700; color:var(--portal-gold-dark); text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">
                Tax Invoice
              </div>
              <div style="font-family:var(--portal-heading-font); font-size:28px; font-weight:400; color:var(--portal-text); line-height:1.15;">
                {{ order.name | escape }}
              </div>
              <div style="font-size:13px; color:var(--portal-text-muted); margin-top:4px;">
                Placed on {{ order.created_at | date: "%B %d, %Y" }}
              </div>
              <div style="display:flex; gap:6px; justify-content:flex-end; margin-top:8px;">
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
          </div>

          <!-- Parties & Dispatch Metadata Grid -->
          <div class="portal-invoice-meta-grid">
            <!-- Billed To -->
            <div>
              <div class="portal-invoice-meta-title">Billed To</div>
              <div style="font-size:15px; font-weight:600; color:var(--portal-text);">
                {{ order.billing_address.name | default: customer.name | escape }}
              </div>
              <div class="portal-invoice-meta-body" style="color:var(--portal-text-muted); margin-top:3px;">
                {% if order.billing_address %}
                  {% if order.billing_address.company %}{{ order.billing_address.company | escape }}<br/>{% endif %}
                  {{ order.billing_address.address1 | escape }}<br/>
                  {% if order.billing_address.address2 %}{{ order.billing_address.address2 | escape }}<br/>{% endif %}
                  {{ order.billing_address.city | escape }}, {{ order.billing_address.province | escape }} {{ order.billing_address.zip | escape }}<br/>
                  {{ order.billing_address.country | escape }}
                  {% if order.billing_address.phone %}<br/>Phone: {{ order.billing_address.phone | escape }}{% endif %}
                {% else %}
                  {{ customer.email | escape }}
                {% endif %}
              </div>
            </div>

            <!-- Shipped To -->
            <div>
              <div class="portal-invoice-meta-title">Shipped To</div>
              <div style="font-size:15px; font-weight:600; color:var(--portal-text);">
                {{ order.shipping_address.name | default: customer.name | escape }}
              </div>
              <div class="portal-invoice-meta-body" style="color:var(--portal-text-muted); margin-top:3px;">
                {% if order.shipping_address %}
                  {% if order.shipping_address.company %}{{ order.shipping_address.company | escape }}<br/>{% endif %}
                  {{ order.shipping_address.address1 | escape }}<br/>
                  {% if order.shipping_address.address2 %}{{ order.shipping_address.address2 | escape }}<br/>{% endif %}
                  {{ order.shipping_address.city | escape }}, {{ order.shipping_address.province | escape }} {{ order.shipping_address.zip | escape }}<br/>
                  {{ order.shipping_address.country | escape }}
                  {% if order.shipping_address.phone %}<br/>Phone: {{ order.shipping_address.phone | escape }}{% endif %}
                {% else %}
                  No physical shipping address recorded
                {% endif %}
              </div>
            </div>

            <!-- Dispatch & Payment Info -->
            <div>
              <div class="portal-invoice-meta-title">Dispatch & Payment Details</div>
              <div class="portal-invoice-meta-body">
                <div><strong>Payment Status:</strong> {{ order.financial_status_label | default: order.financial_status | capitalize }}</div>
                <div style="margin-top:3px;"><strong>Delivery Method:</strong> {{ order.shipping_methods.first.title | default: "Standard Delivery" }}</div>
                {% if order.fulfillments.size > 0 %}
                  {% assign f = order.fulfillments.first %}
                  {% if f.fulfillment_type == 'pickup' or order.pickup_in_store or f.service == 'pickup' %}
                    <div style="margin-top:5px; padding:6px 10px; background:#F0FDF4; border:1px solid #BBF7D0; border-radius:6px;">
                      <div style="color:#166534; font-weight:700; font-size:14px;">🏬 Local Store Pickup</div>
                      {% if f.location %}
                        <div style="font-size:13px; color:#15803D; margin-top:2px;"><strong>Location:</strong> {{ f.location.name }}</div>
                        {% if f.location.address %}
                          <div style="font-size:13px; color:#166534;">{{ f.location.address.address1 }}{% if f.location.address.city %}, {{ f.location.address.city }}{% endif %}</div>
                        {% endif %}
                      {% endif %}
                      <div style="margin-top:3px;"><span class="portal-status-pill fulfilled" style="font-size:11px;">Ready for Pickup</span></div>
                    </div>
                  {% else %}
                    <div style="margin-top:3px;"><strong>Courier Partner:</strong> {{ f.tracking_company | default: "Standard Carrier" }}</div>
                    {% if f.tracking_number %}
                      <div style="margin-top:2px;"><strong>Tracking Reference:</strong> {{ f.tracking_number }}</div>
                    {% endif %}
                    {% if f.tracking_url %}
                      <div style="margin-top:4px;"><a href="{{ f.tracking_url }}" target="_blank" rel="noopener noreferrer" style="color:var(--portal-primary); font-weight:600; text-decoration:underline;">Track Shipment ↗</a></div>
                    {% endif %}
                  {% endif %}
                {% endif %}
              </div>
            </div>
          </div>

          <!-- Line Items Table -->
          <div style="overflow-x:auto;">
            <table class="portal-invoice-table">
              <thead>
                <tr>
                  <th>Item & Specification</th>
                  <th style="text-align:center;">SKU</th>
                  <th style="text-align:right;">Unit Price</th>
                  <th style="text-align:center;">Qty</th>
                  <th style="text-align:right;">Total</th>
                </tr>
              </thead>
              <tbody>
                {% for line in order.line_items limit: 50 %}
                  {% if line.final_price_set.presentment_money.amount != blank %}
                    {% assign inv_unit = line.final_price_set.presentment_money.amount %}
                  {% elsif line.price_set.presentment_money.amount != blank %}
                    {% assign inv_unit = line.price_set.presentment_money.amount %}
                  {% elsif line.price != blank %}
                    {% assign inv_unit = line.price | money_without_currency %}
                  {% else %}
                    {% assign inv_unit = "0.00" %}
                  {% endif %}
                  {% if line.final_line_price_set.presentment_money.amount != blank %}
                    {% assign inv_sub = line.final_line_price_set.presentment_money.amount %}
                  {% elsif line.original_line_price_set.presentment_money.amount != blank %}
                    {% assign inv_sub = line.original_line_price_set.presentment_money.amount %}
                  {% elsif line.final_line_price != blank %}
                    {% assign inv_sub = line.final_line_price | money_without_currency %}
                  {% else %}
                    {% assign inv_sub = inv_unit %}
                  {% endif %}
                  <tr>
                    <td>
                      <div style="display:flex; align-items:center; gap:12px;">
                        {% if line.image %}
                          <img src="{{ line.image | image_url: width: 100 }}" alt="{{ line.title | escape }}" style="width:44px; height:44px; object-fit:cover; border-radius:6px; border:1px solid var(--portal-border-light); flex-shrink:0;" />
                        {% endif %}
                        <div>
                          <div style="font-family:var(--portal-font-editorial); font-size:16px; font-weight:500; color:var(--portal-text);">
                            {{ line.title | escape }}
                          </div>
                          {% if line.variant_title and line.variant_title != 'Default Title' %}
                            <div style="font-size:12px; color:var(--portal-text-muted); margin-top:2px;">
                              Variant: {{ line.variant_title | escape }}
                            </div>
                          {% endif %}
                        </div>
                      </div>
                    </td>
                    <td style="text-align:center; font-size:13px; color:var(--portal-text-muted);">
                      {{ line.sku | default: "—" | escape }}
                    </td>
                    <td style="text-align:right;" class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ inv_unit }}">
                      {{ curr_symbol }}{{ inv_unit }}
                    </td>
                    <td style="text-align:center; font-weight:600;">
                      {{ line.quantity }}
                    </td>
                    <td style="text-align:right; font-weight:600; color:var(--portal-primary);" class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ inv_sub }}">
                      {{ curr_symbol }}{{ inv_sub }}
                    </td>
                  </tr>
                {% endfor %}
              </tbody>
            </table>
          </div>

          <!-- Financial Calculation Breakdown -->
          <div style="display:flex; justify-content:flex-end; margin:16px 0;">
            <div class="portal-invoice-calc-box">
              <div class="portal-invoice-calc-row">
                <span>Subtotal</span>
                <span class="portal-order-total-price" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ calc_subtotal }}">{{ curr_symbol }}{{ calc_subtotal }}</span>
              </div>
              {% if calc_discounts != "0.00" and calc_discounts != "0" %}
                <div class="portal-invoice-calc-row" style="color:#166534;">
                  <span>Offers & Discounts Applied{% if order.discount_applications.size > 0 %} ({{ order.discount_applications.first.title }}){% endif %}</span>
                  <span>-{{ curr_symbol }}{{ calc_discounts }}</span>
                </div>
              {% endif %}
              <div class="portal-invoice-calc-row">
                <span>Insured Shipping & Handling</span>
                <span>{% if calc_shipping != "0.00" and calc_shipping != "0" %}{{ curr_symbol }}{{ calc_shipping }}{% else %}Complimentary (Free){% endif %}</span>
              </div>
              <div class="portal-invoice-calc-row" style="margin-bottom:12px;">
                <span>Taxes (GST / VAT)</span>
                <span>{% if calc_tax != "0.00" and calc_tax != "0" %}{{ curr_symbol }}{{ calc_tax }}{% else %}Included{% endif %}</span>
              </div>

              <div class="portal-invoice-calc-total">
                <span style="font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--portal-gold-dark);">Invoice Grand Total</span>
                <span class="portal-order-total-price" style="font-family:var(--portal-heading-font); font-size:25px; color:var(--portal-primary);" data-currency="{{ order_curr }}" data-symbol="{{ curr_symbol }}" data-amount="{{ order_total }}">
                  {{ curr_symbol }}{{ order_total }}
                </span>
              </div>

              <div class="portal-invoice-calc-row" style="margin-top:8px; padding-top:6px; border-top:1px dashed var(--portal-border-light);">
                <span>Amount Paid</span>
                <span style="font-weight:600; color:var(--portal-text);">{{ curr_symbol }}{{ order_total }}</span>
              </div>
              <div class="portal-invoice-calc-row" style="margin-top:4px; margin-bottom:0;">
                <span>Balance Remaining</span>
                <span style="font-weight:600; color:#166534;">{{ curr_symbol }}0.00</span>
              </div>
            </div>
          </div>

          <!-- Invoice Footer -->
          <div class="portal-invoice-footer-strip" style="border-top:1px dashed var(--portal-gold-border); padding-top:12px; margin-top:16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div style="font-size:12px; color:var(--portal-text-muted); line-height:1.45;">
              Thank you for choosing {{ shop.name | escape }}.
            </div>
            <div style="font-size:12px; color:var(--portal-text-muted); text-align:right;">
              Generated via Customer Account Portal &bull; {{ shop.name | escape }}
            </div>
          </div>
        </div>
      </div>
    {% endfor %}
    </div>
  {% endif %}
</div>`;
}

function renderAddressesPanel(config: any, pathPrefix: string) {
  const addressTitle = escapeHtml(config?.customAddressTitle || "Saved Shipping Addresses");
  const addressSub = escapeHtml(config?.customAddressSubtitle || "Manage your verified shipping destinations and primary delivery address.");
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
  <div id="portal-add-address-box" style="display:none; margin-bottom:32px; padding:28px; border:1px solid var(--portal-gold-border); border-radius:var(--portal-radius); background:#FAF7F2;">
    <h3 style="margin:0 0 20px; font-size:22px; font-family:var(--portal-heading-font);">Add New Shipping Address</h3>
    <form method="post" action="{{ localized_proxy_path }}?tab=addresses" class="portal-ajax-form">
      <input type="hidden" name="action_type" value="create_address" />
      <div class="portal-form-grid">
        <div class="portal-form-group">
          <label>First Name</label>
          <input type="text" name="first_name" value="{{ customer.first_name | escape }}" class="portal-input" placeholder="First Name" />
        </div>
        <div class="portal-form-group">
          <label>Last Name</label>
          <input type="text" name="last_name" value="{{ customer.last_name | escape }}" class="portal-input" placeholder="Last Name" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label>Company / Apartment Suite (Optional)</label>
          <input type="text" name="company" placeholder="Apartment / Villa / Suite / Business" class="portal-input" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label>Street Address *</label>
          <input type="text" name="address1" required placeholder="Street address or P.O. Box" class="portal-input" />
        </div>
        <div class="portal-form-group portal-span-2">
          <label>Apartment, suite, unit (Optional)</label>
          <input type="text" name="address2" placeholder="Apartment, suite, unit, building, floor" class="portal-input" />
        </div>
        <div class="portal-form-group">
          <label>City *</label>
          <input type="text" name="city" required class="portal-input" placeholder="City" />
        </div>
        <div class="portal-form-group">
          <label>State / Province</label>
          <input type="text" name="province" class="portal-input" placeholder="State / Province / Region" />
        </div>
        <div class="portal-form-group">
          <label>Postal / ZIP Code *</label>
          <input type="text" name="zip" required class="portal-input" placeholder="Postal / ZIP Code" />
        </div>
        <div class="portal-form-group">
          <label>Country *</label>
          <select name="country" id="address_country_new" class="portal-input" required>
            {{ all_country_option_tags }}
          </select>
        </div>
        <div class="portal-form-group portal-span-2">
          <label for="address_phone_new">Recipient Contact Phone</label>
          <div class="portal-phone-group" data-country-code="{{ customer.default_address.country_code | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">
            <select id="address_phone_country_new" name="phone_country_code" class="portal-input portal-country-code-select" aria-label="Country dial code">
              ${renderCountryCodeOptionsHtml()}
            </select>
            <input type="tel" id="address_phone_new" name="phone" placeholder="Phone number" class="portal-input portal-phone-input" autocomplete="tel-national" />
          </div>
        </div>
        <div class="portal-form-group portal-span-2">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" name="is_default" value="true" />
            <span style="font-size:14px;">Set as my default shipping address</span>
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
    <div style="text-align:center; padding:56px 24px; background:#FAF7F2; border:1px dashed var(--portal-gold-border); border-radius:var(--portal-radius);">
      <div style="font-size:48px; margin-bottom:12px;">📍</div>
      <h3 style="font-family:var(--portal-heading-font); font-size:26px; margin:0 0 8px; font-weight:400;">No Shipping Addresses Saved</h3>
      <p class="portal-pane-subtitle" style="max-width:420px; margin:0 auto 24px;">
        ${addressSub}
      </p>
    </div>
  {% else %}
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:20px;">
      {% for address in customer.addresses %}
        <article class="portal-order-card" id="addr-card-{{ address.id }}" style="margin-bottom:0; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
              <span style="font-family:var(--portal-font-editorial); font-size:20px; font-weight:600; color:var(--portal-text);">
                {{ address.name | default: "Shipping Address" | escape }}
              </span>
              {% if address == customer.default_address %}
                <span class="portal-status-pill fulfilled" style="font-size:11px;">✦ Default</span>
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
                <div style="font-size:13px; color:var(--portal-text-muted); margin-top:6px;">
                  📞 <span class="portal-phone-display" data-country-code="{{ address.country_code | default: address.country | default: localization.country.iso_code | escape }}" data-currency="{{ shop.currency | escape }}">{{ address.phone | escape }}</span>
                </div>
              {% endif %}
            </div>
          </div>

          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:20px; padding-top:14px; border-top:1px solid var(--portal-border-light);">
            <button type="button" class="portal-btn-sm portal-btn-edit-addr" data-id="{{ address.id }}" onclick="var f=document.getElementById('addr-edit-form-{{ address.id }}'); if(f){ var isH=f.style.display==='none'||!f.style.display; f.style.setProperty('display',isH?'block':'none','important'); } if(window.toggleEditAddress){ window.toggleEditAddress('{{ address.id }}',event); }">✏️ Edit</button>
            {% unless address == customer.default_address %}
              <form method="post" action="{{ localized_proxy_path }}?tab=addresses" style="display:inline;">
                <input type="hidden" name="action_type" value="set_default_address" />
                <input type="hidden" name="address_id" value="{{ address.id }}" />
                <button type="submit" class="portal-btn-sm">★ Make Default</button>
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
                  <input type="text" name="country" value="{{ address.country | escape }}" required class="portal-input" />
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
                {% unless address == customer.default_address %}
                  <div class="portal-form-group portal-span-2">
                    <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                      <input type="checkbox" name="is_default" value="true" />
                      <span style="font-size:14px;">Set as my primary delivery address</span>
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
        </article>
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
      Open Full Page ↗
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
      if (!loader) return;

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
              return;
            }
          }

          loader.style.display = "none";
          if (frame) frame.style.display = "block";
        })
        .catch(function() {
          loader.style.display = "none";
          if (frame) frame.style.display = "block";
        });
    })();
  </script>
</div>`;
}

function renderDetailsPanel(config: any, supportUrl: string, pathPrefix: string) {
  return `<div class="portal-panel">
  <div class="portal-panel-header" style="align-items: center;">
    <div style="display: flex; align-items: center;">
      <h2 class="portal-pane-title" style="margin: 0; line-height: 1.2; position: relative; top: 3px;">Profile Details</h2>
    </div>
    <button type="button" class="portal-button-secondary portal-btn-edit-profile" id="portal-toggle-edit-profile" onclick="var pView=document.getElementById('portal-profile-view'); var pEdit=document.getElementById('portal-profile-edit'); if(pView) pView.style.setProperty('display','none','important'); if(pEdit) pEdit.style.setProperty('display','block','important'); this.style.setProperty('display','none','important'); var f=document.getElementById('prof_first_name'); if(f){ try{f.focus();}catch(e){} } if(window.showEditProfile){ window.showEditProfile(event); }" style="margin: 0; display: inline-flex; align-items: center; justify-content: center; line-height: 1; cursor: pointer;">
      ✏️ Edit Profile
    </button>
  </div>
  <hr class="portal-divider" />

  <!-- Multi-Market Currency Aggregation & Calculation -->
  {% assign active_market_curr = cart.currency.iso_code | default: localization.country.currency.iso_code %}
  {% if active_market_curr == blank or active_market_curr == 'USD' %}
    {% if market_prefix == '/en-in' %}
      {% assign active_market_curr = 'INR' %}
    {% elsif market_prefix == '/en-gb' %}
      {% assign active_market_curr = 'GBP' %}
    {% elsif market_prefix == '/en-ca' %}
      {% assign active_market_curr = 'CAD' %}
    {% elsif market_prefix == '/en-au' %}
      {% assign active_market_curr = 'AUD' %}
    {% else %}
      {% assign active_market_curr = shop.currency | default: 'USD' %}
    {% endif %}
  {% endif %}
  {% assign active_market_curr = active_market_curr | upcase %}
  {% assign shop_curr = shop.currency | default: 'USD' | upcase %}
  {% case shop_curr %}
    {% when 'INR' %}{% assign shop_sym = '₹' %}
    {% when 'GBP' %}{% assign shop_sym = '£' %}
    {% when 'USD' %}{% assign shop_sym = '$' %}
    {% when 'EUR' %}{% assign shop_sym = '€' %}
    {% when 'CAD' %}{% assign shop_sym = 'CA$' %}
    {% when 'AUD' %}{% assign shop_sym = 'AU$' %}
    {% when 'JPY' %}{% assign shop_sym = '¥' %}
    {% when 'AED' %}{% assign shop_sym = 'AED ' %}
    {% when 'SAR' %}{% assign shop_sym = 'SAR ' %}
    {% else %}{% assign shop_sym = shop_curr | append: ' ' %}
  {% endcase %}

  {% assign inr_total = 0 %}
  {% assign inr_count = 0 %}
  {% assign usd_total = 0 %}
  {% assign usd_count = 0 %}
  {% assign gbp_total = 0 %}
  {% assign gbp_count = 0 %}
  {% assign eur_total = 0 %}
  {% assign eur_count = 0 %}
  {% assign cad_total = 0 %}
  {% assign cad_count = 0 %}
  {% assign aud_total = 0 %}
  {% assign aud_count = 0 %}
  {% assign aed_total = 0 %}
  {% assign aed_count = 0 %}
  {% assign other_total = 0 %}
  {% assign other_count = 0 %}
  {% assign other_curr_code = '' %}

  {% assign shop_total_cents = customer.total_spent | default: 0 %}
  {% assign shop_total_calc = 0 %}
  {% assign num_currencies = 0 %}
  {% assign seen_currencies = '' %}

  {% for ord in customer.orders %}
    {% assign o_curr = ord.total_price_set.presentment_money.currency_code | default: ord.currency %}
    {% if o_curr == blank %}
      {% if ord.shipping_address.country_code == 'IN' or ord.billing_address.country_code == 'IN' %}
        {% assign o_curr = 'INR' %}
      {% elsif ord.shipping_address.country_code == 'GB' or ord.billing_address.country_code == 'GB' or ord.shipping_address.country_code == 'UK' %}
        {% assign o_curr = 'GBP' %}
      {% elsif ord.shipping_address.country_code == 'US' or ord.billing_address.country_code == 'US' %}
        {% assign o_curr = 'USD' %}
      {% else %}
        {% assign o_curr = shop_curr %}
      {% endif %}
    {% endif %}
    {% assign o_curr = o_curr | upcase %}

    {% if ord.total_price_set.presentment_money.amount != blank %}
      {% assign o_amt = ord.total_price_set.presentment_money.amount | plus: 0 %}
    {% else %}
      {% assign o_amt = ord.total_price | money_without_currency | remove: ',' | plus: 0 %}
    {% endif %}

    {% if ord.total_price_set.shop_money.amount != blank %}
      {% assign o_shop_amt = ord.total_price_set.shop_money.amount | plus: 0 %}
      {% assign shop_total_calc = shop_total_calc | plus: o_shop_amt %}
    {% endif %}

    {% unless seen_currencies contains o_curr %}
      {% assign seen_currencies = seen_currencies | append: o_curr | append: ',' %}
      {% assign num_currencies = num_currencies | plus: 1 %}
    {% endunless %}

    {% case o_curr %}
      {% when 'INR' %}
        {% assign inr_total = inr_total | plus: o_amt %}
        {% assign inr_count = inr_count | plus: 1 %}
      {% when 'USD' %}
        {% assign usd_total = usd_total | plus: o_amt %}
        {% assign usd_count = usd_count | plus: 1 %}
      {% when 'GBP' %}
        {% assign gbp_total = gbp_total | plus: o_amt %}
        {% assign gbp_count = gbp_count | plus: 1 %}
      {% when 'EUR' %}
        {% assign eur_total = eur_total | plus: o_amt %}
        {% assign eur_count = eur_count | plus: 1 %}
      {% when 'CAD' %}
        {% assign cad_total = cad_total | plus: o_amt %}
        {% assign cad_count = cad_count | plus: 1 %}
      {% when 'AUD' %}
        {% assign aud_total = aud_total | plus: o_amt %}
        {% assign aud_count = aud_count | plus: 1 %}
      {% when 'AED' %}
        {% assign aed_total = aed_total | plus: o_amt %}
        {% assign aed_count = aed_count | plus: 1 %}
      {% else %}
        {% assign other_total = other_total | plus: o_amt %}
        {% assign other_count = other_count | plus: 1 %}
        {% assign other_curr_code = o_curr %}
    {% endcase %}
  {% endfor %}

  {% if shop_total_calc > 0 %}
    {% assign unified_shop_amt = shop_total_calc %}
  {% elsif shop_total_cents > 0 %}
    {% assign unified_shop_amt = shop_total_cents | money_without_currency | remove: ',' | plus: 0 %}
  {% else %}
    {% assign unified_shop_amt = 0 %}
  {% endif %}

  <!-- Determine Active Display Currency & Amount -->
  {% assign disp_curr = active_market_curr %}
  {% assign disp_amt = 0 %}
  {% assign disp_sym = '$' %}
  {% assign disp_sub = 'Total spent' %}

  {% if num_currencies == 0 %}
    {% assign disp_curr = active_market_curr %}
    {% assign disp_amt = 0 %}
    {% case disp_curr %}
      {% when 'INR' %}{% assign disp_sym = '₹' %}
      {% when 'GBP' %}{% assign disp_sym = '£' %}
      {% when 'USD' %}{% assign disp_sym = '$' %}
      {% when 'EUR' %}{% assign disp_sym = '€' %}
      {% else %}{% assign disp_sym = disp_curr | append: ' ' %}
    {% endcase %}
    {% assign disp_sub = 'No orders yet' %}

  {% elsif num_currencies == 1 %}
    {% if inr_count > 0 %}
      {% assign disp_curr = 'INR' %}{% assign disp_sym = '₹' %}{% assign disp_amt = inr_total %}
    {% elsif usd_count > 0 %}
      {% assign disp_curr = 'USD' %}{% assign disp_sym = '$' %}{% assign disp_amt = usd_total %}
    {% elsif gbp_count > 0 %}
      {% assign disp_curr = 'GBP' %}{% assign disp_sym = '£' %}{% assign disp_amt = gbp_total %}
    {% elsif eur_count > 0 %}
      {% assign disp_curr = 'EUR' %}{% assign disp_sym = '€' %}{% assign disp_amt = eur_total %}
    {% elsif cad_count > 0 %}
      {% assign disp_curr = 'CAD' %}{% assign disp_sym = 'CA$' %}{% assign disp_amt = cad_total %}
    {% elsif aud_count > 0 %}
      {% assign disp_curr = 'AUD' %}{% assign disp_sym = 'AU$' %}{% assign disp_amt = aud_total %}
    {% elsif aed_count > 0 %}
      {% assign disp_curr = 'AED' %}{% assign disp_sym = 'AED ' %}{% assign disp_amt = aed_total %}
    {% else %}
      {% assign disp_curr = other_curr_code %}{% assign disp_sym = other_curr_code | append: ' ' %}{% assign disp_amt = other_total %}
    {% endif %}
    {% assign disp_sub = 'Total spent across ' | append: customer.orders.size | append: ' order' %}
    {% if customer.orders.size != 1 %}{% assign disp_sub = disp_sub | append: 's' %}{% endif %}

  {% else %}
    <!-- Multi-Currency User (orders across multiple markets) -->
    {% if active_market_curr == 'INR' and inr_count > 0 %}
      {% assign disp_curr = 'INR' %}{% assign disp_sym = '₹' %}{% assign disp_amt = inr_total %}
      {% assign disp_sub = 'India Market (' | append: inr_count | append: ' order' %}{% if inr_count != 1 %}{% assign disp_sub = disp_sub | append: 's' %}{% endif %}{% assign disp_sub = disp_sub | append: ') • Click pills below for other markets' %}
    {% elsif active_market_curr == 'USD' and usd_count > 0 %}
      {% assign disp_curr = 'USD' %}{% assign disp_sym = '$' %}{% assign disp_amt = usd_total %}
      {% assign disp_sub = 'US Market (' | append: usd_count | append: ' order' %}{% if usd_count != 1 %}{% assign disp_sub = disp_sub | append: 's' %}{% endif %}{% assign disp_sub = disp_sub | append: ') • Click pills below for other markets' %}
    {% elsif active_market_curr == 'GBP' and gbp_count > 0 %}
      {% assign disp_curr = 'GBP' %}{% assign disp_sym = '£' %}{% assign disp_amt = gbp_total %}
      {% assign disp_sub = 'UK Market (' | append: gbp_count | append: ' order' %}{% if gbp_count != 1 %}{% assign disp_sub = disp_sub | append: 's' %}{% endif %}{% assign disp_sub = disp_sub | append: ') • Click pills below for other markets' %}
    {% elsif inr_count > 0 %}
      {% assign disp_curr = 'INR' %}{% assign disp_sym = '₹' %}{% assign disp_amt = inr_total %}
      {% assign disp_sub = 'India Market (' | append: inr_count | append: ' order' %}{% if inr_count != 1 %}{% assign disp_sub = disp_sub | append: 's' %}{% endif %}{% assign disp_sub = disp_sub | append: ') • Click pills below for other markets' %}
    {% elsif usd_count > 0 %}
      {% assign disp_curr = 'USD' %}{% assign disp_sym = '$' %}{% assign disp_amt = usd_total %}
      {% assign disp_sub = 'US Market (' | append: usd_count | append: ' order' %}{% if usd_count != 1 %}{% assign disp_sub = disp_sub | append: 's' %}{% endif %}{% assign disp_sub = disp_sub | append: ') • Click pills below for other markets' %}
    {% else %}
      {% assign disp_curr = shop_curr %}{% assign disp_sym = shop_sym %}{% assign disp_amt = unified_shop_amt %}
      {% assign disp_sub = 'Combined across ' | append: num_currencies | append: ' markets' %}
    {% endif %}
  {% endif %}

  <div class="portal-metrics-grid">
    <div class="portal-metric-card" id="portal-lifetime-card" style="position:relative; display:flex; flex-direction:column; justify-content:space-between;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <div class="portal-metric-label">Lifetime Investment</div>
        {% if num_currencies > 1 %}
          <span class="portal-status-pill" style="font-size:10px; padding:2px 7px; background:#F5EFE6; color:#8C6D3B; border:1px solid #DFD0BA; font-weight:700; letter-spacing:0.04em; white-space:nowrap; border-radius:10px;">
            🌍 Multi-Market ({{ num_currencies }})
          </span>
        {% endif %}
      </div>

      <div class="portal-metric-val portal-total-spent-val" id="portal-total-spent-display" data-currency="{{ disp_curr }}" data-symbol="{{ disp_sym }}" data-amount="{{ disp_amt }}" style="margin:4px 0 2px;">
        {{ disp_sym }}{{ disp_amt | round: 2 }}
      </div>

      {% if num_currencies > 1 %}
        <!-- Interactive Multi-Market Breakdown Switcher -->
        <div class="portal-market-pills" style="display:flex; flex-wrap:wrap; gap:5px; margin:6px 0 4px;">
          {% if inr_count > 0 %}
            <button type="button" class="portal-curr-pill {% if disp_curr == 'INR' %}active{% endif %}" data-currency="INR" data-symbol="₹" data-amount="{{ inr_total }}" data-label="India Market ({{ inr_count }} order{% if inr_count != 1 %}s{% endif %})" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid {% if disp_curr == 'INR' %}var(--portal-primary){% else %}var(--portal-border){% endif %}; background:{% if disp_curr == 'INR' %}var(--portal-primary){% else %}#F8FAFC{% endif %}; color:{% if disp_curr == 'INR' %}#FFFFFF{% else %}var(--portal-text){% endif %}; transition:all 0.15s ease;">
              🇮🇳 ₹{{ inr_total | round: 2 }}
            </button>
          {% endif %}
          {% if usd_count > 0 %}
            <button type="button" class="portal-curr-pill {% if disp_curr == 'USD' %}active{% endif %}" data-currency="USD" data-symbol="$" data-amount="{{ usd_total }}" data-label="US Market ({{ usd_count }} order{% if usd_count != 1 %}s{% endif %})" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid {% if disp_curr == 'USD' %}var(--portal-primary){% else %}var(--portal-border){% endif %}; background:{% if disp_curr == 'USD' %}var(--portal-primary){% else %}#F8FAFC{% endif %}; color:{% if disp_curr == 'USD' %}#FFFFFF{% else %}var(--portal-text){% endif %}; transition:all 0.15s ease;">
              🇺🇸 \${{ usd_total | round: 2 }}
            </button>
          {% endif %}
          {% if gbp_count > 0 %}
            <button type="button" class="portal-curr-pill {% if disp_curr == 'GBP' %}active{% endif %}" data-currency="GBP" data-symbol="£" data-amount="{{ gbp_total }}" data-label="UK Market ({{ gbp_count }} order{% if gbp_count != 1 %}s{% endif %})" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid {% if disp_curr == 'GBP' %}var(--portal-primary){% else %}var(--portal-border){% endif %}; background:{% if disp_curr == 'GBP' %}var(--portal-primary){% else %}#F8FAFC{% endif %}; color:{% if disp_curr == 'GBP' %}#FFFFFF{% else %}var(--portal-text){% endif %}; transition:all 0.15s ease;">
              🇬🇧 £{{ gbp_total | round: 2 }}
            </button>
          {% endif %}
          {% if eur_count > 0 %}
            <button type="button" class="portal-curr-pill {% if disp_curr == 'EUR' %}active{% endif %}" data-currency="EUR" data-symbol="€" data-amount="{{ eur_total }}" data-label="EU Market ({{ eur_count }} order{% if eur_count != 1 %}s{% endif %})" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid {% if disp_curr == 'EUR' %}var(--portal-primary){% else %}var(--portal-border){% endif %}; background:{% if disp_curr == 'EUR' %}var(--portal-primary){% else %}#F8FAFC{% endif %}; color:{% if disp_curr == 'EUR' %}#FFFFFF{% else %}var(--portal-text){% endif %}; transition:all 0.15s ease;">
              🇪🇺 €{{ eur_total | round: 2 }}
            </button>
          {% endif %}
          {% if cad_count > 0 %}
            <button type="button" class="portal-curr-pill {% if disp_curr == 'CAD' %}active{% endif %}" data-currency="CAD" data-symbol="CA$" data-amount="{{ cad_total }}" data-label="Canada Market ({{ cad_count }} order{% if cad_count != 1 %}s{% endif %})" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid {% if disp_curr == 'CAD' %}var(--portal-primary){% else %}var(--portal-border){% endif %}; background:{% if disp_curr == 'CAD' %}var(--portal-primary){% else %}#F8FAFC{% endif %}; color:{% if disp_curr == 'CAD' %}#FFFFFF{% else %}var(--portal-text){% endif %}; transition:all 0.15s ease;">
              🇨🇦 CA\${{ cad_total | round: 2 }}
            </button>
          {% endif %}
          {% if aud_count > 0 %}
            <button type="button" class="portal-curr-pill {% if disp_curr == 'AUD' %}active{% endif %}" data-currency="AUD" data-symbol="AU$" data-amount="{{ aud_total }}" data-label="Australia Market ({{ aud_count }} order{% if aud_count != 1 %}s{% endif %})" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid {% if disp_curr == 'AUD' %}var(--portal-primary){% else %}var(--portal-border){% endif %}; background:{% if disp_curr == 'AUD' %}var(--portal-primary){% else %}#F8FAFC{% endif %}; color:{% if disp_curr == 'AUD' %}#FFFFFF{% else %}var(--portal-text){% endif %}; transition:all 0.15s ease;">
              🇦🇺 AU\${{ aud_total | round: 2 }}
            </button>
          {% endif %}
          {% if unified_shop_amt > 0 %}
            <button type="button" class="portal-curr-pill" data-currency="{{ shop_curr }}" data-symbol="{{ shop_sym }}" data-amount="{{ unified_shop_amt }}" data-label="Combined Base Total ({{ customer.orders.size }} orders)" style="cursor:pointer; border-radius:12px; font-size:12px; font-weight:600; padding:2px 8px; border:1px solid var(--portal-border); background:#F8FAFC; color:var(--portal-text); transition:all 0.15s ease;" title="Combined value converted to store base currency ({{ shop_curr }})">
              🌐 Combined (~{{ shop_sym }}{{ unified_shop_amt | round: 2 }})
            </button>
          {% endif %}
        </div>
      {% endif %}

      <div class="portal-metric-sub" id="portal-total-spent-sub">{{ disp_sub }}</div>
    </div>

    <div class="portal-metric-card">
      <div class="portal-metric-label">Orders Placed</div>
      <div class="portal-metric-val">{{ customer.orders.size }}</div>
      <div class="portal-metric-sub">Total orders</div>
    </div>

    <div class="portal-metric-card">
      <div class="portal-metric-label">Primary Destination</div>
      <div class="portal-metric-val" style="font-size:22px; font-family:var(--portal-font-modern);">
        {{ customer.default_address.city | default: "No address saved" | escape }}
      </div>
      <div class="portal-metric-sub">{{ customer.default_address.country | default: "Default address" | escape }}</div>
    </div>
  </div>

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
      </div>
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
        </div>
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
  const safeContent = sanitizeHtml(rawContent)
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

function renderPanelLiquid(
  activeTab: string,
  menuItems: MenuItem[],
  circleTitle: string,
  circlePageUrl: string,
  pathPrefix: string,
  config?: any,
  customPage?: any,
) {
  if (activeTab === "orders") return renderOrdersPanel(pathPrefix);
  if (activeTab === "addresses") return renderAddressesPanel(config, pathPrefix);
  if (isCircleTab(activeTab, circlePageUrl)) return renderVipRewardsPanel(circleTitle, circlePageUrl);
  if (activeTab === "details") return renderDetailsPanel(config, "", pathPrefix);
  if (customPage) return renderCustomPagePanel(customPage);
  const item = menuItems.find(
    (entry) => (entry.destination || "").toLowerCase() === activeTab,
  );
  return renderFallbackCustomPanel(item);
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
