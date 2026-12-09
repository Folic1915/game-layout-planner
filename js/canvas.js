"use strict";
/* §6 画布渲染与相机 */
const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
let cssW = 0, cssH = 0, dpr = 1;
const activePointers = new Map();
const interaction = {
  mode: "normal",
  selectedBuildingId: null,
  lastPlacedBuildingId: null,
  rotatePreview: false,
  dragging: null,
  paint: null,
  hoverCell: null,
  panning: false,
  panLastX: 0, panLastY: 0,
  spaceHeld: false,
  pinch: null,
  batchMode: false,
  selection: new Set(),
  marquee: null,
  batchDrag: null
};

function resizeCanvas() {
  const r = canvas.getBoundingClientRect();
  cssW = Math.max(1, r.width);
  cssH = Math.max(1, r.height);
  dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  markDirty();
}
function screenToCell(sx, sy) {
  return {
    x: Math.floor((sx - state.camera.offsetX) / state.camera.scale),
    y: Math.floor((sy - state.camera.offsetY) / state.camera.scale)
  };
}
function zoomAt(sx, sy, factor) {
  const cam = state.camera;
  const wx = (sx - cam.offsetX) / cam.scale;
  const wy = (sy - cam.offsetY) / cam.scale;
  const next = clamp(cam.scale * factor, MIN_SCALE, MAX_SCALE);
  cam.scale = next;
  cam.offsetX = sx - wx * next;
  cam.offsetY = sy - wy * next;
  scheduleSave();
  markDirty();
}
function markDirty() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(function(){
    rafPending = false;
    draw();
  });
}
function fitView() {
  const pad = 24;
  const s = Math.min((cssW - pad * 2) / state.field.cols, (cssH - pad * 2) / state.field.rows);
  state.camera.scale = clamp(s, MIN_SCALE, MAX_SCALE);
  state.camera.offsetX = (cssW - state.field.cols * state.camera.scale) / 2;
  state.camera.offsetY = (cssH - state.field.rows * state.camera.scale) / 2;
  scheduleSave(); markDirty();
}
function resetView() {
  state.camera.offsetX = 20;
  state.camera.offsetY = 20;
  state.camera.scale = DEFAULT_SCALE;
  scheduleSave(); markDirty();
}

