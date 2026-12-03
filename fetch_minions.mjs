// Node.js (v18+) で実行して data/minions.json を生成・マージ更新するスクリプト
// 使い方(Node.js): node fetch_minions.mjs

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const OUTPUT_PATH = "data/minions.json";

const res = await fetch("https://ffxivcollect.com/api/minions?limit=1000");
if (!res.ok) {
  throw new Error(`Failed to fetch minions: ${res.status} ${res.statusText}`);
}
const data = await res.json();
const items = Array.isArray(data) ? data : (data.results || []);

function makeSlug(nameEn, id) {
  const slug = String(nameEn || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `minion-${id}`;
}

function normalizeIconUrl(m) {
  const rawUrl = m.icon || m.image || "";
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  if (trimmed.startsWith("//")) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith("/")) {
    return `https://ffxivcollect.com${trimmed}`;
  }
  return trimmed;
}

function mapSourceType(sources = []) {
  if (!sources.length) return "その他";
  const t = String(sources[0].type || "").toLowerCase();
  if (t.includes("quest")) return "クエスト";
  if (t.includes("dungeon") || t.includes("trial") || t.includes("raid") || t.includes("instance")) return "ID・コンテンツ";
  if (t.includes("craft")) return "クラフト・採集";
  if (t.includes("achievement") || t.includes("mgp") || t.includes("shop") || t.includes("vendor") || t.includes("faux") || t.includes("cowrie")) return "交換・ショップ";
  if (t.includes("venture") || t.includes("treasure") || t.includes("map")) return "リテイナー・地図";
  if (t.includes("event") || t.includes("seasonal")) return "シーズナル";
  if (t.includes("store") || t.includes("mog") || t.includes("promo")) return "オンラインストア・特典";
  return sources[0].type || "その他";
}

function formatSourceDetail(sources = [], tradeable = false, patch = "") {
  const parts = sources.map(s => {
    if (s.type && s.text) return `[${s.type}] ${s.text}`;
    return s.text || s.type || "";
  }).filter(Boolean);
  if (patch) parts.push(`Patch ${patch}`);
  let detail = parts.length ? parts.join(" / ") : "入手条件未設定";
  if (tradeable) detail += "（マーケット取引可）";
  return detail;
}

async function loadExistingMinions(filePath = OUTPUT_PATH) {
  try {
    const raw = await readFile(filePath, "utf8");
    if (!raw || !raw.trim()) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function mergeRecord(existing, fetched) {
  if (!existing) return fetched;

  return {
    ...existing,
    id: existing.id || fetched.id,
    // 既存側に値があれば優先し、空ならAPI側の値を入れる
    name: existing.name || fetched.name,
    icon: existing.icon || fetched.icon || "",
    sourceType: existing.sourceType || existing.category || fetched.sourceType,
    sourceDetail: existing.sourceDetail || existing.source || fetched.sourceDetail,
    // tradeable は真偽値なので既存で明示されている場合は維持し、未定義ならAPI側の値を使う
    tradeable: typeof existing.tradeable === "boolean" ? existing.tradeable : fetched.tradeable
  };
}

const existingList = await loadExistingMinions(OUTPUT_PATH);
const existingMap = new Map(existingList.map(item => [item.id, item]));

const fetchedList = items.map(m => ({
  id: makeSlug(m.name_en, m.id),
  name: m.name_ja || m.name_en || "",
  icon: normalizeIconUrl(m),
  sourceType: mapSourceType(m.sources),
  sourceDetail: formatSourceDetail(m.sources, Boolean(m.tradeable), m.patch),
  tradeable: Boolean(m.tradeable)
}));

const mergedList = fetchedList.map(fetched => mergeRecord(existingMap.get(fetched.id), fetched));

// もしAPI側にはまだ載っていない完全手入力データがあれば末尾に残す場合
const fetchedIdSet = new Set(fetchedList.map(item => item.id));
for (const existing of existingList) {
  if (!fetchedIdSet.has(existing.id)) {
    mergedList.push(existing);
  }
}

await mkdir(dirname(OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, `${JSON.stringify(mergedList, null, 2)}\n`, "utf8");
console.log(`Updated ${OUTPUT_PATH} (${mergedList.length} minions)`);
