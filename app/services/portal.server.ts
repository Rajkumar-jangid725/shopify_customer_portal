import prisma from "../db.server";
import {
  DEFAULT_FLATICON_LINK_ICON,
  normalizeFlaticonIcon,
} from "../utils/flaticon";
import {
  getCachedPortalConfig,
  setCachedPortalConfig,
  getCachedCustomPages,
  setCachedCustomPages,
  invalidateShopPortalCache,
} from "./portal-cache.server";

export interface MenuItemData {
  id?: string;
  label: string;
  icon: string;
  destination: string;
  linkType: "INTERNAL_PAGE" | "SHOPIFY_STORE" | "EXTERNAL_URL" | "SUPPORT_ACTION";
  badgeText?: string | null;
  badgeTone?: string | null;
  position: number;
  isEnabled: boolean;
  openInNewTab: boolean;
  visibility: string;
  mobileVisible: boolean;
  pageId?: string | null;
}

export interface PortalConfigData {
  portalTitle: string;
  primaryColor: string;
  secondaryColor?: string;
  sidebarBgColor: string;
  cardBgColor?: string;
  borderColor?: string;
  textColor: string;
  headingColor?: string;
  fontFamily: string;
  borderRadius?: string;
  inheritThemeColors?: boolean;
  currencyDisplayMode?: string;
  addressFormStyle?: string;
  customAddressTitle?: string | null;
  customAddressSubtitle?: string | null;
  supportUrl: string;
  circleTierTitle: string;
  circlePageUrl?: string | null;
  welcomeMessage: string;
  customCss?: string | null;
  menuItems: MenuItemData[];
}

export const DEFAULT_MENU_ITEMS: Omit<MenuItemData, "id">[] = [
  {
    label: "My Details",
    icon: "fi-rr-user",
    destination: "details",
    linkType: "INTERNAL_PAGE",
    badgeText: null,
    badgeTone: null,
    position: 0,
    isEnabled: true,
    openInNewTab: false,
    visibility: "ALL",
    mobileVisible: true,
  },
  {
    label: "Orders History",
    icon: "fi-rr-shopping-cart",
    destination: "orders",
    linkType: "INTERNAL_PAGE",
    badgeText: null,
    badgeTone: "info",
    position: 1,
    isEnabled: true,
    openInNewTab: false,
    visibility: "ALL",
    mobileVisible: true,
  },
  {
    label: "VIP Rewards",
    icon: "fi-rr-badge",
    destination: "vip-rewards",
    linkType: "INTERNAL_PAGE",
    badgeText: "Perks",
    badgeTone: "attention",
    position: 2,
    isEnabled: true,
    openInNewTab: false,
    visibility: "ALL",
    mobileVisible: true,
  },
  {
    label: "Saved Addresses",
    icon: "fi-rr-marker",
    destination: "addresses",
    linkType: "INTERNAL_PAGE",
    badgeText: null,
    badgeTone: "info",
    position: 3,
    isEnabled: true,
    openInNewTab: false,
    visibility: "ALL",
    mobileVisible: true,
  },
  {
    label: "Customer Support",
    icon: "fi-rr-comment-alt",
    destination: "/pages/contact",
    linkType: "SHOPIFY_STORE",
    badgeText: "Help",
    badgeTone: "success",
    position: 4,
    isEnabled: true,
    openInNewTab: false,
    visibility: "ALL",
    mobileVisible: true,
  },
];

export async function getPortalConfig(shop: string, options?: { bypassCache?: boolean }) {
  if (!options?.bypassCache) {
    const cached = getCachedPortalConfig(shop);
    if (cached) return cached;
  }

  try {
    let config = await prisma.portalConfig.findUnique({
      where: { shop },
      include: {
        menuItems: {
          orderBy: { position: "asc" },
        },
      },
    });

    if (!config) {
      // Seed initial default config for this store (clean multi-tenant neutral defaults)
      config = await prisma.portalConfig.create({
        data: {
          shop,
          portalTitle: "Customer Account Portal",
          primaryColor: "#1E4D4B",
          secondaryColor: "#FFFFFF",
          sidebarBgColor: "#FFFFFF",
          cardBgColor: "#FFFFFF",
          borderColor: "#E2E8F0",
          textColor: "#334155",
          headingColor: "#0F172A",
          fontFamily: "Bellefair, 'Cormorant Garamond', serif",
          borderRadius: "8px",
          inheritThemeColors: true,
          currencyDisplayMode: "AUTO",
          addressFormStyle: "INTERNATIONAL",
          customAddressTitle: "Saved Shipping Addresses",
          customAddressSubtitle: "Manage your verified shipping destinations and primary delivery address.",
          supportUrl: "",
          circleTierTitle: "VIP Tier Progress",
          circlePageUrl: "vip-rewards",
          welcomeMessage: "Welcome back",
          menuItems: {
            create: DEFAULT_MENU_ITEMS,
          },
        },
        include: {
          menuItems: {
            orderBy: { position: "asc" },
          },
        },
      });
    }

    const normalizedConfig = {
      ...config,
      menuItems: (config.menuItems || []).map((item) => ({
        ...item,
        icon: normalizeFlaticonIcon(item.icon, DEFAULT_FLATICON_LINK_ICON),
      })),
    };

    setCachedPortalConfig(shop, normalizedConfig);
    return normalizedConfig;
  } catch (error) {
    console.error("Error retrieving portal config:", error);
    // Safe in-memory fallback
    return {
      id: "fallback-id",
      shop,
      portalTitle: "Customer Account Portal",
      primaryColor: "#1E4D4B",
      secondaryColor: "#FFFFFF",
      sidebarBgColor: "#FFFFFF",
      cardBgColor: "#FFFFFF",
      borderColor: "#E2E8F0",
      textColor: "#334155",
      headingColor: "#0F172A",
      fontFamily: "Bellefair, 'Cormorant Garamond', serif",
      borderRadius: "8px",
      inheritThemeColors: true,
      currencyDisplayMode: "AUTO",
      addressFormStyle: "INTERNATIONAL",
      customAddressTitle: "Saved Shipping Addresses",
      customAddressSubtitle: "Manage your verified shipping destinations and primary delivery address.",
      supportUrl: "",
      circleTierTitle: "VIP Tier Progress",
      circlePageUrl: "vip-rewards",
      welcomeMessage: "Welcome back",
      customCss: "",
      menuItems: DEFAULT_MENU_ITEMS.map((item, idx) => ({ ...item, id: `item-${idx}` })),
    };
  }
}

