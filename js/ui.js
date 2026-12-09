"use strict";
/* §5 弹窗与提示 */
function createModal(title, build) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  const box = document.createElement("div");
  box.className = "modal";
  const h = document.createElement("h3");
  h.textContent = title;
  const body = document.createElement("div");
  body.className = "modal-body";
  const actions = document.createElement("div");
  actions.className = "modal-actions";
  box.append(h, body, actions);
  overlay.append(box);
  document.body.append(overlay);
  const api = { overlay: overlay, body: body, actions: actions, close: function(){ overlay.remove(); } };
  overlay.addEventListener("mousedown", function(e){ if (e.target === overlay) api.close(); });
  build(body, actions, api);
  return api;
}
function addButton(parent, label, cls, onClick) {
  const b = document.createElement("button");
  b.textContent = label;
  if (cls) b.className = cls;
  b.addEventListener("click", onClick);
  parent.append(b);
  return b;
}
function showConfirm(title, message, onYes, yesLabel) {
  createModal(title, function(body, actions, api){
    const p = document.createElement("p");
    p.textContent = message;
    body.append(p);
    addButton(actions, "取消", "", function(){ api.close(); });
    addButton(actions, yesLabel || "确认", "primary", function(){ api.close(); onYes(); });
  });
}
function showDangerConfirm(title, message, onYes, yesLabel) {
  createModal(title, function(body, actions, api){
    const p = document.createElement("p");
    p.textContent = message;
    p.style.whiteSpace = "pre-line";
    body.append(p);
    addButton(actions, "取消", "", function(){ api.close(); });
    addButton(actions, yesLabel || "确认", "mode-active", function(){ api.close(); onYes(); });
  });
}
function openAboutModal() {
  createModal("说明与版权", function(body, actions, api){
    const intro = document.createElement("p");
    intro.textContent = "沙盒种田模拟器是一款纯本地运行的游戏布局规划工具：在左侧场地摆放建筑，在右侧建筑库管理种类、数量与颜色，支持分享码导入导出和整图截图。";
    const privacy = document.createElement("p");
    privacy.textContent = "数据只保存在当前浏览器，不会上传。清除浏览器数据会丢失，请提前用【分享】按钮备份 FARM1 建筑库码。";
    const keys = document.createElement("p");
    keys.textContent = "快捷键：Ctrl+Z 撤回、Ctrl+Y / Ctrl+Shift+Z 恢复、R 旋转、选中时按 Delete 删除。";
    const copyright = document.createElement("p");
    copyright.textContent = "。";
    copyright.style.color = "#656d76";
    const meta = document.createElement("div");
    meta.style.cssText = "color:#656d76;font-size:12px;";
    body.append(intro, privacy, keys, copyright, meta);
    addButton(actions, "关闭", "primary", function(){ api.close(); });
  });
}
function openClearAllModal() {
  createModal("清空建筑库与画布", function(body, actions, api){
    const p = document.createElement("p");
    const strong = document.createElement("strong");
    strong.style.color = "#c62828";
    strong.textContent = "请先点击顶栏【分享】复制 FARM1 建筑库码备份！";
    p.append(strong, document.createTextNode("清空后建筑库和画布上的所有建筑都会被删除，需要连续确认两次。"));
    body.append(p);
    addButton(actions, "取消", "", function(){ api.close(); });
    addButton(actions, "下一步", "mode-active", function(){
      api.close();
      showDangerConfirm("再次确认清空", "确定要清空建筑库和画布吗？清空后仍可用“撤回”恢复。", function(){
        pushHistory();
        state.buildings = [];
        state.placements = [];
        interaction.selectedBuildingId = null;
        setDeleteMode(false);
        rebuildOccupancy();
        refreshLibrary();
        markDirty();
        scheduleSave();
        toast("建筑库和画布已清空");
      }, "确认清空");
    });
  });
}
function fieldRow(parent, labelText, type, value, min, max) {
  const row = document.createElement("div");
  row.className = "field-row";
  const label = document.createElement("label");
  label.textContent = labelText;
  const input = document.createElement("input");
  input.type = type || "text";
  if (value !== undefined && value !== null) input.value = String(value);
  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  row.append(label, input);
  parent.append(row);
  return input;
}
function nextBuildingSid() {
  let max = 0;
  for (const b of state.buildings) if (isInt(b.sid)) max = Math.max(max, b.sid);
  return max + 1;
}
function copyBuilding(src) {
  if (state.buildings.length >= MAX_BUILDINGS) { toast("建筑种类已达上限"); return; }
  const base = src.name.replace(/\s*\([0-9]+\)$/, "");
  let n = 1;
  while (state.buildings.some(function(b){ return b.name === base + "(" + n + ")"; })) n++;
  const b = normalizeBuilding({
    id: uid(), sid: nextBuildingSid(), name: base + "(" + n + ")",
    w: src.w, h: src.h, totalQty: src.totalQty, color: src.color
  });
  pushHistory();
  state.buildings.push(b);
  refreshLibrary();
  markDirty();
  scheduleSave();
  toast("已复制为：" + b.name);
}

