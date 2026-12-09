"use strict";
/* §10 事件绑定 */
function setDeleteMode(active) {
  if (active && interaction.batchMode) setBatchMode(false);
  interaction.mode = active ? "delete" : "normal";
  if (active) interaction.selectedBuildingId = null;
  const btn = document.getElementById("deleteModeBtn");
  btn.classList.toggle("mode-active", active);
  refreshLibrary();
  markDirty();
}
document.getElementById("deleteModeBtn").addEventListener("click", function(){
  setDeleteMode(interaction.mode !== "delete");
  if (interaction.mode === "delete") toast("删除模式：点击删除，拖拉可批量删除同一行/列中紧挨着的同类建筑");
});
document.getElementById("batchModeBtn").addEventListener("click", function(){
  setBatchMode(!interaction.batchMode);
  if (interaction.batchMode) toast("批量模式：框选建筑，拖动可整体移动");
});
function refreshLibraryNameInput() {
  const el = document.getElementById("libraryNameInput");
  if (el) el.value = state.libraryName;
}
function setLibraryView(view) {
  libraryView = view;
  document.getElementById("viewTag").classList.toggle("toggle-active", view === "tag");
  document.getElementById("viewIcon").classList.toggle("toggle-active", view === "icon");
  document.getElementById("viewList").classList.toggle("toggle-active", view === "list");
  refreshLibrary();
}
document.getElementById("aboutBtn").addEventListener("click", openAboutModal);
document.getElementById("topbarCollapseBtn").addEventListener("click", function(){ setTopbarCollapsed(true); });
document.getElementById("topbarExpandHandle").addEventListener("click", function(){ setTopbarCollapsed(false); });
document.getElementById("libraryCollapseBtn").addEventListener("click", function(){ setLibraryCollapsed(true); });
document.getElementById("libraryExpandHandle").addEventListener("click", function(){ setLibraryCollapsed(false); });
document.getElementById("libraryNameInput").addEventListener("input", function(){
  // 实时截断到 6 个字（按字符计，不是 UTF-16 单元），并回写，避免界面与保存值不一致
  const limited = Array.from(this.value).slice(0, LIB_NAME_MAX_CHARS).join("");
  if (limited !== this.value) this.value = limited;
});
document.getElementById("libraryNameInput").addEventListener("change", function(){
  const next = normalizeLibraryName(this.value);
  if (next !== state.libraryName) {
    pushHistory();
    state.libraryName = next;
    scheduleSave();
    markDirty();
    toast("建筑库名称已保存为「" + next + "」");
  }
  this.value = next;
});
document.getElementById("viewTag").addEventListener("click", function(){ setLibraryView("tag"); });
document.getElementById("viewIcon").addEventListener("click", function(){ setLibraryView("icon"); });
document.getElementById("viewList").addEventListener("click", function(){ setLibraryView("list"); });
document.getElementById("undoBtn").addEventListener("click", undo);
document.getElementById("redoBtn").addEventListener("click", redo);
document.getElementById("rotateBtn").addEventListener("click", toggleRotate);
document.getElementById("clearAllBtn").addEventListener("click", openClearAllModal);
document.getElementById("showNamesBtn").addEventListener("click", function(){
  namesVisible = !namesVisible;
  this.classList.toggle("toggle-active", namesVisible);
  this.textContent = namesVisible ? "隐藏名字" : "显示名字";
  markDirty();
});
document.getElementById("applyGrid").addEventListener("click", applyGridSize);
document.getElementById("gridW").addEventListener("keydown", function(e){ if (e.key === "Enter") applyGridSize(); });
document.getElementById("gridH").addEventListener("keydown", function(e){ if (e.key === "Enter") applyGridSize(); });
document.getElementById("fitView").addEventListener("click", fitView);
document.getElementById("actualSize").addEventListener("click", function(){ state.camera.scale = BASE_CELL; scheduleSave(); markDirty(); });
document.getElementById("resetView").addEventListener("click", resetView);
document.getElementById("resetBtn").addEventListener("click", openResetModal);
document.getElementById("screenshotBtn").addEventListener("click", screenshot);
document.getElementById("screenshotBtn").addEventListener("mouseenter", function(){
  const tip = document.getElementById("screenshotTip");
  const p = screenshotPlan();
  tip.replaceChildren();
  const line1 = document.createElement("div");
  line1.    textContent = "按当前缩放率（" + Math.round(p.curScale / BASE_CELL * 100) + "%）截整张地图";
  const line2 = document.createElement("div");
  line2.textContent = "截图时预计占用内存 " + (p.bytes / 1048576).toFixed(1) + " MB";
  if (p.downscaled) line2.className = "warn";
  tip.append(line1, line2);
  const anonCount = state.buildings.filter(function(b){ return b.anonymous; }).length;
  if (anonCount) {
    const anonLine = document.createElement("div");
    anonLine.textContent = "有 " + anonCount + " 种建筑设为匿名，截图里不显示它们的名字。";
    tip.append(anonLine);
  }
  if (!namesVisible) {
    const namesLine = document.createElement("div");
    namesLine.textContent = "当前“隐藏名字”已开启，截图里所有建筑都不显示名字。";
    tip.append(namesLine);
  }
  if (p.downscaled) {
    const line3 = document.createElement("div");
    line3.className = "warn";
    line3.textContent = "超过浏览器限制，已自动降到 " +
      Math.round(p.scale / BASE_CELL * 100) + "% 清晰度";
    tip.append(line3);
  }
});
document.getElementById("shareBtn").addEventListener("click", openShareModal);
document.getElementById("importShareBtn").addEventListener("click", openImportShareModal);
document.getElementById("addBuilding").addEventListener("click", function(){ showBuildingModal(null, function(){}); });

