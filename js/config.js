"use strict";

/* §1 常量与默认建筑库 */
const STORAGE_KEY = "farmLayout.state.v1";
const UI_KEY = "farmLayout.ui.v1";
const VERSION = 2;
const SHARE_VERSION = 3;
const SHARE_TYPE_LIBRARY = 1;
const SHARE_TYPE_CANVAS = 2;
const DEFAULT_LIB_NAME = "建筑库";
const LIB_NAME_MAX_CHARS = 6;
const LIB_NAME_MAX_BYTES = 32;
const MAX_RUN_RECORDS = 10000;
const MAX_STEP = 200;
const MAX_GRID = 200;
const MAX_BUILDINGS = 200;
const MAX_PLACEMENTS = 10000;
const MAX_QTY = 9999;
const NAME_MAX_BYTES = 64;
const MAX_CODE_CHARS = 200000;
const MAX_SHOT_SIDE = 8192;
const MAX_SHOT_PIXELS = 30000000;
const BASE_CELL = 12;
const MIN_SCALE = 1;
const MAX_SCALE = 64;
const DEFAULT_SCALE = BASE_CELL;

const DEFAULT_LIBRARY = {
  field: { cols: 100, rows: 100 },
  buildings: [
    { id: "furnace", sid: 1, name: "熔炉",   w: 2, h: 2, totalQty: 8, color: "#c86b3c" },
    { id: "smith",   sid: 2, name: "铁匠铺", w: 4, h: 3, totalQty: 2, color: "#5a8fc0" }
  ]
};

const PALETTE = ["#c86b3c","#5a8fc0","#6b9e58","#a56bc0","#c0a44e","#4fa3a3","#b45f7a","#6c7a89"];

/* §2 通用工具 */
let uidCounter = 0;
function uid() {
  try { if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID(); } catch (e) {}
  uidCounter += 1;
  return "id-" + Date.now().toString(36) + "-" + uidCounter.toString(36);
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function isInt(v) { return typeof v === "number" && Number.isFinite(v) && Math.floor(v) === v; }
function isHexColor(s) { return typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s); }
function textBytes(s) { return new TextEncoder().encode(String(s)).length; }
function normalizeLibraryName(v) {
  let s = String(v == null ? "" : v).trim();
  if (!s) return DEFAULT_LIB_NAME;
  s = Array.from(s).slice(0, LIB_NAME_MAX_CHARS).join("").trim();
  return s || DEFAULT_LIB_NAME;
}
function safeFilePart(name) {
  let s = String(name == null ? "" : name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/^[. ]+|[. ]+$/g, "")
    .trim();
  return s || DEFAULT_LIB_NAME;
}
function hexToRgb(hex) {
  if (!isHexColor(hex)) hex = "#888888";
  return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)];
}
function rgbToHex(r,g,b) {
  return "#" + [r,g,b].map(function(v){ return clamp(v,0,255).toString(16).padStart(2,"0"); }).join("");
}
function contrastText(hex) {
  const c = hexToRgb(hex);
  const lum = (0.299*c[0] + 0.587*c[1] + 0.114*c[2]) / 255;
  return lum > 0.6 ? "#111827" : "#ffffff";
}
let toastTimer = null;
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.classList.remove("show"); }, 2400);
}

