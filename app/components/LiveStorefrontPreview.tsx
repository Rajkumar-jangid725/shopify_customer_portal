import React, { useState, useEffect, useRef } from "react";
import { Card, Text, ButtonGroup, Button } from "@shopify/polaris";
import type { MenuItemData } from "../services/portal.server";
import { FlaticonIcon } from "./FlaticonIcon";
import {
  buildPortalCssVariables,
  getAllowedCountries,
  resolvePortalThemeTokens,
  scopePortalCustomCss,
  type DetectedThemePalette,
} from "../utils/portal-theme";

export interface LiveStorefrontPreviewProps {
  settings: any;
  customCss: string;
  fontFamily?: string;
  menuItems: MenuItemData[];
  config: any;
  shopDetails?: any;
  themePalette?: DetectedThemePalette | null;
  previewDevice: "desktop" | "mobile";
  setPreviewDevice: (device: "desktop" | "mobile") => void;
  previewTab: string;
  setPreviewTab: (tab: string) => void;
  onAddCustomFieldClick?: () => void;
}

export function LiveStorefrontPreview({
  settings,
  customCss,
  fontFamily,
  menuItems,
  config,
  shopDetails,
  themePalette,
  previewDevice,
  setPreviewDevice,
  previewTab,
  setPreviewTab,
  onAddCustomFieldClick,
}: LiveStorefrontPreviewProps) {
  const [previewSearch, setPreviewSearch] = useState("");
  const [showInvoiceDetail, setShowInvoiceDetail] = useState(false);
  const [showTrackingDetail, setShowTrackingDetail] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isAddingAddress, setIsAddingAddress] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(true);
  const slideTrackRef = useRef<HTMLDivElement | null>(null);
  const heroBannerRef = useRef<HTMLDivElement | null>(null);
  const heroWatermarkRef = useRef<HTMLSpanElement | null>(null);
  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragScrollLeftRef = useRef(0);

  const mobileStyle: "toggle" | "slides" =
    settings.navigationStyle?.mobileStyle === "toggle" ? "toggle" : "slides";

  useEffect(() => {
    if (mobileStyle === "toggle" && previewDevice === "mobile") {
      setIsMobileMenuOpen(true);
    }
  }, [mobileStyle, previewDevice]);

  const scrollSlides = (direction: -1 | 1) => {
    const el = slideTrackRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 150, behavior: "smooth" });
  };

  const sym = shopDetails?.currencySymbol || "$";
  const city = shopDetails?.city || "New York";
  const country = shopDetails?.country || "United States";
  const storeName = shopDetails?.name || config?.portalTitle || "Customer Account Portal";
  const watermarkLetterSpacing =
    storeName.length > 18 ? "0.06em" : storeName.length > 12 ? "0.12em" : "0.18em";
  const initialWatermarkSize = previewDevice === "mobile"
    ? Math.max(16, Math.min(34, Math.floor(260 / Math.max(1, storeName.length * 0.65))))
    : Math.max(22, Math.min(58, Math.floor(560 / Math.max(1, storeName.length * 0.68))));

  useEffect(() => {
    const hero = heroBannerRef.current;
    const wm = heroWatermarkRef.current;
    if (!hero || !wm) return;

    const fitWatermark = () => {
      const maxSize = previewDevice === "mobile" ? 34 : 58;
      const minSize = 14;
      const availWidth = Math.max(120, hero.clientWidth - 36);
      wm.style.letterSpacing = watermarkLetterSpacing;
      wm.style.fontSize = `${maxSize}px`;
      const measured = wm.scrollWidth;
      if (measured > availWidth && measured > 0) {
        const scaled = Math.max(minSize, Math.floor((maxSize * availWidth) / measured));
        wm.style.fontSize = `${scaled}px`;
      }
    };

    fitWatermark();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(fitWatermark);
      ro.observe(hero);
    }
    if (typeof document !== "undefined" && (document as any).fonts?.ready) {
      (document as any).fonts.ready.then(fitWatermark).catch(() => {});
    }
    return () => {
      if (ro) ro.disconnect();
    };
  }, [storeName, previewDevice, fontFamily, settings?.colorTypography?.headingFontFamily, watermarkLetterSpacing]);

  const normalizedCircleSlug = (config?.circlePageUrl || "vip-rewards")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/?pages\//i, "")
    .replace(/^\/+|\/+$/g, "")
    .split("?")[0]
    .split("#")[0] || "vip-rewards";

  const isVipOrCircleTab = (tabVal: string) => {
    const t = (tabVal || "").toLowerCase().trim();
    return (
      t === "vip-rewards" ||
      t === "circle" ||
      t === "portal-circle-progress-bar" ||
      t === normalizedCircleSlug ||
      t.includes("circle") ||
      t.includes("progress-bar")
    );
  };

  const headingFontChoice = settings?.colorTypography?.headingFontFamily;
  const contentFontChoice = settings?.colorTypography?.contentFontFamily;
  const tokens = resolvePortalThemeTokens(
    config,
    settings,
    headingFontChoice || contentFontChoice
      ? { headingFontFamily: headingFontChoice, contentFontFamily: contentFontChoice }
      : fontFamily,
    themePalette,
  );
  const scopedCustomCss = scopePortalCustomCss(customCss, "preview");

  // Dynamically load the selected Google Font in the admin preview so typography matches the storefront 1:1
  useEffect(() => {
    if (typeof document === "undefined" || !tokens.googleFontsHref) return;
    const linkId = "portal-live-preview-google-fonts";
    let link = document.getElementById(linkId) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.id = linkId;
      link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    if (link.href !== tokens.googleFontsHref) {
      link.href = tokens.googleFontsHref;
    }
  }, [tokens.googleFontsHref]);

  const activeColor = tokens.navActiveBg;
  const headerBg = tokens.navHeaderBg;
  const itemsBg = tokens.navItemsBg;
  const itemTextColor = tokens.navItemText;
  const textColor = tokens.textColor;
  const headingColor = tokens.headingColor;
  const borderColor = tokens.borderColor;
  const inputBg = tokens.inputBgColor;
  const containerBg = tokens.fullContainerBg;
  const cardBg = tokens.halfContainerBg;
  const primaryBtnBg = tokens.primaryBtnBg;
  const primaryBtnText = tokens.primaryBtnText;
  const activeItemText = tokens.navActiveText;
  const hoverItemBg = tokens.navHoverBg;
  const hoverItemText = tokens.navHoverText;
  const customerNameColor = tokens.navCustomerName;
  const navBorder = tokens.navBorder;
  const headingSize = tokens.headingSize;
  const bodySize = tokens.textSize;
  const menuSize = tokens.menuTextSize;
  const resolvedFontFamily = tokens.bodyFontFamily;
  const resolvedHeadingFont = tokens.headingFontFamily;

  const visibleMenuItems = menuItems.filter(
    (item) =>
      item.isEnabled !== false &&
      (previewDevice !== "mobile" || item.mobileVisible !== false),
  );

  const activeMenuItem =
    visibleMenuItems.find((item) => {
      const dest = (item.destination || "").toLowerCase();
      return (
        previewTab === dest ||
        (previewTab === "orders" && dest === "orders") ||
        (previewTab === "details" && dest === "details") ||
        (previewTab === "addresses" && dest === "addresses") ||
        (isVipOrCircleTab(previewTab) && isVipOrCircleTab(dest))
      );
    }) || visibleMenuItems[0];

  const getPreviewMenuBadge = (item: MenuItemData) => {
    const dest = (item.destination || "").toLowerCase();
    if (dest === "orders") return item.badgeText || "1";
    if (dest === "addresses") return item.badgeText || "1 Saved";
    return item.badgeText || "";
  };

  return (
    <div style={{ position: "sticky", top: "16px" }}>
      <Card padding="0">
        {/* Live Preview Header Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 18px",
            borderBottom: "1px solid #E2E8F0",
            backgroundColor: "#FFFFFF",
            borderRadius: "12px 12px 0 0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Text as="h2" variant="headingMd">
              Live preview
            </Text>
            <span
              style={{
                fontSize: "11px",
                padding: "2px 8px",
                borderRadius: "999px",
                backgroundColor: tokens.isInheritingTheme ? "#EFF6FF" : "#DCFCE7",
                color: tokens.isInheritingTheme ? "#1D4ED8" : "#166534",
                fontWeight: 600,
                letterSpacing: "0.02em",
              }}
            >
              {tokens.isInheritingTheme ? "● Inheriting Store Theme" : "● Custom Theme Active"}
            </span>
          </div>

          <ButtonGroup variant="segmented">
            <Button
              pressed={previewDevice === "desktop"}
              onClick={() => setPreviewDevice("desktop")}
              size="slim"
            >
              Desktop
            </Button>
            <Button
              pressed={previewDevice === "mobile"}
              onClick={() => setPreviewDevice("mobile")}
              size="slim"
            >
              Mobile
            </Button>
          </ButtonGroup>
        </div>

        {/* Live Portal Simulation Canvas */}
        <div
          className={previewDevice === "mobile" ? undefined : "portal-pv-outer portal-page-outer"}
          style={{
            padding: previewDevice === "mobile" ? "16px 12px" : "18px",
            backgroundColor: previewDevice === "mobile" ? "#F1F5F9" : undefined,
            boxSizing: "border-box",
            borderRadius: "0 0 12px 12px",
            minHeight: "620px",
            overflowX: "hidden",
          }}
        >
          <div
            className={previewDevice === "mobile" ? "portal-pv-outer portal-page-outer" : undefined}
            style={{
              padding: previewDevice === "mobile" ? "12px" : "0",
              maxWidth: previewDevice === "mobile" ? "390px" : "100%",
              margin: previewDevice === "mobile" ? "0 auto" : "0",
              boxSizing: "border-box",
              borderRadius: previewDevice === "mobile" ? "20px" : "0",
              border: previewDevice === "mobile" ? "1px solid #CBD5E1" : "none",
              boxShadow: previewDevice === "mobile" ? "0 12px 30px rgba(15, 23, 42, 0.12)" : "none",
              overflowX: "hidden",
              transition: "max-width 0.25s ease",
            }}
          >
          {/* Live Dynamic Stylesheet (1:1 parity with live storefront CSS tokens) */}
          <style
            dangerouslySetInnerHTML={{
              __html: `
                .portal-pv-outer,
                .portal-pv-scope {
                  ${buildPortalCssVariables(tokens)}
                }
                .portal-pv-outer {
                  background-color: var(--portal-container-bg);
                }
                .portal-pv-scope {
                  font-family: var(--portal-font-family);
                  color: var(--portal-text);
                  font-size: var(--portal-body-size);
                  line-height: 1.55;
                }
                .portal-pv-scope * { box-sizing: border-box; }
                .portal-pv-scope input,
                .portal-pv-scope button,
                .portal-pv-scope select,
                .portal-pv-scope textarea,
                .portal-pv-scope label {
                  font-family: var(--portal-font-family);
                }
                .portal-pv-scope h1,
                .portal-pv-scope h2,
                .portal-pv-scope h3,
                .portal-pv-scope h4 {
                  font-family: var(--portal-heading-font);
                  color: var(--portal-heading);
                }
                .portal-pv-hero {
                  background: var(--portal-foreground);
                  border: 1px solid var(--portal-border);
                  border-radius: var(--portal-radius-lg);
                  padding: 1.4rem 1.65rem;
                  margin-bottom: 1.35rem;
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  gap: 1rem;
                  position: relative;
                  overflow: hidden;
                  box-shadow: var(--portal-shadow);
                }
                .portal-pv-hero-watermark {
                  position: absolute;
                  left: 18px;
                  right: 18px;
                  bottom: 4px;
                  display: flex;
                  justify-content: flex-end;
                  align-items: flex-end;
                  overflow: hidden;
                  pointer-events: none;
                  user-select: none;
                  line-height: 0.95;
                }
                .portal-pv-hero-watermark-text {
                  display: inline-block;
                  font-family: var(--portal-heading-font);
                  font-weight: 700;
                  color: var(--portal-foreground-text);
                  opacity: 0.05;
                  white-space: nowrap;
                  line-height: 0.95;
                }
                .portal-pv-hero-title {
                  font-family: var(--portal-heading-font);
                  font-size: ${Math.max(22, Math.round(tokens.heroTitleSize * 0.85))}px;
                  font-weight: 400;
                  color: var(--portal-heading);
                  margin: 0;
                  line-height: 1.2;
                  position: relative;
                  z-index: 1;
                }
                .portal-pv-avatar {
                  width: 46px;
                  height: 46px;
                  border-radius: 50%;
                  background: var(--portal-card-bg);
                  border: 2px solid var(--portal-primary);
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  font-family: var(--portal-heading-font);
                  font-size: 1.1rem;
                  font-weight: 500;
                  color: var(--portal-primary);
                  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
                  flex-shrink: 0;
                  position: relative;
                  z-index: 1;
                }
                .portal-pv-layout {
                  display: grid;
                  grid-template-columns: ${previewDevice === "mobile" ? "1fr" : "235px 1fr"};
                  gap: 1.25rem;
                  align-items: start;
                }
                .portal-pv-sidebar {
                  background: var(--portal-sidebar);
                  border: 1px solid var(--portal-nav-border);
                  border-radius: var(--portal-radius-lg);
                  padding: 0.75rem;
                  box-shadow: var(--portal-shadow);
                  display: flex;
                  flex-direction: column;
                  gap: 0.35rem;
                }
                .portal-pv-profile-header {
                  padding: 0.75rem 0.75rem 0.9rem;
                  border-bottom: 1px solid var(--portal-nav-border);
                  background: var(--portal-nav-header-bg);
                  border-radius: var(--portal-radius-sm);
                  margin-bottom: 0.35rem;
                  display: flex;
                  align-items: center;
                  gap: 10px;
                }
                .portal-pv-user-name {
                  font-family: var(--portal-font-editorial);
                  font-size: 0.98rem;
                  font-weight: 600;
                  color: var(--portal-nav-customer-name);
                  line-height: 1.25;
                }
                .portal-pv-user-email {
                  font-size: 0.7rem;
                  color: var(--portal-text-muted);
                  margin-top: 2px;
                }
                .portal-pv-nav-item {
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  gap: 0.65rem;
                  padding: 0.7rem 0.85rem;
                  border-radius: var(--portal-radius-sm);
                  color: var(--portal-nav-item-text);
                  font-size: var(--portal-menu-size);
                  font-weight: 500;
                  cursor: pointer;
                  transition: all 0.15s ease;
                  user-select: none;
                }
                .portal-pv-nav-item:not(.is-active):hover {
                  background: var(--portal-nav-hover-bg);
                  color: var(--portal-nav-hover-text);
                }
                .portal-pv-nav-item.is-active {
                  background: var(--portal-nav-active-bg);
                  color: var(--portal-nav-active-text);
                  font-weight: 600;
                  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
                }
                /* Mobile Toggle (Accordion Dropdown) Navigation */
                .portal-pv-mobile-toggle-wrap {
                  background: var(--portal-sidebar);
                  border: 1px solid var(--portal-nav-border);
                  border-radius: var(--portal-radius-lg);
                  overflow: hidden;
                  box-shadow: var(--portal-shadow-sm);
                }
                .portal-pv-mobile-toggle-trigger {
                  width: 100%;
                  display: flex;
                  align-items: center;
                  justify-content: space-between;
                  gap: 10px;
                  padding: 0.72rem 0.95rem;
                  background: var(--portal-nav-header-bg);
                  border: none;
                  color: var(--portal-nav-customer-name);
                  font-size: var(--portal-menu-size);
                  font-weight: 600;
                  cursor: pointer;
                  text-align: left;
                  transition: background 0.15s ease;
                }
                .portal-pv-mobile-toggle-trigger:hover {
                  filter: brightness(0.98);
                }
                .portal-pv-mobile-toggle-chevron {
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  width: 24px;
                  height: 24px;
                  border-radius: 999px;
                  background: rgba(0, 0, 0, 0.05);
                  font-size: 0.72rem;
                  transition: transform 0.2s ease;
                }
                .portal-pv-mobile-toggle-chevron.is-open {
                  transform: rotate(180deg);
                }
                .portal-pv-mobile-toggle-body {
                  border-top: 1px solid var(--portal-nav-border);
                  background: var(--portal-sidebar);
                  padding: 0.45rem;
                  display: flex;
                  flex-direction: column;
                  gap: 3px;
                }
                /* Mobile Slides (Horizontal Pill Bar) Navigation */
                .portal-pv-mobile-slides-shell {
                  display: flex;
                  align-items: center;
                  gap: 6px;
                  width: 100%;
                  min-width: 0;
                }
                .portal-pv-slide-arrow {
                  width: 26px;
                  height: 26px;
                  border-radius: 999px;
                  border: 1px solid var(--portal-nav-border);
                  background: var(--portal-card-bg);
                  color: var(--portal-nav-item-text);
                  font-size: 0.9rem;
                  line-height: 1;
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  cursor: pointer;
                  flex-shrink: 0;
                  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
                }
                .portal-pv-slide-arrow:hover {
                  border-color: var(--portal-primary);
                  color: var(--portal-primary);
                }
                .portal-pv-mobile-slides-track {
                  flex: 1;
                  min-width: 0;
                  display: flex;
                  flex-direction: row;
                  align-items: center;
                  gap: 7px;
                  overflow-x: auto;
                  overflow-y: hidden;
                  white-space: nowrap;
                  padding: 3px 2px;
                  scrollbar-width: none;
                  -ms-overflow-style: none;
                  cursor: grab;
                  user-select: none;
                }
                .portal-pv-mobile-slides-track::-webkit-scrollbar {
                  display: none;
                }
                .portal-pv-slide-pill {
                  flex: 0 0 auto;
                  display: inline-flex;
                  align-items: center;
                  gap: 6px;
                  padding: 0.48rem 0.85rem;
                  border-radius: 999px;
                  background: var(--portal-sidebar);
                  border: 1px solid var(--portal-nav-border);
                  color: var(--portal-nav-item-text);
                  font-size: ${Math.max(12, menuSize - 1)}px;
                  font-weight: 500;
                  cursor: pointer;
                  white-space: nowrap;
                  transition: all 0.15s ease;
                }
                .portal-pv-slide-pill:not(.is-active):hover {
                  background: var(--portal-nav-hover-bg);
                  color: var(--portal-nav-hover-text);
                }
                .portal-pv-slide-pill.is-active {
                  background: var(--portal-nav-active-bg);
                  color: var(--portal-nav-active-text);
                  border-color: var(--portal-nav-active-bg);
                  font-weight: 600;
                  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
                }
                .portal-pv-slide-pill.is-active .portal-pv-badge {
                  background: rgba(255, 255, 255, 0.22);
                  color: var(--portal-nav-active-text);
                }
                .portal-pv-nav-label {
                  display: inline-flex;
                  align-items: center;
                  gap: 0.6rem;
                }
                .portal-pv-badge {
                  display: inline-flex;
                  align-items: center;
                  border-radius: 999px;
                  font-size: 0.68rem;
                  padding: 0.18rem 0.55rem;
                  font-weight: 600;
                  background: #E2E8F0;
                  color: #1E293B;
                }
                .portal-pv-nav-item.is-active .portal-pv-badge {
                  background: rgba(255, 255, 255, 0.22);
                  color: var(--portal-nav-active-text);
                }
                .portal-pv-sidebar-logout {
                  margin-top: 0.5rem;
                  padding: 0.65rem 0.75rem;
                  border-top: 1px solid var(--portal-nav-border);
                  font-size: 0.78rem;
                  color: var(--portal-text-muted);
                  display: flex;
                  align-items: center;
                  gap: 6px;
                  cursor: pointer;
                }
                .portal-pv-sidebar-logout:hover { color: #DC2626; }
                .portal-pv-panel {
                  background: var(--portal-card-bg);
                  border: 1px solid var(--portal-border);
                  border-radius: var(--portal-radius-lg);
                  padding: 1.5rem 1.55rem;
                  box-shadow: var(--portal-shadow);
                }
                .portal-pv-panel-header {
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  flex-wrap: ${previewDevice === "mobile" ? "wrap" : "nowrap"};
                  gap: 0.75rem;
                  margin-bottom: 0.35rem;
                }
                .portal-pv-panel-header > div:first-child {
                  flex: 1 1 auto;
                  min-width: 0;
                }
                .portal-pv-panel-header > button,
                .portal-pv-panel-header > a {
                  flex: 0 0 auto;
                  width: auto;
                  white-space: nowrap;
                  margin-left: ${previewDevice === "mobile" ? "0" : "auto"};
                }
                .portal-pv-pane-title {
                  font-family: var(--portal-heading-font);
                  font-size: var(--portal-heading-size);
                  font-weight: 400;
                  color: var(--portal-heading);
                  margin: 0;
                  line-height: 1.2;
                }
                .portal-pv-pane-subtitle {
                  font-size: 0.85rem;
                  color: var(--portal-text);
                  opacity: 0.8;
                  margin: 0.2rem 0 0;
                }
                .portal-pv-divider {
                  border: 0;
                  border-bottom: 1px solid var(--portal-border);
                  margin: 0.85rem 0 1.25rem;
                }
                .portal-pv-metrics-grid {
                  display: grid;
                  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
                  gap: 0.75rem;
                  margin-bottom: 1.25rem;
                }
                .portal-pv-metric-card {
                  background: var(--portal-foreground);
                  border: 1px solid var(--portal-border);
                  border-radius: var(--portal-radius);
                  padding: 0.85rem 0.95rem;
                  color: var(--portal-foreground-text);
                }
                .portal-pv-metric-label {
                  font-size: 0.65rem;
                  font-weight: 600;
                  text-transform: uppercase;
                  letter-spacing: 0.09em;
                  color: var(--portal-label);
                  margin-bottom: 0.25rem;
                }
                .portal-pv-metric-val {
                  font-family: var(--portal-heading-font);
                  font-size: 1.45rem;
                  font-weight: 400;
                  color: var(--portal-foreground-text);
                  line-height: 1.15;
                }
                .portal-pv-metric-sub {
                  font-size: 0.7rem;
                  color: var(--portal-text-muted);
                  margin-top: 0.2rem;
                }
                .portal-pv-order-card {
                  border: 1px solid var(--portal-border);
                  border-radius: var(--portal-radius);
                  padding: 1.1rem 1.15rem;
                  background: var(--portal-foreground);
                  color: var(--portal-foreground-text);
                  margin-bottom: 1rem;
                  box-shadow: var(--portal-shadow-sm);
                }
                .portal-pv-order-header {
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  flex-wrap: wrap;
                  gap: 0.5rem;
                  margin-bottom: 0.5rem;
                }
                .portal-pv-order-name {
                  font-family: var(--portal-heading-font);
                  font-size: 1.15rem;
                  font-weight: 400;
                  color: var(--portal-heading);
                }
                .portal-pv-status-pill {
                  padding: 0.2rem 0.65rem;
                  border-radius: 999px;
                  font-size: 0.7rem;
                  font-weight: 600;
                  display: inline-flex;
                  align-items: center;
                  gap: 4px;
                }
                .portal-pv-status-pill.paid {
                  background: #ECFDF5;
                  color: #065F46;
                  border: 1px solid #A7F3D0;
                }
                .portal-pv-status-pill.fulfilled {
                  background: #EFF6FF;
                  color: #1E40AF;
                  border: 1px solid #BFDBFE;
                }
                .portal-pv-btn-primary {
                  display: inline-flex;
                  align-items: center;
                  gap: 6px;
                  padding: 0.5rem 1rem;
                  background: var(--portal-btn-bg);
                  color: var(--portal-btn-text);
                  border-radius: var(--portal-radius-sm);
                  font-size: 0.8rem;
                  font-weight: 600;
                  border: none;
                  cursor: pointer;
                  transition: background 0.15s ease, transform 0.15s ease;
                }
                .portal-pv-btn-primary:hover {
                  background: var(--portal-btn-hover);
                }
                .portal-pv-btn-secondary {
                  display: inline-flex;
                  align-items: center;
                  gap: 6px;
                  padding: 0.45rem 0.9rem;
                  background: var(--portal-secondary-bg);
                  color: var(--portal-secondary-text);
                  border: 1px solid var(--portal-border);
                  border-radius: var(--portal-radius-sm);
                  font-size: 0.78rem;
                  font-weight: 500;
                  cursor: pointer;
                  transition: all 0.15s ease;
                }
                .portal-pv-btn-secondary:hover {
                  background: var(--portal-foreground);
                  border-color: var(--portal-primary);
                  color: var(--portal-primary);
                }
                .portal-pv-fields {
                  display: grid;
                  grid-template-columns: 1fr 1fr;
                  gap: 0.9rem;
                }
                .portal-pv-field-box {
                  background: var(--portal-foreground);
                  border: 1px solid var(--portal-border);
                  border-radius: var(--portal-radius-sm);
                  padding: 0.75rem 0.9rem;
                  min-height: 66px;
                  display: flex;
                  flex-direction: column;
                  justify-content: center;
                }
                .portal-pv-field-box label,
                .portal-pv-form-label {
                  display: block;
                  font-size: 0.68rem;
                  font-weight: 600;
                  line-height: 1.35;
                  min-height: 15px;
                  text-transform: uppercase;
                  letter-spacing: 0.08em;
                  color: var(--portal-label);
                  margin: 0 0 0.25rem 0;
                  padding: 0;
                }
                .portal-pv-field-val {
                  font-size: var(--portal-body-size);
                  font-weight: 500;
                  line-height: 1.4;
                  min-height: 20px;
                  color: var(--portal-foreground-text);
                }
                .portal-pv-input,
                input.portal-pv-input,
                select.portal-pv-input {
                  box-sizing: border-box;
                  width: 100%;
                  height: var(--portal-pv-input-height, 38px);
                  min-height: var(--portal-pv-input-height, 38px);
                  max-height: var(--portal-pv-input-height, 38px);
                  margin: 0;
                  padding: 0 11px;
                  border-radius: var(--portal-radius-sm);
                  border: 1px solid var(--portal-border);
                  background-color: var(--portal-input-bg);
                  color: var(--portal-foreground-text);
                  font-size: 0.85rem;
                  line-height: 1.4;
                  font-family: var(--portal-font-family);
                  vertical-align: middle;
                  -webkit-appearance: none;
                  appearance: none;
                  outline: none;
                }
                select.portal-pv-input {
                  padding: 0 30px 0 11px;
                  background-image: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='12'%20height='12'%20viewBox='0%200%2012%2012'%20fill='none'%3E%3Cpath%20d='M2.5%204.5L6%208L9.5%204.5'%20stroke='%2364748B'%20stroke-width='1.5'%20stroke-linecap='round'%20stroke-linejoin='round'/%3E%3C/svg%3E");
                  background-repeat: no-repeat;
                  background-position: right 10px center;
                  background-size: 11px 11px;
                  cursor: pointer;
                }
                .portal-pv-input:focus {
                  border-color: var(--portal-primary);
                }
                .portal-pv-span-2 { grid-column: 1 / -1; }
                .portal-pv-add-field-btn {
                  grid-column: 1 / -1;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  gap: 8px;
                  width: 100%;
                  padding: 0.7rem 0.9rem;
                  background: transparent;
                  border: 1.5px dashed var(--portal-border);
                  border-radius: var(--portal-radius-sm);
                  color: var(--portal-label);
                  font-size: 0.8rem;
                  font-weight: 500;
                  font-family: var(--portal-font-family);
                  cursor: pointer;
                  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
                }
                .portal-pv-add-field-btn:hover {
                  border-color: var(--portal-primary);
                  color: var(--portal-primary);
                  background: var(--portal-foreground);
                }
                .portal-pv-add-field-plus {
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  width: 22px;
                  height: 22px;
                  border-radius: 999px;
                  border: 1px solid currentColor;
                  font-size: 1rem;
                  line-height: 1;
                  font-weight: 500;
                }
              `,
            }}
          />
          {scopedCustomCss && (
            <style
              id="portal-pv-custom-css"
              dangerouslySetInnerHTML={{ __html: scopedCustomCss }}
            />
          )}

          <div className="portal-pv-scope portal-dashboard">
            {previewDevice === "mobile" && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "0.65rem",
                  padding: "4px 8px",
                  borderRadius: "8px",
                  background: "rgba(15, 23, 42, 0.04)",
                  fontSize: "0.68rem",
                  color: "#475569",
                  fontWeight: 600,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <FlaticonIcon name="fi-rr-mobile-notch" size={13} />
                  <span>Mobile View</span>
                </span>
                <span style={{ color: "var(--portal-primary)" }}>
                  {mobileStyle === "toggle"
                    ? "Toggle (Accordion Dropdown)"
                    : "Slides (Horizontal Pill Bar)"}
                </span>
              </div>
            )}

            {/* Live Hero Customer Banner (Matches Storefront Hero 1:1) */}
            <div
              ref={heroBannerRef}
              className="portal-pv-hero portal-hero-banner"
              style={
                previewDevice === "mobile"
                  ? { padding: "0.95rem 1.05rem", marginBottom: "0.95rem" }
                  : undefined
              }
            >
              <div className="portal-pv-hero-watermark" aria-hidden="true">
                <span
                  ref={heroWatermarkRef}
                  className="portal-pv-hero-watermark-text"
                  style={{
                    fontSize: `${initialWatermarkSize}px`,
                    letterSpacing: watermarkLetterSpacing,
                  }}
                >
                  {storeName}
                </span>
              </div>
              <div>
                <h1
                  className="portal-pv-hero-title portal-hero-title"
                  style={previewDevice === "mobile" ? { fontSize: "1.35rem" } : undefined}
                >
                  {config.welcomeMessage || "Welcome back"}, Sarah
                </h1>
              </div>
              <div
                className="portal-pv-avatar portal-avatar-circle"
                style={
                  previewDevice === "mobile"
                    ? { width: 40, height: 40, fontSize: "0.95rem" }
                    : undefined
                }
              >
                SJ
              </div>
            </div>

            {/* Live Portal Split Layout */}
            <div
              className="portal-pv-layout portal-layout"
              style={previewDevice === "mobile" ? { gap: "0.85rem" } : undefined}
            >
              {/* Navigation: Desktop Sidebar vs Mobile Toggle Accordion vs Mobile Horizontal Slides */}
              {previewDevice === "desktop" ? (
                <aside className="portal-pv-sidebar portal-sidebar">
                  <div className="portal-pv-profile-header portal-sidebar-profile">
                    <div className="portal-pv-avatar portal-avatar-circle" style={{ width: 38, height: 38, fontSize: "0.95rem" }}>
                      SJ
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div className="portal-pv-user-name portal-sidebar-name">Sarah Jenkins</div>
                      <div className="portal-pv-user-email portal-sidebar-email">customer@example.com</div>
                    </div>
                  </div>

                  <nav style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {visibleMenuItems.map((item, idx) => {
                      const dest = (item.destination || "").toLowerCase();
                      const isActive =
                        previewTab === dest ||
                        (previewTab === "orders" && dest === "orders") ||
                        (previewTab === "details" && dest === "details") ||
                        (previewTab === "addresses" && dest === "addresses") ||
                        (isVipOrCircleTab(previewTab) && isVipOrCircleTab(dest));
                      const badgeTxt = getPreviewMenuBadge(item);

                      return (
                        <div
                          key={idx}
                          className={`portal-pv-nav-item portal-menu-item ${isActive ? "is-active" : ""}`}
                          onClick={() => {
                            setShowInvoiceDetail(false);
                            setShowTrackingDetail(false);
                            setPreviewTab(dest || "details");
                          }}
                        >
                          <span className="portal-pv-nav-label portal-menu-label">
                            <FlaticonIcon name={item.icon} fallback="fi-rr-sparkles" size={15} />
                            <span>{item.label}</span>
                          </span>
                          {badgeTxt && (
                            <span className="portal-pv-badge portal-badge">
                              {badgeTxt}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </nav>

                  <div className="portal-pv-sidebar-logout portal-sidebar-logout">
                    <FlaticonIcon name="fi-rr-sign-out-alt" size={14} /> <span>Sign out of account</span>
                  </div>
                </aside>
              ) : mobileStyle === "toggle" ? (
                /* Mobile Toggle (Accordion Dropdown) */
                <div className="portal-pv-mobile-toggle-wrap portal-sidebar" data-mobile-style="toggle">
                  <button
                    type="button"
                    className="portal-pv-mobile-toggle-trigger portal-mobile-toggle-btn"
                    onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                    aria-expanded={isMobileMenuOpen}
                  >
                    <span className="portal-pv-nav-label portal-menu-label">
                      <FlaticonIcon name={activeMenuItem?.icon} fallback="fi-rr-menu-burger" size={15} />
                      <span>{activeMenuItem?.label || "Account Menu"}</span>
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ fontSize: "0.68rem", fontWeight: 500, color: "var(--portal-text-muted)" }}>
                        {isMobileMenuOpen ? "Hide Menu" : "Menu"}
                      </span>
                      <span
                        className={`portal-pv-mobile-toggle-chevron portal-mobile-toggle-chevron ${isMobileMenuOpen ? "is-open" : ""}`}
                      >
                        <FlaticonIcon name="fi-rr-angle-small-down" size={14} />
                      </span>
                    </span>
                  </button>

                  {isMobileMenuOpen && (
                    <nav className="portal-pv-mobile-toggle-body portal-nav-scroll-wrapper" aria-label="Mobile Account Navigation">
                      {visibleMenuItems.map((item, idx) => {
                        const dest = (item.destination || "").toLowerCase();
                        const isActive =
                          previewTab === dest ||
                          (previewTab === "orders" && dest === "orders") ||
                          (previewTab === "details" && dest === "details") ||
                          (previewTab === "addresses" && dest === "addresses") ||
                          (isVipOrCircleTab(previewTab) && isVipOrCircleTab(dest));

                        return (
                          <div
                            key={idx}
                            className={`portal-pv-nav-item portal-menu-item ${isActive ? "is-active" : ""}`}
                            style={{ padding: "0.55rem 0.75rem" }}
                            onClick={() => {
                              setShowInvoiceDetail(false);
                              setShowTrackingDetail(false);
                              setPreviewTab(dest || "orders");
                              setIsMobileMenuOpen(false);
                            }}
                          >
                            <span className="portal-pv-nav-label portal-menu-label">
                              <FlaticonIcon name={item.icon} fallback="fi-rr-sparkles" size={14} />
                              <span>{item.label}</span>
                            </span>
                            {item.badgeText && (
                              <span className="portal-pv-badge portal-badge">
                                {item.badgeText}
                              </span>
                            )}
                          </div>
                        );
                      })}

                      <div
                        className="portal-pv-sidebar-logout portal-sidebar-logout"
                        style={{ marginTop: "0.25rem", padding: "0.5rem 0.75rem" }}
                      >
                        <FlaticonIcon name="fi-rr-sign-out-alt" size={14} /> <span>Sign out of account</span>
                      </div>
                    </nav>
                  )}
                </div>
              ) : (
                /* Mobile Slides (Linear Horizontal Pill Bar) */
                <div className="portal-pv-mobile-slides-shell portal-nav-scroll-wrapper">
                  <button
                    type="button"
                    className="portal-pv-slide-arrow"
                    onClick={() => scrollSlides(-1)}
                    aria-label="Scroll menu left"
                    title="Scroll left"
                  >
                    <FlaticonIcon name="fi-rr-angle-small-left" size={15} />
                  </button>
                  <div
                    ref={slideTrackRef}
                    className="portal-pv-mobile-slides-track portal-nav-scroll-track"
                    onMouseDown={(e) => {
                      const el = slideTrackRef.current;
                      if (!el) return;
                      isDraggingRef.current = true;
                      dragStartXRef.current = e.pageX - el.offsetLeft;
                      dragScrollLeftRef.current = el.scrollLeft;
                    }}
                    onMouseLeave={() => {
                      isDraggingRef.current = false;
                    }}
                    onMouseUp={() => {
                      isDraggingRef.current = false;
                    }}
                    onMouseMove={(e) => {
                      if (!isDraggingRef.current || !slideTrackRef.current) return;
                      e.preventDefault();
                      const x = e.pageX - slideTrackRef.current.offsetLeft;
                      const walk = (x - dragStartXRef.current) * 1.4;
                      slideTrackRef.current.scrollLeft = dragScrollLeftRef.current - walk;
                    }}
                  >
                    {visibleMenuItems.map((item, idx) => {
                      const dest = (item.destination || "").toLowerCase();
                      const isActive =
                        previewTab === dest ||
                        (previewTab === "orders" && dest === "orders") ||
                        (previewTab === "details" && dest === "details") ||
                        (previewTab === "addresses" && dest === "addresses") ||
                        (isVipOrCircleTab(previewTab) && isVipOrCircleTab(dest));

                      return (
                        <button
                          key={idx}
                          type="button"
                          className={`portal-pv-slide-pill portal-menu-item ${isActive ? "is-active" : ""}`}
                          onClick={(e) => {
                            setShowInvoiceDetail(false);
                            setShowTrackingDetail(false);
                            setPreviewTab(dest || "orders");
                            try {
                              e.currentTarget.scrollIntoView({
                                inline: "center",
                                block: "nearest",
                                behavior: "smooth",
                              });
                            } catch (err) {}
                          }}
                        >
                          <FlaticonIcon name={item.icon} fallback="fi-rr-sparkles" size={14} />
                          <span>{item.label}</span>
                          {item.badgeText && (
                            <span className="portal-pv-badge portal-badge">{item.badgeText}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="portal-pv-slide-arrow"
                    onClick={() => scrollSlides(1)}
                    aria-label="Scroll menu right"
                    title="Scroll right"
                  >
                    <FlaticonIcon name="fi-rr-angle-small-right" size={15} />
                  </button>
                </div>
              )}

              {/* Right Display Panel */}
              <main
                className="portal-pv-panel portal-panel"
                style={previewDevice === "mobile" ? { padding: "1rem" } : undefined}
              >
                {/* ============================================================== */}
                {/* 1. ORDERS HISTORY VIEW */}
                {/* ============================================================== */}
                {(previewTab === "orders" || previewTab === "details/orders") && (
                  <div>
                    {!showInvoiceDetail && !showTrackingDetail ? (
                      <>
                        <div className="portal-pv-panel-header portal-panel-header">
                          <div>
                            <h2 className="portal-pv-pane-title portal-pane-title">Orders History</h2>
                            <p className="portal-pv-pane-subtitle portal-pane-subtitle">1 order recorded in your account.</p>
                          </div>
                          <button type="button" className="portal-pv-btn-secondary portal-button-secondary" style={{ fontSize: "0.74rem" }}>
                            Explore Collection <FlaticonIcon name="fi-rr-arrow-up-right-from-square" size={12} />
                          </button>
                        </div>
                        <hr className="portal-pv-divider portal-divider" />

                        {/* Top Metrics Cards (General Settings Reactivity) */}
                        <div className="portal-pv-metrics-grid portal-metrics-grid">
                          {settings.general?.totalSpent && (
                            <div className="portal-pv-metric-card portal-metric-card">
                              <div className="portal-pv-metric-label portal-metric-label">Lifetime Investment</div>
                              <div className="portal-pv-metric-val portal-metric-val">{sym}729.95</div>
                              <div className="portal-pv-metric-sub portal-metric-sub">Total spent</div>
                            </div>
                          )}
                          {settings.general?.allOrders && (
                            <div className="portal-pv-metric-card portal-metric-card">
                              <div className="portal-pv-metric-label portal-metric-label">Orders Placed</div>
                              <div className="portal-pv-metric-val portal-metric-val">1</div>
                              <div className="portal-pv-metric-sub portal-metric-sub">Total orders</div>
                            </div>
                          )}
                          {settings.general?.addresses && (
                            <div className="portal-pv-metric-card portal-metric-card">
                              <div className="portal-pv-metric-label portal-metric-label">Primary Destination</div>
                              <div className="portal-pv-metric-val portal-metric-val" style={{ fontSize: "1.15rem", fontFamily: "var(--portal-font-family)" }}>{city}</div>
                              <div className="portal-pv-metric-sub portal-metric-sub">{country}</div>
                            </div>
                          )}
                        </div>

                        {/* Search & Filter Bar */}
                        {settings.general?.allOrders && (
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "0.85rem" }}>
                            <input
                              type="text"
                              placeholder="Search by order, product or keyword..."
                              value={previewSearch}
                              onChange={(e) => setPreviewSearch(e.target.value)}
                              className="portal-pv-input portal-input"
                              style={{ flex: 1, padding: "0 10px", fontSize: "12px" }}
                            />
                            <select
                              className="portal-pv-input portal-input"
                              style={{ width: "auto", padding: "0 28px 0 10px", fontSize: "12px" }}
                            >
                              <option>Newest</option>
                              <option>Oldest</option>
                            </select>
                          </div>
                        )}

                        {/* Live Order Card #1000 */}
                        <article className="portal-pv-order-card portal-order-card">
                          <div className="portal-pv-order-header portal-order-header">
                            <div>
                              <div className="portal-pv-order-name portal-order-name">Order #1000</div>
                              <div style={{ fontSize: "0.76rem", color: "var(--portal-text-muted)", marginTop: 2 }}>
                                Placed on November 25, 2026 &bull; 1 item
                              </div>
                            </div>
                            <div style={{ display: "flex", gap: "6px" }}>
                              <span className="portal-pv-status-pill portal-status-pill paid">● Paid</span>
                              <span className="portal-pv-status-pill portal-status-pill fulfilled">● Fulfilled</span>
                            </div>
                          </div>

                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "0.65rem 0 0.45rem" }}>
                            <span style={{ fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--portal-label)", fontWeight: 600 }}>
                              Order Investment Total
                            </span>
                            <span style={{ fontSize: "1.2rem", fontWeight: 600, color: "var(--portal-primary)" }}>
                              {sym}729.95
                            </span>
                          </div>

                          {/* Line Item */}
                          <div style={{ padding: "0.65rem 0", borderTop: "1px dashed var(--portal-border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              <div style={{ width: 38, height: 38, borderRadius: "var(--portal-radius-sm)", background: "var(--portal-card-bg)", border: "1px solid var(--portal-border)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--portal-primary)" }}>
                                <FlaticonIcon name="fi-rr-gem" size={18} />
                              </div>
                              <div>
                                <div style={{ fontWeight: 600, fontSize: "0.84rem", color: "var(--portal-foreground-text)" }}>
                                  Signature Collection Item
                                </div>
                                <div style={{ fontSize: "0.72rem", color: "var(--portal-text-muted)" }}>
                                  Qty: 1 &bull; Standard Variant
                                </div>
                              </div>
                            </div>
                            <span style={{ fontWeight: 600, fontSize: "0.88rem", color: "var(--portal-foreground-text)" }}>{sym}729.95</span>
                          </div>

                          {/* Action Strip (Reacting to General Toggles) */}
                          <div style={{ borderTop: "1px solid var(--portal-border)", paddingTop: "0.75rem", marginTop: "0.45rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              {settings.general?.downloadInvoice !== false && (
                                <button
                                  type="button"
                                  className="portal-pv-btn-primary portal-button"
                                  style={{ fontSize: "0.74rem", padding: "0.35rem 0.75rem" }}
                                  onClick={() => setShowInvoiceDetail(true)}
                                >
                                  <FlaticonIcon name="fi-rr-document" size={13} /> View Invoice & Receipt
                                </button>
                              )}
                              {settings.general?.quickReorder && (
                                <button type="button" className="portal-pv-btn-secondary portal-button-secondary" style={{ fontSize: "0.74rem", padding: "0.35rem 0.75rem" }}>
                                  <FlaticonIcon name="fi-rr-bolt" size={13} /> Quick Reorder
                                </button>
                              )}
                              <button
                                type="button"
                                className="portal-pv-btn-secondary portal-button-secondary"
                                style={{ fontSize: "0.74rem", padding: "0.35rem 0.75rem" }}
                                onClick={() => {
                                  setShowInvoiceDetail(false);
                                  setShowTrackingDetail(true);
                                }}
                              >
                                <FlaticonIcon name="fi-rr-truck-side" size={13} /> Track Courier
                              </button>
                              {settings.general?.cancelOrder && (
                                <button type="button" className="portal-pv-btn-secondary portal-button-secondary" style={{ fontSize: "0.74rem", padding: "0.35rem 0.75rem", color: "#DC2626" }}>
                                  <FlaticonIcon name="fi-rr-cross-small" size={14} /> Cancel Order
                                </button>
                              )}
                            </div>
                            <div style={{ fontSize: "0.72rem", color: "var(--portal-text-muted)" }}>
                              Shipping to: {city}, {country}
                            </div>
                          </div>
                        </article>

                        <div style={{ textAlign: "center", marginTop: "1rem", color: "var(--portal-text-muted)", fontSize: "0.75rem", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                          <span>Showing 1 of {settings.general?.ordersPerPage || 4} orders &bull; Load more</span>
                          <FlaticonIcon name="fi-rr-arrow-small-down" size={14} />
                        </div>
                      </>
                    ) : showTrackingDetail ? (
                      /* Live In-App Shopify-Default Style Courier Tracking Preview */
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "0.85rem" }}>
                          <button
                            type="button"
                            className="portal-pv-btn-secondary"
                            onClick={() => setShowTrackingDetail(false)}
                            style={{ fontSize: "0.75rem" }}
                          >
                            <FlaticonIcon name="fi-rr-arrow-small-left" size={15} /> Back to Orders
                          </button>
                          <button
                            type="button"
                            className="portal-pv-btn-primary"
                            style={{ fontSize: "0.75rem" }}
                            onClick={() => {
                              setShowTrackingDetail(false);
                              setShowInvoiceDetail(true);
                            }}
                          >
                            <FlaticonIcon name="fi-rr-document" size={13} /> View Invoice
                          </button>
                        </div>

                        {/* Shopify-Style Header Card */}
                        <div style={{ border: `1px solid ${borderColor}`, borderRadius: 10, padding: "12px 14px", backgroundColor: "#FFFFFF", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <div style={{ width: 34, height: 34, borderRadius: "50%", background: "rgba(53,94,89,0.1)", border: `2px solid ${activeColor}`, color: activeColor, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.95rem" }}>
                              <FlaticonIcon name="fi-rr-truck-side" size={16} />
                            </div>
                            <div>
                              <div style={{ fontSize: "0.68rem", color: "#64748B" }}>Confirmation #1000 &bull; Placed Nov 25, 2026</div>
                              <div style={{ fontFamily: resolvedHeadingFont, fontSize: "1.1rem", fontWeight: 500 }}>Thank you, Sarah!</div>
                            </div>
                          </div>
                          <span className="portal-pv-status-pill fulfilled">● In Transit</span>
                        </div>

                        {/* Progress Stepper Card */}
                        <div style={{ border: `1px solid ${borderColor}`, borderRadius: 10, padding: "14px", backgroundColor: "#FFFFFF", marginBottom: 12 }}>
                          <div style={{ fontFamily: resolvedHeadingFont, fontSize: "1.05rem", fontWeight: 500 }}>Your order is on its way</div>
                          <div style={{ fontSize: "0.74rem", color: "#64748B", marginTop: 2 }}>Estimated delivery: Nov 28, 2026 &bull; Shipped via Express Courier</div>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 12, textAlign: "center" }}>
                            {[
                              { label: "Confirmed", date: "Nov 25", state: "done" },
                              { label: "On its way", date: "Nov 26", state: "current" },
                              { label: "Out for delivery", date: "", state: "pending" },
                              { label: "Delivered", date: "Est. Nov 28", state: "pending" },
                            ].map((st, idx) => (
                              <div key={idx} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                                <div style={{
                                  width: 24, height: 24, borderRadius: "50%",
                                  background: st.state === "pending" ? "#FFFFFF" : activeColor,
                                  border: `2px solid ${st.state === "pending" ? "#CBD5E1" : activeColor}`,
                                  color: st.state === "pending" ? "#94A3B8" : "#FFFFFF",
                                  fontSize: "0.68rem", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center",
                                  boxShadow: st.state === "current" ? "0 0 0 4px rgba(53,94,89,0.18)" : "none"
                                }}>
                                  {st.state === "done" ? <FlaticonIcon name="fi-rr-check" size={11} /> : idx + 1}
                                </div>
                                <div style={{ fontSize: "0.68rem", fontWeight: 600, marginTop: 4, color: st.state === "pending" ? "#64748B" : textColor }}>{st.label}</div>
                                {st.date && <div style={{ fontSize: "0.62rem", color: "#64748B" }}>{st.date}</div>}
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Courier & Scan Timeline Card */}
                        <div style={{ border: `1px solid ${borderColor}`, borderRadius: 10, padding: "14px", backgroundColor: "#FFFFFF", marginBottom: 12 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                            <div style={{ fontWeight: 600, fontSize: "0.82rem", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              <FlaticonIcon name="fi-rr-truck-side" size={14} /> Express Air Courier
                            </div>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#FAF7F2", border: `1px solid ${borderColor}`, borderRadius: 6, padding: "3px 8px", fontSize: "0.72rem", fontFamily: "monospace" }}>
                              <span>TRK-884920145</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setCopiedTracking(true);
                                  setTimeout(() => setCopiedTracking(false), 1500);
                                }}
                                style={{ border: "none", background: "transparent", color: activeColor, fontWeight: 700, cursor: "pointer", fontSize: "0.68rem", padding: 0 }}
                              >
                                {copiedTracking ? (
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                                    <FlaticonIcon name="fi-rr-check" size={10} /> Copied
                                  </span>
                                ) : "Copy"}
                              </button>
                            </div>
                          </div>
                          <div style={{ borderTop: `1px dashed ${borderColor}`, paddingTop: 8, fontSize: "0.74rem", display: "flex", flexDirection: "column", gap: 8 }}>
                            <div>
                              <div style={{ fontWeight: 600, color: activeColor }}>● In Transit — Regional Sort Facility</div>
                              <div style={{ color: "#64748B", fontSize: "0.68rem" }}>Nov 26, 2026 at 4:15 PM &bull; {city}, {country}</div>
                            </div>
                            <div>
                              <div style={{ fontWeight: 600 }}>○ Picked Up by Carrier</div>
                              <div style={{ color: "#64748B", fontSize: "0.68rem" }}>Nov 26, 2026 at 9:30 AM &bull; Fulfillment Hub</div>
                            </div>
                            <div>
                              <div style={{ fontWeight: 600 }}>○ Order Confirmed</div>
                              <div style={{ color: "#64748B", fontSize: "0.68rem" }}>Nov 25, 2026 at 2:10 PM</div>
                            </div>
                          </div>
                        </div>

                        {/* Order Details Summary Grid */}
                        <div style={{ border: `1px solid ${borderColor}`, borderRadius: 10, padding: "14px", backgroundColor: "#FFFFFF", display: "grid", gridTemplateColumns: previewDevice === "mobile" ? "1fr" : "1fr 1fr", gap: 10, fontSize: "0.74rem" }}>
                          <div>
                            <div style={{ fontSize: "0.64rem", textTransform: "uppercase", color: "#A8895E", fontWeight: 700 }}>Shipping Address</div>
                            <div style={{ color: "#475569", marginTop: 2 }}><strong>Sarah Jenkins</strong><br />123 Market Street<br />{city}, {country}</div>
                          </div>
                          <div>
                            <div style={{ fontSize: "0.64rem", textTransform: "uppercase", color: "#A8895E", fontWeight: 700 }}>Order Summary</div>
                            <div style={{ color: "#475569", marginTop: 2 }}>Signature Collection Item &times; 1<br /><strong style={{ color: activeColor }}>Total: {sym}729.95</strong> (Paid)</div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Live Invoice Detail View (Exact Shopify Default Invoice Template) */
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.85rem", flexWrap: "wrap", gap: "6px" }}>
                          <button
                            type="button"
                            className="portal-pv-btn-secondary"
                            onClick={() => setShowInvoiceDetail(false)}
                            style={{ fontSize: "0.75rem" }}
                          >
                            <FlaticonIcon name="fi-rr-arrow-small-left" size={15} /> Back to Orders
                          </button>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="portal-pv-btn-secondary"
                              style={{ fontSize: "0.75rem" }}
                              onClick={() => {
                                setShowInvoiceDetail(false);
                                setShowTrackingDetail(true);
                              }}
                            >
                              <FlaticonIcon name="fi-rr-truck-side" size={13} /> Track Courier
                            </button>
                            <button
                              type="button"
                              className="portal-pv-btn-primary"
                              style={{ fontSize: "0.75rem" }}
                              onClick={() => {
                                try { window.print(); } catch(e) {}
                              }}
                            >
                              <FlaticonIcon name="fi-rr-print" size={13} /> Download / Print Invoice
                            </button>
                          </div>
                        </div>

                        <div
                          style={{
                            border: "1px solid #E1E3E5",
                            borderRadius: 4,
                            padding: previewDevice === "mobile" ? "16px 14px" : "24px 26px",
                            backgroundColor: "#FFFFFF",
                            color: "#222222",
                            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                            fontSize: "0.78rem",
                            lineHeight: 1.5,
                            boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                          }}
                        >
                          {/* Header */}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                            <div style={{ fontSize: "1.35rem", fontWeight: 700, color: "#111111", lineHeight: 1.2 }}>
                              Invoice
                            </div>
                            <div style={{ textAlign: previewDevice === "mobile" ? "left" : "right", fontSize: "0.75rem", color: "#222222" }}>
                              <strong style={{ color: "#111111" }}>Order #1000</strong><br />
                              November 25, 2026
                            </div>
                          </div>

                          {/* From / Bill to / Ship to */}
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: previewDevice === "mobile" ? "1fr" : "repeat(3, minmax(0, 1fr))",
                              gap: 12,
                              marginTop: 16,
                              fontSize: "0.73rem",
                              color: "#222222",
                            }}
                          >
                            <div>
                              <strong style={{ display: "block", color: "#111111", marginBottom: 3 }}>From</strong>
                              {storeName}<br />
                              {city}, {country}<br />
                              support@{storeName.toLowerCase().replace(/[^a-z0-9]/g, "") || "store"}.com
                            </div>
                            <div>
                              <strong style={{ display: "block", color: "#111111", marginBottom: 3 }}>Bill to</strong>
                              Sarah Jenkins<br />
                              123 Market Street, Suite 400<br />
                              {city}, {country}
                            </div>
                            <div>
                              <strong style={{ display: "block", color: "#111111", marginBottom: 3 }}>Ship to</strong>
                              Sarah Jenkins<br />
                              123 Market Street, Suite 400<br />
                              {city}, {country}
                            </div>
                          </div>

                          <hr style={{ border: 0, borderTop: "1px solid #E5E5E5", margin: "16px 0" }} />

                          <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#111111", marginBottom: 8 }}>
                            Order Details
                          </div>

                          {/* Shopify table-tabular */}
                          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: "0.75rem" }}>
                            <thead>
                              <tr style={{ borderBottom: "1.5px solid #222222" }}>
                                <th style={{ textAlign: "left", padding: "6px 8px 6px 0", fontWeight: 600, color: "#111111", width: "18%" }}>Quantity</th>
                                <th style={{ textAlign: "left", padding: "6px 8px 6px 0", fontWeight: 600, color: "#111111", width: "54%" }}>Item</th>
                                <th style={{ textAlign: "right", padding: "6px 0", fontWeight: 600, color: "#111111", width: "28%" }}>Price</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr style={{ borderBottom: "1px solid #E5E5E5" }}>
                                <td style={{ padding: "8px 8px 8px 0", verticalAlign: "top" }}>1</td>
                                <td style={{ padding: "8px 8px 8px 0", verticalAlign: "top" }}>
                                  <div style={{ fontWeight: 500, color: "#111111" }}>Signature Collection Item</div>
                                  <div style={{ fontSize: "0.68rem", color: "#666666" }}>Standard Variant</div>
                                  <div style={{ fontSize: "0.68rem", color: "#666666" }}>SKU: SIG-1000</div>
                                </td>
                                <td style={{ padding: "8px 0", textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap" }}>
                                  {sym}618.60
                                </td>
                              </tr>
                            </tbody>
                          </table>

                          {/* Bottom Summary Columns */}
                          <div
                            style={{
                              display: "flex",
                              flexDirection: previewDevice === "mobile" ? "column" : "row",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: 14,
                            }}
                          >
                            <div style={{ flex: 1, fontSize: "0.73rem", color: "#333333" }}>
                              <div style={{ fontWeight: 600, color: "#111111", marginBottom: 3 }}>Payment Details</div>
                              Payment status: Paid<br />
                              Payment method: Shopify Payments<br />
                              Shipping method: Standard Shipping
                            </div>
                            <div style={{ width: previewDevice === "mobile" ? "100%" : "48%", maxWidth: 240 }}>
                              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.74rem" }}>
                                <tbody>
                                  <tr>
                                    <td style={{ padding: "2px 8px 2px 0", color: "#444444" }}>Subtotal:</td>
                                    <td style={{ padding: "2px 0", textAlign: "right", color: "#111111" }}>{sym}618.60</td>
                                  </tr>
                                  <tr>
                                    <td style={{ padding: "2px 8px 2px 0", color: "#444444" }}>Shipping (Standard):</td>
                                    <td style={{ padding: "2px 0", textAlign: "right", color: "#111111" }}>{sym}0.00</td>
                                  </tr>
                                  <tr>
                                    <td style={{ padding: "2px 8px 2px 0", color: "#444444" }}>Tax (18%):</td>
                                    <td style={{ padding: "2px 0", textAlign: "right", color: "#111111" }}>{sym}111.35</td>
                                  </tr>
                                  <tr>
                                    <td style={{ padding: "7px 8px 3px 0", borderTop: "1.5px solid #222222", fontWeight: 700, fontSize: "0.82rem", color: "#111111" }}>Total:</td>
                                    <td style={{ padding: "7px 0 3px 0", borderTop: "1.5px solid #222222", textAlign: "right", fontWeight: 700, fontSize: "0.82rem", color: "#111111" }}>{sym}729.95</td>
                                  </tr>
                                  <tr>
                                    <td style={{ padding: "2px 8px 2px 0", color: "#444444" }}>Total paid:</td>
                                    <td style={{ padding: "2px 0", textAlign: "right", color: "#111111" }}>{sym}729.95</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>

                          {/* Footer */}
                          <div style={{ borderTop: "1px solid #E5E5E5", marginTop: 18, paddingTop: 10, textAlign: "center", fontSize: "0.7rem", color: "#666666" }}>
                            If you have any questions, please send an email to <u style={{ color: "#222222" }}>support@{storeName.toLowerCase().replace(/[^a-z0-9]/g, "") || "store"}.com</u>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ============================================================== */}
                {/* 2. PROFILE DETAILS VIEW (Matches Storefront Details 1:1) */}
                {/* ============================================================== */}
                {(previewTab === "details" || previewTab === "profile") && (
                  <div>
                    <div className="portal-pv-panel-header portal-panel-header">
                      <div>
                        <h2 className="portal-pv-pane-title portal-pane-title">Profile Details</h2>
                      </div>
                      {settings.general?.editProfile !== false && (
                        <button
                          type="button"
                          className="portal-pv-btn-secondary portal-button-secondary"
                          style={{ fontSize: "0.78rem" }}
                          onClick={() => setIsEditingProfile(!isEditingProfile)}
                        >
                          {isEditingProfile ? (
                            <>
                              <FlaticonIcon name="fi-rr-cross-small" size={14} /> Cancel
                            </>
                          ) : (
                            <>
                              <FlaticonIcon name="fi-rr-pencil" size={13} /> Edit Profile
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <hr className="portal-pv-divider portal-divider" />

                    {!isEditingProfile ? (
                      <div className="portal-pv-fields portal-fields">
                        <div className="portal-pv-field-box portal-field-box">
                          <label>First Name</label>
                          <div className="portal-pv-field-val portal-field-val">Sarah</div>
                        </div>
                        <div className="portal-pv-field-box portal-field-box">
                          <label>Last Name</label>
                          <div className="portal-pv-field-val portal-field-val">Jenkins</div>
                        </div>
                        <div className="portal-pv-field-box portal-field-box portal-pv-span-2 portal-span-2">
                          <label>Email Address</label>
                          <div className="portal-pv-field-val portal-field-val">customer@example.com</div>
                        </div>
                        <div className="portal-pv-field-box portal-field-box portal-pv-span-2 portal-span-2">
                          <label>Contact Phone</label>
                          <div className="portal-pv-field-val portal-field-val">+1 (555) 019-2834</div>
                        </div>
                        {(settings.customFields || [])
                          .filter((cf: any) => cf && cf.id !== "cf-1" && cf.id !== "cf-2")
                          .map((cf: any) => (
                            <div key={cf.id} className="portal-pv-field-box portal-field-box">
                              <label>{cf.label} {cf.required && "*"}</label>
                              <div className="portal-pv-field-val portal-field-val">[Customer {cf.label} value]</div>
                            </div>
                          ))}
                        {onAddCustomFieldClick && (
                          <button
                            type="button"
                            className="portal-pv-add-field-btn"
                            onClick={onAddCustomFieldClick}
                            title="Add custom profile field"
                          >
                            <span className="portal-pv-add-field-plus">+</span>
                            <span>
                              {(settings.customFields || []).filter((cf: any) => cf && cf.id !== "cf-1" && cf.id !== "cf-2").length > 0
                                ? "Add more custom fields"
                                : "Add custom field"}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div style={{ marginTop: "0.5rem" }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                          <div>
                            <label className="portal-pv-form-label">First Name *</label>
                            <input type="text" defaultValue="Sarah" className="portal-pv-input portal-input" />
                          </div>
                          <div>
                            <label className="portal-pv-form-label">Last Name *</label>
                            <input type="text" defaultValue="Jenkins" className="portal-pv-input portal-input" />
                          </div>
                          <div style={{ gridColumn: "span 2" }}>
                            <label className="portal-pv-form-label">Email Address *</label>
                            <input type="email" defaultValue="customer@example.com" className="portal-pv-input portal-input" />
                            <div style={{ fontSize: "0.7rem", color: "var(--portal-text-muted)", marginTop: 4 }}>
                              Primary contact for order confirmations and receipts.
                            </div>
                          </div>
                          <div style={{ gridColumn: "span 2" }}>
                            <label className="portal-pv-form-label">Contact Phone</label>
                            <input type="tel" defaultValue="+1 (555) 019-2834" className="portal-pv-input portal-input" />
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                          <button type="button" className="portal-pv-btn-primary portal-button" onClick={() => setIsEditingProfile(false)}>
                            Save Changes
                          </button>
                          <button type="button" className="portal-pv-btn-secondary portal-button-secondary" onClick={() => setIsEditingProfile(false)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ============================================================== */}
                {/* 3. SAVED ADDRESSES VIEW */}
                {/* ============================================================== */}
                {previewTab === "addresses" && (
                  <div>
                    <div className="portal-pv-panel-header portal-panel-header">
                      <div>
                        <h2 className="portal-pv-pane-title portal-pane-title">Saved Addresses</h2>
                        <p className="portal-pv-pane-subtitle portal-pane-subtitle">Manage your shipping & billing destinations</p>
                      </div>
                      <button
                        type="button"
                        className="portal-pv-btn-primary portal-button"
                        style={{ fontSize: "0.74rem" }}
                        onClick={() => setIsAddingAddress(!isAddingAddress)}
                      >
                        {isAddingAddress ? (
                          <>
                            <FlaticonIcon name="fi-rr-cross-small" size={14} /> Close Form
                          </>
                        ) : "+ Add New Address"}
                      </button>
                    </div>
                    <hr className="portal-pv-divider portal-divider" />

                    {/* Default Address Card */}
                    <div className="portal-order-card" style={{ border: "1px solid var(--portal-border)", background: "var(--portal-foreground)", color: "var(--portal-foreground-text)", borderRadius: "var(--portal-radius)", padding: 14, marginBottom: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: "0.92rem", color: "var(--portal-heading)" }}>Sarah Jenkins</span>
                        <span className="portal-pv-status-pill portal-status-pill paid" style={{ fontSize: "0.68rem" }}>
                          <FlaticonIcon name="fi-rr-sparkles" size={11} /> Default
                        </span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--portal-text)", opacity: 0.85, lineHeight: 1.5 }}>
                        123 Market Street, Suite 400<br />
                        {city}, {country}<br />
                        Phone: +1 (555) 019-2834
                      </div>
                      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                        <button
                          type="button"
                          className="portal-pv-btn-secondary portal-button-secondary"
                          style={{ fontSize: "0.7rem", padding: "0.25rem 0.65rem" }}
                          onClick={() => setIsAddingAddress(true)}
                        >
                          <FlaticonIcon name="fi-rr-pencil" size={12} /> Edit
                        </button>
                        <button type="button" className="portal-pv-btn-secondary portal-button-secondary" style={{ fontSize: "0.7rem", padding: "0.25rem 0.65rem", color: "#DC2626" }}>
                          <FlaticonIcon name="fi-rr-trash" size={12} /> Delete
                        </button>
                      </div>
                    </div>

                    {/* New Address Form Preview (Shows Required Field Settings) */}
                    <div style={{ background: "var(--portal-foreground)", border: isAddingAddress ? "2px solid var(--portal-primary)" : "1px solid var(--portal-border)", borderRadius: "var(--portal-radius)", padding: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                        <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--portal-heading)" }}>
                          {isAddingAddress ? "Add New Shipping Address Form" : "Address Form Preview"}
                        </div>
                        {isAddingAddress && (
                          <button
                            type="button"
                            className="portal-pv-btn-secondary portal-button-secondary"
                            style={{ fontSize: "0.68rem", padding: "0.2rem 0.5rem" }}
                            onClick={() => setIsAddingAddress(false)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                      {settings.address?.addressSuggestions && (
                        <div style={{ fontSize: "0.72rem", color: "#065F46", background: "#ECFDF5", padding: "3px 8px", borderRadius: 4, marginBottom: 10, display: "inline-flex", alignItems: "center", gap: "5px" }}>
                          <FlaticonIcon name="fi-rr-sparkles" size={12} /> Google Address Auto-suggestions Active
                        </div>
                      )}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        {[
                          { key: "firstName", label: "First name" },
                          { key: "lastName", label: "Last name" },
                          { key: "company", label: "Company" },
                          { key: "address", label: "Address" },
                          { key: "apartment", label: "Apartment" },
                          { key: "city", label: "City" },
                          { key: "zip", label: "Zip" },
                        ].map((f) => {
                          const isReq = (settings.address?.fields as any)?.[f.key];
                          return (
                            <div key={f.key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", minHeight: "16px" }}>
                                <label className="portal-pv-form-label" style={{ marginBottom: 0 }}>{f.label}</label>
                                <span style={{ fontSize: "0.65rem", lineHeight: 1.35, color: isReq ? "#EF4444" : "#94A3B8" }}>
                                  {isReq ? "Required *" : "Optional"}
                                </span>
                              </div>
                              <input
                                type="text"
                                placeholder={`Enter ${f.label.toLowerCase()}`}
                                disabled
                                className="portal-pv-input portal-input"
                                style={{
                                  padding: "0 10px",
                                  fontSize: "12px",
                                }}
                              />
                            </div>
                          );
                        })}
                        {(() => {
                          const allowedList = getAllowedCountries(settings);
                          return (
                            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", minHeight: "16px" }}>
                                <label className="portal-pv-form-label" style={{ marginBottom: 0 }}>Country</label>
                                <span style={{ fontSize: "0.65rem", lineHeight: 1.35, color: "#EF4444" }}>
                                  Required *
                                </span>
                              </div>
                              <select
                                className="portal-pv-input portal-input"
                                defaultValue={allowedList.length === 1 ? allowedList[0] : ""}
                                style={{
                                  padding: "0 10px",
                                  fontSize: "12px",
                                }}
                              >
                                {allowedList.length > 0 ? (
                                  <>
                                    {allowedList.length > 1 && <option value="">Select a country</option>}
                                    {allowedList.map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                  </>
                                ) : (
                                  <>
                                    <option value="">All countries allowed</option>
                                    <option value="United States">United States</option>
                                    <option value="India">India</option>
                                    <option value="United Kingdom">United Kingdom</option>
                                  </>
                                )}
                              </select>
                            </div>
                          );
                        })()}
                        {(() => {
                          const isReq = (settings.address?.fields as any)?.phone;
                          return (
                            <div style={{ gridColumn: "span 2", display: "flex", flexDirection: "column", gap: 4 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", minHeight: "16px" }}>
                                <label className="portal-pv-form-label" style={{ marginBottom: 0 }}>Phone</label>
                                <span style={{ fontSize: "0.65rem", lineHeight: 1.35, color: isReq ? "#EF4444" : "#94A3B8" }}>
                                  {isReq ? "Required *" : "Optional"}
                                </span>
                              </div>
                              <input
                                type="text"
                                placeholder="Enter phone"
                                disabled
                                className="portal-pv-input portal-input"
                                style={{
                                  padding: "0 10px",
                                  fontSize: "12px",
                                }}
                              />
                            </div>
                          );
                        })()}
                      </div>
                      <div style={{ marginTop: 12 }}>
                        <button type="button" className="portal-pv-btn-primary portal-button" style={{ width: "100%", justifyContent: "center" }}>
                          Save address
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* ============================================================== */}
                {/* 4. CUSTOM PAGE / VIP TIER SIMPLE SAMPLE VIEW */}
                {/* ============================================================== */}
                {isVipOrCircleTab(previewTab) && (
                  <div>
                    <div className="portal-pv-panel-header portal-panel-header">
                      <div>
                        <h2 className="portal-pv-pane-title portal-pane-title">
                          VIP Tier Progress
                        </h2>
                        <p className="portal-pv-pane-subtitle portal-pane-subtitle">Sample custom page preview</p>
                      </div>
                      <button type="button" className="portal-pv-btn-secondary portal-button-secondary" style={{ fontSize: "0.74rem" }}>
                        Open Full Page <FlaticonIcon name="fi-rr-arrow-up-right-from-square" size={12} />
                      </button>
                    </div>
                    <hr className="portal-pv-divider portal-divider" />

                    {/* Simple Generic Custom Page Sample */}
                    <div
                      style={{
                        textAlign: "center",
                        padding: "2rem 1.25rem",
                        background: "var(--portal-foreground)",
                        borderRadius: "var(--portal-radius)",
                        border: "1px dashed var(--portal-border)",
                      }}
                    >
                      <div style={{ fontSize: "2rem", marginBottom: 8, color: "var(--portal-primary)" }}>
                        <FlaticonIcon name="fi-rr-document" size={30} />
                      </div>
                      <div style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--portal-foreground-text)" }}>
                        Custom Page Content
                      </div>
                      <p style={{ fontSize: "0.76rem", color: "var(--portal-text)", opacity: 0.8, maxWidth: 320, margin: "6px auto 14px", lineHeight: 1.5 }}>
                        This section displays your custom page content in the live customer portal.
                      </p>

                      <div style={{ maxWidth: 260, margin: "0 auto", display: "flex", flexDirection: "column", gap: 6 }}>
                        <div style={{ height: 8, borderRadius: 999, background: "var(--portal-border)", width: "100%" }} />
                        <div style={{ height: 8, borderRadius: 999, background: "var(--portal-border)", opacity: 0.75, width: "80%", margin: "0 auto" }} />
                        <div style={{ height: 8, borderRadius: 999, background: "var(--portal-border)", opacity: 0.5, width: "60%", margin: "0 auto" }} />
                      </div>
                    </div>
                  </div>
                )}

                {/* ============================================================== */}
                {/* 5. EXTERNAL CONCIERGE / OTHER MENUS */}
                {/* ============================================================== */}
                {previewTab !== "orders" && previewTab !== "details" && previewTab !== "profile" && previewTab !== "addresses" && !isVipOrCircleTab(previewTab) && (
                  <div>
                    <div className="portal-pv-panel-header portal-panel-header">
                      <div>
                        <h2 className="portal-pv-pane-title portal-pane-title">{activeMenuItem?.label || "Customer Support"}</h2>
                        <p className="portal-pv-pane-subtitle portal-pane-subtitle">Direct link to your store&apos;s support &amp; help center</p>
                      </div>
                    </div>
                    <hr className="portal-pv-divider portal-divider" />

                    <div style={{ textAlign: "center", padding: "2rem 1rem", background: "var(--portal-foreground)", borderRadius: "var(--portal-radius)", border: "1px dashed var(--portal-border)" }}>
                      <div style={{ fontSize: "2.25rem", marginBottom: 6, color: "var(--portal-primary)" }}>
                        <FlaticonIcon name="fi-rr-comment-alt" size={32} />
                      </div>
                      <h3 style={{ fontSize: "1.1rem", margin: "0 0 6px", fontWeight: 600, color: "var(--portal-heading)" }}>Need assistance with an order?</h3>
                      <p style={{ fontSize: "0.78rem", color: "var(--portal-text)", opacity: 0.85, maxWidth: 340, margin: "0 auto 14px" }}>
                        Customers clicking this link will be directed to your configured support page or external help channel.
                      </p>
                      <button type="button" className="portal-pv-btn-primary portal-button" style={{ padding: "0.55rem 1.15rem", margin: "0 auto" }}>
                        Open Support Channel <FlaticonIcon name="fi-rr-arrow-up-right-from-square" size={12} />
                      </button>
                    </div>
                  </div>
                )}
              </main>

              {previewDevice === "mobile" && mobileStyle === "slides" && (
                <div
                  className="portal-pv-sidebar-logout"
                  style={{
                    justifyContent: "center",
                    borderTop: "none",
                    marginTop: "0.25rem",
                    padding: "0.45rem",
                  }}
                >
                  <FlaticonIcon name="fi-rr-sign-out-alt" size={14} /> <span>Sign out of account</span>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