canvas.addEventListener("contextmenu", function(e){ e.preventDefault(); });
canvas.addEventListener("wheel", function(e){
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });

canvas.addEventListener("pointerdown", function(e){
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  activePointers.set(e.pointerId, { x: sx, y: sy });
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    interaction.pinch = {
      lastDist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
      lastCx: (pts[0].x + pts[1].x) / 2,
      lastCy: (pts[0].y + pts[1].y) / 2
    };
    if (interaction.paint) endPaint();
    interaction.dragging = null;
    interaction.panning = false;
    return;
  }
  if (e.button === 1 || interaction.spaceHeld) {
    interaction.panning = true;
    interaction.panLastX = sx; interaction.panLastY = sy;
    return;
  }
  if (e.button !== 0) return;
  const cell = screenToCell(sx, sy);
  const outside = cell.x < 0 || cell.y < 0 || cell.x >= state.field.cols || cell.y >= state.field.rows;
  if (outside) {
    interaction.panning = true;
    interaction.panLastX = sx; interaction.panLastY = sy;
    return;
  }
  if (interaction.batchMode) {
    const hit = placementAt(cell.x, cell.y);
    if (hit) {
      if (e.shiftKey) {
        if (interaction.selection.has(hit.id)) interaction.selection.delete(hit.id);
        else interaction.selection.add(hit.id);
        markDirty(); return;
      }
      if (!interaction.selection.has(hit.id)) {
        interaction.selection.clear();
        interaction.selection.add(hit.id);
      }
      interaction.batchDrag = {
        startCell: { x: cell.x, y: cell.y },
        dx: 0, dy: 0,
        base: Array.from(interaction.selection).map(function(id){
          const p = state.placements.find(function(q){ return q.id === id; });
          return p ? { id: id, x: p.x, y: p.y } : null;
        }).filter(Boolean)
      };
      markDirty(); return;
    }
    interaction.selection.clear();
    interaction.marquee = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y };
    markDirty(); return;
  }
  if (interaction.mode === "delete") {
    const hit = placementAt(cell.x, cell.y);
    if (hit) beginPaint("delete", { x: cell.x, y: cell.y }, hit.buildingId, hit.id);
    return;
  }
  const hit = placementAt(cell.x, cell.y);
  if (hit) {
    interaction.dragging = {
      buildingId: hit.buildingId,
      source: "field",
      placementId: hit.id,
      offX: cell.x - hit.x,
      offY: cell.y - hit.y,
      rotPreview: !!hit.rot
    };
    interaction.hoverCell = { x: hit.x, y: hit.y };
    markDirty();
    return;
  }
  if (interaction.selectedBuildingId) {
    if (interaction.rotatePreview) {
      const size = placementSize(getBuilding(interaction.selectedBuildingId), true);
      const a = anchorFromCenter(cell.x, cell.y, size.w, size.h);
      tryPlace(interaction.selectedBuildingId, a.x, a.y, true);
      interaction.rotatePreview = false;
      refreshRotateBtn();
      markDirty();
    } else {
      beginPaint("place", cell, interaction.selectedBuildingId);
    }
    return;
  }
  // 空白处按住拖动可平移画面（已选建筑时上面的分支优先，仍为放置）
  interaction.panning = true;
  interaction.panLastX = sx; interaction.panLastY = sy;
  return;
});

