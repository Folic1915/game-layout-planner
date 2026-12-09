"use strict";
/* §4 分享码：varint / CRC32 / Base62 / encode / decode */
class ByteWriter {
  constructor() { this.bytes = []; }
  u8(v) { this.bytes.push(v & 255); }
  varint(v) {
    v = Math.max(0, Math.floor(v));
    while (v >= 128) { this.bytes.push((v % 128) | 128); v = Math.floor(v / 128); }
    this.bytes.push(v | 0);
  }
  u32be(v) {
    v = v >>> 0;
    this.bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  }
  raw(arr) { for (let i = 0; i < arr.length; i++) this.bytes.push(arr[i] | 0); }
  result() { return Uint8Array.from(this.bytes); }
}

class ByteReader {
  constructor(buf) { this.buf = buf; this.pos = 0; }
  u8() {
    if (this.pos >= this.buf.length) throw new Error("分享码数据截断");
    return this.buf[this.pos++];
  }
  varint() {
    let result = 0, shift = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      result += (byte & 127) * Math.pow(2, shift);
      if ((byte & 128) === 0) return result;
      shift += 7;
    }
    throw new Error("分享码数字过长");
  }
  u32be() {
    const a = this.u8(), b = this.u8(), c = this.u8(), d = this.u8();
    return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
  }
  raw(n) {
    if (n < 0 || this.pos + n > this.buf.length) throw new Error("分享码数据截断");
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
}