function showBuildingModal(existing, onSave) {
  const title = existing ? "编辑建筑" : "新增建筑";
  createModal(title, function(body, actions, api){
    const nameInput = fieldRow(body, "名称", "text", existing ? existing.name : "");
    const wInput = fieldRow(body, "宽度", "number", existing ? existing.w : 1, 1, MAX_GRID);
    const hInput = fieldRow(body, "高度", "number", existing ? existing.h : 1, 1, MAX_GRID);
    const qInput = fieldRow(body, "总数量", "number", existing ? existing.totalQty : 1, 0, MAX_QTY);
    const err = document.createElement("div");
    err.className = "error";
    body.append(err);
    nameInput.focus();
    nameInput.select();
    addButton(actions, "取消", "", function(){ api.close(); });
    addButton(actions, "确认", "primary", function(){
      err.textContent = "";
      try {
        const raw = {
          id: existing ? existing.id : uid(),
          sid: existing ? existing.sid : nextBuildingSid(),
          name: nameInput.value,
          w: Number(wInput.value), h: Number(hInput.value),
          totalQty: Number(qInput.value),
          color: existing ? existing.color : PALETTE[state.buildings.length % PALETTE.length]
        };
        const normalized = normalizeBuilding(raw);
        if (existing) {
          const used = state.placements.filter(function(p){ return p.id !== existing.id && p.buildingId === existing.id; }).length;
          const mine = state.placements.filter(function(p){ return p.buildingId === existing.id; }).length;
          if (normalized.totalQty < mine) throw new Error("总数量不能小于已摆放数量 " + mine);
          const nextBuildings = state.buildings.map(function(b){ return b.id === existing.id ? normalized : b; });
          validatePlacements(state.placements, nextBuildings, state.field);
          pushHistory();
          state.buildings = nextBuildings;
        } else {
          if (state.buildings.length >= MAX_BUILDINGS) throw new Error("建筑种类已达上限");
          pushHistory();
          state.buildings.push(normalized);
        }
        api.close();
        rebuildOccupancy();
        refreshLibrary();
        markDirty();
        scheduleSave();
        toast(existing ? "建筑已更新" : "已新增建筑：" + normalized.name);
      } catch (e) {
        err.textContent = e.message;
      }
    });
  });
}

/* §7 建筑库 UI */
const buildingList = document.getElementById("buildingList");

