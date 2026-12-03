# 🚀 Complete Production Deployment & Database Guide
## Amolih Customer Portal (Single-Store Live Deployment)

This guide provides simple, actionable steps to install and activate the custom dashboard for all customers on your store, followed by deep technical details for handling the production database cleanly.

---

## ⚡ Quickstart: 5 Simple Steps to Go Live on Your Store

Follow these 5 steps to install the portal and make it the live default dashboard for all customers:

```
+-------------------------------------------------------------------------------------------------------+
|  STEP 1: Host App 24/7  -->  STEP 2: Deploy to Shopify  -->  STEP 3: Install on Store                 |
|  (Render / Railway / VPS)    (shopify app deploy)            (Partners -> Custom Distribution)        |
|                                                                                                       |
|                                      STEP 4: Turn ON Embed Block                                      |
|                                      (Themes -> Customize -> App embeds -> Enable)                    |
|                                                                                                       |
|                                      STEP 5: Live for Customers!                                      |
|                                      (Customers visiting /account see custom portal)                  |
+-------------------------------------------------------------------------------------------------------+
```

### Step 1: Host Your App Online (Runs 24/7)
Your app needs a live HTTPS server so Shopify can reach it at any time.
1. Connect your repository to a cloud host like **Render**, **Railway**, or your **VPS**.
2. Add these **Environment Variables** in your hosting dashboard:
   - `SHOPIFY_API_KEY`: *(Client ID from Shopify Partner Dashboard)*
   - `SHOPIFY_API_SECRET`: *(Client Secret from Shopify Partner Dashboard)*
   - `SHOPIFY_APP_URL`: `https://your-live-app.com` *(Your live hosting domain)*
   - `DATABASE_URL`: *(Your PostgreSQL database connection string, e.g. from Supabase or Neon)*
   - `SCOPES`: `read_customers,write_customers,read_orders,write_app_proxy`
3. Set your Build and Start commands:
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm run start`

---

### Step 2: Push App Configuration to Shopify
From your computer terminal inside `Amolih-customer-portal`:
```bash
cd Amolih-customer-portal
shopify app deploy
```
*This uploads the theme extension (`amolih-portal-theme-embed`) and registers the App Proxy (`/apps/customerdashboard`) with Shopify.*

---

### Step 3: Install the App on Your Store (Single-Store Distribution)
Because this app is exclusively for **your store only**:
1. Log into **[Shopify Partners Dashboard](https://partners.shopify.com/)** &rarr; click **Apps** &rarr; select **Amolih-customer-portal**.
2. In the left navigation, click **Distribution**.
3. Choose **Custom distribution** (single merchant).
4. Enter your live store domain (e.g. `amolih-global.myshopify.com` or your store handle).
5. Click **Generate link**.
6. Open the generated installation link in your browser and click **Install app** on your store.

---

### Step 4: Turn ON the Magic Switch in Your Store Theme
This step makes the custom portal take over the `/account` view for all customers:
1. In your **Shopify Store Admin**, go to **Online Store** &rarr; **Themes**.
2. On your live active theme, click **Customize**.
3. In the left toolbar, click the **App embeds** icon (the third icon on the left).
4. Find **Amolih Customer Account Portal Embed**:
   - Turn the toggle switch to **ON (Blue)**.
   - Verify **App Proxy Path** is set to `/apps/customerdashboard`.
5. Click **Save** in the top-right corner.

> **How it works:** Whenever any customer logs into their account or clicks `/account`, the embed block automatically routes them directly to `/apps/customerdashboard` inside your store's theme!

---

### Step 5: Test It as a Live Customer
1. Open an Incognito window and visit your store.
2. Sign in with a customer account.
3. Click your **Account** icon or visit `https://your-store.myshopify.com/account`.
4. **Live Result:** Customers instantly see the personalized Amolih portal with their Order History, Saved Addresses, Tier Perks, and WhatsApp Support button.

---

### 🎨 How to Customize Menus & Colors Anytime
1. In your store's **Shopify Admin**, go to **Apps** &rarr; click **Amolih-customer-portal**.
2. Adjust your branding colors, add/reorder navigation tabs, or update the WhatsApp phone number.
3. Click **Save & Publish Changes**.
4. The changes immediately appear on your live store's customer dashboard.

---

## 📑 In-Depth Reference & Database Architecture

See [LIVE_PRODUCTION_DEPLOYMENT.md](file:///f:/Customer/LIVE_PRODUCTION_DEPLOYMENT.md) for full database migration commands, connection pooling, backup scripts, and troubleshooting.
