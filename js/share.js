"use strict";
/* §9 分享 / 导入分享码 / 重置 */
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}
function downloadShareCodes(text) {
  const filename = screenshotFileName("txt");
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
  toast("分享码已保存为 " + filename);
}

function openShareModal() {
  let code1, code2;
  try {
    code1 = encodeLibraryCode(state);
    code2 = encodeCanvasCode(state);
  } catch (e) { toast("分享码生成失败：" + e.message); return; }
  createModal("分享", function(body, actions, api){
    api.overlay.firstElementChild.classList.add("share-modal");
    const p = document.createElement("p");
    p.textContent = "把分享码发给朋友，对方粘贴到这个网页的「导入分享码」就能还原。";
    body.append(p);

    const layout = document.createElement("div");
    layout.className = "share-layout";

    const left = document.createElement("div");
    left.className = "share-side";
    const h1 = document.createElement("h4"); h1.textContent = "建筑分享码（FARM1）";
    const ta1 = document.createElement("textarea"); ta1.readOnly = true; ta1.value = "我在沙盒种田模拟器里的建筑\n" + code1;
    const hint1 = document.createElement("div"); hint1.className = "error share-hint";
    left.append(h1, ta1, hint1);

    const right = document.createElement("div");
    right.className = "share-side";
    const h2 = document.createElement("h4"); h2.textContent = "布局分享码（FARM2）";
    const ta2 = document.createElement("textarea"); ta2.readOnly = true; ta2.value = "我在沙盒种田模拟器里的布局\n" + code2;
    const hint2 = document.createElement("div"); hint2.className = "error share-hint";
    right.append(h2, ta2, hint2);

    const mid = document.createElement("div");
    mid.className = "share-mid";
    const copyTo = function(text, hint, okMsg){
      return async function(){
        const ok = await copyText(text);
        if (ok) toast(okMsg);
        else { hint.textContent = "自动复制失败，请手动框选复制"; }
      };
    };
    addButton(mid, "复制 FARM1", "", copyTo(ta1.value, hint1, "建筑分享码已复制"));
    addButton(mid, "复制 FARM2", "", copyTo(ta2.value, hint2, "布局分享码已复制"));
    addButton(mid, "全部复制", "primary", copyTo(ta1.value + "\n\n" + ta2.value, hint2, "两份分享码都已复制"));
    addButton(mid, "下载为txt", "", function(){ downloadShareCodes(ta1.value + "\n\n" + ta2.value); });
    addButton(mid, "关闭", "", function(){ api.close(); });

    layout.append(left, mid, right);
    body.append(layout);
  });
}

function openImportShareModal() {
  createModal("导入分享码", function(body, actions, api){
    const p = document.createElement("p");
    p.textContent = "把朋友发来的分享码粘贴进来，点【导入】就能还原他的建筑和布局。两份码可以同时贴。";
    body.append(p);
    const ta = document.createElement("textarea");
    ta.placeholder = "在这里粘贴分享码，一份或两份都行";
    ta.style.height = "180px";
    body.append(ta);
    const err = document.createElement("div");
    err.className = "error";
    body.append(err);
    addButton(actions, "取消", "", function(){ api.close(); });
    addButton(actions, "导入", "primary", function(){
      err.textContent = "";
      let plan;
      try { plan = buildImportPlan(ta.value, state); }
      catch (e) { err.textContent = e.message; return; }
      let msg;
      if (plan.hasF1 && plan.hasF2) {
        msg = "将用朋友的建筑库和布局替换你现在的内容。";
      } else if (plan.hasF1) {
        msg = "将用朋友的建筑库替换你现在的内容，并清空画布。";
      } else {
        msg = "将用朋友的布局替换你现在的摆放。";
      }
      msg += "\n这一步可以用【撤回】恢复。";
      showDangerConfirm("确认导入", msg, function(){
        pushHistory();
        const c = plan.checked;
        state.field = c.field;
        state.buildings = c.buildings;
        state.placements = c.placements;
        state.libraryName = c.libraryName;
        refreshLibraryNameInput();
        interaction.selectedBuildingId = null;
        setDeleteMode(false);
        setBatchMode(false);
        rebuildOccupancy();
        updateGridInputs();
        refreshLibrary();
        fitView();
        persistNow();
        markDirty();
        const extra = [];
        if (plan.placeholderSids.length) extra.push("补了 " + plan.placeholderSids.length + " 个缺失建筑");
        if (plan.overQuotaSids.length) extra.push(plan.overQuotaSids.length + " 种建筑数量超出库存");
        toast("导入成功" + (extra.length ? "：" + extra.join("，") : ""));
      }, "导入");
      api.close();
    });
    setTimeout(function(){ ta.focus(); }, 0);
  });
}
function openResetModal() {
  showConfirm("清空画布", "确认清空场地中所有已摆放建筑，并恢复右侧各建筑的可用数量？此操作可用“撤回”恢复。", function(){
    if (state.placements.length === 0) { toast("场地已经为空"); return; }
    pushHistory();
    state.placements = [];
    interaction.selectedBuildingId = null;
    rebuildOccupancy();
    refreshLibrary();
    markDirty();
    persistNow();
    toast("场地已重置，建筑数量已恢复");
  }, "确认重置");
}

