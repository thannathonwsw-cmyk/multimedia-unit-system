import React, { useEffect, useMemo, useState } from "react";
import { DB, ClinicMonth, ClinicRow, ClinicCell, uid, nowISO, DEFAULT_CLINIC_PRESETS } from "../types";
import { Session, can } from "../lib/auth";
import { Badge } from "../ui";

type Props = { db: DB; update: (fn: (d: DB) => DB, audit?: any) => void; session: Session };
type Pick = { rowId: string; key: string };

const DOWS = [
  { k: 1, label: "จันทร์" },
  { k: 2, label: "อังคาร" },
  { k: 3, label: "พุธ" },
  { k: 4, label: "พฤหัสบดี" },
  { k: 5, label: "ศุกร์" },
];
const SLOTS = [
  { k: "am", label: "เช้า", from: "08:00", to: "12:00" },
  { k: "pm", label: "บ่าย", from: "13:00", to: "16:00" },
];
const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const ROW_COLORS = ["#5b9bd5", "#ff66c4", "#f8cbad", "#e06666", "#93c47d", "#ffe599"];
const CLINIC_SUGGESTIONS = [
  "คลินิกสตอรี่ในเนอร์", "FU, ศัลย์ SC", "ค.บัณฑิต อ.3", "OM", "บริการ", "ผู้สูงอายุ",
  "ขั้นเชื้อ", "ลิกทัน", "CCDD", "ค.บัณฑิตชั้น 2", "เด็ก", "OR", "สิ่งพิมพ์",
  "แทนเวรเที่ยวในเนอร์", "Backup Data Clinic / VDO การเรียนการสอน",
];
const ck = (dow: number, slot: string) => `${dow}-${slot}`;
const mid = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const cellItems = (c?: ClinicCell): string[] => (c?.items?.length ? c.items : (c?.text ? c.text.split("\n").map(t => t.trim()).filter(Boolean) : []));
const cellDisplay = (c?: ClinicCell): string => (c?.items?.length ? c.items.join(", ") : (c?.text ?? ""));

function monthLabel(id: string) {
  const [y, m] = id.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return `1 ${TH_M[m - 1]} - ${last} ${TH_M[m - 1]} ${String((y + 543) % 100).padStart(2, "0")}`;
}
function ink(hex: string) {
  const h = (hex || "#888888").replace("#", "");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#14213d" : "#ffffff";
}
const c = (text: string): ClinicCell => ({ text });

function seedMonth(id: string, db: DB): ClinicMonth {
  const rows: ClinicRow[] = db.staff.map((s, i) => ({
    id: uid(), label: s.firstName, color: s.color || ROW_COLORS[i % ROW_COLORS.length], staffId: s.id, cells: {},
  }));
  rows.push({ id: uid(), label: "เวรรวม (นพท.)", color: ROW_COLORS[5], cells: {} });
  return { id, rows, updatedAt: nowISO() };
}

function emptyRows(db: DB): ClinicRow[] {
  const rows: ClinicRow[] = db.staff.slice(0, 6).map((s, i) => ({ id: uid(), label: s.firstName, color: s.color || ROW_COLORS[i % ROW_COLORS.length], staffId: s.id, cells: {} }));
  if (!rows.length) ["วิทูร", "อุทัย", "อำนวย", "ชุลีมา", "สมานชัย"].forEach((n, i) => rows.push({ id: uid(), label: n, color: ROW_COLORS[i], cells: {} }));
  rows.push({ id: uid(), label: "เวรรวม (นพท.)", color: ROW_COLORS[5], cells: {} });
  return rows;
}