export async function savePortalConfig(
  shop: string,
  branding: {
    portalTitle?: string;
    primaryColor?: string;
    secondaryColor?: string;
    sidebarBgColor?: string;
    cardBgColor?: string;
    borderColor?: string;
    textColor?: string;
    headingColor?: string;
    fontFamily?: string;
    borderRadius?: string;
    inheritThemeColors?: boolean;
    currencyDisplayMode?: string;
    addressFormStyle?: string;
    customAddressTitle?: string;
    customAddressSubtitle?: string;
    supportUrl?: string;
    circleTierTitle?: string;
    circlePageUrl?: string;
    welcomeMessage?: string;
    customCss?: string;
    baseFontSize?: string;
  },
  menuItems: MenuItemData[]
) {
  try {
    const updatedConfig = await prisma.portalConfig.upsert({
      where: { shop },
      update: {
        ...branding,
      },
      create: {
        shop,
        portalTitle: branding.portalTitle || "Customer Account Portal",
        primaryColor: branding.primaryColor || "#1E4D4B",
        secondaryColor: branding.secondaryColor || "#FFFFFF",
        sidebarBgColor: branding.sidebarBgColor || "#FFFFFF",
        cardBgColor: branding.cardBgColor || "#FFFFFF",
        borderColor: branding.borderColor || "#E2E8F0",
        textColor: branding.textColor || "#334155",
        headingColor: branding.headingColor || "#0F172A",
        fontFamily: branding.fontFamily || "inherit",
        borderRadius: branding.borderRadius || "8px",
        inheritThemeColors: branding.inheritThemeColors ?? true,
        currencyDisplayMode: branding.currencyDisplayMode || "AUTO",
        addressFormStyle: branding.addressFormStyle || "INTERNATIONAL",
        customAddressTitle: branding.customAddressTitle || "Saved Shipping Addresses",
        customAddressSubtitle: branding.customAddressSubtitle || "Manage your verified shipping destinations and primary delivery address.",
        supportUrl: branding.supportUrl || "",
        circleTierTitle: branding.circleTierTitle || "VIP Tier Progress",
        circlePageUrl: branding.circlePageUrl || "vip-rewards",
        welcomeMessage: branding.welcomeMessage || "Welcome back",
        customCss: branding.customCss || "",
        baseFontSize: branding.baseFontSize || "",
      },
    });

    // Replace menu items transactionally
    await prisma.menuItem.deleteMany({
      where: { configId: updatedConfig.id },
    });

    if (menuItems && menuItems.length > 0) {
      await prisma.menuItem.createMany({
        data: menuItems.map((item, index) => ({
          configId: updatedConfig.id,
          pageId: item.pageId || null,
          label: item.label,
          icon: normalizeFlaticonIcon(item.icon, DEFAULT_FLATICON_LINK_ICON),
          destination: item.destination,
          linkType: item.linkType || "INTERNAL_PAGE",
          badgeText: item.badgeText || null,
          badgeTone: item.badgeTone || null,
          position: index,
          isEnabled: item.isEnabled ?? true,
          openInNewTab: item.openInNewTab ?? false,
          visibility: item.visibility || "ALL",
          mobileVisible: item.mobileVisible ?? true,
        })),
      });
    }

    const freshConfig = await prisma.portalConfig.findUnique({
      where: { shop },
      include: {
        menuItems: {
          orderBy: { position: "asc" },
        },
      },
    });

    const normalizedFresh = freshConfig
      ? {
          ...freshConfig,
          menuItems: (freshConfig.menuItems || []).map((item) => ({
            ...item,
            icon: normalizeFlaticonIcon(item.icon, DEFAULT_FLATICON_LINK_ICON),
          })),
        }
      : freshConfig;

    invalidateShopPortalCache(shop);
    if (normalizedFresh) {
      setCachedPortalConfig(shop, normalizedFresh);
    }

    return normalizedFresh;
  } catch (error) {
    console.error("Error saving portal config:", error);
    throw error;
  }
}

export async function getEnabledCustomPages(shop: string, options?: { bypassCache?: boolean }) {
  if (!options?.bypassCache) {
    const cached = getCachedCustomPages(shop);
    if (cached) return cached;
  }

  try {
    const pages = await prisma.customPage.findMany({
      where: {
        shop,
        isEnabled: true,
      },
      orderBy: { position: "asc" },
    });
    setCachedCustomPages(shop, pages);
    return pages;
  } catch (error) {
    console.error("Error loading custom pages:", error);
    return [];
  }
}
