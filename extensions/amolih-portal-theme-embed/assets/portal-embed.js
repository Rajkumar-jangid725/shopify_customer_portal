(function () {
  "use strict";
  function initPortalEmbed() {
    var rootEl = document.getElementById("customer-portal-root");
    if (!rootEl) return;
    var portalMode = rootEl.getAttribute("data-mode") || "embed_account";
    if (portalMode !== "embed_account") return;
    var shop = rootEl.getAttribute("data-shop") || window.location.hostname;
    var shouldOverride = rootEl.getAttribute("data-override") === "true";
    var customAppDomain = rootEl.getAttribute("data-app-domain") || "";
    var marketPrefix = rootEl.getAttribute("data-market-prefix") || "";
    var proxyPath = rootEl.getAttribute("data-proxy-path") || (marketPrefix + "/apps/customerdashboard");
    var path = window.location.pathname;

    if (!marketPrefix) {
      var match = path.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i);
      if (match) marketPrefix = match[0];
    }
    var cleanPath = path;
    if (marketPrefix && cleanPath.startsWith(marketPrefix)) {
      cleanPath = cleanPath.substring(marketPrefix.length);
    }

    // Never run on auth/login/register/recover pages or when portal is explicitly disabled
    var urlParams = new URLSearchParams(window.location.search || "");
    if (urlParams.get("portal_disabled") === "1" || urlParams.get("default_account") === "1") {
      return;
    }
    if (cleanPath.indexOf("/login") !== -1 || cleanPath.indexOf("/register") !== -1 || cleanPath.indexOf("/recover") !== -1 || cleanPath.indexOf("/reset") !== -1) {
      return;
    }

    if (!shouldOverride || (!cleanPath.startsWith("/account") && !cleanPath.includes("/customers/"))) return;

    var isLoggedIn = rootEl.getAttribute("data-logged-in") === "true";
    if (!isLoggedIn) {
      // If not logged in on /account, redirect to login
      window.location.href = marketPrefix + "/account/login?return_to=" + encodeURIComponent(window.location.pathname);
      return;
    }

    if (rootEl.getAttribute("data-portal-initialized") === "true") return;
    rootEl.setAttribute("data-portal-initialized", "true");

    var customerData = { name: "Customer", email: "", phone: "", ordersCount: 0, totalSpent: "", defaultAddress: null, addresses: [], orders: [] };
    var scriptTag = document.getElementById("customer-portal-data");
    if (scriptTag) {
      try { customerData = JSON.parse(scriptTag.textContent || "{}"); } catch (e) { }
    }

    function formatOrderPrice(priceStr, currency, symbol) {
      if (!priceStr) return "";
      var sym = symbol;
      if (!sym) {
        if (currency === "INR") sym = "₹";
        else if (currency === "GBP") sym = "£";
        else if (currency === "USD") sym = "$";
        else if (currency === "EUR") sym = "€";
        else if (currency === "CAD") sym = "CA$";
        else if (currency === "AUD") sym = "AU$";
        else sym = (currency ? currency + " " : "$");
      }
      var s = String(priceStr).trim();
      if (s.indexOf("$") === 0 && sym !== "$") {
        s = sym + s.substring(1).trim();
      }
      var match = s.match(/^([^0-9]*)([\d,]+(?:\.\d+)?)(.*)$/);
      if (match) {
        var prefix = match[1] || sym;
        var numPart = match[2].replace(/,/g, "");
        var suffix = match[3] || "";
        var num = parseFloat(numPart);
        if (!isNaN(num)) {
          var locale = "en-US";
          if (currency === "INR") locale = "en-IN";
          else if (currency === "GBP") locale = "en-GB";
          return prefix + num.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + suffix;
        }
      }
      return s;
    }

    var FLATICON_CSS_URL = "https://cdn-uicons.flaticon.com/3.0.0/uicons-regular-rounded/css/uicons-regular-rounded.css";
    var LEGACY_ICON_MAP = {
      "👤": "fi-rr-user",
      "🛒": "fi-rr-shopping-cart",
      "🏅": "fi-rr-badge",
      "📍": "fi-rr-marker",
      "💬": "fi-rr-comment-alt",
      "📦": "fi-rr-box-open",
      "🔄": "fi-rr-refresh",
      "🎁": "fi-rr-gift",
      "❤️": "fi-rr-heart",
      "❤": "fi-rr-heart",
      "❓": "fi-rr-interrogation",
      "📄": "fi-rr-document",
      "💳": "fi-rr-credit-card",
      "⚙️": "fi-rr-settings",
      "⚙": "fi-rr-settings",
      "🔗": "fi-rr-link-alt",
      "📝": "fi-rr-edit",
      "⚡": "fi-rr-bolt",
      "✨": "fi-rr-sparkles",
      "✦": "fi-rr-sparkles",
      "☰": "fi-rr-menu-burger"
    };
    function resolveFlaticonClass(raw, fallback) {
      var fbMatch = String(fallback || "").trim().match(/^fi-(?:rr|rs|br|bs|sr|ss|tr|ts)-([a-z0-9-]+)$/i);
      var fb = fbMatch ? ("fi-rr-" + fbMatch[1].toLowerCase()) : "fi-rr-link-alt";
      var str = String(raw || "").trim();
      if (!str) return fb;
      var parts = str.split(/\s+/);
      for (var i = 0; i < parts.length; i++) {
        var m = parts[i].match(/^fi-(?:rr|rs|br|bs|sr|ss|tr|ts)-([a-z0-9-]+)$/i);
        if (m) {
          return "fi-rr-" + m[1].toLowerCase();
        }
      }
      var stripped = str.replace(/\uFE0F/g, "");
      return LEGACY_ICON_MAP[str] || LEGACY_ICON_MAP[stripped] || fb;
    }
    function fi(name, fallback) {
      return '<i class="fi ' + resolveFlaticonClass(name, fallback) + '" aria-hidden="true"></i>';
    }

    var portalConfig = {
      portalTitle: "Customer Portal",
      primaryColor: "#1E4D4B",
      sidebarBgColor: "#FFFFFF",
      textColor: "#334155",
      fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
      baseFontSize: "14px",
      customCss: "",
      circleTierTitle: "VIP Tier Progress",
      welcomeMessage: "Welcome back",
      supportUrl: "/pages/contact",
      menuItems: [
        { label: "My Details", icon: "fi-rr-user", destination: "details", linkType: "INTERNAL_PAGE", position: 0, isEnabled: true },
        { label: "Orders History", icon: "fi-rr-shopping-cart", destination: "orders", linkType: "INTERNAL_PAGE", position: 1, isEnabled: true },
        { label: "VIP Rewards", icon: "fi-rr-badge", destination: "vip-rewards", linkType: "INTERNAL_PAGE", position: 2, isEnabled: true },
        { label: "Addresses", icon: "fi-rr-marker", destination: "addresses", linkType: "INTERNAL_PAGE", position: 3, isEnabled: true },
        { label: "Customer Support", icon: "fi-rr-comment-alt", destination: "/pages/contact", linkType: "SHOPIFY_STORE", position: 4, isEnabled: true }
      ]
    };

    var embedResolvedTokens = null;
    try {
      var cached = localStorage.getItem("portal_config_" + shop);
      if (cached) portalConfig = Object.assign({}, portalConfig, JSON.parse(cached));
      var cachedTokens = localStorage.getItem("portal_tokens_" + shop);
      if (cachedTokens) embedResolvedTokens = JSON.parse(cachedTokens);
    } catch (e) { }

    var embedScopedCustomCss = "";

    function fetchLatestConfig() {
      var endpoints = [];
      if (proxyPath) {
        endpoints.push(proxyPath + "?portal_action=portal_config");
      }
      if (customAppDomain) {
        endpoints.push(customAppDomain.replace(/\/$/, "") + "/api/portal-config?shop=" + encodeURIComponent(shop));
      }
      if (!endpoints.length) return;

      function tryEndpoint(idx) {
        if (idx >= endpoints.length) return;
        var endpoint = endpoints[idx];
        var isSameOrigin = endpoint.charAt(0) === "/";
        fetch(endpoint, {
          method: "GET",
          cache: "no-store",
          credentials: isSameOrigin ? "same-origin" : "omit",
          headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" }
        })
          .then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.json();
          })
          .then(function (data) {
            if (data && data.config) {
              portalConfig = Object.assign({}, portalConfig, data.config);
              if (data.tokens) {
                embedResolvedTokens = data.tokens;
              }
              if (typeof data.embedCustomCss === "string") {
                embedScopedCustomCss = data.embedCustomCss;
              }
              try {
                localStorage.setItem("portal_config_" + shop, JSON.stringify(data.config));
                if (data.tokens) {
                  localStorage.setItem("portal_tokens_" + shop, JSON.stringify(data.tokens));
                }
                localStorage.setItem("portal_embed_css_" + shop, embedScopedCustomCss || "");
              } catch (err) { }
              applyStylesAndConfig();
              renderPortalUI();
            } else {
              tryEndpoint(idx + 1);
            }
          })
          .catch(function () {
            tryEndpoint(idx + 1);
          });
      }
      tryEndpoint(0);
    }

    try {
      var cachedCss = localStorage.getItem("portal_embed_css_" + shop);
      if (cachedCss) embedScopedCustomCss = cachedCss;
    } catch (e) { }

    function applyStylesAndConfig() {
      var parsedSettings = {};
      try {
        if (portalConfig.baseFontSize && String(portalConfig.baseFontSize).trim().charAt(0) === "{") {
          parsedSettings = JSON.parse(portalConfig.baseFontSize);
        }
      } catch (e) { }
      var ct = parsedSettings.colorTypography || {};
      var nav = parsedSettings.navigationStyle || {};
      var tk = embedResolvedTokens || {};

      var primaryBtnBg = tk.primaryBtnBg || ct.primaryBtnBg || portalConfig.primaryColor || nav.activeItemBg || "#1E4D4B";
      var navActiveBg = tk.navActiveBg || nav.activeItemBg || primaryBtnBg;
      var navActiveText = tk.navActiveText || nav.activeItemText || "#FFFFFF";
      var navItemsBg = tk.navItemsBg || nav.itemsBg || portalConfig.sidebarBgColor || "#FFFFFF";
      var cardBg = tk.halfContainerBg || ct.halfContainerBg || portalConfig.cardBgColor || "#FFFFFF";
      var containerBg = tk.fullContainerBg || ct.fullContainerBg || "#F4F5F7";
      var foreground = tk.foreground || ct.foreground || "#FBF9F6";
      var foregroundText = tk.foregroundText || ct.foregroundText || "#111827";
      var textColor = tk.textColor || ct.textColor || portalConfig.textColor || "#334155";
      var headingColor = tk.headingColor || ct.headingColor || portalConfig.headingColor || "#0F172A";
      var labelColor = tk.labelColor || ct.labelColor || "#64748B";
      var mutedColor = tk.textMuted || labelColor || "#64748B";
      var borderColor = tk.borderColor || ct.borderColor || portalConfig.borderColor || "#E2E8F0";
      var navBorder = tk.navBorder || nav.border || "#E2E8F0";

      var vars = [
        "--portal-primary:" + primaryBtnBg,
        "--portal-primary-dark:" + (tk.primaryBtnHover || ct.primaryBtnHover || "#163B39"),
        "--portal-btn-bg:" + primaryBtnBg,
        "--portal-btn-text:" + (tk.primaryBtnText || ct.primaryBtnText || "#FFFFFF"),
        "--portal-btn-hover:" + (tk.primaryBtnHover || ct.primaryBtnHover || "#163B39"),
        "--portal-secondary-bg:" + (tk.secondaryBtnBg || ct.secondaryBtnBg || "#FFFFFF"),
        "--portal-secondary-text:" + (tk.secondaryBtnText || ct.secondaryBtnText || "#1E4D4B"),
        "--portal-container-bg:" + containerBg,
        "--portal-card-bg:" + cardBg,
        "--portal-foreground:" + foreground,
        "--portal-foreground-text:" + foregroundText,
        "--portal-sidebar-bg:" + navItemsBg,
        "--portal-sidebar:" + navItemsBg,
        "--portal-nav-header-bg:" + (tk.navHeaderBg || nav.headerBg || "#FBF9F6"),
        "--portal-nav-border:" + navBorder,
        "--portal-nav-customer-name:" + (tk.navCustomerName || nav.customerName || "#0F172A"),
        "--portal-nav-item-text:" + (tk.navItemText || nav.itemText || "#1E293B"),
        "--portal-nav-active-bg:" + navActiveBg,
        "--portal-nav-active-text:" + navActiveText,
        "--portal-nav-hover-bg:" + (tk.navHoverBg || nav.hoverItemBg || "#F1F5F9"),
        "--portal-nav-hover-text:" + (tk.navHoverText || nav.hoverItemText || "#1E4D4B"),
        "--portal-text:" + textColor,
        "--portal-heading:" + headingColor,
        "--portal-label:" + labelColor,
        "--portal-muted:" + mutedColor,
        "--portal-text-muted:" + mutedColor,
        "--portal-input-bg:" + (tk.inputBgColor || ct.inputBgColor || "#FFFFFF"),
        "--portal-border:" + borderColor,
        "--portal-border-light:" + borderColor,
        "--portal-gold-border:" + borderColor,
        "--portal-gold-dark:" + labelColor
      ];
      if (ct.textSize) vars.push("--portal-font-size:" + ct.textSize + "px", "--portal-body-size:" + ct.textSize + "px");
      if (ct.headingSize) vars.push("--portal-heading-size:" + ct.headingSize + "px");
      if (nav.menuTextSize) vars.push("--portal-menu-size:" + nav.menuTextSize + "px");
      if (ct.borderRadius || portalConfig.borderRadius) {
        var rNum = parseFloat(ct.borderRadius || portalConfig.borderRadius || "8");
        if (!isNaN(rNum)) {
          vars.push("--portal-radius:" + rNum + "px");
          vars.push("--portal-radius-sm:" + (rNum <= 0 ? 0 : Math.max(2, Math.round(rNum * 0.75))) + "px");
          vars.push("--portal-radius-lg:" + (rNum <= 0 ? 0 : Math.min(24, Math.round(rNum * 1.5))) + "px");
        }
      }

      // Load Google Fonts matching selected heading & content portal fonts
      var rawFont = String(portalConfig.fontFamily || "").trim();
      var lowerFont = rawFont.toLowerCase();
      var serifRegex = /(?:^|[^a-zA-Z-])serif\b/i;
      function isSerifChoice(val) {
        var l = String(val || "").toLowerCase();
        return serifRegex.test(val) || l.indexOf("playfair") !== -1 || l.indexOf("georgia") !== -1 || l.indexOf("garamond") !== -1 || l.indexOf("bellefair") !== -1;
      }
      var isLegacyDefaultOrTheme = !rawFont || lowerFont === "inherit" || lowerFont.indexOf("bellefair") !== -1 || lowerFont.indexOf("theme") !== -1;
      var isLegacySerif = isLegacyDefaultOrTheme || isSerifChoice(rawFont);

      var headingChoice = ct.headingFontFamily ? String(ct.headingFontFamily).trim() : (isLegacyDefaultOrTheme ? "Bellefair, 'Cormorant Garamond', serif" : rawFont);
      var contentChoice = ct.contentFontFamily ? String(ct.contentFontFamily).trim() : (isLegacySerif ? "Inter, sans-serif" : rawFont);

      function resolveEmbedFontStack(choice, role) {
        var c = String(choice || "").trim();
        var lc = c.toLowerCase();
        if (!c || lc === "inherit" || lc.indexOf("theme") !== -1) {
          return {
            stack: role === "heading"
              ? "'Bellefair', 'Cormorant Garamond', Garamond, Georgia, serif"
              : "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
            googleName: null,
            isBellefair: role === "heading"
          };
        }
        if (lc === "bellefair" || lc.indexOf("bellefair") !== -1) {
          return {
            stack: "'Bellefair', 'Cormorant Garamond', Garamond, Georgia, serif",
            googleName: null,
            isBellefair: true
          };
        }
        var fn = c.split(",")[0].replace(/['"]/g, "").trim();
        var lfn = fn.toLowerCase();
        if (!fn || lfn.indexOf("-apple-system") === 0 || lfn === "sans-serif" || lfn === "serif" || lfn === "monospace") {
          return { stack: c, googleName: null, isBellefair: false };
        }
        if (lfn === "inter") {
          return {
            stack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
            googleName: null,
            isBellefair: false
          };
        }
        var serifFlag = isSerifChoice(c);
        return {
          stack: "'" + fn.replace(/['";<>{}]/g, "") + "', " + (serifFlag ? "Georgia, serif" : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"),
          googleName: fn,
          isBellefair: false
        };
      }

      var resolvedHeading = resolveEmbedFontStack(headingChoice, "heading");
      var resolvedContent = resolveEmbedFontStack(contentChoice, "content");

      var fontLinkId = "portal-store-fonts";
      var link = document.getElementById(fontLinkId);
      if (!link) {
        link = document.createElement("link");
        link.id = fontLinkId;
        link.rel = "stylesheet";
        document.head.appendChild(link);
      }
      if (tk.googleFontsHref) {
        link.href = tk.googleFontsHref;
      } else {
        var fontFamilies = "family=Bellefair&family=Cormorant+Garamond:wght@400;500;600&family=Inter:wght@400;500;600;700";
        var extraNames = [resolvedHeading.googleName, resolvedContent.googleName];
        for (var fiIdx = 0; fiIdx < extraNames.length; fiIdx++) {
          var gName = extraNames[fiIdx];
          if (gName && fontFamilies.indexOf(encodeURIComponent(gName)) === -1) {
            fontFamilies += "&family=" + encodeURIComponent(gName) + ":wght@400;500;600;700";
          }
        }
        link.href = "https://fonts.googleapis.com/css2?" + fontFamilies + "&display=swap";
      }

      // Load Flaticon UIcons stylesheet
      var fiLinkId = "portal-flaticon-uicons";
      var fiLink = document.getElementById(fiLinkId);
      if (!fiLink) {
        fiLink = document.createElement("link");
        fiLink.id = fiLinkId;
        fiLink.rel = "stylesheet";
        fiLink.href = FLATICON_CSS_URL;
        document.head.appendChild(fiLink);
      }

      var finalBodyFont = tk.bodyFontFamily || resolvedContent.stack;
      var finalHeadingFont = tk.headingFontFamily || resolvedHeading.stack;
      var finalEditorialFont = tk.editorialFontFamily || (resolvedHeading.isBellefair ? "'Cormorant Garamond', 'Bellefair', Garamond, Georgia, serif" : finalHeadingFont);
      vars.push("--portal-font-family:" + finalBodyFont);
      vars.push("--portal-font-modern:" + finalBodyFont);
      vars.push("--portal-heading-font:" + finalHeadingFont);
      vars.push("--portal-font-editorial:" + finalEditorialFont);

      var varsStyleEl = document.getElementById("portal-embed-vars");
      if (!varsStyleEl) {
        varsStyleEl = document.createElement("style");
        varsStyleEl.id = "portal-embed-vars";
        document.head.appendChild(varsStyleEl);
      }
      varsStyleEl.textContent = "#portal-portal-wrapper {" + vars.join(";") + ";}";

      var customCssEl = document.getElementById("portal-portal-custom-css");
      if (!customCssEl) {
        customCssEl = document.createElement("style");
        customCssEl.id = "portal-portal-custom-css";
      }
      customCssEl.textContent = embedScopedCustomCss || portalConfig.customCss || "";
      (document.body || document.head).appendChild(customCssEl);
    }

    var activeTab = "details";
    var activeInvoiceOrderId = null;
    var activeTrackingOrderId = null;
    var embedTrackingCache = {};
    var hash = window.location.hash.replace("#", "");
    if (hash && ["details", "orders", "circle", "addresses"].indexOf(hash) !== -1) {
      activeTab = hash;
    } else if (hash && hash.indexOf("invoice-") === 0) {
      activeTab = "orders";
      activeInvoiceOrderId = hash.replace("invoice-", "");
    } else if (hash && hash.indexOf("track-") === 0) {
      activeTab = "orders";
      activeTrackingOrderId = hash.replace("track-", "");
    }

    function isShopifyStatusUrl(url) {
      if (!url) return true;
      var u = String(url).toLowerCase();
      return u.indexOf("/orders/") !== -1 && (u.indexOf("myshopify.com") !== -1 || u.indexOf("shopify.com") !== -1 || u.indexOf("/authenticate") !== -1 || u.indexOf(window.location.hostname.toLowerCase()) !== -1);
    }

    function formatEmbedTrackDate(isoStr, includeTime) {
      if (!isoStr) return "";
      try {
        var d = new Date(isoStr);
        if (isNaN(d.getTime())) return String(isoStr);
        var opts = { month: "short", day: "numeric", year: "numeric" };
        if (includeTime) { opts.hour = "numeric"; opts.minute = "2-digit"; }
        return d.toLocaleString(undefined, opts);
      } catch (e) { return String(isoStr); }
    }

    function mapEmbedStatusInfo(displayStatus, fulfillmentStatus, isCancelled) {
      var st = String(displayStatus || "").toUpperCase().trim();
      var fst = String(fulfillmentStatus || "").toUpperCase().trim();
      if (isCancelled || st === "CANCELED" || st === "CANCELLED") {
        return { step: 0, badge: "Cancelled", headline: "Your order has been cancelled", sub: "If you have questions about this cancellation or refund, please contact our support team.", pillClass: "unfulfilled", isCancelled: true, isDelivered: false, isPickup: false };
      }
      if (st === "PICKED_UP") return { step: 4, badge: "Picked Up", headline: "Your order has been picked up", sub: "Thank you for collecting your order from our store.", pillClass: "fulfilled", isCancelled: false, isDelivered: true, isPickup: true };
      if (st === "READY_FOR_PICKUP") return { step: 3, badge: "Ready for Pickup", headline: "Your order is ready for pickup", sub: "Please visit the pickup location with your order confirmation.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: true };
      if (st === "DELIVERED") return { step: 4, badge: "Delivered", headline: "Your order has been delivered", sub: "Your package has arrived at the shipping destination.", pillClass: "fulfilled", isCancelled: false, isDelivered: true, isPickup: false };
      if (st === "OUT_FOR_DELIVERY") return { step: 3, badge: "Out for Delivery", headline: "Your order is out for delivery", sub: "Your courier is on the way to deliver your shipment today.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      if (st === "ATTEMPTED_DELIVERY") return { step: 3, badge: "Attempted Delivery", headline: "Delivery was attempted", sub: "The carrier attempted delivery. Review the latest courier scan below.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      if (st === "DELAYED") return { step: 2, badge: "Delayed", headline: "Shipment delayed in transit", sub: "The carrier reported a transit delay. Check the latest scan update below.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      if (st === "IN_TRANSIT" || st === "CARRIER_PICKED_UP") return { step: 2, badge: "In Transit", headline: "Your order is on its way", sub: "Your shipment has been handed to the courier and is moving toward your destination.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      if (st === "LABEL_PRINTED" || st === "LABEL_PURCHASED" || st === "SUBMITTED" || st === "FULFILLED" || st === "MARKED_AS_FULFILLED" || fst === "FULFILLED") {
        return { step: 2, badge: "On its way", headline: "Your order is on its way", sub: "Your shipment has been packed and dispatched. Carrier scan updates appear below.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      }
      if (fst === "PARTIAL" || fst === "PARTIALLY_FULFILLED") return { step: 2, badge: "Partially Shipped", headline: "Part of your order is on its way", sub: "Some items have been dispatched while remaining items are being prepared.", pillClass: "fulfilled", isCancelled: false, isDelivered: false, isPickup: false };
      return { step: 1, badge: "Confirmed", headline: "Your order is confirmed", sub: "We have received your order and are preparing it for dispatch. Tracking updates will appear here.", pillClass: "unfulfilled", isCancelled: false, isDelivered: false, isPickup: false };
    }

    function formatEmbedEventLabel(status) {
      var map = {
        CONFIRMED: "Shipment Confirmed", LABEL_PRINTED: "Shipping Label Created", LABEL_PURCHASED: "Shipping Label Purchased",
        CARRIER_PICKED_UP: "Picked Up by Carrier", IN_TRANSIT: "In Transit", OUT_FOR_DELIVERY: "Out for Delivery",
        ATTEMPTED_DELIVERY: "Delivery Attempted", DELAYED: "In Transit — Delayed", DELIVERED: "Delivered",
        READY_FOR_PICKUP: "Ready for Pickup", PICKED_UP: "Picked Up", FAILURE: "Delivery Exception",
        NOT_DELIVERED: "Not Delivered", SUBMITTED: "Submitted to Carrier", FULFILLED: "Order Shipped"
      };
      var key = String(status || "").toUpperCase().trim();
      return map[key] || (key ? key.replace(/_/g, " ").toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }) : "Shipment Update");
    }

    function fetchEmbedLiveTracking(orderId, forceRefresh) {
      if (!orderId) return;
      if (!forceRefresh && embedTrackingCache[orderId]) return;
      var url = proxyPath + "?portal_action=order_tracking&order_id=" + encodeURIComponent(orderId);
      fetch(url, { method: "GET", credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" } })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (data && data.success && data.tracking) {
            embedTrackingCache[orderId] = data.tracking;
            if (activeTrackingOrderId && String(activeTrackingOrderId) === String(orderId)) {
              renderPortalUI();
            }
          }
        })
        .catch(function () { });
    }

    function copyEmbedTracking(num, btn) {
      if (!num) return;
      function done() {
        if (!btn) return;
        var orig = btn.getAttribute("data-orig") || btn.textContent;
        btn.setAttribute("data-orig", orig);
        btn.innerHTML = fi("fi-rr-check") + " Copied";
        setTimeout(function () { btn.textContent = orig; }, 1800);
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(num).then(done).catch(done);
        } else {
          var ta = document.createElement("textarea");
          ta.value = num; ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta); ta.select();
          try { document.execCommand("copy"); } catch (e) { }
          document.body.removeChild(ta);
          done();
        }
      } catch (e) { done(); }
    }

    function renderPortalUI() {
      [".customer", ".shopify-section-main-account", ".shopify-section-main-addresses", ".shopify-section-main-order", ".account-page", "main > .customer", "#MainContent > .customer"].forEach(function (sel) {
        document.querySelectorAll(sel).forEach(function (el) { el.style.display = "none"; });
      });

      var wrap = document.getElementById("portal-portal-wrapper");
      if (!wrap) {
        wrap = document.createElement("div");
        wrap.id = "portal-portal-wrapper";
        var parent = document.querySelector("main") || document.getElementById("MainContent") || document.body;
        parent.insertBefore(wrap, parent.firstChild);
      }

      var items = (portalConfig.menuItems || []).filter(function (i) { return i.isEnabled; });
      var cur = items.filter(function (i) { return i.destination === activeTab; })[0] || items[0] || { label: "My Account", icon: "fi-rr-user" };

      var userInitials = (customerData.firstName ? customerData.firstName.charAt(0) : "A") + (customerData.lastName ? customerData.lastName.charAt(0) : "M");
      userInitials = userInitials.toUpperCase();

      var shopNameText = (customerData.shop && customerData.shop.name) || portalConfig.portalTitle || "";
      var heroHtml = '<div class="portal-hero-banner" id="portal-embed-hero-banner">' +
        (shopNameText ? '<div class="portal-hero-watermark" aria-hidden="true"><span class="portal-hero-watermark-text" id="portal-embed-hero-watermark">' + esc(shopNameText) + '</span></div>' : '') +
        '<div style="position:relative;z-index:1;">' +
        '<h1 class="portal-hero-title">' + (customerData.firstName ? esc(portalConfig.welcomeMessage || "Welcome back") + ", " + esc(customerData.firstName) : esc(portalConfig.portalTitle || "Customer Account Portal")) + '</h1>' +
        '</div>' +
        '<div class="portal-avatar-circle" title="' + esc(customerData.name || "") + '">' + userInitials + '</div>' +
        '</div>';

      wrap.innerHTML = heroHtml +
        '<div class="portal-portal-layout">' +
        '<div class="portal-sidebar" id="portal-sidebar">' +
        '<div class="portal-sidebar-header">' +
        '<div class="portal-avatar-circle" style="width:38px;height:38px;font-size:16px;">' + userInitials + '</div>' +
        '<div>' +
        '<div class="portal-user-name">' + (customerData.firstName ? esc(customerData.firstName) + " " + esc(customerData.lastName || "") : esc(portalConfig.welcomeMessage || "Welcome back")) + '</div>' +
        '<div class="portal-user-email">' + esc(customerData.email || "") + '</div>' +
        '</div></div>' +
        '<ul class="portal-nav-menu">' +
        items.map(function (item) {
          var act = activeTab === item.destination ? " portal-active" : "";
          var badge = item.badgeText ? '<span class="portal-nav-badge ' + esc(item.badgeTone || "info") + '">' + esc(item.badgeText) + '</span>' : '';
          return '<li><div class="portal-nav-item' + act + '" data-dest="' + esc(item.destination) + '" data-type="' + esc(item.linkType) + '" data-newtab="' + (item.openInNewTab ? "true" : "false") + '">' +
            '<div class="portal-nav-left"><span class="portal-nav-icon">' + fi(item.icon, "fi-rr-link-alt") + '</span><span class="portal-nav-label">' + esc(item.label) + '</span></div>' + badge + '</div></li>';
        }).join("") +
        '</ul>' +

        '<div class="portal-sidebar-footer"><a href="' + marketPrefix + '/account/logout" class="portal-logout-link">' + fi("fi-rr-sign-out-alt") + '<span>Sign out</span></a></div></div>' +
        '<div class="portal-main-content" id="portal-main-pane">' + renderTab() +
        '<div class="portal-mobile-footer-actions">' +
        '<div style="text-align:center; padding:6px 0;"><a href="' + marketPrefix + '/account/logout" class="portal-logout-link" style="justify-content:center;">' + fi("fi-rr-sign-out-alt") + '<span>Sign out of account</span></a></div>' +
        '</div>' +
        '</div></div>';

      bindEvents();
      fitEmbedHeroWatermark();
    }

    function fitEmbedHeroWatermark() {
      var hero = document.getElementById("portal-embed-hero-banner");
      var wm = document.getElementById("portal-embed-hero-watermark");
      if (!hero || !wm) return;
      var txtLen = (wm.textContent || "").trim().length;
      var isMob = window.innerWidth <= 768;
      var maxSize = isMob ? 34 : 68;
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
    window.addEventListener("resize", fitEmbedHeroWatermark);

    function renderTab() {
      if (activeTab === "details") {
        return '<div><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:6px;">' +
          '<div style="display:flex;align-items:center;"><h2 class="portal-pane-title" style="margin:0;line-height:1.2;position:relative;top:3px;">Profile Details</h2></div>' +
          '<a href="' + marketPrefix + '/account/addresses" class="portal-order-action" style="margin:0;font-size:12px;padding:6px 14px;display:inline-flex;align-items:center;line-height:1;">Manage Locations</a></div><hr class="portal-divider" />' +
          '<div class="portal-profile-grid">' +
          '<div class="portal-field-group"><label class="portal-label">First Name</label><div class="portal-value-box">' + esc(customerData.firstName || "-") + '</div></div>' +
          '<div class="portal-field-group"><label class="portal-label">Last Name</label><div class="portal-value-box">' + esc(customerData.lastName || "-") + '</div></div>' +
          '<div class="portal-field-group full-width"><label class="portal-label">Email Address</label><div class="portal-value-box">' + esc(customerData.email || "-") + '</div></div>' +
          '<div class="portal-field-group full-width"><label class="portal-label">Contact Phone</label><div class="portal-value-box">' + esc(formatPhoneWithCountryCode(customerData.phone, customerData.defaultAddress && customerData.defaultAddress.country, customerData.currency) || "Not added") + '</div></div>' +
          '</div></div>';
      }
      if (activeTab === "orders") {
        var orders = customerData.orders || [];
        if (!orders.length) {
          return '<div><h2 class="portal-pane-title">Orders History</h2><p class="portal-pane-subtitle">You have not placed any orders yet.</p><hr class="portal-divider" />' +
            '<div style="text-align:center;padding:48px 20px;background:#FAF7F2;border:1px dashed var(--portal-gold-border);border-radius:var(--portal-radius);">' +
            '<div style="font-size:40px;margin-bottom:12px;color:var(--portal-primary);">' + fi("fi-rr-box-open") + '</div>' +
            '<h3 style="font-family:var(--portal-heading-font);font-size:24px;margin:0 0 8px;font-weight:400;">No Orders Placed Yet</h3>' +
            '<p style="color:var(--portal-muted);max-width:400px;margin:0 auto 18px;font-family:var(--portal-font-modern);">When you make purchases, your order tracking, details, and invoice receipts will appear here.</p>' +
            '<a href="' + marketPrefix + '/collections/all" class="portal-order-action">Start Shopping</a></div></div>';
        }

        // Check if viewing specific Courier Tracking Screen
        if (activeTrackingOrderId) {
          var cleanTrackTarget = String(activeTrackingOrderId).trim();
          var digitsTrackTarget = cleanTrackTarget.replace(/\D/g, "");
          var trOrder = orders.filter(function (x) {
            var xId = String(x.id || "").trim();
            var xNum = String(x.orderNumber || "").trim();
            var xName = String(x.name || "").trim();
            return (xId && (xId === cleanTrackTarget || (digitsTrackTarget && xId.replace(/\D/g, "") === digitsTrackTarget))) ||
              (xNum && (xNum === cleanTrackTarget || (digitsTrackTarget && xNum === digitsTrackTarget))) ||
              (xName && (xName === cleanTrackTarget || (digitsTrackTarget && xName.replace(/\D/g, "") === digitsTrackTarget)));
          })[0] || orders[0];

          if (trOrder) {
            var liveData = embedTrackingCache[String(trOrder.id)] || null;
            if (!liveData && trOrder.id) {
              fetchEmbedLiveTracking(String(trOrder.id), false);
            }
            var liveFulfillments = (liveData && Array.isArray(liveData.fulfillments)) ? liveData.fulfillments : [];
            var primaryLiveF = liveFulfillments.length > 0 ? liveFulfillments[0] : null;
            var isCanc = Boolean((liveData && liveData.cancelledAt) || trOrder.cancelled);
            var statusInfo = mapEmbedStatusInfo(
              primaryLiveF ? (primaryLiveF.displayStatus || primaryLiveF.status) : "",
              (liveData && liveData.displayFulfillmentStatus) || trOrder.fulfillmentStatusRaw || trOrder.fulfillmentStatus,
              isCanc
            );
            var sAddr = trOrder.shippingAddress || {};
            var bAddr = trOrder.billingAddress || {};
            var stepLabels = statusInfo.isPickup
              ? ["Confirmed", "Preparing", "Ready for pickup", "Picked up"]
              : ["Confirmed", "On its way", "Out for delivery", "Delivered"];
            var stepDates = [
              liveData && liveData.createdAt ? formatEmbedTrackDate(liveData.createdAt, false) : (trOrder.createdAt || ""),
              primaryLiveF ? formatEmbedTrackDate(primaryLiveF.inTransitAt || primaryLiveF.createdAt, false) : (trOrder.shippedAt || ""),
              "",
              primaryLiveF && primaryLiveF.deliveredAt ? formatEmbedTrackDate(primaryLiveF.deliveredAt, false) : (primaryLiveF && primaryLiveF.estimatedDeliveryAt ? "Est. " + formatEmbedTrackDate(primaryLiveF.estimatedDeliveryAt, false) : "")
            ];
            var stepperHtml = "";
            if (statusInfo.isCancelled) {
              stepperHtml = '<div style="grid-column:1/-1;padding:12px 16px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#991B1B;font-size:13px;font-weight:500;display:flex;align-items:center;gap:6px;">' + fi("fi-rr-cross-small") + '<span>This order was cancelled' + (trOrder.cancelledAt ? ' on ' + esc(trOrder.cancelledAt) : '') + '.</span></div>';
            } else {
              for (var si = 1; si <= 4; si++) {
                var sCls = "portal-track-step";
                var dotTxt = String(si);
                if (si < statusInfo.step || (si === 4 && statusInfo.step === 4)) { sCls += " is-done"; dotTxt = fi("fi-rr-check"); }
                else if (si === statusInfo.step) { sCls += " is-current"; dotTxt = si === 1 ? fi("fi-rr-check") : String(si); }
                stepperHtml += '<div class="' + sCls + '"><div class="portal-track-step-dot">' + dotTxt + '</div><div><div class="portal-track-step-label">' + esc(stepLabels[si - 1]) + '</div>' + (stepDates[si - 1] ? '<div class="portal-track-step-date">' + esc(stepDates[si - 1]) + '</div>' : '') + '</div></div>';
              }
            }

            var shipmentsHtml = "";
            if (liveFulfillments.length > 0) {
              liveFulfillments.forEach(function (lf, idx) {
                var fInfo = mapEmbedStatusInfo(lf.displayStatus || lf.status, liveData.displayFulfillmentStatus, isCanc);
                var tList = Array.isArray(lf.trackingInfo) ? lf.trackingInfo : [];
                var pTrack = tList[0] || {};
                var cName = pTrack.company || trOrder.trackingCompany || "Assigned Courier";
                shipmentsHtml += '<div class="portal-track-shipment-box"><div class="portal-track-shipment-head"><div>' +
                  '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--portal-gold-dark);">' + (liveFulfillments.length > 1 ? 'Shipment ' + (idx + 1) + ' of ' + liveFulfillments.length : 'Courier Shipment') + '</div>' +
                  '<div style="font-size:15px;font-weight:600;margin-top:2px;display:inline-flex;align-items:center;gap:6px;">' + fi("fi-rr-truck-side") + ' ' + esc(cName) + '</div></div>' +
                  '<span class="portal-status-pill ' + fInfo.pillClass + '">● ' + esc(fInfo.badge) + '</span></div>';
                tList.forEach(function (ti) {
                  var extU = (ti.url && !isShopifyStatusUrl(ti.url)) ? ti.url : "";
                  if (!ti.number && !extU) return;
                  shipmentsHtml += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">' +
                    (ti.number ? '<div class="portal-track-number-pill"><span style="font-size:11px;color:var(--portal-muted);text-transform:uppercase;font-family:var(--portal-font-modern);">Tracking #</span><span>' + esc(ti.number) + '</span><button type="button" class="portal-track-copy-btn portal-embed-copy-track" data-tracking-number="' + esc(ti.number) + '">Copy</button></div>' : '') +
                    (extU ? '<a href="' + esc(extU) + '" target="_blank" rel="noopener noreferrer" class="portal-order-action" style="margin:0;background:#FFFFFF;color:var(--portal-primary)!important;border:1px solid var(--portal-border);font-size:12px;padding:5px 12px;">Track on ' + esc(ti.company || cName) + ' ' + fi("fi-rr-arrow-up-right-from-square") + '</a>' : '') +
                    '</div>';
                });
                var evs = Array.isArray(lf.events) ? lf.events : [];
                shipmentsHtml += '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--portal-border);"><div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--portal-gold-dark);margin-bottom:8px;">Courier Scan &amp; Shipment Updates</div><ul class="portal-track-timeline">';
                if (evs.length > 0) {
                  evs.forEach(function (ev, eIdx) {
                    var loc = [ev.city, ev.province, ev.country].filter(Boolean).join(", ");
                    shipmentsHtml += '<li class="portal-track-event' + (eIdx === 0 ? ' is-latest' : '') + '"><div class="portal-track-event-title">' + esc(formatEmbedEventLabel(ev.status)) + '</div>' +
                      (ev.message ? '<div class="portal-track-event-msg">' + esc(ev.message) + '</div>' : '') +
                      '<div class="portal-track-event-meta">' + (ev.happenedAt ? '<span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-clock") + ' ' + esc(formatEmbedTrackDate(ev.happenedAt, true)) + '</span>' : '') + (loc ? '<span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-marker") + ' ' + esc(loc) + '</span>' : '') + '</div></li>';
                  });
                } else {
                  shipmentsHtml += '<li class="portal-track-event is-latest"><div class="portal-track-event-title">Dispatched via ' + esc(cName) + '</div><div class="portal-track-event-msg">' + (pTrack.number ? 'Tracking reference ' + esc(pTrack.number) + ' assigned.' : 'Your shipment has been dispatched.') + '</div>' + (lf.createdAt ? '<div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-clock") + ' ' + esc(formatEmbedTrackDate(lf.createdAt, true)) + '</span></div>' : '') + '</li>';
                }
                shipmentsHtml += '<li class="portal-track-event"><div class="portal-track-event-title">Order Confirmed</div><div class="portal-track-event-msg">Order ' + esc(trOrder.name) + ' was confirmed.</div><div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-clock") + ' ' + esc(trOrder.createdAtFull || trOrder.createdAt || "") + '</span></div></li></ul></div></div>';
              });
            } else if (trOrder.trackingNumber || trOrder.trackingCompany || statusInfo.step >= 2) {
              var extCarry = (trOrder.trackingUrl && !isShopifyStatusUrl(trOrder.trackingUrl)) ? trOrder.trackingUrl : "";
              shipmentsHtml = '<div class="portal-track-shipment-box"><div class="portal-track-shipment-head"><div>' +
                '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--portal-gold-dark);">Courier Shipment</div>' +
                '<div style="font-size:15px;font-weight:600;margin-top:2px;display:inline-flex;align-items:center;gap:6px;">' + fi("fi-rr-truck-side") + ' ' + esc(trOrder.trackingCompany || trOrder.shippingMethod || "Assigned Courier") + '</div></div>' +
                '<span class="portal-status-pill ' + statusInfo.pillClass + '">● ' + esc(statusInfo.badge) + '</span></div>' +
                (trOrder.trackingNumber || extCarry ? '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">' +
                  (trOrder.trackingNumber ? '<div class="portal-track-number-pill"><span style="font-size:11px;color:var(--portal-muted);text-transform:uppercase;font-family:var(--portal-font-modern);">Tracking #</span><span>' + esc(trOrder.trackingNumber) + '</span><button type="button" class="portal-track-copy-btn portal-embed-copy-track" data-tracking-number="' + esc(trOrder.trackingNumber) + '">Copy</button></div>' : '') +
                  (extCarry ? '<a href="' + esc(extCarry) + '" target="_blank" rel="noopener noreferrer" class="portal-order-action" style="margin:0;background:#FFFFFF;color:var(--portal-primary)!important;border:1px solid var(--portal-border);font-size:12px;padding:5px 12px;">Track on ' + esc(trOrder.trackingCompany || "Carrier Site") + ' ' + fi("fi-rr-arrow-up-right-from-square") + '</a>' : '') +
                  '</div>' : '') +
                '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--portal-border);"><div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--portal-gold-dark);margin-bottom:8px;">Courier Scan &amp; Shipment Updates</div><ul class="portal-track-timeline">' +
                '<li class="portal-track-event is-latest"><div class="portal-track-event-title">Dispatched via ' + esc(trOrder.trackingCompany || "Courier Partner") + '</div><div class="portal-track-event-msg">' + (trOrder.trackingNumber ? 'Tracking reference ' + esc(trOrder.trackingNumber) + ' assigned.' : 'Your shipment has been fulfilled.') + '</div>' + (trOrder.shippedAt ? '<div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-clock") + ' ' + esc(trOrder.shippedAt) + '</span></div>' : '') + '</li>' +
                '<li class="portal-track-event"><div class="portal-track-event-title">Order Confirmed</div><div class="portal-track-event-msg">Order ' + esc(trOrder.name) + ' was confirmed.</div><div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-clock") + ' ' + esc(trOrder.createdAtFull || trOrder.createdAt || "") + '</span></div></li></ul></div></div>';
            } else {
              shipmentsHtml = '<div class="portal-track-shipment-box"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;"><span style="font-size:20px;color:var(--portal-primary);">' + fi("fi-rr-box-open") + '</span><div><div style="font-size:14px;font-weight:600;">Preparing Shipment</div><div style="font-size:12.5px;color:var(--portal-muted);">Tracking number and courier scans will appear here once dispatched.</div></div></div>' +
                '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--portal-border);"><ul class="portal-track-timeline"><li class="portal-track-event is-latest"><div class="portal-track-event-title">Order Confirmed</div><div class="portal-track-event-msg">Order ' + esc(trOrder.name) + ' received and queued for fulfillment.</div><div class="portal-track-event-meta"><span style="display:inline-flex;align-items:center;gap:4px;">' + fi("fi-rr-clock") + ' ' + esc(trOrder.createdAtFull || trOrder.createdAt || "") + '</span></div></li></ul></div></div>';
            }

            var summaryItemsHtml = (trOrder.lineItems || []).map(function (it) {
              return '<div class="portal-track-summary-item">' +
                '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
                '<div class="portal-track-thumb-wrap">' + (it.image ? '<img src="' + esc(it.image) + '" alt="' + esc(it.title) + '" />' : '<span style="font-size:18px;color:var(--portal-primary);">' + fi("fi-rr-box-open") + '</span>') + '<span class="portal-track-qty-badge">' + (it.quantity || 1) + '</span></div>' +
                '<div style="min-width:0;"><div style="font-size:13.5px;font-weight:600;line-height:1.3;">' + esc(it.title) + '</div>' + (it.variantTitle ? '<div style="font-size:11.5px;color:var(--portal-muted);">' + esc(it.variantTitle) + '</div>' : '') + '</div></div>' +
                '<div style="font-size:13.5px;font-weight:600;white-space:nowrap;">' + esc(it.lineTotal || it.unitPrice || it.price || "") + '</div></div>';
            }).join("");

            var payGateway = (liveData && liveData.paymentGatewayNames && liveData.paymentGatewayNames.length) ? liveData.paymentGatewayNames.join(", ") : (trOrder.paymentMethod || "Online Payment");

            return '<div class="portal-order-track-detail is-active">' +
              '<div class="portal-track-topbar">' +
              '<button type="button" class="portal-order-action portal-embed-back-orders" style="background:#FFFFFF;color:var(--portal-text)!important;border:1px solid var(--portal-border);margin:0;font-size:12px;padding:7px 14px;cursor:pointer;">' + fi("fi-rr-arrow-small-left") + ' Back to All Orders</button>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="portal-order-action portal-embed-refresh-track" data-order-id="' + esc(trOrder.id || trOrder.orderNumber) + '" style="background:#FFFFFF;color:var(--portal-text)!important;border:1px solid var(--portal-border);margin:0;font-size:12px;padding:7px 12px;cursor:pointer;">' + fi("fi-rr-refresh") + ' Refresh</button>' +
              '<button type="button" class="portal-order-action portal-embed-view-invoice" data-order-id="' + esc(trOrder.id || trOrder.orderNumber) + '" style="margin:0;font-size:12px;padding:7px 14px;cursor:pointer;">' + fi("fi-rr-document") + ' View Invoice</button>' +
              '</div></div>' +
              '<div class="portal-track-hero-card">' +
              '<div class="portal-track-hero-left">' +
              '<div class="portal-track-check-badge' + (statusInfo.isDelivered ? ' is-delivered' : (statusInfo.isCancelled ? ' is-cancelled' : '')) + '">' + (statusInfo.isCancelled ? fi("fi-rr-cross-small") : (statusInfo.isDelivered ? fi("fi-rr-check") : (statusInfo.step >= 2 ? fi("fi-rr-truck-side") : fi("fi-rr-check")))) + '</div>' +
              '<div><div style="font-size:12px;color:var(--portal-muted);">Confirmation ' + esc(trOrder.name || "#" + trOrder.orderNumber) + ' &bull; Placed ' + esc(trOrder.createdAt || "") + '</div>' +
              '<div style="font-family:var(--portal-heading-font);font-size:23px;line-height:1.15;margin-top:2px;">Thank you, ' + esc(customerData.firstName || sAddr.name || "Valued Customer") + '!</div></div></div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
              '<span class="portal-status-pill ' + (trOrder.financialStatus === "Paid" ? "fulfilled" : "unfulfilled") + '">● ' + esc(trOrder.financialStatus || "Paid") + '</span>' +
              '<span class="portal-status-pill ' + statusInfo.pillClass + '">● ' + esc(statusInfo.badge) + '</span>' +
              '</div></div>' +
              '<div class="portal-track-grid">' +
              '<div class="portal-track-col">' +
              '<div class="portal-track-card"><h3 class="portal-track-card-title">' + esc(statusInfo.headline) + '</h3><p class="portal-track-status-sub">' + esc(statusInfo.sub) + '</p><div class="portal-track-stepper">' + stepperHtml + '</div></div>' +
              '<div class="portal-track-card"><div class="portal-track-card-header"><div><h3 class="portal-track-card-title">Courier &amp; Shipment Tracking</h3><p class="portal-track-status-sub" style="margin-top:2px;">Live carrier reference and delivery scan updates</p></div></div>' + shipmentsHtml + '</div>' +
              '<div class="portal-track-card"><div class="portal-track-card-header"><h3 class="portal-track-card-title">Order Details</h3></div><div class="portal-track-details-grid">' +
              '<div><div class="portal-track-detail-label">Contact Information</div><div class="portal-track-detail-val">' + esc(customerData.email || "-") + (sAddr.phone || customerData.phone ? '<div style="color:var(--portal-muted);margin-top:2px;">' + esc(sAddr.phone || customerData.phone) + '</div>' : '') + '</div></div>' +
              '<div><div class="portal-track-detail-label">Payment</div><div class="portal-track-detail-val"><strong>' + esc(trOrder.financialStatus || "Paid") + '</strong> &mdash; ' + esc(formatOrderPrice(trOrder.totalPrice, trOrder.currency, trOrder.currencySymbol)) + '<div style="color:var(--portal-muted);margin-top:2px;">' + esc(payGateway) + '</div></div></div>' +
              '<div><div class="portal-track-detail-label">Shipping Address</div><div class="portal-track-detail-val" style="color:var(--portal-muted);"><strong style="color:var(--portal-text);">' + esc(sAddr.name || customerData.name || "") + '</strong><br/>' + (sAddr.address1 ? esc(sAddr.address1) + '<br/>' : '') + (sAddr.address2 ? esc(sAddr.address2) + '<br/>' : '') + (sAddr.city ? esc(sAddr.city) + ', ' + esc(sAddr.province || "") + ' ' + esc(sAddr.zip || "") + '<br/>' : '') + esc(sAddr.country || "") + '</div></div>' +
              '<div><div class="portal-track-detail-label">Billing Address</div><div class="portal-track-detail-val" style="color:var(--portal-muted);"><strong style="color:var(--portal-text);">' + esc(bAddr.name || customerData.name || "") + '</strong><br/>' + (bAddr.address1 ? esc(bAddr.address1) + '<br/>' : '') + (bAddr.address2 ? esc(bAddr.address2) + '<br/>' : '') + (bAddr.city ? esc(bAddr.city) + ', ' + esc(bAddr.province || "") + ' ' + esc(bAddr.zip || "") + '<br/>' : '') + esc(bAddr.country || "") + '</div></div>' +
              '<div style="grid-column:1/-1;padding-top:10px;border-top:1px solid var(--portal-border-light);"><div class="portal-track-detail-label">Shipping Method</div><div class="portal-track-detail-val">' + esc(trOrder.shippingMethod || "Standard Delivery") + '</div></div>' +
              '</div></div>' +
              '</div>' +
              '<div class="portal-track-col">' +
              '<div class="portal-track-card"><div class="portal-track-card-header"><h3 class="portal-track-card-title">Order Summary</h3><span style="font-size:12px;color:var(--portal-muted);">' + (trOrder.lineItems || []).length + ' item' + ((trOrder.lineItems || []).length !== 1 ? 's' : '') + '</span></div>' +
              summaryItemsHtml +
              '<div class="portal-track-summary-totals">' +
              '<div class="portal-track-summary-row"><span>Subtotal</span><span>' + esc(trOrder.subtotalPrice || trOrder.totalPrice) + '</span></div>' +
              '<div class="portal-track-summary-row"><span>Shipping</span><span>' + (trOrder.shippingPrice && trOrder.shippingPrice !== "₹0.00" && trOrder.shippingPrice !== "$0.00" && trOrder.shippingPrice !== "0.00" ? esc(trOrder.shippingPrice) : 'Free') + '</span></div>' +
              '<div class="portal-track-summary-row"><span>Taxes</span><span>' + (trOrder.taxPrice && trOrder.taxPrice !== "₹0.00" && trOrder.taxPrice !== "$0.00" && trOrder.taxPrice !== "0.00" ? esc(trOrder.taxPrice) : 'Included') + '</span></div>' +
              '<div class="portal-track-summary-grand"><span>Total (' + esc(trOrder.currency || "") + ')</span><span style="font-family:var(--portal-heading-font);font-size:21px;color:var(--portal-primary);">' + esc(formatOrderPrice(trOrder.totalPrice, trOrder.currency, trOrder.currencySymbol)) + '</span></div>' +
              '</div></div>' +
              '</div></div></div>';
          }
        }

        // Check if viewing specific invoice
        if (activeInvoiceOrderId) {
          var cleanTarget = String(activeInvoiceOrderId).trim();
          var digitsTarget = cleanTarget.replace(/\D/g, "");
          var invOrder = orders.filter(function (x) {
            var xId = String(x.id || "").trim();
            var xNum = String(x.orderNumber || "").trim();
            var xName = String(x.name || "").trim();
            return (xId && (xId === cleanTarget || (digitsTarget && xId.replace(/\D/g, "") === digitsTarget))) ||
              (xNum && (xNum === cleanTarget || (digitsTarget && xNum === digitsTarget))) ||
              (xName && (xName === cleanTarget || (digitsTarget && xName.replace(/\D/g, "") === digitsTarget)));
          })[0];

          if (!invOrder) {
            var idx = parseInt(cleanTarget, 10);
            if (!isNaN(idx) && orders[idx - 1]) {
              invOrder = orders[idx - 1];
            } else if (orders.length === 1) {
              invOrder = orders[0];
            }
          }

          if (invOrder) {
            var shopInfo = customerData.shop || {};
            var shopAddr = shopInfo.address || {};
            var shopDisplayName = shopInfo.name || portalConfig.portalTitle || "Store";
            var bAddr = invOrder.billingAddress || {};
            var sAddr = invOrder.shippingAddress || {};

            function formatAddressLines(addr, fallbackName, fallbackEmail) {
              var lines = [];
              var nm = addr.name || fallbackName || "";
              if (nm) lines.push(esc(nm));
              if (addr.company) lines.push(esc(addr.company));
              if (addr.address1) lines.push(esc(addr.address1));
              if (addr.address2) lines.push(esc(addr.address2));
              var region = addr.provinceCode || addr.province || "";
              var cityLine = [addr.city || "", region].filter(Boolean).join(", ");
              if (addr.zip) cityLine = (cityLine ? cityLine + " " : "") + String(addr.zip).toUpperCase();
              if (cityLine) lines.push(esc(cityLine));
              if (addr.country) lines.push(esc(addr.country));
              if (addr.phone) lines.push(esc(addr.phone));
              if (lines.length <= 1 && fallbackEmail) lines.push(esc(fallbackEmail));
              return lines.join("<br/>");
            }

            var fromLines = [esc(shopDisplayName)];
            if (shopAddr.address1) fromLines.push(esc(shopAddr.address1));
            if (shopAddr.address2) fromLines.push(esc(shopAddr.address2));
            var shopRegion = shopAddr.provinceCode || shopAddr.province || "";
            var shopCityLine = [shopAddr.city || "", shopRegion].filter(Boolean).join(", ");
            if (shopAddr.zip) shopCityLine = (shopCityLine ? shopCityLine + " " : "") + String(shopAddr.zip).toUpperCase();
            if (shopCityLine) fromLines.push(esc(shopCityLine));
            if (shopAddr.country) fromLines.push(esc(shopAddr.country));
            if (shopInfo.phone) fromLines.push(esc(shopInfo.phone));
            if (shopInfo.email) fromLines.push(esc(shopInfo.email));

            var itemsTableHtml = (invOrder.lineItems || []).map(function (it) {
              var finalPriceFmt = formatOrderPrice(it.lineTotal || it.unitPrice || it.price, invOrder.currency, invOrder.currencySymbol);
              var origPriceFmt = it.originalLineTotal ? formatOrderPrice(it.originalLineTotal, invOrder.currency, invOrder.currencySymbol) : "";
              var showStrike = origPriceFmt && origPriceFmt !== finalPriceFmt;
              var itemDiscounts = Array.isArray(it.discounts) ? it.discounts : [];
              var discountsHtml = itemDiscounts.length > 0
                ? '<div class="shopify-inv-subdued">' + itemDiscounts.map(function (d) { return esc(d.title) + ' (-' + esc(d.amount) + ')'; }).join('<br/>') + '</div>'
                : '';
              return '<tr>' +
                '<td scope="row">' + (it.quantity || 1) + '</td>' +
                '<td>' +
                '<div class="shopify-inv-item-title">' + esc(it.title) + '</div>' +
                (it.variantTitle ? '<div class="shopify-inv-subdued">' + esc(it.variantTitle) + '</div>' : '') +
                (it.sku ? '<div class="shopify-inv-subdued">SKU: ' + esc(it.sku) + '</div>' : '') +
                discountsHtml +
                '</td>' +
                '<td style="text-align:right;white-space:nowrap;">' +
                (showStrike ? '<span class="shopify-inv-subdued" style="margin-right:6px;"><s>' + esc(origPriceFmt) + '</s></span>' : '') +
                esc(finalPriceFmt) +
                '</td>' +
                '</tr>';
            }).join("");

            var subtotalFmt = formatOrderPrice(invOrder.subtotalPrice || invOrder.totalPrice, invOrder.currency, invOrder.currencySymbol);
            var totalFmt = formatOrderPrice(invOrder.totalPrice, invOrder.currency, invOrder.currencySymbol);
            var shippingFmt = formatOrderPrice(invOrder.shippingPrice || "0.00", invOrder.currency, invOrder.currencySymbol);
            var taxFmt = formatOrderPrice(invOrder.taxPrice || "0.00", invOrder.currency, invOrder.currencySymbol);
            var discFmt = formatOrderPrice(invOrder.discounts || "0.00", invOrder.currency, invOrder.currencySymbol);

            var discountRowsHtml = "";
            if (Array.isArray(invOrder.discountApplications) && invOrder.discountApplications.length > 0) {
              discountRowsHtml = invOrder.discountApplications.map(function (da) {
                return '<tr><td>Discount (' + esc(da.title) + '):</td><td>-' + esc(da.amount) + '</td></tr>';
              }).join("");
            } else if (invOrder.discounts && !/0\.00$|^0$/.test(String(invOrder.discounts).replace(/[^0-9.]/g, ""))) {
              discountRowsHtml = '<tr><td>Discount:</td><td>-' + esc(discFmt) + '</td></tr>';
            }

            var shippingRowsHtml = "";
            if (Array.isArray(invOrder.shippingMethods) && invOrder.shippingMethods.length > 0) {
              shippingRowsHtml = invOrder.shippingMethods.map(function (sm) {
                return '<tr><td>Shipping (' + esc(sm.title) + '):</td><td>' + esc(sm.price) + '</td></tr>';
              }).join("");
            } else if (invOrder.hasShippingAddress !== false) {
              shippingRowsHtml = '<tr><td>Shipping:</td><td>' + esc(shippingFmt) + '</td></tr>';
            }

            var taxRowsHtml = "";
            if (Array.isArray(invOrder.taxLines) && invOrder.taxLines.length > 0) {
              taxRowsHtml = invOrder.taxLines.map(function (tl) {
                return '<tr><td>' + esc(tl.title) + ' (' + esc(tl.ratePercentage) + '%):</td><td>' + esc(tl.price) + '</td></tr>';
              }).join("");
            } else if (invOrder.taxPrice && !/0\.00$|^0$/.test(String(invOrder.taxPrice).replace(/[^0-9.]/g, ""))) {
              taxRowsHtml = '<tr><td>Total tax:</td><td>' + esc(taxFmt) + '</td></tr>';
            }

            var isPaid = String(invOrder.financialStatusRaw || invOrder.financialStatus || "").toLowerCase() === "paid";
            var trackLink = '<button type="button" class="portal-order-action portal-embed-track-order" data-order-id="' + esc(invOrder.id || invOrder.orderNumber) + '" style="margin-top:0;background:#FFFFFF;color:var(--portal-text)!important;border:1px solid var(--portal-border);font-size:12px;padding:6px 14px;cursor:pointer;">' + fi("fi-rr-truck-side") + ' Track Courier</button>';

            return '<div class="portal-order-invoice-detail is-active">' +
              '<div class="portal-invoice-nav-bar" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px;">' +
              '<button type="button" class="portal-order-action portal-embed-back-orders" style="background:#FFFFFF;color:var(--portal-text)!important;border:1px solid var(--portal-border);margin-top:0;font-size:12px;padding:7px 16px;font-weight:600;cursor:pointer;">' + fi("fi-rr-arrow-small-left") + ' Back to All Orders</button>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="portal-order-action portal-embed-print-invoice" style="margin-top:0;font-size:12px;padding:7px 16px;font-weight:600;cursor:pointer;">' + fi("fi-rr-print") + ' Download / Print Invoice</button>' +
              trackLink +
              '</div></div>' +

              '<div class="portal-invoice-paper" id="portal-embed-invoice-doc" data-order-name="' + esc(invOrder.name || "#" + invOrder.orderNumber) + '">' +
              '<div class="shopify-inv-columns">' +
              '<h1 class="shopify-inv-title">Invoice</h1>' +
              '<div><p class="shopify-inv-order-meta"><strong>Order ' + esc(invOrder.name || "#" + invOrder.orderNumber) + '</strong><br/>' + esc(invOrder.createdAt || "") + '</p></div>' +
              '</div>' +

              '<div class="shopify-inv-addresses">' +
              '<div class="shopify-inv-address"><strong>From</strong>' + fromLines.join("<br/>") + '</div>' +
              '<div class="shopify-inv-address"><strong>Bill to</strong>' + formatAddressLines(bAddr, customerData.name || customerData.firstName, customerData.email) + '</div>' +
              (invOrder.hasShippingAddress !== false ? '<div class="shopify-inv-address"><strong>Ship to</strong>' + formatAddressLines(sAddr, customerData.name || customerData.firstName, "") + '</div>' : '') +
              '</div>' +

              '<hr class="shopify-inv-hr" />' +
              '<h2 class="shopify-inv-section-title">Order Details</h2>' +

              '<div class="shopify-inv-table-wrap">' +
              '<table class="shopify-inv-table table-tabular">' +
              '<thead><tr><th scope="col" style="width:15%;">Quantity</th><th scope="col" style="width:55%;">Item</th><th scope="col" style="width:30%;text-align:right;">Price</th></tr></thead>' +
              '<tbody>' + itemsTableHtml + '</tbody>' +
              '</table></div>' +

              '<div class="shopify-inv-summary-row">' +
              '<div class="shopify-inv-notes-col">' +
              (invOrder.note ? '<h3 class="shopify-inv-sub-title">Note</h3><p class="shopify-inv-note-text">' + esc(invOrder.note) + '</p>' : '') +
              '<h3 class="shopify-inv-sub-title">Payment Details</h3>' +
              '<p class="shopify-inv-note-text" style="margin-bottom:0;">' +
              'Payment status: ' + esc(invOrder.financialStatus || "Paid") + '<br/>' +
              (invOrder.paymentMethod ? 'Payment method: ' + esc(invOrder.paymentMethod) + '<br/>' : '') +
              (invOrder.shippingMethod ? 'Shipping method: ' + esc(invOrder.shippingMethod) : '') +
              '</p></div>' +

              '<div class="shopify-inv-totals-col">' +
              '<table class="shopify-inv-totals-table"><tbody>' +
              '<tr><td>Subtotal:</td><td>' + esc(subtotalFmt) + '</td></tr>' +
              discountRowsHtml +
              shippingRowsHtml +
              taxRowsHtml +
              '<tr class="shopify-inv-total-line"><td>Total:</td><td>' + esc(totalFmt) + '</td></tr>' +
              (isPaid ? '<tr class="shopify-inv-paid-line"><td>Total paid:</td><td>' + esc(totalFmt) + '</td></tr>' : '') +
              '</tbody></table></div></div>' +

              '<div class="shopify-inv-footer portal-invoice-footer-strip">' +
              (shopInfo.email ? 'If you have any questions, please send an email to <u>' + esc(shopInfo.email) + '</u>' : 'Thank you for shopping with ' + esc(shopDisplayName) + '.') +
              '</div></div></div>';
          }
        }

        return '<div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;"><div><h2 class="portal-pane-title">Orders History</h2><p class="portal-pane-subtitle">' + orders.length + ' order' + (orders.length > 1 ? "s" : "") + ' recorded in your account.</p></div>' +
          '<a href="' + marketPrefix + '/collections/all" class="portal-order-action" style="margin-top:0;font-size:12px;padding:6px 14px;">Explore New Arrivals ' + fi("fi-rr-arrow-up-right-from-square") + '</a></div><hr class="portal-divider" />' +
          orders.map(function (o) {
            var fPill = o.fulfillmentStatus === "Fulfilled" ? "fulfilled" : "unfulfilled";
            var orderPrice = formatOrderPrice(o.totalPrice, o.currency, o.currencySymbol);
            var itemsHtml = (o.lineItems || []).map(function (it) {
              var itPrice = formatOrderPrice(it.lineTotal || it.unitPrice || it.price, o.currency, o.currencySymbol);
              return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;">' +
                '<div><span style="font-family:var(--portal-font-editorial);font-size:16px;font-weight:500;">' + esc(it.title) + '</span>' +
                '<span style="font-size:12px;color:var(--portal-muted);margin-left:6px;">&times; ' + it.quantity + '</span></div>' +
                '<span style="font-weight:600;font-size:14px;">' + itPrice + '</span></div>';
            }).join("");
            var viewInvBtn = '<button type="button" class="portal-order-action portal-embed-view-invoice" data-order-id="' + esc(o.id || o.orderNumber) + '" style="margin-top:0;font-size:12px;padding:6px 14px;font-weight:600;cursor:pointer;">' + fi("fi-rr-document") + ' View Invoice & Details</button>';
            var trackBtn = '<button type="button" class="portal-order-action portal-embed-track-order" data-order-id="' + esc(o.id || o.orderNumber) + '" style="margin-top:0;background:#FFFFFF;color:var(--portal-text)!important;border:1px solid var(--portal-border);font-size:12px;padding:6px 12px;cursor:pointer;">' + fi("fi-rr-truck-side") + ' Track Courier</button>';
            var inquiryBtn = portalConfig.supportUrl ? '<a href="' + esc(portalConfig.supportUrl) + '" target="_blank" rel="noopener" class="portal-order-action" style="margin-top:0;background:#FFFFFF;color:var(--portal-text)!important;border:1px solid var(--portal-border);font-size:12px;padding:6px 12px;">' + fi("fi-rr-comment-alt") + ' Contact Support</a>' : '';
            return '<div class="portal-order-card">' +
              '<div class="portal-order-header"><div><span class="portal-order-name">' + esc(o.name || "#" + o.orderNumber) + '</span>' +
              '<div style="font-size:12px;color:var(--portal-muted);margin-top:2px;">Placed on ' + esc(o.createdAt || "") + '</div></div>' +
              '<span class="portal-order-price">' + orderPrice + '</span></div>' +
              '<div class="portal-order-meta"><span class="portal-status-pill ' + fPill + '">● ' + esc(o.fulfillmentStatus || "Processing") + '</span><span>Payment: ' + esc(o.financialStatus || "Paid") + '</span></div>' +
              (itemsHtml ? '<div class="portal-order-items">' + itemsHtml + '</div>' : '') +
              '<div style="display:flex;gap:8px;margin-top:14px;padding-top:10px;border-top:1px solid var(--portal-border-light);flex-wrap:wrap;">' + viewInvBtn + trackBtn + inquiryBtn + '</div>' +
              '</div>';
          }).join("") + '</div>';
      }
      var isCircle = activeTab === "circle" || activeTab === "vip-rewards" || activeTab === (portalConfig.circlePageUrl || "vip-rewards") || activeTab.indexOf("progress-bar") !== -1 || activeTab.indexOf("circle") !== -1;
      if (isCircle) {
        var rawTarget = portalConfig.circlePageUrl || "vip-rewards";
        var cleanHandle = rawTarget.replace(/^https?:\/\/[^/]+/i, "").replace(/^\/?pages\//i, "").replace(/^\/+|\/+$/g, "").split("?")[0].split("#")[0] || "vip-rewards";
        var circleHref = marketPrefix + "/pages/" + cleanHandle;
        setTimeout(function () {
          var container = document.getElementById("portal-embed-circle-content");
          var loader = document.getElementById("portal-embed-circle-loading");
          var frame = document.getElementById("portal-embed-circle-frame");
          if (!container) return;
          function reapplyEmbedCustomCss(targetFrame) {
            try {
              var customEl = document.getElementById("portal-portal-custom-css");
              if (!customEl || !customEl.textContent.trim()) return;
              if (document.body) document.body.appendChild(customEl);
              if (targetFrame) {
                var injectFrame = function () {
                  try {
                    var fDoc = targetFrame.contentDocument || (targetFrame.contentWindow && targetFrame.contentWindow.document);
                    if (!fDoc || (!fDoc.body && !fDoc.head)) return;
                    var targetParent = fDoc.body || fDoc.head;
                    var st = fDoc.getElementById("portal-custom-css-iframe");
                    if (!st) {
                      st = fDoc.createElement("style");
                      st.id = "portal-custom-css-iframe";
                    }
                    st.textContent = customEl.textContent;
                    targetParent.appendChild(st);
                  } catch (e) { }
                };
                targetFrame.addEventListener("load", injectFrame);
                injectFrame();
                setTimeout(injectFrame, 300);
              }
            } catch (e) { }
          }
          function runEmbedScripts(el) {
            try {
              el.querySelectorAll("script").forEach(function (oldS) {
                var newS = document.createElement("script");
                Array.prototype.slice.call(oldS.attributes).forEach(function (a) { newS.setAttribute(a.name, a.value); });
                if (oldS.textContent) newS.textContent = oldS.textContent;
                if (oldS.parentNode) oldS.parentNode.replaceChild(newS, oldS);
              });
            } catch (e) { }
          }
          fetch(circleHref).then(function (r) { return r.text(); }).then(function (html) {
            var parser = new DOMParser();
            var doc = parser.parseFromString(html, "text/html");
            var main = doc.querySelector("#MainContent .rte") || doc.querySelector("main .rte") || doc.querySelector("#MainContent") || doc.querySelector("main");
            if (main) {
              var unwanted = main.querySelectorAll("header, footer, nav, .announcement-bar, #shopify-section-header, #shopify-section-footer, .header-wrapper, .footer");
              unwanted.forEach(function (u) { u.remove(); });
              if (main.textContent.trim().length > 10 || main.querySelector("img, svg, video, form, table, [class*='loyalty'], [class*='progress'], [class*='tier']")) {
                container.innerHTML = main.innerHTML;
                if (loader) loader.style.display = "none";
                container.style.display = "block";
                runEmbedScripts(container);
                reapplyEmbedCustomCss(null);
                setTimeout(function () { reapplyEmbedCustomCss(null); }, 250);
                return;
              }
            }
            if (loader) loader.style.display = "none";
            if (frame) { frame.style.display = "block"; reapplyEmbedCustomCss(frame); }
          }).catch(function () {
            if (loader) loader.style.display = "none";
            if (frame) { frame.style.display = "block"; reapplyEmbedCustomCss(frame); }
          });
        }, 50);

        return '<div><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;"><div><h2 class="portal-pane-title">' + esc(portalConfig.circleTierTitle || "Customer Portal Circle") + '</h2></div>' +
          '<a href="' + esc(circleHref) + '" target="_blank" rel="noopener" class="portal-order-action">Open Full Page ' + fi("fi-rr-arrow-up-right-from-square") + '</a></div><hr class="portal-divider" style="margin-top:16px;margin-bottom:0;" />' +
          '<div id="portal-embed-circle-wrapper" style="min-height:250px;">' +
          '<div id="portal-embed-circle-loading" style="text-align:center;padding:40px 20px;color:var(--portal-muted);"><div style="font-size:26px;margin-bottom:8px;color:var(--portal-primary);">' + fi("fi-rr-hourglass-end") + '</div>Loading /pages/' + esc(cleanHandle) + '...</div>' +
          '<div id="portal-embed-circle-content" class="rte" style="display:none;line-height:1.6;"></div>' +
          '<iframe id="portal-embed-circle-frame" src="' + esc(circleHref) + '" style="display:none;width:100%;min-height:600px;border:1px solid #E2E8F0;border-radius:8px;" loading="lazy"></iframe>' +
          '</div></div>';
      }
      if (activeTab === "addresses") {
        var addrs = (customerData.addresses || []).slice().sort(function (a, b) {
          return (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0);
        });
        return '<div><div style="display:flex;justify-content:space-between;align-items:center;gap:14px;"><div style="flex:1 1 auto;min-width:0;"><h2 class="portal-pane-title">Saved Addresses</h2><p class="portal-pane-subtitle">' + addrs.length + ' address' + (addrs.length > 1 ? "es" : "") + ' on file.</p></div><a href="' + marketPrefix + '/account/addresses" class="portal-order-action" style="flex:0 0 auto;width:auto;white-space:nowrap;margin:0 0 0 auto;">+ Manage Addresses</a></div><hr class="portal-divider" />' +
          (!addrs.length ? '<div style="text-align:center;padding:40px 20px;"><div style="font-size:38px;margin-bottom:12px;color:var(--portal-primary);">' + fi("fi-rr-marker") + '</div><p style="color:var(--portal-muted);">No shipping addresses saved yet.</p></div>' : addrs.map(function (a) {
            return '<div class="portal-address-card"><div class="portal-address-header"><strong>' + (a.isDefault ? "Default Address" : "Address") + '</strong>' + (a.isDefault ? '<span class="portal-nav-badge success">Default</span>' : '') + '</div>' +
              '<div style="font-size:14px;line-height:1.6;">' + (a.address1 ? esc(a.address1) + '<br/>' : '') + (a.address2 ? esc(a.address2) + '<br/>' : '') + esc(a.city || "") + ', ' + esc(a.province || "") + ' ' + esc(a.zip || "") + '<br/>' + esc(a.country || "") + '</div></div>';
          }).join("")) + '</div>';
      }
      return '<div><h2 class="portal-pane-title">' + esc(activeTab) + '</h2><hr class="portal-divider" /><div style="text-align:center;padding:40px 20px;"><div style="font-size:34px;margin-bottom:12px;color:var(--portal-primary);">' + fi("fi-rr-link-alt") + '</div><p style="color:var(--portal-muted);">Navigating to destination...</p></div></div>';
    }

    function bindEvents() {
      document.querySelectorAll(".portal-nav-item").forEach(function (el) {
        el.addEventListener("click", function () {
          var dest = this.getAttribute("data-dest");
          var type = this.getAttribute("data-type");
          var newTab = this.getAttribute("data-newtab") === "true";
          if (type === "EXTERNAL_URL" || type === "SUPPORT_ACTION") { window.open(dest, newTab ? "_blank" : "_self"); return; }
          if (type === "SHOPIFY_STORE") { window.location.href = dest; return; }
          activeTab = dest;
          activeInvoiceOrderId = null;
          activeTrackingOrderId = null;
          window.location.hash = dest;
          renderPortalUI();
        });
      });

      // Horizontal swipe gesture containment (prevents dragging whole screen)
      var navMenu = document.querySelector(".portal-nav-menu");
      if (navMenu) {
        var startX = 0;
        var startY = 0;
        navMenu.addEventListener("touchstart", function (e) {
          if (e.touches && e.touches.length === 1) {
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
          }
        }, { passive: true });

        navMenu.addEventListener("touchmove", function (e) {
          if (e.touches && e.touches.length === 1) {
            var dx = Math.abs(e.touches[0].clientX - startX);
            var dy = Math.abs(e.touches[0].clientY - startY);
            if (dx > dy && dx > 3) {
              e.stopPropagation();
            }
          }
        }, { passive: false });

        // Mouse drag-to-scroll support
        var isDown = false;
        var mouseStartX = 0;
        var scrollInitial = 0;
        navMenu.addEventListener("mousedown", function (e) {
          isDown = true;
          mouseStartX = e.pageX - navMenu.offsetLeft;
          scrollInitial = navMenu.scrollLeft;
        });
        window.addEventListener("mouseup", function () { isDown = false; });
        navMenu.addEventListener("mousemove", function (e) {
          if (!isDown) return;
          e.preventDefault();
          var x = e.pageX - navMenu.offsetLeft;
          var walk = (x - mouseStartX) * 1.5;
          navMenu.scrollLeft = scrollInitial - walk;
        });
      }

      // In-App Invoice & Tracking Navigation & Print Events
      document.querySelectorAll(".portal-embed-view-invoice").forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeInvoiceOrderId = this.getAttribute("data-order-id");
          activeTrackingOrderId = null;
          try { history.pushState(null, "", "#invoice-" + activeInvoiceOrderId); } catch (e) { }
          renderPortalUI();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      });

      document.querySelectorAll(".portal-embed-track-order").forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeTrackingOrderId = this.getAttribute("data-order-id");
          activeInvoiceOrderId = null;
          try { history.pushState(null, "", "#track-" + activeTrackingOrderId); } catch (e) { }
          renderPortalUI();
          if (activeTrackingOrderId) fetchEmbedLiveTracking(activeTrackingOrderId, false);
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      });

      document.querySelectorAll(".portal-embed-back-orders").forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeInvoiceOrderId = null;
          activeTrackingOrderId = null;
          try { history.pushState(null, "", "#orders"); } catch (e) { }
          renderPortalUI();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      });

      // Auto-scroll active horizontal nav item to center view
      var activeItem = document.querySelector(".portal-nav-item.portal-active");
      if (activeItem) {
        setTimeout(function () {
          activeItem.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
        }, 100);
      }
    }

    function printEmbedInvoice() {
      if (window.__portalPrintInProgress) return;
      window.__portalPrintInProgress = true;

      var docEl = document.getElementById("portal-embed-invoice-doc") || document.querySelector(".portal-invoice-paper");
      var prevTitle = document.title;
      var orderName = docEl ? (docEl.getAttribute("data-order-name") || "Invoice") : "Invoice";
      var cleanedUp = false;
      var fallbackTimer = null;

      function finishEmbedPrintCleanup() {
        if (cleanedUp) return;
        cleanedUp = true;
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        try { window.removeEventListener("afterprint", finishEmbedPrintCleanup); } catch (e) { }
        document.body.classList.remove("portal-printing-invoice");
        try {
          document.title = prevTitle;
        } catch (e) { }
        setTimeout(function () {
          window.__portalPrintInProgress = false;
        }, 400);
      }

      try {
        document.title = "Invoice " + orderName + " - " + esc(portalConfig.portalTitle || "Invoice");
      } catch (e) { }

      document.body.classList.add("portal-printing-invoice");
      try { window.addEventListener("afterprint", finishEmbedPrintCleanup); } catch (e) { }

      try {
        window.print();
      } catch (err) {
        console.error("Window print error:", err);
        finishEmbedPrintCleanup();
      }

      if (!cleanedUp) {
        fallbackTimer = setTimeout(finishEmbedPrintCleanup, 1200);
      }
    }

    // Global Delegated Listeners for Invoice Navigation & Print (Never lost on re-renders)
    document.addEventListener("click", function (e) {
      var viewBtn = e.target.closest(".portal-embed-view-invoice, .portal-btn-view-invoice");
      if (viewBtn) {
        e.preventDefault();
        e.stopPropagation();
        var orderId = (viewBtn.getAttribute("data-order-id") || "").trim();
        activeTab = "orders";
        activeInvoiceOrderId = orderId;
        activeTrackingOrderId = null;
        try { history.pushState(null, "", "#invoice-" + encodeURIComponent(orderId)); } catch (err) { }
        renderPortalUI();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      var trackBtn = e.target.closest(".portal-embed-track-order, .portal-btn-track-order");
      if (trackBtn) {
        e.preventDefault();
        e.stopPropagation();
        var tOrderId = (trackBtn.getAttribute("data-order-id") || "").trim();
        activeTab = "orders";
        activeTrackingOrderId = tOrderId;
        activeInvoiceOrderId = null;
        try { history.pushState(null, "", "#track-" + encodeURIComponent(tOrderId)); } catch (err) { }
        renderPortalUI();
        if (tOrderId) fetchEmbedLiveTracking(tOrderId, false);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      var copyTrackBtn = e.target.closest(".portal-embed-copy-track");
      if (copyTrackBtn) {
        e.preventDefault();
        e.stopPropagation();
        copyEmbedTracking(copyTrackBtn.getAttribute("data-tracking-number"), copyTrackBtn);
        return;
      }

      var refreshTrackBtn = e.target.closest(".portal-embed-refresh-track");
      if (refreshTrackBtn) {
        e.preventDefault();
        e.stopPropagation();
        var rOrderId = (refreshTrackBtn.getAttribute("data-order-id") || "").trim();
        if (rOrderId) fetchEmbedLiveTracking(rOrderId, true);
        return;
      }

      var backBtn = e.target.closest(".portal-embed-back-orders, .portal-btn-back-to-orders");
      if (backBtn) {
        e.preventDefault();
        e.stopPropagation();
        activeTab = "orders";
        activeInvoiceOrderId = null;
        activeTrackingOrderId = null;
        try { history.pushState(null, "", "#orders"); } catch (err) { }
        renderPortalUI();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      var printBtn = e.target.closest(".portal-embed-print-invoice, #portal-portal-wrapper .portal-btn-print-invoice");
      if (printBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        printEmbedInvoice();
        return;
      }
    });

    window.addEventListener("hashchange", function () {
      var h = window.location.hash.replace("#", "");
      if (h && h.indexOf("track-") === 0) {
        activeTab = "orders";
        activeTrackingOrderId = h.replace("track-", "");
        activeInvoiceOrderId = null;
        renderPortalUI();
        if (activeTrackingOrderId) fetchEmbedLiveTracking(activeTrackingOrderId, false);
      } else if (h && h.indexOf("invoice-") === 0) {
        activeTab = "orders";
        activeInvoiceOrderId = h.replace("invoice-", "");
        activeTrackingOrderId = null;
        renderPortalUI();
      } else if (h && ["details", "orders", "circle", "addresses"].indexOf(h) !== -1) {
        activeTab = h;
        activeInvoiceOrderId = null;
        activeTrackingOrderId = null;
        renderPortalUI();
      }
    });

    function formatPhoneWithCountryCode(rawPhone, countryName, currency) {
      var s = String(rawPhone || "").trim();
      if (!s) return "";
      var compact = s.replace(/[\s\-().]/g, "");
      if (compact.indexOf("00") === 0) compact = "+" + compact.slice(2);
      var dialCodes = ["+977", "+974", "+973", "+971", "+968", "+966", "+965", "+886", "+880", "+852", "+353", "+351", "+254", "+234", "+94", "+92", "+91", "+90", "+86", "+82", "+81", "+66", "+65", "+64", "+63", "+62", "+61", "+60", "+55", "+52", "+49", "+48", "+47", "+46", "+45", "+44", "+43", "+41", "+39", "+34", "+33", "+32", "+31", "+27", "+20", "+1"];
      if (compact.charAt(0) === "+") {
        for (var i = 0; i < dialCodes.length; i++) {
          if (compact.indexOf(dialCodes[i]) === 0) {
            var rest = compact.slice(dialCodes[i].length).replace(/\D/g, "");
            return rest ? dialCodes[i] + " " + rest : compact;
          }
        }
        return compact;
      }
      var local = compact.replace(/\D/g, "").replace(/^0+/, "");
      if (!local) return "";
      var c = String(countryName || "").trim().toLowerCase();
      var curr = String(currency || "").trim().toUpperCase();
      var dial = "+91";
      if (c === "united states" || c === "usa" || c === "canada" || curr === "USD" || curr === "CAD") dial = "+1";
      else if (c === "united kingdom" || c === "uk" || curr === "GBP") dial = "+44";
      else if (c === "australia" || curr === "AUD") dial = "+61";
      else if (c === "united arab emirates" || c === "uae" || curr === "AED") dial = "+971";
      else if (c === "singapore" || curr === "SGD") dial = "+65";
      else if (c === "india" || curr === "INR") dial = "+91";
      return dial + " " + local;
    }

    function esc(s) {
      if (!s) return "";
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
    }

    applyStylesAndConfig();
    renderPortalUI();
    fetchLatestConfig();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPortalEmbed);
  } else {
    initPortalEmbed();
  }
})();