function drawField(c, viewW, viewH, cam, showNames, cull, ghostIds) {
  const s = cam.scale;
  const cols = state.field.cols, rows = state.field.rows;
  let x0 = 0, y0 = 0, x1 = cols - 1, y1 = rows - 1;
  if (cull) {
    x0 = clamp(Math.floor((0 - cam.offsetX) / s), 0, cols - 1);
    x1 = clamp(Math.ceil((viewW - cam.offsetX) / s), 0, cols - 1);
    y0 = clamp(Math.floor((0 - cam.offsetY) / s), 0, rows - 1);
    y1 = clamp(Math.ceil((viewH - cam.offsetY) / s), 0, rows - 1);
  }
  const p0x = x0 * s + cam.offsetX, p0y = y0 * s + cam.offsetY;
  const p1x = (x1 + 1) * s + cam.offsetX, p1y = (y1 + 1) * s + cam.offsetY;

  c.fillStyle = "#fafbfc";
  c.fillRect(0, 0, viewW, viewH);
  c.fillStyle = "#ffffff";
  c.fillRect(p0x, p0y, p1x - p0x, p1y - p0y);

  if (s >= 4) {
    c.beginPath();
    c.strokeStyle = s >= 8 ? "rgba(90,105,120,0.35)" : "rgba(90,105,120,0.16)";
    c.lineWidth = 1;
    for (let x = x0; x <= x1 + 1; x++) {
      const sx = Math.round(x * s + cam.offsetX) + 0.5;
      c.moveTo(sx, Math.max(0, p0y));
      c.lineTo(sx, Math.min(viewH, p1y));
    }
    for (let y = y0; y <= y1 + 1; y++) {
      const sy = Math.round(y * s + cam.offsetY) + 0.5;
      c.moveTo(Math.max(0, p0x), sy);
      c.lineTo(Math.min(viewW, p1x), sy);
    }
    c.stroke();
  }

  c.strokeStyle = "#8c96a3";
  c.lineWidth = 1;
  c.strokeRect(Math.round(p0x) + 0.5, Math.round(p0y) + 0.5, Math.round(p1x - p0x), Math.round(p1y - p0y));

  for (const p of state.placements) {
    const b = getBuilding(p.buildingId);
    if (!b) continue;
    const size = placementSize(b, p.rot);
    if (cull && (p.x + size.w < x0 || p.x > x1 || p.y + size.h < y0 || p.y > y1)) continue;
    const rx = p.x * s + cam.offsetX;
    const ry = p.y * s + cam.offsetY;
    const rw = size.w * s, rh = size.h * s;
    // 删除预览：待删建筑画得更透明，透出网格
    const ghost = ghostIds && ghostIds.has(p.id);
    if (ghost) c.globalAlpha = 0.22;
    c.fillStyle = b.color;
    c.fillRect(rx, ry, rw, rh);
    c.strokeStyle = "rgba(0,0,0,0.35)";
    c.lineWidth = 1;
    c.strokeRect(Math.round(rx) + 0.5, Math.round(ry) + 0.5, Math.round(rw), Math.round(rh));
    if (showNames && !b.anonymous && rw >= 12 && rh >= 10) {
      c.save();
      c.beginPath();
      c.rect(rx, ry, rw, rh);
      c.clip();
      c.fillStyle = contrastText(b.color);
      c.font = "600 " + clamp(s * 0.72, 8, 40).toFixed(0) + "px system-ui, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(b.name, rx + rw / 2, ry + rh / 2);
      c.restore();
    }
    if (ghost) c.globalAlpha = 1;
  }

  c.save();
  c.setLineDash([3, 2]);
  c.strokeStyle = "#c62828";
  c.lineWidth = 1.5;
  for (const [key, arr] of occupancy) {
    if (arr.length < 2) continue;
    const cx = key % cols;
    const cy = Math.floor(key / cols);
    if (cull && (cx < x0 || cx > x1 || cy < y0 || cy > y1)) continue;
    const rx = cx * s + cam.offsetX;
    const ry = cy * s + cam.offsetY;
    c.strokeRect(Math.round(rx) + 0.5, Math.round(ry) + 0.5, Math.max(1, Math.round(s) - 1), Math.max(1, Math.round(s) - 1));
  }
  c.restore();
}

function drawCountBadge(label, cell) {
  const cam = state.camera;
  const s = cam.scale;
  ctx.save();
  ctx.font = "600 12px system-ui, sans-serif";
  const tw = ctx.measureText(label).width;
  const lx = clamp(cell.x * s + cam.offsetX + 10, 4, cssW - tw - 14);
  const ly = clamp(cell.y * s + cam.offsetY - 10, 18, cssH - 4);
  ctx.fillStyle = "rgba(71,85,105,0.92)";
  ctx.fillRect(lx - 4, ly - 14, tw + 8, 18);
  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, lx, ly - 5);
  ctx.restore();
}

