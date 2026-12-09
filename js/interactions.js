"use strict";
/* §8 放置、移动、删除与场地尺寸 */
function addPlacementRaw(buildingId, x, y, rot) {
  if (placeError(buildingId, x, y, null, rot)) return null;
  const id = uid();
  state.placements.push({ id: id, buildingId: buildingId, x: x, y: y, rot: !!rot });
  interaction.lastPlacedBuildingId = buildingId;
  rebuildOccupancy();
  return id;
}
function clearFocusIfDepleted(buildingId) {
  if (interaction.selectedBuildingId === buildingId && remainingOf(buildingId) <= 0) {
    interaction.selectedBuildingId = null;
  }
}
function removePlacementRaw(id) {
  const idx = state.placements.findIndex(function(p){ return p.id === id; });
  if (idx < 0) return false;
  state.placements.splice(idx, 1);
  rebuildOccupancy();
  return true;
}
function tryPlace(buildingId, x, y, rot) {
  const err = placeError(buildingId, x, y, null, rot);
  if (err) { toast("不能放置：" + err); markDirty(); return null; }
  pushHistory();
  const id = addPlacementRaw(buildingId, x, y, rot);
  clearFocusIfDepleted(buildingId);
  refreshLibrary();
  markDirty();
  scheduleSave();
  return id;
}
function tryMove(placementId, x, y, rot) {
  const p = state.placements.find(function(q){ return q.id === placementId; });
  if (!p) return false;
  const nextRot = rot == null ? !!p.rot : !!rot;
  if (p.x === x && p.y === y && p.rot === nextRot) return true;
  const err = placeError(p.buildingId, x, y, placementId, nextRot);
  if (err) { toast("不能移动：" + err); markDirty(); return false; }
  pushHistory();
  p.x = x; p.y = y; p.rot = nextRot;
  rebuildOccupancy();
  markDirty();
  scheduleSave();
  return true;
}
function deletePlacement(id) {
  if (!state.placements.some(function(p){ return p.id === id; })) return;
  pushHistory();
  removePlacementRaw(id);
  refreshLibrary();
  markDirty();
  scheduleSave();
  toast("已移除建筑");
}
function deleteSelectedPlacements() {
  if (!interaction.selection.size) return;
  const ids = new Set(interaction.selection);
  const next = state.placements.filter(function(p){ return !ids.has(p.id); });
  const removed = state.placements.length - next.length;
  if (!removed) return;
  pushHistory();
  state.placements = next;
  interaction.selection.clear();
  interaction.batchDrag = null;
  interaction.marquee = null;
  rebuildOccupancy();
  refreshLibrary();
  markDirty();
  scheduleSave();
  toast("已批量删除 " + removed + " 个建筑");
}
function updateHoverFromClient(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  interaction.hoverCell = screenToCell(clientX - r.left, clientY - r.top);
}
function isOverCanvas(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

function batchMoveError(base, dx, dy, ids) {
  const idSet = ids instanceof Set ? ids : new Set(ids);
  const cols = state.field.cols, rows = state.field.rows;
  for (const it of base) {
    const p = state.placements.find(function(q){ return q.id === it.id; });
    if (!p) continue;
    const b = getBuilding(p.buildingId);
    if (!b) continue;
    const size = placementSize(b, p.rot);
    const nx = it.x + dx, ny = it.y + dy;
    if (nx < 0 || ny < 0 || nx + size.w > cols || ny + size.h > rows) return "超出场地边界";
    for (let yy = ny; yy < ny + size.h; yy++) {
      for (let xx = nx; xx < nx + size.w; xx++) {
        const arr = occupancy.get(yy * cols + xx);
        if (!arr) continue;
        for (const idx of arr) {
          const q = state.placements[idx];
          if (q && !idSet.has(q.id)) return "位置被其他建筑占用";
        }
      }
    }
  }
  return null;
}
function refreshRotateBtn() {
  const btn = document.getElementById("rotateBtn");
  if (btn) btn.classList.toggle("mode-active", interaction.rotatePreview);
}
function placementCenterCell(p) {
  const size = placementSize(getBuilding(p.buildingId), !!p.rot);
  return {
    x: p.x + Math.floor((size.w - 1) / 2),
    y: p.y + Math.floor((size.h - 1) / 2)
  };
}
function rotateDraggedPlacement() {
  const d = interaction.dragging;
  if (!d || d.source !== "field" || !d.placementId) return;
  const p = state.placements.find(function(q){ return q.id === d.placementId; });
  if (!p) return;
  const b = getBuilding(p.buildingId);
  if (!b) return;
  const curRot = d.rotPreview != null ? d.rotPreview : !!p.rot;
  const nextRot = !curRot;
  const oldSize = placementSize(b, curRot);
  const size = placementSize(b, nextRot);
  const anchor = interaction.hoverCell || { x: p.x, y: p.y };
  const center = {
    x: anchor.x + Math.floor((oldSize.w - 1) / 2),
    y: anchor.y + Math.floor((oldSize.h - 1) / 2)
  };
  const na = anchorFromCenter(center.x, center.y, size.w, size.h);
  const mouseX = anchor.x + d.offX, mouseY = anchor.y + d.offY;
  d.rotPreview = nextRot;
  d.offX = mouseX - na.x;
  d.offY = mouseY - na.y;
  interaction.hoverCell = na;
  markDirty();
  toast(nextRot ? "已旋转，松手放下" : "已还原，松手放下");
}
function toggleRotate() {
  if (interaction.mode === "delete") { toast("删除模式下不能旋转"); return; }
  if (interaction.batchMode) { toast("批量模式不支持旋转，请拖拽单个建筑后按 R"); return; }
  if (interaction.dragging && interaction.dragging.source === "field") { rotateDraggedPlacement(); return; }
  if (!interaction.selectedBuildingId) { toast("先在右侧选一个建筑"); return; }
  interaction.rotatePreview = !interaction.rotatePreview;
  refreshRotateBtn();
  markDirty();
  toast(interaction.rotatePreview ? "已旋转：点一下场地放下建筑" : "已还原");
}
function setBatchMode(active) {
  interaction.batchMode = active;
  if (active && interaction.rotatePreview) { interaction.rotatePreview = false; refreshRotateBtn(); }
  if (active) {
    if (interaction.mode === "delete") setDeleteMode(false);
    interaction.selectedBuildingId = null;
    interaction.dragging = null;
    cancelPaint();
  } else {
    interaction.selection.clear();
    interaction.marquee = null;
    interaction.batchDrag = null;
  }
  const btn = document.getElementById("batchModeBtn");
  btn.classList.toggle("toggle-active", active);
  refreshLibrary();
  markDirty();
}
function beginPaint(mode, cell, buildingId, startAnchorId) {
  // 删除松手才提交，历史在 endPaint 按需记录；放置起手即改动，先存快照
  if (mode !== "delete") pushHistory();
  const paint = {
    mode: mode, buildingId: buildingId,
    startX: cell.x, startY: cell.y,
    axis: null, moved: false,
    added: [], removed: 0, warned: false,
    basePlacements: mode === "delete" ? state.placements.map(function(p){ return Object.assign({}, p); }) : null,
    deleteIds: new Set()
  };
  interaction.paint = paint;
  if (mode === "place") {
    const size = placementSize(getBuilding(buildingId), false);
    const a = anchorFromCenter(cell.x, cell.y, size.w, size.h);
    const id = addPlacementRaw(buildingId, a.x, a.y, false);
    if (id) paint.added.push(id);
  } else if (mode === "delete") {
    // 起手按在任意覆盖格都算，只做预览，删除在 endPaint 提交
    paint.startAnchorId = startAnchorId || null;
    if (paint.startAnchorId) {
      paint.deleteIds.add(paint.startAnchorId);
      paint.removed = 1;
    }
  }
  markDirty();
}
function deleteChain(cell) {
  const paint = interaction.paint;
  const dx = cell.x - paint.startX, dy = cell.y - paint.startY;
  const startId = paint.startAnchorId;
  // 锁轴 1 格即生效；未多删前允许随鼠标改主轴
  const dominant = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
  const dominantDist = Math.max(Math.abs(dx), Math.abs(dy));
  if (!paint.axis) {
    if (dominantDist >= 1) paint.axis = dominant;
  } else if (paint.deleteIds.size <= 1 && dominantDist >= 1 && dominant !== paint.axis) {
    paint.axis = dominant;
  }
  paint.moved = paint.axis !== null;
  if (!paint.axis) return startId ? [startId] : [];
  const t = paint.axis === "x" ? dx : dy;
  // 从别处拉回首格：仍把起点算进删除链，不再严格判为“全部不删”
  if (t === 0) return startId ? [startId] : [];
  const startP = startId && paint.basePlacements
    ? paint.basePlacements.find(function(q){ return q.id === startId; }) : null;
  if (!startP) return [];
  const b = getBuilding(paint.buildingId);
  if (!b) return [startP.id];
  // 沿拖轴找紧挨的同类建筑：边界相接且垂直方向有重叠才连续，空隙/异类/跨行列即停
  const dir = t > 0 ? 1 : -1;
  const ids = [startP.id];
  let cur = startP;
  const pointerT = paint.axis === "x" ? cell.x : cell.y;
  for (let step = 0; step < paint.basePlacements.length; step++) {
    const curSize = placementSize(b, cur.rot);
    let next = null;
    for (const q of paint.basePlacements) {
      if (q.buildingId !== paint.buildingId || ids.indexOf(q.id) >= 0) continue;
      const qSize = placementSize(b, q.rot);
      if (paint.axis === "x") {
        const adjacent = dir > 0 ? q.x === cur.x + curSize.w : q.x + qSize.w === cur.x;
        if (adjacent && q.y < cur.y + curSize.h && q.y + qSize.h > cur.y) { next = q; break; }
      } else {
        const adjacent = dir > 0 ? q.y === cur.y + curSize.h : q.y + qSize.h === cur.y;
        if (adjacent && q.x < cur.x + curSize.w && q.x + qSize.w > cur.x) { next = q; break; }
      }
    }
    if (!next) break;
    // 扫到下一建筑的近边缘即纳入，回拖自然缩短链
    const qSize = placementSize(b, next.rot);
    const nearEdge = paint.axis === "x"
      ? (dir > 0 ? next.x : next.x + qSize.w - 1)
      : (dir > 0 ? next.y : next.y + qSize.h - 1);
    const reached = dir > 0 ? pointerT >= nearEdge : pointerT <= nearEdge;
    if (!reached) break;
    ids.push(next.id);
    cur = next;
  }
  return ids;
}
function paintStepIndex(cell) {
  const paint = interaction.paint;
  const b = getBuilding(paint.buildingId);
  const stepSize = b ? (paint.axis === "x" ? b.w : b.h) : 1;
  const t = paint.axis === "x" ? cell.x - paint.startX : cell.y - paint.startY;
  return t >= 0 ? Math.floor(t / stepSize) : Math.ceil(t / stepSize);
}
function paintSteps(cell) {
  const paint = interaction.paint;
  const dx = cell.x - paint.startX;
  const dy = cell.y - paint.startY;
  if (!paint.axis && (Math.abs(dx) >= 1 || Math.abs(dy) >= 1)) paint.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
  paint.moved = paint.axis !== null;
  if (!paint.axis) return [];
  const n = paintStepIndex(cell);
  const min = Math.min(0, n), max = Math.max(0, n);
  const steps = [];
  for (let k = min; k <= max; k++) steps.push(k);
  return steps;
}
function updatePaint(cell) {
  const paint = interaction.paint;
  if (!paint) return;
  if (paint.mode === "delete") {
  // 拖拽期间只更新预览，不改 state.placements，松手提交
    const chain = deleteChain(cell);
    paint.deleteIds = new Set(chain);
    paint.removed = chain.length;
    markDirty();
    return;
  }
  const steps = paintSteps(cell);
  if (!paint.axis) return;
  if (paint.mode === "place") {
    const b = getBuilding(paint.buildingId);
    const size = placementSize(b, false);
    const stepSize = b ? (paint.axis === "x" ? size.w : size.h) : 1;
    const desired = new Set(steps);
    for (let i = paint.added.length - 1; i >= 0; i--) {
      const p = state.placements.find(function(q){ return q.id === paint.added[i]; });
      if (!p) { paint.added.splice(i, 1); continue; }
      const step = Math.round((paint.axis === "x" ? p.x - paint.startX : p.y - paint.startY) / stepSize);
      if (!desired.has(step)) {
        removePlacementRaw(p.id);
        paint.added.splice(i, 1);
      }
    }
    for (const k of steps) {
      const cx = paint.axis === "x" ? paint.startX + k * stepSize : paint.startX;
      const cy = paint.axis === "y" ? paint.startY + k * stepSize : paint.startY;
      const a = anchorFromCenter(cx, cy, size.w, size.h);
      if (findAnchorPlacement(paint.buildingId, a.x, a.y)) continue;
      const id = addPlacementRaw(paint.buildingId, a.x, a.y, false);
      if (id) paint.added.push(id);
      else if (!paint.warned) { paint.warned = true; toast("可用数量不足，已停止继续放置"); }
    }
  }
  refreshLibrary();
  markDirty();
}
function cancelPaint() {
  const paint = interaction.paint;
  if (!paint) return;
  if (paint.mode === "delete") {
    // 删除是松手提交，取消时直接丢弃预览
    interaction.paint = null;
    markDirty();
    return;
  }
  endPaint();
}
function endPaint() {
  const paint = interaction.paint;
  if (!paint) return;
  interaction.paint = null;
  if (paint.mode === "delete") {
    if (paint.deleteIds.size) {
      pushHistory();
      state.placements = paint.basePlacements.filter(function(p){ return !paint.deleteIds.has(p.id); });
      rebuildOccupancy();
      refreshLibrary();
      scheduleSave();
      markDirty();
      if (paint.removed > 1) toast("已批量删除 " + paint.removed + " 个建筑");
    }
    return;
  }
  if (paint.mode === "place") clearFocusIfDepleted(paint.buildingId);
  refreshLibrary();
  scheduleSave();
  markDirty();
  if (paint.mode === "place" && paint.added.length > 1) toast("已连续放置 " + paint.added.length + " 个");
}

function applyGridSize() {
  const cols = Number(document.getElementById("gridW").value);
  const rows = Number(document.getElementById("gridH").value);
  if (!isInt(cols) || !isInt(rows) || cols < 1 || cols > MAX_GRID || rows < 1 || rows > MAX_GRID) {
    toast("请输入 1 到 " + MAX_GRID + " 之间的场地尺寸");
    updateGridInputs();
    return;
  }
  if (cols === state.field.cols && rows === state.field.rows) return;
  pushHistory();
  let removed = 0;
  state.placements = state.placements.filter(function(p){
    const b = getBuilding(p.buildingId);
    if (!b || p.x + b.w > cols || p.y + b.h > rows) { removed++; return false; }
    return true;
  });
  state.field = { cols: cols, rows: rows };
  rebuildOccupancy();
  refreshLibrary();
  markDirty();
  scheduleSave();
  toast(removed ? "场地已更新，移除 " + removed + " 个越界建筑" : "场地已更新");
}
function updateGridInputs() {
  document.getElementById("gridW").value = String(state.field.cols);
  document.getElementById("gridH").value = String(state.field.rows);
}

