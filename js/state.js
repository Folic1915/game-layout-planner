"use strict";
/* §3 状态、校验与派生数据 */
let state = null;
let occupancy = new Map();
let namesVisible = true;
let libraryView = "tag";
let rafPending = false;
let saveTimer = null;

/* 界面折叠状态：单独存，不进 state / 撤回历史 / 分享码 */
function applyUiPrefs(topCollapsed, libCollapsed) {
  document.body.classList.toggle("collapsed-topbar", !!topCollapsed);
  document.body.classList.toggle("collapsed-library", !!libCollapsed);
}
function saveUiPrefs() {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({
      topbarCollapsed: document.body.classList.contains("collapsed-topbar"),
      libraryCollapsed: document.body.classList.contains("collapsed-library")
    }));
  } catch (e) {}
}
function loadUiPrefs() {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    applyUiPrefs(p && p.topbarCollapsed, p && p.libraryCollapsed);
  } catch (e) {}
}
function afterUiLayout() {
  // 折叠改变了 canvas 的 CSS 尺寸，必须重设画布像素尺寸并重绘
  resizeCanvas();
  markDirty();
}
function setTopbarCollapsed(v) {
  document.body.classList.toggle("collapsed-topbar", !!v);
  saveUiPrefs();
  afterUiLayout();
}
function setLibraryCollapsed(v) {
  document.body.classList.toggle("collapsed-library", !!v);
  saveUiPrefs();
  afterUiLayout();
}

function normalizeBuilding(raw, suggestedSid) {
  if (!raw || typeof raw !== "object") throw new Error("建筑数据无效");
  const name = String(raw.name == null ? "" : raw.name).trim();
  if (!name) throw new Error("建筑名称不能为空");
  if (textBytes(name) > NAME_MAX_BYTES) throw new Error("建筑名称过长");
  const w = raw.w, h = raw.h, totalQty = raw.totalQty;
  if (!isInt(w) || w < 1 || w > MAX_GRID) throw new Error("建筑宽度无效");
  if (!isInt(h) || h < 1 || h > MAX_GRID) throw new Error("建筑高度无效");
  if (!isInt(totalQty) || totalQty < 0 || totalQty > MAX_QTY) throw new Error("建筑数量无效");
  const id = typeof raw.id === "string" && raw.id ? raw.id : uid();
  let sid = raw.sid;
  if (!isInt(sid) || sid < 1 || sid > MAX_BUILDINGS) {
    if (!isInt(suggestedSid) || suggestedSid < 1 || suggestedSid > MAX_BUILDINGS) throw new Error("建筑 sid 无效");
    sid = suggestedSid;
  }
  const color = isHexColor(raw.color) ? raw.color : PALETTE[0];
  return { id: id, sid: sid, name: name, w: w, h: h, totalQty: totalQty, color: color, anonymous: !!raw.anonymous };
}

function validateField(field) {
  if (!field || !isInt(field.cols) || !isInt(field.rows)) throw new Error("场地尺寸无效");
  if (field.cols < 1 || field.cols > MAX_GRID || field.rows < 1 || field.rows > MAX_GRID) throw new Error("场地尺寸超出范围");
  return { cols: field.cols, rows: field.rows };
}

function validateBuildings(list) {
  if (!Array.isArray(list)) throw new Error("建筑列表无效");
  if (list.length > MAX_BUILDINGS) throw new Error("建筑种类过多");
  const usedSids = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    if (isInt(raw.sid)) {
      if (raw.sid < 1 || raw.sid > MAX_BUILDINGS) throw new Error("建筑 sid 超出范围");
      if (usedSids.has(raw.sid)) throw new Error("存在重复建筑 sid");
      usedSids.add(raw.sid);
    }
  }
  let next = 1;
  const out = list.map(function(raw){
    while (next <= MAX_BUILDINGS && usedSids.has(next)) next++;
    const b = normalizeBuilding(raw, next <= MAX_BUILDINGS ? next : null);
    if (!isInt(raw.sid)) {
      usedSids.add(b.sid);
      next = b.sid + 1;
    }
    return b;
  });
  const ids = new Set();
  for (const b of out) {
    if (ids.has(b.id)) throw new Error("存在重复建筑 ID");
    ids.add(b.id);
  }
  return out;
}

function placementSize(b, rot) {
  if (!b) return { w: 0, h: 0 };
  return rot ? { w: b.h, h: b.w } : { w: b.w, h: b.h };
}
function anchorFromCenter(cx, cy, w, h) {
  return {
    x: cx - Math.floor((w - 1) / 2),
    y: cy - Math.floor((h - 1) / 2)
  };
}
function validatePlacements(placements, buildings, field) {
  if (!Array.isArray(placements)) throw new Error("摆放数据无效");
  if (placements.length > MAX_PLACEMENTS) throw new Error("摆放数量过多");
  const map = new Map(buildings.map(function(b){ return [b.id, b]; }));
  const out = [];
  for (const p of placements) {
    if (!p || typeof p !== "object") throw new Error("摆放数据无效");
    const b = map.get(p.buildingId);
    if (!b) throw new Error("摆放引用了不存在的建筑");
    if (!isInt(p.x) || !isInt(p.y)) throw new Error("摆放坐标无效");
    const size = placementSize(b, !!p.rot);
    if (p.x < 0 || p.y < 0 || p.x + size.w > field.cols || p.y + size.h > field.rows) throw new Error("摆放超出场地");
    out.push({ id: typeof p.id === "string" && p.id ? p.id : uid(), buildingId: p.buildingId, x: p.x, y: p.y, rot: !!p.rot });
  }
  return out;
}

