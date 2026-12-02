import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const distDir = path.join(root, "app/dist");
const assetsDir = path.join(distDir, "assets");
const publicDir = path.join(root, "app/public");

// Performance budgets (gzipped JS/CSS & raw static images) tuned for Kenyan 4G/mid-range Android devices.
const BUDGETS = {
  maxEntryJsGzipKb: 160,
  maxSingleJsChunkGzipKb: 195,
  maxTotalCssGzipKb: 65,
  maxPublicImageKb: 350,
};

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const failures = [];
const summary = {
  entryJsGzipKb: 0,
  largestJsChunk: { name: "", gzipKb: 0 },
  totalCssGzipKb: 0,
  largestImage: { name: "", rawKb: 0 },
};

if (!fs.existsSync(assetsDir)) {
  console.error(`Missing build output at ${assetsDir}. Run "npm run build" first.`);
  process.exit(1);
}

const assetFiles = walkFiles(assetsDir);
for (const file of assetFiles) {
  const name = path.basename(file);
  const buf = fs.readFileSync(file);
  const gzipKb = Math.round((zlib.gzipSync(buf).byteLength / 1024) * 10) / 10;

  if (name.endsWith(".js")) {
    if (gzipKb > summary.largestJsChunk.gzipKb) {
      summary.largestJsChunk = { name, gzipKb };
    }
    if (/^(?:index|main|bootstrap)-.+\.js$/.test(name)) {
      summary.entryJsGzipKb = Math.round((summary.entryJsGzipKb + gzipKb) * 10) / 10;
    }
    if (gzipKb > BUDGETS.maxSingleJsChunkGzipKb) {
      failures.push(`JS chunk ${name} is ${gzipKb} KB gzip (budget <= ${BUDGETS.maxSingleJsChunkGzipKb} KB)`);
    }
  } else if (name.endsWith(".css")) {
    summary.totalCssGzipKb = Math.round((summary.totalCssGzipKb + gzipKb) * 10) / 10;
  }
}

if (summary.entryJsGzipKb > BUDGETS.maxEntryJsGzipKb) {
  failures.push(`Entry JS total is ${summary.entryJsGzipKb} KB gzip (budget <= ${BUDGETS.maxEntryJsGzipKb} KB)`);
}
if (summary.totalCssGzipKb > BUDGETS.maxTotalCssGzipKb) {
  failures.push(`Total CSS is ${summary.totalCssGzipKb} KB gzip (budget <= ${BUDGETS.maxTotalCssGzipKb} KB)`);
}

for (const file of walkFiles(publicDir)) {
  if (!/\.(?:png|jpe?g|webp|avif|gif)$/i.test(file)) continue;
  const rawKb = Math.round((fs.statSync(file).size / 1024) * 10) / 10;
  const rel = path.relative(publicDir, file).replace(/\\/g, "/");
  if (rawKb > summary.largestImage.rawKb) {
    summary.largestImage = { name: rel, rawKb };
  }
  if (rawKb > BUDGETS.maxPublicImageKb) {
    failures.push(`Public image ${rel} is ${rawKb} KB (budget <= ${BUDGETS.maxPublicImageKb} KB)`);
  }
}

console.log(JSON.stringify({ performanceBudgets: failures.length ? "failed" : "passed", budgets: BUDGETS, measured: summary, failures }));
if (failures.length > 0) process.exit(1);
