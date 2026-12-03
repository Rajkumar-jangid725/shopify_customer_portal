import crypto from "crypto";
import zlib from "zlib";
import { createRequestHandler } from "@remix-run/node";

/**
 * App Proxy p95 Performance Benchmark (ACT-09 / CHK-09)
 * Usage:
 *   node scripts/benchmark-proxy.mjs              (benchmarks local production Remix SSR build)
 *   node scripts/benchmark-proxy.mjs --runs=100   (custom iteration count)
 */

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);

const RUNS = Math.max(10, parseInt(args.runs || "60", 10));
const SHOP = args.shop || "benchmark-test-store.myshopify.com";
const API_SECRET = process.env.SHOPIFY_API_SECRET || "benchmark-secret-key";
process.env.SHOPIFY_API_KEY = process.env.SHOPIFY_API_KEY || "benchmark-api-key";
process.env.SHOPIFY_API_SECRET = API_SECRET;
process.env.SHOPIFY_APP_URL = process.env.SHOPIFY_APP_URL || "https://benchmark.example.com";

function buildSignedProxyUrl(basePath, extraParams = {}) {
  const params = {
    shop: SHOP,
    path_prefix: "/apps/customerdashboard",
    timestamp: String(Math.floor(Date.now() / 1000)),
    ...extraParams,
  };
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("");
  const signature = crypto
    .createHmac("sha256", API_SECRET)
    .update(sorted)
    .digest("hex");

  const qs = new URLSearchParams({ ...params, signature }).toString();
  return `https://benchmark.example.com${basePath}?${qs}`;
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.ceil((p / 100) * sortedArr.length) - 1);
  return sortedArr[idx];
}

async function main() {
  const serverBuild = await import("../build/server/index.js");
  const handleRequest = createRequestHandler(serverBuild, "production");

  // 1. Cold request (Cache MISS + initial DB read + Liquid render + CSS compact)
  const coldUrl = buildSignedProxyUrl("/customerdashboard", { tab: "orders" });
  const coldStart = performance.now();
  const coldRes = await handleRequest(new Request(coldUrl, { method: "GET" }));
  const coldBody = await coldRes.text();
  const coldMs = performance.now() - coldStart;
  const rawBytes = Buffer.byteLength(coldBody, "utf8");
  const gzipBytes = zlib.gzipSync(coldBody).length;
  const coldServerTiming = coldRes.headers.get("server-timing") || "n/a";

  // 2. Warm requests across tabs (orders, details, addresses, vip-rewards)
  const tabs = ["orders", "details", "addresses", "vip-rewards"];
  const warmTimes = [];
  let lastTimingHeader = "";
  let statusOkCount = 0;

  for (let i = 0; i < RUNS; i++) {
    const tab = tabs[i % tabs.length];
    const url = buildSignedProxyUrl("/customerdashboard", { tab });
    const t0 = performance.now();
    const res = await handleRequest(new Request(url, { method: "GET" }));
    await res.text();
    const dt = performance.now() - t0;
    warmTimes.push(dt);
    if (res.status === 200) statusOkCount++;
    lastTimingHeader = res.headers.get("server-timing") || "";
  }

  // 3. Benchmark /api/portal-config
  const apiTimes = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now();
    const res = await handleRequest(
      new Request(`https://benchmark.example.com/api/portal-config?shop=${encodeURIComponent(SHOP)}`),
    );
    await res.text();
    apiTimes.push(performance.now() - t0);
  }

  const sortedWarm = [...warmTimes].sort((a, b) => a - b);
  const sortedApi = [...apiTimes].sort((a, b) => a - b);

  const report = {
    endpoint: "/customerdashboard (Signed App Proxy)",
    httpStatus: coldRes.status,
    successRate: `${statusOkCount}/${RUNS}`,
    coldMs: Number(coldMs.toFixed(2)),
    coldServerTiming,
    warmRuns: RUNS,
    p50Ms: Number(percentile(sortedWarm, 50).toFixed(2)),
    p95Ms: Number(percentile(sortedWarm, 95).toFixed(2)),
    p99Ms: Number(percentile(sortedWarm, 99).toFixed(2)),
    maxMs: Number(sortedWarm[sortedWarm.length - 1].toFixed(2)),
    warmServerTimingSample: lastTimingHeader,
    payloadRawKB: Number((rawBytes / 1024).toFixed(1)),
    payloadGzipKB: Number((gzipBytes / 1024).toFixed(1)),
    apiConfigP50Ms: Number(percentile(sortedApi, 50).toFixed(2)),
    apiConfigP95Ms: Number(percentile(sortedApi, 95).toFixed(2)),
    passesShopify1000msTarget: percentile(sortedWarm, 95) < 1000,
    passesStrict400msTarget: percentile(sortedWarm, 95) < 400,
  };

  console.log(JSON.stringify(report, null, 2));

  // Clean up synthetic benchmark shop record so dev DB stays pristine
  if (SHOP === "benchmark-test-store.myshopify.com") {
    try {
      const { PrismaClient } = await import("@prisma/client");
      const prisma = new PrismaClient();
      await prisma.portalConfig.deleteMany({ where: { shop: SHOP } });
      await prisma.$disconnect();
    } catch (e) {}
  }

  if (!report.passesShopify1000msTarget || coldRes.status !== 200) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