let CRC_TABLE = null;
function ensureCrcTable() {
  if (CRC_TABLE) return;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  CRC_TABLE = t;
}
function crc32(bytes) {
  ensureCrcTable();
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const B62_WIDTH = [0, 2, 3, 5, 6, 7, 9, 10, 11];
function toBase62Fixed(value, width) {
  let v = BigInt(value);
  const chars = new Array(width).fill("0");
  for (let i = width - 1; i >= 0; i--) {
    chars[i] = B62[Number(v % 62n)];
    v /= 62n;
  }
  return chars.join("");
}
function fromBase62Fixed(text) {
  let v = 0n;
  for (let i = 0; i < text.length; i++) {
    const idx = B62.indexOf(text[i]);
    if (idx < 0) throw new Error("分享码含非法字符");
    v = v * 62n + BigInt(idx);
  }
  return v;
}
function bytesToBase62(bytes) {
  let out = toBase62Fixed(bytes.length, 4);
  for (let i = 0; i < bytes.length; i += 8) {
    const chunk = bytes.subarray(i, Math.min(i + 8, bytes.length));
    const k = chunk.length;
    let v = 0n;
    for (let j = 0; j < k; j++) v = (v << 8n) | BigInt(chunk[j]);
    out += toBase62Fixed(v, B62_WIDTH[k]);
  }
  return out;
}
function base62ToBytes(text) {
  if (text.length < 4) throw new Error("分享码过短");
  const len = Number(fromBase62Fixed(text.slice(0, 4)));
  if (!Number.isSafeInteger(len) || len < 0 || len > MAX_CODE_CHARS) throw new Error("分享码长度非法");
  const out = new Uint8Array(len);
  let pos = 4, off = 0;
  while (off < len) {
    const k = Math.min(8, len - off);
    const width = B62_WIDTH[k];
    if (pos + width > text.length) throw new Error("分享码数据截断");
    let v = fromBase62Fixed(text.slice(pos, pos + width));
    for (let j = 0; j < k; j++) {
      out[off + k - 1 - j] = Number(v & 255n);
      v >>= 8n;
    }
    pos += width; off += k;
  }
  if (pos !== text.length) throw new Error("分享码末尾有多余数据");
  return out;
}
function groupCode(text, prefix) {
  let out = prefix;
  for (let i = 0; i < text.length; i += 12) out += (i ? " " : "") + text.slice(i, i + 12);
  return out;
}

function cleanShareBody(text, prefix) {
  if (typeof text !== "string") throw new Error("分享码无效");
  if (text.length > MAX_CODE_CHARS) throw new Error("分享码过长");
  let clean = text.trim().replace(/[^0-9A-Za-z]/g, "");
  if (clean.slice(0, prefix.length).toUpperCase() === prefix.toUpperCase()) clean = clean.slice(prefix.length);
  if (!clean) throw new Error("分享码为空");
  return clean;
}

function verifyShareCrc(bytes) {
  if (bytes.length < 12) throw new Error("分享码过短");
  const expected = new ByteReader(bytes.subarray(bytes.length - 4)).u32be();
  const actual = crc32(bytes.subarray(0, bytes.length - 4));
  if (expected !== actual) throw new Error("分享码校验失败，可能复制不完整");
}

function readShareHeader(r, expectedType) {
  if (r.u8() !== 0x46 || r.u8() !== 0x4C) throw new Error("分享码格式不符");
  const ver = r.u8();
  if (ver === 1) throw new Error("旧版分享码不支持");
  if (ver !== SHARE_VERSION) throw new Error("分享码版本不支持");
  if (r.u8() !== expectedType) throw new Error("分享码类型不符");
}

function encodeLibraryCode(s) {
  const w = new ByteWriter();
  w.u8(0x46); w.u8(0x4C); w.u8(SHARE_VERSION); w.u8(SHARE_TYPE_LIBRARY);
  w.varint(s.field.cols); w.varint(s.field.rows);
  const libName = normalizeLibraryName(s.libraryName);
  const lb = new TextEncoder().encode(libName);
  if (lb.length > LIB_NAME_MAX_BYTES) throw new Error("建筑库名称过长，无法分享");
  w.varint(lb.length); w.raw(lb);
  w.varint(s.buildings.length);
  for (const b of s.buildings) {
    const nb = new TextEncoder().encode(b.name);
    if (nb.length > NAME_MAX_BYTES) throw new Error("建筑名称过长，无法分享");
    w.varint(b.sid); w.varint(nb.length); w.raw(nb);
    w.varint(b.w); w.varint(b.h); w.varint(b.totalQty);
    const rgb = hexToRgb(b.color);
    w.u8(rgb[0]); w.u8(rgb[1]); w.u8(rgb[2]);
  }
  const body = w.result();
  w.u32be(crc32(body));
  return groupCode(bytesToBase62(w.result()), "FARM1:");
}

function decodeLibraryCode(text) {
  const bytes = base62ToBytes(cleanShareBody(text, "FARM1"));
  verifyShareCrc(bytes);
  const r = new ByteReader(bytes);
  readShareHeader(r, SHARE_TYPE_LIBRARY);
  const cols = r.varint(), rows = r.varint();
  if (cols < 1 || cols > MAX_GRID || rows < 1 || rows > MAX_GRID) throw new Error("场地尺寸非法");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const libNameLen = r.varint();
  if (libNameLen > LIB_NAME_MAX_BYTES) throw new Error("建筑库名称过长");
  let libraryName;
  try { libraryName = decoder.decode(r.raw(libNameLen)); } catch (e) { throw new Error("建筑库名称编码非法"); }
  libraryName = normalizeLibraryName(libraryName);
  const bc = r.varint();
  if (bc > MAX_BUILDINGS) throw new Error("建筑种类过多");
  const seenSid = new Set();
  const buildings = [];
  for (let i = 0; i < bc; i++) {
    const sid = r.varint();
    if (sid < 1 || sid > MAX_BUILDINGS || seenSid.has(sid)) throw new Error("建筑 sid 非法或重复");
    seenSid.add(sid);
    const nlen = r.varint();
    if (nlen > NAME_MAX_BYTES) throw new Error("建筑名称过长");
    let name;
    try { name = decoder.decode(r.raw(nlen)); } catch (e) { throw new Error("建筑名称编码非法"); }
    name = name.trim();
    if (!name) throw new Error("建筑名称为空");
    const bw = r.varint(), bh = r.varint(), qty = r.varint();
    if (bw < 1 || bw > MAX_GRID || bh < 1 || bh > MAX_GRID) throw new Error("建筑尺寸非法");
    if (qty > MAX_QTY) throw new Error("建筑数量非法");
    const color = rgbToHex(r.u8(), r.u8(), r.u8());
    buildings.push({ id: uid(), sid: sid, name: name, w: bw, h: bh, totalQty: qty, color: color });
  }
  if (r.pos !== bytes.length - 4) throw new Error("分享码末尾有多余数据");
  return { field: { cols: cols, rows: rows }, buildings: buildings, libraryName: libraryName };
}

function encodeCanvasCode(s) {
  const sidOf = new Map(s.buildings.map(function(b){ return [b.id, b.sid]; }));
  const bySid = new Map();
  for (const p of s.placements) {
    const sid = sidOf.get(p.buildingId);
    if (!isInt(sid)) continue;
    const rot = !!p.rot;
    const key = sid + ":" + (rot ? 1 : 0);
    if (!bySid.has(key)) bySid.set(key, { sid: sid, rot: rot, list: [] });
    bySid.get(key).list.push({ x: p.x, y: p.y });
  }
  const records = [];
  const cellKey = function(x, y){ return x + "," + y; };
  for (const group of bySid.values()) {
    const sid = group.sid, rot = group.rot, list = group.list;
    const used = new Set();
    const rows = new Map();
    for (const pt of list) {
      if (!rows.has(pt.y)) rows.set(pt.y, []);
      rows.get(pt.y).push(pt);
    }
    for (const [y, arr] of rows) {
      arr.sort(function(a, b){ return a.x - b.x; });
      const pos = new Map(arr.map(function(p){ return [p.x, p]; }));
      for (const pt of arr) {
        if (used.has(cellKey(pt.x, pt.y))) continue;
        let step = 0;
        for (const q of arr) {
          if (q.x > pt.x && !used.has(cellKey(q.x, q.y))) { step = q.x - pt.x; break; }
        }
        if (step < 1 || step > MAX_STEP) continue;
        let count = 1;
        while (pos.has(pt.x + count * step) && !used.has(cellKey(pt.x + count * step, pt.y))) count++;
        if (count >= 2) {
          for (let k = 0; k < count; k++) used.add(cellKey(pt.x + k * step, pt.y));
          records.push({ type: 1, sid: sid, rot: rot, x: pt.x, y: pt.y, count: count, step: step });
        }
      }
    }
    const colGroups = new Map();
    for (const pt of list) {
      if (used.has(cellKey(pt.x, pt.y))) continue;
      if (!colGroups.has(pt.x)) colGroups.set(pt.x, []);
      colGroups.get(pt.x).push(pt);
    }
    for (const [x, arr] of colGroups) {
      arr.sort(function(a, b){ return a.y - b.y; });
      const ySet = new Set(arr.map(function(p){ return p.y; }));
      for (const pt of arr) {
        if (used.has(cellKey(pt.x, pt.y))) continue;
        let step = 0;
        for (const q of arr) {
          if (q.y > pt.y && !used.has(cellKey(pt.x, q.y))) { step = q.y - pt.y; break; }
        }
        if (step < 1 || step > MAX_STEP) continue;
        let count = 1;
        while (ySet.has(pt.y + count * step) && !used.has(cellKey(pt.x, pt.y + count * step))) count++;
        if (count >= 2) {
          for (let k = 0; k < count; k++) used.add(cellKey(pt.x, pt.y + k * step));
          records.push({ type: 2, sid: sid, rot: rot, x: pt.x, y: pt.y, count: count, step: step });
        }
      }
    }
    for (const pt of list) {
      if (used.has(cellKey(pt.x, pt.y))) continue;
      used.add(cellKey(pt.x, pt.y));
      records.push({ type: 0, sid: sid, rot: rot, x: pt.x, y: pt.y });
    }
  }
  if (records.length > MAX_RUN_RECORDS) throw new Error("分享码记录过多");
  const w = new ByteWriter();
  w.u8(0x46); w.u8(0x4C); w.u8(SHARE_VERSION); w.u8(SHARE_TYPE_CANVAS);
  w.varint(s.field.cols); w.varint(s.field.rows);
  w.varint(records.length);
  for (const rec of records) {
    w.u8(rec.type | (rec.rot ? 0x80 : 0)); w.varint(rec.sid); w.varint(rec.x); w.varint(rec.y);
    if (rec.type === 1 || rec.type === 2) { w.varint(rec.count); w.varint(rec.step); }
  }
  const body = w.result();
  w.u32be(crc32(body));
  return groupCode(bytesToBase62(w.result()), "FARM2:");
}

function decodeCanvasCode(text) {
  const bytes = base62ToBytes(cleanShareBody(text, "FARM2"));
  verifyShareCrc(bytes);
  const r = new ByteReader(bytes);
  readShareHeader(r, SHARE_TYPE_CANVAS);
  const cols = r.varint(), rows = r.varint();
  if (cols < 1 || cols > MAX_GRID || rows < 1 || rows > MAX_GRID) throw new Error("场地尺寸非法");
  const rc = r.varint();
  if (rc > MAX_RUN_RECORDS) throw new Error("分享码记录过多");
  const entries = [];
  const sidCounts = new Map();
  let expanded = 0;
  for (let i = 0; i < rc; i++) {
    const flag = r.u8();
    const rot = !!(flag & 0x80);
    const type = flag & 0x7f;
    if (type !== 0 && type !== 1 && type !== 2) throw new Error("分享码记录类型非法");
    const sid = r.varint();
    if (sid < 1 || sid > MAX_BUILDINGS) throw new Error("建筑 sid 非法");
    const x = r.varint(), y = r.varint();
    if (x >= cols || y >= rows) throw new Error("摆放锚点超出场地");
    let count = 1, step = 1;
    if (type === 1 || type === 2) {
      count = r.varint(); step = r.varint();
      if (count < 1 || count > MAX_PLACEMENTS || expanded + count > MAX_PLACEMENTS) throw new Error("摆放数量过多");
      if (step < 1 || step > MAX_STEP) throw new Error("游程步长非法");
      const endpoint = type === 1 ? x + (count - 1) * step : y + (count - 1) * step;
      if (endpoint >= (type === 1 ? cols : rows)) throw new Error("游程超出场地");
    } else if (expanded + 1 > MAX_PLACEMENTS) {
      throw new Error("摆放数量过多");
    }
    expanded += count;
    for (let k = 0; k < count; k++) {
      entries.push({ sid: sid, rot: rot, x: type === 1 ? x + k * step : x, y: type === 2 ? y + k * step : y });
    }
    sidCounts.set(sid, (sidCounts.get(sid) || 0) + count);
  }
  if (r.pos !== bytes.length - 4) throw new Error("分享码末尾有多余数据");
  return { field: { cols: cols, rows: rows }, entries: entries, sidCounts: sidCounts, recordCount: rc };
}

function decodeShareText(text) {
  if (typeof text !== "string") throw new Error("分享码无效");
  const matches = Array.from(text.matchAll(/(FARM[12])\s*:/gi));
  if (matches.length === 0) throw new Error("未识别到 FARM1/FARM2 分享码");
  const parts = {};
  for (let i = 0; i < matches.length; i++) {
    const type = matches[i][1].toUpperCase();
    if (parts[type]) throw new Error("重复出现 " + type + " 分享码");
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    parts[type] = text.slice(start, end);
  }
  return parts;
}

function buildImportPlan(text, currentState) {
  const parts = decodeShareText(text);
  let field = { cols: currentState.field.cols, rows: currentState.field.rows };
  let buildings = null;
  let placements = null;
  let libraryName = currentState.libraryName;
  const notes = [];
  const placeholderSids = [];
  const overQuotaSids = [];

  if (parts.FARM1) {
    const lib = decodeLibraryCode(parts.FARM1);
    field = { cols: lib.field.cols, rows: lib.field.rows };
    buildings = lib.buildings;
    placements = [];
    libraryName = lib.libraryName;
    notes.push("FARM1：已覆盖建筑库与场地尺寸，并清空画布");
  }

  if (parts.FARM2) {
    const canvas = decodeCanvasCode(parts.FARM2);
    field = { cols: canvas.field.cols, rows: canvas.field.rows };
    if (!buildings) buildings = currentState.buildings.map(function(b){ return Object.assign({}, b); });
    const sidMap = new Map();
    for (const b of buildings) {
      if (sidMap.has(b.sid)) throw new Error("建筑库存在重复 sid");
      sidMap.set(b.sid, b);
    }
    placements = [];
    for (const [sid, count] of canvas.sidCounts) {
      let b = sidMap.get(sid);
      if (!b) {
        b = { id: uid(), sid: sid, name: "未知建筑(sid " + sid + ")", w: 1, h: 1, totalQty: count, color: "#888888" };
        buildings.push(b);
        sidMap.set(sid, b);
        placeholderSids.push(sid);
      } else if (count > b.totalQty) {
        overQuotaSids.push(sid);
      }
    }
    for (const e of canvas.entries) {
      const b = sidMap.get(e.sid);
      placements.push({ id: uid(), buildingId: b.id, x: e.x, y: e.y, rot: !!e.rot });
    }
    notes.push("FARM2：以 FARM2 场地尺寸恢复摆放");
  }

  const checked = validateState({
    format: "farm-layout", version: VERSION,
    field: field, buildings: buildings, placements: placements,
    camera: currentState.camera, libraryName: libraryName
  });
  return {
    checked: checked,
    hasF1: !!parts.FARM1, hasF2: !!parts.FARM2,
    overQuotaSids: overQuotaSids,
    placeholderSids: placeholderSids,
    notes: notes
  };
}