function clearReorderMarks() {
  for (const el of buildingList.querySelectorAll(".building-item")) {
    el.classList.remove("drop-target", "reordering");
  }
}
function reorderTargetAt(x, y, draggedEl) {
  for (const el of buildingList.querySelectorAll(".building-item")) {
    if (el === draggedEl) continue;
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el;
  }
  return null;
}
function showReorderMark(x, y, draggedEl) {
  clearReorderMarks();
  draggedEl.classList.add("reordering");
  const target = reorderTargetAt(x, y, draggedEl);
  if (target) target.classList.add("drop-target");
  return target;
}
function commitReorder(buildingId, targetEl) {
  if (!targetEl || !targetEl.dataset) return false;
  const to = state.buildings.findIndex(function(b){ return b.id === targetEl.dataset.buildingId; });
  const from = state.buildings.findIndex(function(b){ return b.id === buildingId; });
  if (from < 0 || to < 0 || from === to) return false;
  pushHistory();
  const moved = state.buildings.splice(from, 1)[0];
  state.buildings.splice(to, 0, moved);
  scheduleSave();
  refreshLibrary();
  toast("已调整建筑顺序");
  return true;
}
function attachBuildingInteractions(item, b) {
  item.addEventListener("pointerdown", function(e){
    if (e.button !== 0) return;
    if (e.target.closest("button")) return;
    if (interaction.mode === "delete") setDeleteMode(false);
    if (interaction.batchMode) setBatchMode(false);
    const startX = e.clientX, startY = e.clientY;
    let activated = false, mode = null;
    function move(ev) {
      if (!activated && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) activated = true;
      if (!activated) return;
      if (isOverCanvas(ev.clientX, ev.clientY)) {
        if (mode !== "place") { clearReorderMarks(); mode = "place"; }
        interaction.dragging = { buildingId: b.id, source: "library" };
        updateHoverFromClient(ev.clientX, ev.clientY);
        markDirty();
      } else {
        if (mode !== "reorder") {
          interaction.dragging = null;
          interaction.hoverCell = null;
          mode = "reorder";
          markDirty();
        }
        showReorderMark(ev.clientX, ev.clientY, item);
      }
    }
    function up(ev) {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      clearReorderMarks();
      if (!activated) {
        interaction.selectedBuildingId = interaction.selectedBuildingId === b.id ? null : b.id;
        if (!interaction.selectedBuildingId) { interaction.rotatePreview = false; refreshRotateBtn(); }
        refreshLibrary(); markDirty();
        if (interaction.selectedBuildingId) toast("已选中 " + b.name + "，点击场地放置");
        return;
      }
      if (mode === "reorder") {
        const r = buildingList.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
          commitReorder(b.id, reorderTargetAt(ev.clientX, ev.clientY, item));
        }
      } else if (isOverCanvas(ev.clientX, ev.clientY)) {
        const cell = screenToCell(ev.clientX - canvas.getBoundingClientRect().left, ev.clientY - canvas.getBoundingClientRect().top);
        const size = placementSize(b, interaction.rotatePreview);
        const a = anchorFromCenter(cell.x, cell.y, size.w, size.h);
        tryPlace(b.id, a.x, a.y, interaction.rotatePreview);
        interaction.rotatePreview = false;
        refreshRotateBtn();
      }
      interaction.dragging = null;
      interaction.hoverCell = null;
      markDirty();
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}

function iconTextColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const brightness = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return brightness > 0.62 ? "#1f2328" : "#ffffff";
}

function refreshLibrary() {
  buildingList.className = "building-list" + (libraryView === "icon" ? " icon-view" : "") + (libraryView === "list" ? " list-view" : "");
  buildingList.replaceChildren();
  if (state.buildings.length === 0) {
    const empty = document.createElement("div");
    empty.style.cssText = "color:#656d76;font-size:13px;padding:14px;text-align:center;";
    empty.textContent = "建筑库为空，点“新增”添加建筑";
    buildingList.append(empty);
    return;
  }
  for (const b of state.buildings) {
    const left = remainingOf(b.id);
    const item = document.createElement("div");
    let cls = "building-item";
    if (libraryView === "icon") cls += " icon-card";
    if (left > 0) cls += " has-stock";
    if (left <= 0) cls += " depleted";
    if (left < 0) cls += " over-quota";
    if (interaction.selectedBuildingId === b.id) cls += " selected";
    item.className = cls;
    item.dataset.buildingId = b.id;
    if (libraryView === "icon") {
      item.style.backgroundColor = b.color;
      item.style.color = iconTextColor(b.color);
      const name = document.createElement("div");
      name.className = "icon-line icon-name";
      name.textContent = b.name;
      const size = document.createElement("div");
      size.className = "icon-line icon-size";
      size.textContent = b.w + "×" + b.h;
      const qty = document.createElement("div");
      qty.className = "icon-line icon-qty";
      qty.textContent = left + "/" + b.totalQty;
      item.append(name, size, qty);
    } else {
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = b.color;
      const info = document.createElement("div");
      info.className = "binfo";
      const name = document.createElement("div");
      name.className = "bname";
      name.textContent = b.name;
      const meta = document.createElement("div");
      meta.className = "bmeta";
      meta.textContent = b.w + "×" + b.h + " · 余 " + left + "/" + b.totalQty;
      info.append(name, meta);
      item.append(swatch, info);
    }
    if (libraryView === "tag") {
      const ops = document.createElement("div");
      ops.className = "bops";
      const copy = document.createElement("button");
      copy.className = "mini"; copy.textContent = "复制";
      const edit = document.createElement("button");
      edit.className = "mini"; edit.textContent = "编辑";
      const anon = document.createElement("button");
      anon.className = "mini" + (b.anonymous ? " toggle-active" : "");
      anon.textContent = "匿名";
      anon.dataset.tip = "切换后该建筑在画布和截图里都不显示名字";
      const del = document.createElement("button");
      del.className = "mini danger"; del.textContent = "删除";
      copy.addEventListener("pointerdown", function(e){ e.stopPropagation(); });
      edit.addEventListener("pointerdown", function(e){ e.stopPropagation(); });
      anon.addEventListener("pointerdown", function(e){ e.stopPropagation(); });
      del.addEventListener("pointerdown", function(e){ e.stopPropagation(); });
      copy.addEventListener("click", function(e){ e.stopPropagation(); copyBuilding(b); });
      edit.addEventListener("click", function(e){ e.stopPropagation(); showBuildingModal(b, function(){}); });
      anon.addEventListener("click", function(e){
        e.stopPropagation();
        pushHistory();
        b.anonymous = !b.anonymous;
        refreshLibrary(); markDirty(); scheduleSave();
        toast(b.anonymous ? "已设为匿名：画布和截图都不显示名字" : "已取消匿名：重新显示名字");
      });
      del.addEventListener("click", function(e){
        e.stopPropagation();
        const count = state.placements.filter(function(p){ return p.buildingId === b.id; }).length;
        const msg = count > 0
          ? "建筑“" + b.name + "”在场地有 " + count + " 个实例，删除会一并移除，是否继续？"
          : "确认删除建筑“" + b.name + "”？";
        showConfirm("删除建筑", msg, function(){
          pushHistory();
          state.buildings = state.buildings.filter(function(x){ return x.id !== b.id; });
          state.placements = state.placements.filter(function(p){ return p.buildingId !== b.id; });
          if (interaction.selectedBuildingId === b.id) interaction.selectedBuildingId = null;
          rebuildOccupancy(); refreshLibrary(); markDirty(); scheduleSave(); toast("建筑已删除");
        }, "删除");
      });
      ops.append(copy, edit, anon, del);
      item.append(ops);
    }
    attachBuildingInteractions(item, b);
    buildingList.append(item);
  }
}