canvas.addEventListener("pointermove", function(e){
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: sx, y: sy });
  if (interaction.pinch && activePointers.size >= 2) {
    const pts = Array.from(activePointers.values()).slice(0, 2);
    const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
    const cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
    zoomAt(cx, cy, dist / interaction.pinch.lastDist);
    state.camera.offsetX += cx - interaction.pinch.lastCx;
    state.camera.offsetY += cy - interaction.pinch.lastCy;
    interaction.pinch.lastDist = dist;
    interaction.pinch.lastCx = cx; interaction.pinch.lastCy = cy;
    markDirty();
    return;
  }
  if (interaction.marquee) {
    const cell = screenToCell(sx, sy);
    interaction.marquee.x1 = clamp(cell.x, 0, state.field.cols);
    interaction.marquee.y1 = clamp(cell.y, 0, state.field.rows);
    interaction.hoverCell = cell;
    markDirty(); return;
  }
  if (interaction.batchDrag) {
    const cell = screenToCell(sx, sy);
    interaction.batchDrag.dx = cell.x - interaction.batchDrag.startCell.x;
    interaction.batchDrag.dy = cell.y - interaction.batchDrag.startCell.y;
    interaction.hoverCell = cell;
    markDirty(); return;
  }
  if (interaction.paint) {
    const cell = screenToCell(sx, sy);
    interaction.hoverCell = cell;
    updatePaint(cell);
    return;
  }
  if (interaction.panning) {
    state.camera.offsetX += sx - interaction.panLastX;
    state.camera.offsetY += sy - interaction.panLastY;
    interaction.panLastX = sx; interaction.panLastY = sy;
    interaction.hoverCell = screenToCell(sx, sy);
    markDirty();
    return;
  }
  if (interaction.dragging && interaction.dragging.source === "field") {
    const cell = screenToCell(sx, sy);
    interaction.hoverCell = { x: cell.x - interaction.dragging.offX, y: cell.y - interaction.dragging.offY };
  } else {
    interaction.hoverCell = screenToCell(sx, sy);
  }
  markDirty();
});

function endCanvasPointer(e) {
  activePointers.delete(e.pointerId);
  if (interaction.pinch) {
    if (activePointers.size < 2) interaction.pinch = null;
    return;
  }
  if (interaction.marquee) {
    const m = interaction.marquee;
    const x0 = Math.min(m.x0, m.x1), x1 = Math.max(m.x0, m.x1);
    const y0 = Math.min(m.y0, m.y1), y1 = Math.max(m.y0, m.y1);
    interaction.selection.clear();
    if (x1 > x0 || y1 > y0) {
      for (const p of state.placements) {
        const b = getBuilding(p.buildingId);
        if (!b) continue;
        const size = placementSize(b, p.rot);
        if (p.x < x1 && p.x + size.w > x0 && p.y < y1 && p.y + size.h > y0) interaction.selection.add(p.id);
      }
    }
    interaction.marquee = null;
    markDirty(); return;
  }
  if (interaction.batchDrag) {
    const d = interaction.batchDrag;
    if (d.dx !== 0 || d.dy !== 0) {
      const err = batchMoveError(d.base, d.dx, d.dy, interaction.selection);
      if (err) toast("不能批量移动：" + err);
      else {
        pushHistory();
        for (const it of d.base) {
          const p = state.placements.find(function(q){ return q.id === it.id; });
          if (p) { p.x += d.dx; p.y += d.dy; }
        }
        rebuildOccupancy();
        refreshLibrary();
        scheduleSave();
      }
    }
    interaction.batchDrag = null;
    markDirty(); return;
  }
  if (interaction.paint) {
    if (e && e.type === "pointercancel") cancelPaint();
    else endPaint();
    return;
  }
  if (interaction.panning) { interaction.panning = false; }
  if (interaction.dragging && interaction.dragging.source === "field") {
    const d = interaction.dragging;
    if (interaction.hoverCell) tryMove(d.placementId, interaction.hoverCell.x, interaction.hoverCell.y, d.rotPreview);
    interaction.dragging = null;
  }
  markDirty();
}
canvas.addEventListener("pointerup", endCanvasPointer);
canvas.addEventListener("pointercancel", endCanvasPointer);
canvas.addEventListener("pointerleave", function(){
  if (!interaction.dragging && !interaction.panning && !interaction.paint) { interaction.hoverCell = null; markDirty(); }
});

window.addEventListener("keydown", function(e){
  const tag = (e.target && e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea") return;
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z") { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
  if (e.code === "Space") { interaction.spaceHeld = true; e.preventDefault(); }
  if (e.key.toLowerCase() === "r") { e.preventDefault(); toggleRotate(); return; }
  if (e.key === "Delete" || e.key === "Backspace") {
    if (interaction.batchMode && interaction.selection.size) {
      e.preventDefault(); deleteSelectedPlacements(); return;
    }
    if (interaction.dragging && interaction.dragging.source === "field") {
      e.preventDefault();
      const id = interaction.dragging.placementId;
      interaction.dragging = null;
      interaction.hoverCell = null;
      deletePlacement(id);
      return;
    }
  }
  if (e.key === "Escape") {
    if (interaction.paint) cancelPaint();
    setDeleteMode(false);
    interaction.rotatePreview = false;
    refreshRotateBtn();
    interaction.selectedBuildingId = null;
    interaction.dragging = null;
    interaction.selection.clear();
    interaction.marquee = null;
    interaction.batchDrag = null;
    refreshLibrary();
    markDirty();
  }
});
window.addEventListener("keyup", function(e){
  if (e.code === "Space") interaction.spaceHeld = false;
});
window.addEventListener("blur", function(){
  interaction.spaceHeld = false;
});
window.addEventListener("resize", resizeCanvas);