export default function ClinicDuty({ db, update, session }: Props) {
  const editable = can.edit(session.role);
  const months: ClinicMonth[] = db.clinic ?? [];
  const presets: string[] = db.clinicPresets ?? DEFAULT_CLINIC_PRESETS;
  const [cur, setCur] = useState(() => { const d = new Date(); return mid(d.getFullYear(), d.getMonth()); });
  const [view, setView] = useState<"roster" | "person">("roster");
  const [personId, setPersonId] = useState("");
  const [editCell, setEditCell] = useState<Pick | null>(null);
  const [draft, setDraft] = useState<{ items: string[]; cancelled: boolean; note: string; cover: string }>({ items: [], cancelled: false, note: "", cover: "" });
  const [customTask, setCustomTask] = useState("");
  const [swapMode, setSwapMode] = useState(false);
  const [swapA, setSwapA] = useState<Pick | null>(null);
  const [swapB, setSwapB] = useState<Pick | null>(null);
  const [undoStack, setUndoStack] = useState<ClinicMonth[][]>([]);
  const [showRows, setShowRows] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [dayDetail, setDayDetail] = useState<string | null>(null);
  const [newRowLabel, setNewRowLabel] = useState("");
  const [newStaffId, setNewStaffId] = useState("");
  const [newPreset, setNewPreset] = useState("");

  const month = months.find(m => m.id === cur) ?? null;
  const [cy, cm] = cur.split("-").map(Number);

  useEffect(() => {
    if (months.length === 0) {
      const d = new Date();
      update(dd => ({ ...dd, clinic: [seedMonth(mid(d.getFullYear(), d.getMonth()), dd)] }),
        { action: "สร้างตารางเวรถ่ายภาพเริ่มต้น", entity: "clinic", summary: "เดือนปัจจุบัน" });
    }
  }, [months.length]);
    useEffect(() => {
    const ms = db.clinic ?? [];
    let changed = false;
    const next = ms.map(m => ({
      ...m,
      rows: m.rows.map(r => {
        const s = r.staffId ? db.staff.find(x => x.id === r.staffId) : db.staff.find(x => x.firstName === r.label);
        if (s && (r.label !== s.firstName || r.staffId !== s.id || (s.color && r.color !== s.color))) {
          changed = true;
          return { ...r, label: s.firstName, staffId: s.id, color: s.color || r.color };
        }
        return r;
      }),
    }));
    if (changed) update(d => ({ ...d, clinic: next }), { action: "ซิงค์ชื่อแถวเวรจากทะเบียน", entity: "clinic", summary: "อัตโนมัติ" });
  }, [db.staff, db.clinic]);

  function mutate(fn: (ms: ClinicMonth[]) => ClinicMonth[], audit: any) {
    setUndoStack(s => [...s.slice(-9), clone(months)]);
    update(d => ({ ...d, clinic: fn(clone(d.clinic ?? [])) }), audit);
  }
  function undo() {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setUndoStack(s => s.slice(0, -1));
    update(d => ({ ...d, clinic: clone(prev) }), { action: "เลิกทำล่าสุด (ตารางเวร)", entity: "clinic", summary: cur });
  }
  const rowOf = (id: string) => month?.rows.find(r => r.id === id);
  const descOf = (p: Pick) => {
    const r = rowOf(p.rowId);
    const [dw, sl] = p.key.split("-");
    return `${r?.label ?? "?"} ${DOWS.find(d => d.k === +dw)?.label ?? ""}${SLOTS.find(s => s.k === sl)?.label ?? ""}`;
  };

  function setCell(p: Pick, cell: ClinicCell | null) {
    mutate(ms => ms.map(m => m.id !== cur ? m : {
      ...m, updatedAt: nowISO(),
      rows: m.rows.map(r => {
        if (r.id !== p.rowId) return r;
        const cells = { ...r.cells };
        if (cell) cells[p.key] = cell; else delete cells[p.key];
        return { ...r, cells };
      }),
    }), { action: cell ? "แก้ไขเวรถ่ายภาพ" : "ล้างเวรถ่ายภาพ", entity: "clinic", summary: `${monthLabel(cur)} • ${descOf(p)}` });
  }

  function onCellClick(p: Pick) {
    if (!editable) return;
    if (swapMode) {
      if (!swapA) { setSwapA(p); return; }
      if (swapA.rowId === p.rowId && swapA.key === p.key) { setSwapA(null); return; }
      setSwapB(p); return;
    }
    const cell = rowOf(p.rowId)?.cells[p.key];
    setEditCell(p);
    setDraft({ items: cellItems(cell), cancelled: !!cell?.cancelled, note: cell?.note ?? "", cover: cell?.cover ?? "" });
    setCustomTask("");
  }

  function confirmSwap() {
    if (!swapA || !swapB) return;
    const a = swapA, b = swapB;
    mutate(ms => ms.map(m => {
      if (m.id !== cur) return m;
      const rows = m.rows.map(r => ({ ...r, cells: { ...r.cells } }));
      const ra = rows.find(r => r.id === a.rowId);
      const rb = rows.find(r => r.id === b.rowId);
      if (!ra || !rb) return m;
      const ca = ra.cells[a.key], cb = rb.cells[b.key];
      if (cb) ra.cells[a.key] = cb; else delete ra.cells[a.key];
      if (ca) rb.cells[b.key] = ca; else delete rb.cells[b.key];
      return { ...m, rows, updatedAt: nowISO() };
    }), { action: "สลับเวรถ่ายภาพ", entity: "clinic", summary: `${descOf(a)} ↔ ${descOf(b)}` });
    setSwapA(null); setSwapB(null);
  }

  function createMonth(copy: boolean) {
    const src = copy ? months.slice().sort((a, b) => b.id.localeCompare(a.id))[0] : null;
    const rows = src ? src.rows.map(r => ({ ...clone(r), id: uid() })) : emptyRows(db);
    mutate(ms => [...ms.filter(m => m.id !== cur), { id: cur, rows, updatedAt: nowISO() }],
      { action: "สร้างตารางเวรเดือน", entity: "clinic", summary: `${cur}${copy ? " (คัดลอกเดือนก่อน)" : ""}` });
  }
  function deleteMonth() {
    if (!confirm(`ลบตารางเวรเดือน ${monthLabel(cur)} ทั้งเดือน?`)) return;
    mutate(ms => ms.filter(m => m.id !== cur), { action: "ลบตารางเวรเดือน", entity: "clinic", summary: cur });
  }
  function updRow(id: string, patch: Partial<ClinicRow>) {
    mutate(ms => ms.map(m => m.id !== cur ? m : { ...m, rows: m.rows.map(r => (r.id === id ? { ...r, ...patch } : r)) }),
      { action: "แก้ไขแถวเวร", entity: "clinic", summary: rowOf(id)?.label ?? id });
  }
  function linkStaff(rowId: string, staffId: string) {
    if (!staffId) { updRow(rowId, { staffId: undefined }); return; }
    const s = db.staff.find(x => x.id === staffId);
    if (!s) return;
    updRow(rowId, { staffId, label: s.firstName, color: s.color || rowOf(rowId)?.color || ROW_COLORS[0] });
  }
  function moveRow(id: string, dir: -1 | 1) {
    mutate(ms => ms.map(m => {
      if (m.id !== cur) return m;
      const rows = m.rows.slice();
      const i = rows.findIndex(r => r.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= rows.length) return m;
      const [x] = rows.splice(i, 1); rows.splice(j, 0, x);
      return { ...m, rows };
    }), { action: "จัดลำดับแถวเวร", entity: "clinic", summary: rowOf(id)?.label ?? id });
  }
  function addRowFromStaff() {
    const s = db.staff.find(x => x.id === newStaffId);
    if (!s) { alert("เลือกสมาชิกจากทะเบียนก่อน"); return; }
    mutate(ms => ms.map(m => m.id !== cur ? m : { ...m, rows: [...m.rows, { id: uid(), label: s.firstName, color: s.color || ROW_COLORS[m.rows.length % ROW_COLORS.length], staffId: s.id, cells: {} }] }),
      { action: "เพิ่มแถวเวรจากทะเบียน", entity: "clinic", summary: `${s.firstName} ${s.lastName}` });
    setNewStaffId("");
  }
  function addRowCustom() {
    if (!newRowLabel.trim()) return;
    mutate(ms => ms.map(m => m.id !== cur ? m : { ...m, rows: [...m.rows, { id: uid(), label: newRowLabel.trim(), color: ROW_COLORS[m.rows.length % ROW_COLORS.length], cells: {} }] }),
      { action: "เพิ่มแถวเวร", entity: "clinic", summary: newRowLabel.trim() });
    setNewRowLabel("");
  }
  function removeRow(id: string) {
    if (!confirm(`ลบแถว "${rowOf(id)?.label}" ทั้งแถว?`)) return;
    mutate(ms => ms.map(m => m.id !== cur ? m : { ...m, rows: m.rows.filter(r => r.id !== id) }),
      { action: "ลบแถวเวร", entity: "clinic", summary: rowOf(id)?.label ?? id });
  }
    function syncRowsFromStaff() {
    if (!month) return;
    if (!confirm("สร้างแถวเวรจากทะเบียนสมาชิกหน่วยทั้งหมด?\n• เวรเดิมของคนที่ชื่อ/รหัสตรงกันจะถูกย้ายมา\n• แถวกำหนดเองเช่น เวรรวม (นพท.) คงอยู่\n• แถวชื่อเก่าที่ไม่ตรงทะเบียนใครจะถูกลบ")) return;
    mutate(ms => ms.map(m => {
      if (m.id !== cur) return m;
      const old = m.rows;
      const staffRows: ClinicRow[] = db.staff.map((s, i) => {
        const prev = old.find(r => r.staffId === s.id) ?? old.find(r => r.label === s.firstName);
        return { id: prev?.id ?? uid(), label: s.firstName, color: s.color || ROW_COLORS[i % ROW_COLORS.length], staffId: s.id, cells: prev?.cells ?? {} };
      });
      const custom = old.filter(r => !r.staffId && !db.staff.some(s => s.firstName === r.label) && /เวรรวม|\(/.test(r.label));
      return { ...m, rows: [...staffRows, ...custom], updatedAt: nowISO() };
    }), { action: "ซิงค์แถวเวรจากทะเบียน", entity: "clinic", summary: monthLabel(cur) });
  }
  function setPresets(next: string[]) {
    update(d => ({ ...d, clinicPresets: next }), { action: "แก้ไขรายชื่อคลินิก/งาน", entity: "clinic", summary: `${next.length} รายการ` });
  }
  function seedClinics() {
    const missing = CLINIC_SUGGESTIONS.filter(x => !presets.includes(x));
    if (!missing.length) { alert("มีรายชื่อคลินิกมาตรฐานครบแล้ว"); return; }
    setPresets([...presets, ...missing]);
  }

  const person = month?.rows.find(r => r.id === personId) ?? month?.rows[0];
  const calCells = useMemo(() => {
    const first = new Date(cy, cm - 1, 1);
    const start = first.getDay();
    const days = new Date(cy, cm, 0).getDate();
    return [...Array(start).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)] as (number | null)[];
  }, [cy, cm]);
  const todayKey = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const upcoming = useMemo(() => {
    if (!person) return [];
    const out: { date: string; slot: string; cell: ClinicCell }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(Date.now() + i * 86400000);
      const dow = d.getDay();
      if (dow < 1 || dow > 5) continue;
      for (const s of SLOTS) {
        const cell = person.cells[ck(dow, s.k)];
        if (cell) out.push({ date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, slot: s.label, cell });
      }
    }
    return out;
  }, [person]);

  const editRow = editCell ? rowOf(editCell.rowId) : null;
  const [edDow, edSlot] = editCell ? editCell.key.split("-") : ["", ""];

  return (
    <>
      <div className="card no-print">
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div className="row">
            <button className="icon-btn" title="เดือนก่อน" onClick={() => { const d = new Date(cy, cm - 2, 1); setCur(mid(d.getFullYear(), d.getMonth())); setDayDetail(null); }}>‹</button>
            <select style={{ width: "auto" }} value={cur} onChange={e => { setCur(e.target.value); setDayDetail(null); }}>
              {!months.some(m => m.id === cur) && <option value={cur}>{monthLabel(cur)} (ยังไม่มีตาราง)</option>}
              {months.slice().sort((a, b) => b.id.localeCompare(a.id)).map(m => <option key={m.id} value={m.id}>{m.label || monthLabel(m.id)}</option>)}
            </select>
            <button className="icon-btn" title="เดือนถัดไป" onClick={() => { const d = new Date(cy, cm, 1); setCur(mid(d.getFullYear(), d.getMonth())); setDayDetail(null); }}>›</button>
            <strong>{month?.label || monthLabel(cur)}</strong>
          </div>
          <div className="seg">
            <button className={view === "roster" ? "on" : ""} onClick={() => setView("roster")}>ตารางเวร</button>
            <button className={view === "person" ? "on" : ""} onClick={() => setView("person")}>ปฏิทินรายคน</button>
          </div>
        </div>
        <div className="row" style={{ marginTop: 10, gap: 6, flexWrap: "wrap" }}>
          {editable && <button className={swapMode ? "btn primary" : "btn"} onClick={() => { setSwapMode(s => !s); setSwapA(null); setSwapB(null); }}>{swapMode ? "ออกจากโหมดสลับ" : "🔁 สลับเวร"}</button>}
          {editable && <button className="btn" disabled={!undoStack.length} onClick={undo}>↩ เลิกทำล่าสุด</button>}
          <button className="btn" onClick={() => window.print()}>🖨 พิมพ์ตาราง</button>
          {editable && <button className="btn" onClick={() => setShowRows(s => !s)}>👥 แถว/สี</button>}
          {editable && <button className="btn" onClick={syncRowsFromStaff}>🔄 ซิงค์ชื่อจากทะเบียน</button>}
          {editable && <button className="btn" onClick={() => setShowPresets(s => !s)}>🏥 รายชื่อคลินิก/งาน</button>}
          {month && editable && <button className="btn danger" onClick={deleteMonth}>ลบเดือนนี้</button>}
        </div>
        {month && editable && (
          <label className="muted" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: ".85em", marginTop: 10 }}>ป้ายหัวตาราง:
            <input style={{ width: 240 }} value={month.label ?? ""} placeholder={monthLabel(cur)}
              onChange={e => mutate(ms => ms.map(m => m.id === cur ? { ...m, label: e.target.value } : m), { action: "แก้ป้ายหัวตารางเวร", entity: "clinic", summary: cur })} />
          </label>
        )}
        {!month && (
          <div className="row" style={{ marginTop: 12 }}>
            <span className="muted">ยังไม่มีตารางเวรเดือนนี้ —</span>
            <button className="btn primary" onClick={() => createMonth(true)}>คัดลอกจากเดือนล่าสุด</button>
            <button className="btn" onClick={() => createMonth(false)}>สร้างเดือนว่าง</button>
          </div>
        )}
      </div>

      {showRows && month && editable && (
        <div className="card no-print">
          <h3>👥 แถวเวร: ผูกชื่อจากทะเบียนสมาชิกหน่วย</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {month.rows.map((r, i) => (
              <div key={r.id} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <input type="color" style={{ width: 46 }} value={r.color} onChange={e => updRow(r.id, { color: e.target.value })} />
                <select style={{ width: "auto", minWidth: 180 }} value={r.staffId ?? ""} onChange={e => linkStaff(r.id, e.target.value)}>
                  <option value="">— กำหนดเอง / ไม่ผูกทะเบียน —</option>
                  {db.staff.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                </select>
                <input style={{ flex: 1, minWidth: 120 }} value={r.label} onChange={e => updRow(r.id, { label: e.target.value })} />
                <button className="btn" disabled={i === 0} onClick={() => moveRow(r.id, -1)}>↑</button>
                <button className="btn" disabled={i === month.rows.length - 1} onClick={() => moveRow(r.id, 1)}>↓</button>
                <button className="btn danger" onClick={() => removeRow(r.id)}>ลบ</button>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}>
            <select style={{ width: "auto", minWidth: 200 }} value={newStaffId} onChange={e => setNewStaffId(e.target.value)}>
              <option value="">— เลือกสมาชิกจากทะเบียน —</option>
              {db.staff.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
            </select>
            <button className="btn primary" onClick={addRowFromStaff}>+ เพิ่มจากทะเบียน</button>
            <input style={{ flex: 1, minWidth: 140 }} placeholder="หรือชื่อแถวกำหนดเอง (เช่น เวรรวม นพท.)" value={newRowLabel} onChange={e => setNewRowLabel(e.target.value)} />
            <button className="btn" onClick={addRowCustom}>+ เพิ่มกำหนดเอง</button>
          </div>
        </div>
      )}

      {showPresets && editable && (
        <div className="card no-print">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <h3>🏥 รายชื่อคลินิก / ประเภทงาน (ตัวเลือกในช่องเวร)</h3>
            <button className="btn" onClick={seedClinics}>+ เติมรายชื่อคลินิกมาตรฐาน</button>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {presets.map((p, i) => (
              <div key={i} className="row" style={{ gap: 8 }}>
                <input style={{ flex: 1 }} value={p} onChange={e => setPresets(presets.map((x, j) => (j === i ? e.target.value : x)))} />
                <button className="btn danger" onClick={() => setPresets(presets.filter((_, j) => j !== i))}>ลบ</button>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <input style={{ flex: 1 }} placeholder="เพิ่มคลินิก/งานใหม่..." value={newPreset} onChange={e => setNewPreset(e.target.value)} />
            <button className="btn primary" onClick={() => { if (newPreset.trim()) { setPresets([...presets, newPreset.trim()]); setNewPreset(""); } }}>+ เพิ่ม</button>
          </div>
        </div>
      )}

      {month && view === "roster" && (
        <div className="card">
          <table className="clinic-table">
            <thead>
              <tr>
                <th rowSpan={3} className="clinic-name-head">ชื่อ</th>
                <th colSpan={10} className="clinic-title">งานถ่ายภาพ<span>{month.label || monthLabel(cur)}</span></th>
              </tr>
              <tr>{DOWS.map(d => <th key={d.k} colSpan={2}>{d.label}</th>)}</tr>
              <tr>{DOWS.map(d => SLOTS.map(s => <th key={`${d.k}-${s.k}`} className="clinic-slot">{s.label}<em>{s.from}–{s.to}</em></th>))}</tr>
            </thead>
            <tbody>
              {month.rows.map(r => (
                <tr key={r.id}>
                  <td className="clinic-rowlabel" style={{ background: r.color, color: ink(r.color) }}>{r.label}</td>
                  {DOWS.map(d => SLOTS.map(s => {
                    const key = ck(d.k, s.k);
                    const cell = r.cells[key];
                    const picked = (swapA && swapA.rowId === r.id && swapA.key === key) || (swapB && swapB.rowId === r.id && swapB.key === key);
                    return (
                      <td key={key}
                        className={"clinic-cell" + (cell?.cancelled ? " off" : "") + (picked ? " pick" : "")}
                        title={cell?.note || (editable ? "แตะเพื่อแก้ไขเวร" : "")}
                        onClick={() => onCellClick({ rowId: r.id, key })}>
                        {cell
                          ? <div className="clinic-celltext" style={cell.cancelled ? { textDecoration: "line-through", opacity: .55 } : undefined}>{cellDisplay(cell)}</div>
                          : <span className="clinic-empty">·</span>}
                        {cell?.cancelled && <span className="badge clinic-offbadge">งดเวร</span>}
                        {cell?.cover && <div className="clinic-cover">แทน: {cell.cover}</div>}
                        {cell?.note && <div className="clinic-note">📝 {cell.note}</div>}
                      </td>
                    );
                  }))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted no-print" style={{ fontSize: ".82em", marginTop: 8 }}>
            {editable ? "แตะช่องเพื่อเลือกคลินิก/งานได้ไม่จำกัดต่อช่วง • โหมดสลับเวร: แตะช่องแรกแล้วช่องที่สอง • ช่องงดจะขีดฆ่าและติดป้ายงด" : "มุมมองอ่านอย่างเดียว — สิทธิ์แก้ไขเฉพาะเจ้าหน้าที่"}
          </p>
        </div>
      )}

      {month && view === "person" && (
        <div className="card">
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {month.rows.map(r => (
              <button key={r.id} className={person?.id === r.id ? "btn primary" : "btn"} onClick={() => { setPersonId(r.id); setDayDetail(null); }}>
                <i className="pdot" style={{ background: r.color }} />{r.label}
              </button>
            ))}
          </div>
          <div className="clinic-cal" style={{ marginTop: 12 }}>
            {["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].map(d => <div key={d} className="muted" style={{ textAlign: "center", fontSize: ".78em" }}>{d}</div>)}
            {calCells.map((d, i) => {
              if (d === null) return <div key={`e${i}`} />;
              const key = `${cur}-${String(d).padStart(2, "0")}`;
              const dow = new Date(cy, cm - 1, d).getDay();
              const weekend = dow === 0 || dow === 6;
              const am = person?.cells[ck(dow, "am")];
              const pm = person?.cells[ck(dow, "pm")];
              return (
                <button key={d} className={"clinic-day" + (weekend ? " weekend" : "") + (key === todayKey ? " today" : "")}
                  onClick={() => !weekend && setDayDetail(dayDetail === key ? null : key)}>
                  <strong style={{ fontSize: ".85em" }}>{d}</strong>
                  {weekend ? <span className="muted" style={{ fontSize: ".7em" }}>—</span> : (
                    <>
                      <span className="slotline" style={am?.cancelled ? { textDecoration: "line-through", opacity: .6 } : undefined}>เช้า: {cellDisplay(am) || "ว่าง"}</span>
                      <span className="slotline" style={pm?.cancelled ? { textDecoration: "line-through", opacity: .6 } : undefined}>บ่าย: {cellDisplay(pm) || "ว่าง"}</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
          {dayDetail && person && (
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              <strong>{new Date(dayDetail + "T00:00:00").toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} • {person.label}</strong>
              {SLOTS.map(s => {
                const dow = new Date(dayDetail + "T00:00:00").getDay();
                const key = ck(dow, s.k);
                const cell = person.cells[key];
                return (
                  <div key={s.k} className="day-bar" style={{ borderLeftColor: person.color }}>
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                      <strong>ช่วง{s.label} ({s.from}–{s.to})</strong>
                      <span className="row">
                        {cell?.cancelled && <Badge>งดเวร</Badge>}
                        {editable && <button className="btn" onClick={() => { setEditCell({ rowId: person.id, key }); const cc = cell; setDraft({ items: cellItems(cc), cancelled: !!cc?.cancelled, note: cc?.note ?? "", cover: cc?.cover ?? "" }); setCustomTask(""); }}>แก้ไข</button>}
                      </span>
                    </div>
                    <div style={{ fontSize: ".9em" }}>{cellDisplay(cell) || "ไม่มีเวร"}</div>
                    {cell?.cover && <div className="clinic-cover">ผู้ปฏิบัติแทน: {cell.cover}</div>}
                    {cell?.note && <div className="clinic-note">📝 {cell.note}</div>}
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ marginTop: 14 }}>
            <h4>⏭️ เวรของ {person?.label} ใน 7 วันข้างหน้า</h4>
            <div style={{ display: "grid", gap: 6 }}>
              {upcoming.map((u, i) => (
                <div key={i} className="day-bar" style={{ borderLeftColor: u.cell.cancelled ? "var(--red)" : person?.color }}>
                  <strong style={{ fontSize: ".9em" }}>{new Date(u.date + "T00:00:00").toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short" })} • ช่วง{u.slot}{u.cell.cancelled ? " (งด)" : ""}</strong>
                  <span className="muted" style={{ fontSize: ".82em" }}>{cellDisplay(u.cell)}</span>
                </div>
              ))}
              {upcoming.length === 0 && <p className="muted">ไม่มีเวรในช่วง 7 วันข้างหน้า</p>}
            </div>
          </div>
        </div>
      )}

      {editCell && editRow && (
        <div className="card modal-inline no-print">
          <div className="modal-inline-head">
            <h3>✏️ {editRow.label} • {DOWS.find(d => d.k === +edDow)?.label} ช่วง{SLOTS.find(s => s.k === edSlot)?.label} • {monthLabel(cur)}</h3>
            <button className="icon-btn" onClick={() => setEditCell(null)} title="ปิด">✕</button>
          </div>
          <div className="modal-inline-body">
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>คลินิก/งานที่ลงเวร (เพิ่มได้ไม่จำกัด)</label>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {draft.items.map((it, i) => (
                  <span key={i} className="chip clinic-chip">{it}
                    <button className="chip-x" title="เอาออก" onClick={() => setDraft({ ...draft, items: draft.items.filter((_, j) => j !== i) })}>✕</button>
                  </span>
                ))}
                {draft.items.length === 0 && <span className="muted" style={{ fontSize: ".85em" }}>ยังไม่ได้เลือก — เพิ่มจากรายชื่อด้านล่าง</span>}
              </div>
            </div>
            <div className="field">
              <label>เพิ่มจากรายชื่อคลินิก/งาน</label>
              <select value="" onChange={e => { if (e.target.value) setDraft({ ...draft, items: [...draft.items, e.target.value] }); }}>
                <option value="">— แตะเพื่อเพิ่ม —</option>
                {presets.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div className="field">
              <label>หรือพิมพ์งานกำหนดเอง</label>
              <div className="row" style={{ gap: 6 }}>
                <input style={{ flex: 1 }} value={customTask} placeholder="เช่น ประชุมคณะ / ถ่ายทำคลิป" onChange={e => setCustomTask(e.target.value)} />
                <button className="btn" onClick={() => { if (customTask.trim()) { setDraft({ ...draft, items: [...draft.items, customTask.trim()] }); setCustomTask(""); } }}>+ เพิ่ม</button>
              </div>
            </div>
            <div className="field">
              <label>ผู้ปฏิบัติแทน (กรณีสลับ/ฝากเวร)</label>
              <input value={draft.cover} placeholder="ชื่อผู้มาปฏิบัติแทน" onChange={e => setDraft({ ...draft, cover: e.target.value })} />
            </div>
            <div className="field">
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="checkbox" checked={draft.cancelled} onChange={e => setDraft({ ...draft, cancelled: e.target.checked })} /> งดเวรนี้
              </label>
            </div>
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>หมายเหตุ (เหตุผลงด / บันทึกสลับเวร)</label>
              <input value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} />
            </div>
            <div className="row" style={{ gridColumn: "1 / -1" }}>
              <button className="btn primary" onClick={() => {
                const items = draft.items.map(x => x.trim()).filter(Boolean);
                const text = items.join("\n");
                setCell(editCell, (items.length || draft.cancelled) ? { text, items, cancelled: draft.cancelled, note: draft.note, cover: draft.cover } : null);
                setEditCell(null);
              }}>บันทึกเวร</button>
              <button className="btn danger" onClick={() => { setCell(editCell, null); setEditCell(null); }}>ล้างช่องนี้</button>
              <button className="btn" onClick={() => setEditCell(null)}>ยกเลิก</button>
            </div>
          </div>
        </div>
      )}

      {swapMode && (
        <div className="del-bar no-print">
          <strong>🔁 โหมดสลับเวร</strong>
          {!swapA ? <span className="muted">แตะช่องแรกในตาราง</span>
            : !swapB ? <span className="muted">แตะช่องที่สอง เพื่อสลับกับ {descOf(swapA)}</span>
              : <span>{descOf(swapA)} ↔ {descOf(swapB)}</span>}
          {swapA && swapB && <button className="btn primary" onClick={confirmSwap}>ยืนยันสลับเวร</button>}
          <button className="btn" onClick={() => { setSwapA(null); setSwapB(null); }}>ล้างที่เลือก</button>
          <button className="btn" onClick={() => { setSwapMode(false); setSwapA(null); setSwapB(null); }}>ออกจากโหมดสลับ</button>
        </div>
      )}
    </>
  );
}