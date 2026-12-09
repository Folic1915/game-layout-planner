"use strict";
/* §11 自测与启动 */
window.__selftest = function() {
  const base = {
    field: { cols: 20, rows: 15 },
    libraryName: "自定义库",
    buildings: [
      { id: "a", sid: 1, name: "熔炉", w: 1, h: 1, totalQty: 8, color: "#c86b3c" },
      { id: "b", sid: 2, name: "铁匠铺", w: 1, h: 1, totalQty: 4, color: "#5a8fc0" },
      { id: "c", sid: 3, name: "仓库", w: 1, h: 1, totalQty: 3, color: "#6b9e58" }
    ],
    placements: [],
    camera: { offsetX: 0, offsetY: 0, scale: 12 }
  };
  const code1 = encodeLibraryCode(base);
  const d1 = decodeLibraryCode(code1);
  const farm1RoundTrip = d1.field.cols === 20 && d1.field.rows === 15 &&
    d1.libraryName === "自定义库" &&
    d1.buildings.length === 3 && d1.buildings.map(function(b){ return b.sid; }).join(",") === "1,2,3" &&
    d1.buildings[2].name === "仓库" && d1.buildings[2].color === "#6b9e58";
  let farm1CorruptRejected = false;
  try { decodeLibraryCode(code1.replace(/[A-Za-z0-9]/, function(c){ return c === "A" ? "B" : "A"; })); }
  catch (e) { farm1CorruptRejected = true; }

  const sidOf = new Map(base.buildings.map(function(b){ return [b.id, b.sid]; }));
  const placements = [
    { id: "p1", buildingId: "a", x: 1, y: 1 }, { id: "p2", buildingId: "a", x: 2, y: 1 }, { id: "p3", buildingId: "a", x: 3, y: 1 },
    { id: "p4", buildingId: "b", x: 10, y: 1 }, { id: "p5", buildingId: "b", x: 10, y: 2 }, { id: "p6", buildingId: "b", x: 10, y: 3 }, { id: "p7", buildingId: "b", x: 10, y: 4 },
    { id: "p8", buildingId: "c", x: 5, y: 5 }, { id: "p9", buildingId: "c", x: 6, y: 6 }
  ];
  const canvasSrc = { field: { cols: 20, rows: 15 }, buildings: base.buildings, placements: placements };
  const code2 = encodeCanvasCode(canvasSrc);
  const d2 = decodeCanvasCode(code2);
  const key = function(e){ return e.sid + ":" + e.x + "," + e.y; };
  const got = d2.entries.map(key).sort().join("|");
  const want = placements.map(function(p){ return sidOf.get(p.buildingId) + ":" + p.x + "," + p.y; }).sort().join("|");
  const farm2RoundTrip = got === want;
  const farm2RunsUsed = d2.recordCount < d2.entries.length;

  let farm2BombRejected = false;
  try {
    const bw = new ByteWriter();
    bw.u8(0x46); bw.u8(0x4C); bw.u8(SHARE_VERSION); bw.u8(SHARE_TYPE_CANVAS);
    bw.varint(10); bw.varint(10); bw.varint(1);
    bw.u8(1); bw.varint(1); bw.varint(0); bw.varint(0); bw.varint(10001); bw.varint(1);
    const body = bw.result(); bw.u32be(crc32(body));
    decodeCanvasCode(groupCode(bytesToBase62(bw.result()), "FARM2:"));
  } catch (e) { farm2BombRejected = true; }

  let oldCodeRejected = false;
  try {
    const bw = new ByteWriter();
    bw.u8(0x46); bw.u8(0x4C); bw.u8(1); bw.u8(SHARE_TYPE_LIBRARY);
    bw.varint(5); bw.varint(5); bw.varint(0);
    for (let i = 0; i < 5; i++) bw.u8(0);
    const body = bw.result(); bw.u32be(crc32(body));
    decodeLibraryCode(groupCode(bytesToBase62(bw.result()), "FARM1:"));
  } catch (e) { oldCodeRejected = e.message.indexOf("旧版") >= 0; }

  const canvas12 = { field: { cols: 12, rows: 12 }, buildings: base.buildings, placements: placements };
  const plan = buildImportPlan(encodeCanvasCode(canvas12) + " " + code1, base);
  const dualOrderOk = plan.hasF1 && plan.hasF2 && plan.checked.field.cols === 12 && plan.checked.placements.length === 9;

  const ghost = { id: "g", sid: 9, name: "幽灵", w: 1, h: 1, totalQty: 9, color: "#888888" };
  const ghostCanvas = {
    field: { cols: 12, rows: 12 }, buildings: [base.buildings[0], ghost],
    placements: [{ id: "q1", buildingId: "g", x: 1, y: 1 }, { id: "q2", buildingId: "g", x: 2, y: 1 }]
  };
  const ghostPlan = buildImportPlan(encodeCanvasCode(ghostCanvas), base);
  const placeholderOk = ghostPlan.placeholderSids.indexOf(9) >= 0 &&
    ghostPlan.checked.buildings.some(function(b){ return b.sid === 9 && b.name === "未知建筑(sid 9)"; });

  const overCanvas = {
    field: { cols: 12, rows: 12 }, buildings: base.buildings,
    placements: Array.from({ length: 9 }, function(_, i){ return { id: "o" + i, buildingId: "a", x: i, y: 8 }; })
  };
  const overPlan = buildImportPlan(encodeCanvasCode(overCanvas), base);
  const overQuotaOk = overPlan.overQuotaSids.indexOf(1) >= 0 && overPlan.checked.placements.length === 9;

  const savedSnap = snapshotState();
  const savedHist = history.slice();
  const savedFuture = future.slice();
  pushHistory();
  state.field = { cols: 1, rows: 1 };
  undo();
  const undoOk = snapshotState() === savedSnap;
  future.length = 0;
  for (const s of savedFuture) future.push(s);
  history.length = 0;
  for (const s of savedHist) history.push(s);

  return {
    farm1RoundTrip: farm1RoundTrip,
    farm1CorruptRejected: farm1CorruptRejected, farm2RoundTrip: farm2RoundTrip,
    farm2RunsUsed: farm2RunsUsed, farm2BombRejected: farm2BombRejected,
    oldCodeRejected: oldCodeRejected, dualOrderOk: dualOrderOk,
    placeholderOk: placeholderOk, overQuotaOk: overQuotaOk,
    undoOk: undoOk,
    farm1Code: code1, farm2Code: code2
  };
};

state = loadState();
rebuildOccupancy();
updateGridInputs();
loadUiPrefs();
refreshLibraryNameInput();
resizeCanvas();
refreshLibrary();
persistNow();
markDirty();
