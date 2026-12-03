-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalConfig" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "portalTitle" TEXT NOT NULL DEFAULT 'Customer Account Portal',
    "primaryColor" TEXT NOT NULL DEFAULT '#008060',
    "secondaryColor" TEXT NOT NULL DEFAULT '#F1F5F9',
    "sidebarBgColor" TEXT NOT NULL DEFAULT '#FBF8F5',
    "cardBgColor" TEXT NOT NULL DEFAULT '#FFFFFF',
    "borderColor" TEXT NOT NULL DEFAULT '#E2E8F0',
    "textColor" TEXT NOT NULL DEFAULT '#1A1A1A',
    "headingColor" TEXT NOT NULL DEFAULT '#0F172A',
    "fontFamily" TEXT NOT NULL DEFAULT 'inherit',
    "borderRadius" TEXT NOT NULL DEFAULT '8px',
    "inheritThemeColors" BOOLEAN NOT NULL DEFAULT true,
    "currencyDisplayMode" TEXT NOT NULL DEFAULT 'AUTO',
    "addressFormStyle" TEXT NOT NULL DEFAULT 'INTERNATIONAL',
    "customAddressTitle" TEXT DEFAULT 'Saved Shipping Addresses',
    "customAddressSubtitle" TEXT DEFAULT 'Manage your verified shipping destinations and primary delivery address.',
    "baseFontSize" TEXT DEFAULT '14px',
    "customCss" TEXT DEFAULT '',
    "overrideAccount" BOOLEAN DEFAULT true,
    "supportUrl" TEXT NOT NULL DEFAULT '',
    "circleTierTitle" TEXT NOT NULL DEFAULT 'VIP Tier Progress',
    "circlePageUrl" TEXT DEFAULT 'vip-rewards',
    "welcomeMessage" TEXT NOT NULL DEFAULT 'Welcome back',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "configId" TEXT NOT NULL,
    "pageId" TEXT,
    "label" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT '👤',
    "destination" TEXT NOT NULL,
    "linkType" TEXT NOT NULL DEFAULT 'INTERNAL_PAGE',
    "badgeText" TEXT,
    "badgeTone" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "openInNewTab" BOOLEAN NOT NULL DEFAULT false,
    "visibility" TEXT NOT NULL DEFAULT 'ALL',
    "mobileVisible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomPage" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "pageType" TEXT NOT NULL DEFAULT 'RICH_TEXT',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "visibility" TEXT NOT NULL DEFAULT 'ALL',
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Session_shop_idx" ON "Session"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "PortalConfig_shop_key" ON "PortalConfig"("shop");

-- CreateIndex
CREATE INDEX "MenuItem_configId_position_idx" ON "MenuItem"("configId", "position");

-- CreateIndex
CREATE INDEX "MenuItem_pageId_idx" ON "MenuItem"("pageId");

-- CreateIndex
CREATE INDEX "CustomPage_shop_position_idx" ON "CustomPage"("shop", "position");

-- CreateIndex
CREATE UNIQUE INDEX "CustomPage_shop_slug_key" ON "CustomPage"("shop", "slug");

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_configId_fkey" FOREIGN KEY ("configId") REFERENCES "PortalConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "CustomPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