function draw() {
  const cam = state.camera;
  const s = cam.scale;
  ctx.clearRect(0, 0, cssW, cssH);
  // 删除拖拽：只补柔和虚线框和计数（半透明由 drawField 处理）
  const previewPaint = interaction.paint && interaction.paint.mode === "delete" && interaction.paint.deleteIds.size
    ? interaction.paint : null;
  drawField(ctx, cssW, cssH, cam, namesVisible, true, previewPaint && previewPaint.deleteIds);

  if (previewPaint) {
    const paint = previewPaint;
    ctx.save();
    ctx.strokeStyle = "rgba(100,116,139,0.95)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    for (const p of paint.basePlacements) {
      if (!paint.deleteIds.has(p.id)) continue;
      const b = getBuilding(p.buildingId);
      if (!b) continue;
      const size = placementSize(b, p.rot);
      const rx = p.x * s + cam.offsetX, ry = p.y * s + cam.offsetY;
      ctx.strokeRect(rx + 1, ry + 1, size.w * s - 2, size.h * s - 2);
    }
    ctx.restore();
    if (paint.deleteIds.size > 1 && interaction.hoverCell) {
      const label = "x" + paint.deleteIds.size;
      drawCountBadge(label, interaction.hoverCell);
    }
  }

  // 拖拉批量放置：与删除同款的计数小标签
  if (interaction.paint && interaction.paint.mode === "place" && interaction.paint.added.length > 1 && interaction.hoverCell) {
    drawCountBadge("x" + interaction.paint.added.length, interaction.hoverCell);
  }

  if (interaction.dragging && interaction.hoverCell) {
    const d = interaction.dragging;
    const b = getBuilding(d.buildingId);
    if (b) {
      const rot = d.source === "field" && d.placementId
        ? (d.rotPreview != null
            ? d.rotPreview
            : !!((state.placements.find(function(q){ return q.id === d.placementId; }) || {}).rot))
        : false;
      const size = placementSize(b, rot);
      const a = d.source === "library"
        ? anchorFromCenter(interaction.hoverCell.x, interaction.hoverCell.y, size.w, size.h)
        : { x: interaction.hoverCell.x, y: interaction.hoverCell.y };
      const gx = a.x, gy = a.y;
      const err = placeError(d.buildingId, gx, gy, d.source === "field" ? d.placementId : null, rot);
      const rx = gx * s + cam.offsetX, ry = gy * s + cam.offsetY;
      ctx.fillStyle = err ? "rgba(198,40,40,0.42)" : "rgba(46,125,50,0.42)";
      ctx.fillRect(rx, ry, size.w * s, size.h * s);
      ctx.strokeStyle = err ? "#c62828" : "#2e7d32";
      ctx.lineWidth = 2;
      ctx.strokeRect(rx + 1, ry + 1, size.w * s - 2, size.h * s - 2);
    }
  }

  if (!interaction.dragging && !interaction.paint && interaction.selectedBuildingId && interaction.hoverCell) {
    const b = getBuilding(interaction.selectedBuildingId);
    const size = placementSize(b, interaction.rotatePreview);
    const a = anchorFromCenter(interaction.hoverCell.x, interaction.hoverCell.y, size.w, size.h);
    const gx = a.x, gy = a.y;
    if (b && gx >= 0 && gy >= 0 && gx + size.w <= state.field.cols && gy + size.h <= state.field.rows) {
      const rx = gx * s + cam.offsetX, ry = gy * s + cam.offsetY;
      ctx.save();
      ctx.fillStyle = "rgba(37,99,235,0.20)";
      ctx.fillRect(rx, ry, size.w * s, size.h * s);
      ctx.setLineDash([5, 3]);
      ctx.strokeStyle = "rgba(37,99,235,0.9)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx + 1, ry + 1, size.w * s - 2, size.h * s - 2);
      ctx.restore();
    }
  }

  if (interaction.selection.size) {
    ctx.save();
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 3]);
    for (const p of state.placements) {
      if (!interaction.selection.has(p.id)) continue;
      const b = getBuilding(p.buildingId);
      if (!b) continue;
      const size = placementSize(b, p.rot);
      const rx = p.x * s + cam.offsetX, ry = p.y * s + cam.offsetY;
      ctx.strokeRect(rx + 1, ry + 1, size.w * s - 2, size.h * s - 2);
    }
    ctx.restore();
  }

  if (interaction.marquee) {
    const m = interaction.marquee;
    const gx = Math.min(m.x0, m.x1), gy = Math.min(m.y0, m.y1);
    const gw = Math.abs(m.x1 - m.x0), gh = Math.abs(m.y1 - m.y0);
    const rx = gx * s + cam.offsetX, ry = gy * s + cam.offsetY;
    ctx.save();
    ctx.fillStyle = "rgba(37,99,235,0.12)";
    ctx.fillRect(rx, ry, gw * s, gh * s);
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(rx + 0.5, ry + 0.5, gw * s, gh * s);
    ctx.restore();
  }

  if (interaction.batchDrag) {
    const d = interaction.batchDrag;
    const err = batchMoveError(d.base, d.dx, d.dy, interaction.selection);
    ctx.save();
    for (const it of d.base) {
      const p = state.placements.find(function(q){ return q.id === it.id; });
      if (!p) continue;
      const b = getBuilding(p.buildingId);
      if (!b) continue;
      const size = placementSize(b, p.rot);
      const rx = (it.x + d.dx) * s + cam.offsetX, ry = (it.y + d.dy) * s + cam.offsetY;
      ctx.fillStyle = err ? "rgba(198,40,40,0.35)" : "rgba(46,125,50,0.30)";
      ctx.fillRect(rx, ry, size.w * s, size.h * s);
      ctx.strokeStyle = err ? "#c62828" : "#2e7d32";
      ctx.lineWidth = 2;
      ctx.strokeRect(rx + 1, ry + 1, size.w * s - 2, size.h * s - 2);
    }
    ctx.restore();
  }

  document.getElementById("zoomLabel").textContent = "缩放 " + Math.round(s / BASE_CELL * 100) + "%";
  document.getElementById("coordLabel").textContent = interaction.hoverCell
    ? ("坐标 " + interaction.hoverCell.x + ", " + interaction.hoverCell.y)
    : "坐标 —";
}