function validateState(obj) {
  if (!obj || obj.format !== "farm-layout" || obj.version !== VERSION) throw new Error("本地数据格式不支持");
  const field = validateField(obj.field);
  const buildings = validateBuildings(obj.buildings);
  const placements = validatePlacements(obj.placements || [], buildings, field);
  const cam = obj.camera || {};
  const camera = {
    offsetX: Number.isFinite(cam.offsetX) ? cam.offsetX : 20,
    offsetY: Number.isFinite(cam.offsetY) ? cam.offsetY : 20,
    scale: clamp(Number.isFinite(cam.scale) ? cam.scale : DEFAULT_SCALE, MIN_SCALE, MAX_SCALE)
  };
  return {
    format: "farm-layout", version: VERSION,
    field: field, buildings: buildings, placements: placements, camera: camera,
    libraryName: normalizeLibraryName(obj.libraryName)
  };
}

function defaultState() {
  return {
    format: "farm-layout", version: VERSION,
    field: { cols: DEFAULT_LIBRARY.field.cols, rows: DEFAULT_LIBRARY.field.rows },
    buildings: DEFAULT_LIBRARY.buildings.map(function(b){ return Object.assign({}, b); }),
    placements: [],
    camera: { offsetX: 20, offsetY: 20, scale: DEFAULT_SCALE },
    libraryName: DEFAULT_LIB_NAME
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return validateState(JSON.parse(raw));
  } catch (e) {
    console.warn("本地数据读取失败，使用默认建筑库", e);
  }
  return defaultState();
}

function persistNow() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    toast("本地保存失败：" + e.message);
  }
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 200);
}

const history = [];
const future = [];
const MAX_HISTORY = 50;
function snapshotState() {
  return JSON.stringify({
    field: state.field,
    buildings: state.buildings,
    placements: state.placements,
    libraryName: state.libraryName
  });
}
function pushHistory() {
  history.push(snapshotState());
  if (history.length > MAX_HISTORY) history.shift();
  future.length = 0;
}
function restoreSnapshot(raw) {
  const curId = interaction.selectedBuildingId;
  const keepId = interaction.lastPlacedBuildingId;
  const s = JSON.parse(raw);
  state.field = s.field;
  state.buildings = s.buildings;
  state.placements = s.placements;
  state.libraryName = normalizeLibraryName(s.libraryName);
  refreshLibraryNameInput();
  interaction.selectedBuildingId = null;
  interaction.dragging = null;
  interaction.paint = null;
  interaction.selection.clear();
  interaction.marquee = null;
  interaction.batchDrag = null;
  rebuildOccupancy();
  if (curId && getBuilding(curId) && remainingOf(curId) > 0) {
    interaction.selectedBuildingId = curId;
  } else if (keepId && getBuilding(keepId) && remainingOf(keepId) > 0) {
    interaction.selectedBuildingId = keepId;
  }
  updateGridInputs();
  refreshLibrary();
  markDirty();
  scheduleSave();
}
function undo() {
  if (history.length === 0) { toast("没有可撤回的操作"); return; }
  future.push(snapshotState());
  const raw = history.pop();
  try {
    restoreSnapshot(raw);
    toast("已撤回上一步");
  } catch (e) {
    toast("撤回失败：" + e.message);
  }
}
function redo() {
  if (future.length === 0) { toast("没有可恢复的操作"); return; }
  history.push(snapshotState());
  if (history.length > MAX_HISTORY) history.shift();
  const raw = future.pop();
  try {
    restoreSnapshot(raw);
    toast("已恢复上一步");
  } catch (e) {
    toast("恢复失败：" + e.message);
  }
}

function rebuildOccupancy() {
  const cols = state.field.cols;
  occupancy = new Map();
  for (let i = 0; i < state.placements.length; i++) {
    const p = state.placements[i];
    const b = getBuilding(p.buildingId);
    if (!b) continue;
    const size = placementSize(b, p.rot);
    for (let yy = p.y; yy < p.y + size.h; yy++) {
      for (let xx = p.x; xx < p.x + size.w; xx++) {
        if (xx < 0 || yy < 0 || xx >= cols || yy >= state.field.rows) continue;
        const key = yy * cols + xx;
        let arr = occupancy.get(key);
        if (!arr) { arr = []; occupancy.set(key, arr); }
        arr.push(i);
      }
    }
  }
}

function getBuilding(id) {
  return state.buildings.find(function(b){ return b.id === id; }) || null;
}
function remainingOf(id) {
  const b = getBuilding(id);
  if (!b) return 0;
  let used = 0;
  for (const p of state.placements) if (p.buildingId === id) used++;
  return b.totalQty - used;
}
function placementAt(x, y) {
  if (x < 0 || y < 0 || x >= state.field.cols || y >= state.field.rows) return null;
  const arr = occupancy.get(y * state.field.cols + x);
  if (!arr || arr.length === 0) return null;
  return state.placements[arr[arr.length - 1]] || null;
}
function findAnchorPlacement(buildingId, x, y) {
  for (let i = state.placements.length - 1; i >= 0; i--) {
    const p = state.placements[i];
    if (p.buildingId === buildingId && p.x === x && p.y === y) return p;
  }
  return null;
}
function placeError(buildingId, x, y, ignoreId, rot) {
  const b = getBuilding(buildingId);
  if (!b) return "建筑不存在";
  if (!isInt(x) || !isInt(y)) return "坐标无效";
  const size = placementSize(b, !!rot);
  if (x < 0 || y < 0 || x + size.w > state.field.cols || y + size.h > state.field.rows) return "超出场地边界";
  let used = 0;
  for (const p of state.placements) if (p.buildingId === buildingId && p.id !== ignoreId) used++;
  if (used >= b.totalQty) return "可用数量不足";
  return null;
}