function fileStamp() {
  const d = new Date();
  const p2 = function(n){ return String(n).padStart(2, "0"); };
  return d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "-" +
         p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + "-" +
         String(d.getMilliseconds()).padStart(3, "0");
}
function screenshotFileName(ext) {
  return "沙盒种田模拟器-" + safeFilePart(state.libraryName) + "-" + fileStamp() + "." + ext;
}
function screenshotPlan() {
  const cols = state.field.cols, rows = state.field.rows;
  const pad = 24, footer = 40;
  const cur = clamp(state.camera.scale, MIN_SCALE, MAX_SCALE);
  let scale = cur;
  const fits = function(s){
    const w = cols * s + pad * 2, h = rows * s + pad * 2 + footer;
    return w <= MAX_SHOT_SIDE && h <= MAX_SHOT_SIDE && w * h <= MAX_SHOT_PIXELS;
  };
  while (!fits(scale) && scale > 1) scale = Math.max(1, Math.floor(scale * 0.85));
  const w = Math.round(cols * scale) + pad * 2, h = Math.round(rows * scale) + pad * 2 + footer;
  return {
    cols: cols, rows: rows, scale: scale, curScale: cur,
    w: w, h: h, pad: pad, footer: footer,
    pixels: w * h, bytes: w * h * 4, downscaled: scale < cur - 0.01
  };
}
function screenshot() {
  const plan = screenshotPlan();
  const off = document.createElement("canvas");
  off.width = plan.w; off.height = plan.h;
  const c = off.getContext("2d");
  if (!c) { toast("截图失败：无法创建画布"); return; }
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, plan.w, plan.h);
  c.save();
  c.translate(plan.pad, plan.pad);
  drawField(c, plan.cols * plan.scale, plan.rows * plan.scale,
            { scale: plan.scale, offsetX: 0, offsetY: 0 }, namesVisible, false);
  c.restore();
  c.fillStyle = "#656d76";
  c.font = "600 14px system-ui, sans-serif";
  c.textAlign = "right";
  c.textBaseline = "middle";
  c.fillText("沙盒种田模拟器", plan.w - plan.pad, plan.h - plan.footer / 2);
  const filename = screenshotFileName("png");
  const triggerDownload = function(url, revoke) {
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
    toast("截图已下载：" + filename + (plan.downscaled ? "（超过限制，已自动降低清晰度）" : ""));
  };
  if (off.toBlob) {
    off.toBlob(function(blob){
      if (blob) triggerDownload(URL.createObjectURL(blob), true);
      else triggerDownload(off.toDataURL("image/png"), false);
    }, "image/png");
  } else {
    triggerDownload(off.toDataURL("image/png"), false);
  }
}

