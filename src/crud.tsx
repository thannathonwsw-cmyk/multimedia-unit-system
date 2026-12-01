import React, { useMemo, useRef, useState } from "react";
import { DB, Row, uid, nowISO } from "./types";
import { can } from "./lib/auth";
import { Badge, fmtDateTime, Modal, useFocusScroll } from "./ui";
import { uploadAttachment, downloadAttachment, filenConnected } from "./lib/filen";

type FieldDef = { key: string; label: string; type?: string; options?: string[]; required?: boolean; placeholder?: string };
type ColDef = { key: string; label: string; type?: string; badge?: boolean; render?: (r: Row) => any };

const DELIMS = ["\t", ",", ";"];
function parseTable(text: string): string[][] {
  const lines = text.replace(/\r/g, "").split("\n").filter(l => l.trim().length);
  if (!lines.length) return [];
  const delim = DELIMS.find(d => lines[0].includes(d)) ?? "\t";
  return lines.map(l => l.split(delim).map(c => c.trim().replace(/^"|"$/g, "")));
}

const norm = (s: any) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const toLocalInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const thShort = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" });
const segLabel = (s: any) => (s.endDate && s.endDate !== s.startDate ? `${thShort(s.startDate)}–${thShort(s.endDate)}` : thShort(s.startDate));

function parseTimeCell(v: any): string {
  const m = String(v ?? "").match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?/i);
  if (!m) return "";
  let h = parseInt(m[1], 10);
  const ap = (m[3] ?? "").toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}
function parseDateCell(v: any): string {
  if (v == null || v === "") return "";
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (m) {
    let a = +m[1], b = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    if (y > 2400) y -= 543;
    let d = a, mo = b;
    if (b > 12 && a <= 12) { d = b; mo = a; }
    return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  return "";
}
function parseDateTimeCell(v: any): string {
  const s = String(v ?? "").trim();
  const d = parseDateCell(s);
  if (!d) return "";
  const t = parseTimeCell(s.replace(/^[\d/\-.]+/, "")) || "00:00";
  return new Date(`${d}T${t}:00`).toISOString();
}
const splitMulti = (v: any): string[] => String(v ?? "").split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
const phoneLike = (v: any) => /^[\d\-+() ]{6,}$/.test(String(v ?? "").trim());

const IMPORT_TARGETS: { key: string; syn: string[] }[] = [
  { key: "receivedAt", syn: ["ประทับเวลา", "timestamp", "วันที่บันทึก", "เวลาบันทึก"] },
  { key: "requesterName", syn: ["ชื่อผู้รับบริการ", "ชื่อผู้ขอรับบริการ", "ชื่อผู้ขอ", "ชื่อ-นามสกุล"] },
  { key: "contact", syn: ["เบอร์โทรศัพท์หน่วยงานผู้ขอบริการ", "เบอร์โทร", "โทรศัพท์", "contact", "เบอร์"] },
  { key: "requesterDept", syn: ["หน่วยงาน", "สังกัด", "องค์กร"] },
  { key: "servicesMM", syn: ["รูปแบบการขอรับบริการ", "งานสื่อมัลติมีเดีย", "สื่อมัลติมีเดีย"] },
  { key: "servicesAV", syn: ["งานสื่อโสตทัศนูปกรณ์", "งานโสตทัศนูปกรณ์", "โสตทัศนูปกรณ์"] },
  { key: "assignees", syn: ["ผู้รับผิดชอบงาน", "ผู้รับผิดชอบ"] },
  { key: "serviceDate", syn: ["วันที่ต้องการใช้บริการ", "วันที่ต้องการรับชิ้นงาน", "วันที่ใช้บริการ"] },
  { key: "timeFrom", syn: ["เวลาเริ่มต้น", "เวลาเริ่ม"] },
  { key: "timeTo", syn: ["เวลาสิ้นสุด", "เวลาเลิก"] },
  { key: "detail", syn: ["ข้อมูลรายละเอียดของงาน", "รายละเอียดของงาน", "รายละเอียด"] },
  { key: "status", syn: ["สถานะ"] },
  { key: "workType", syn: ["ประเภทงาน", "ประเภท"] },
  { key: "title", syn: ["หัวข้องาน", "หัวข้อ", "ชื่อเรื่อง"] },
  { key: "notes", syn: ["หมายเหตุ"] },
];

const MAP_FIELDS: { key: string; label: string }[] = [
  { key: "receivedAt", label: "ประทับเวลา / วันที่บันทึก" },
  { key: "requesterName", label: "ชื่อผู้รับบริการ" },
  { key: "requesterDept", label: "หน่วยงาน" },
  { key: "contact", label: "เบอร์โทรศัพท์" },
  { key: "servicesMM", label: "บริการสื่อมัลติมีเดีย" },
  { key: "servicesAV", label: "บริการโสตทัศนูปกรณ์" },
  { key: "assignees", label: "ผู้รับผิดชอบงาน" },
  { key: "serviceDate", label: "วันที่ต้องการใช้ / รับงาน" },
  { key: "timeFrom", label: "เวลาเริ่มต้น" },
  { key: "timeTo", label: "เวลาสิ้นสุด" },
  { key: "detail", label: "รายละเอียดของงาน" },
  { key: "title", label: "หัวข้องาน (ถ้ามี)" },
  { key: "workType", label: "ประเภทงาน (ถ้ามี)" },
  { key: "status", label: "สถานะ (ถ้ามี)" },
];

function guessMap(header: string[], matrix: string[][], db: DB): Record<string, number> {
  const idx: Record<string, number> = {};
  const used = new Set<number>();
  const take = (key: string, pred: (h: string) => boolean) => {
    if (idx[key] !== undefined) return;
    const i = header.findIndex((h, j) => !used.has(j) && !!h && pred(h));
    if (i >= 0) { idx[key] = i; used.add(i); }
  };
  for (const t of IMPORT_TARGETS) take(t.key, h => t.syn.some(s => h === s));
  for (const t of IMPORT_TARGETS) take(t.key, h => t.syn.some(s => h.includes(s) || (s.length >= 4 && s.includes(h))));
  const samples = (i: number) => matrix.slice(1, 21).map(r => r[i]).filter(v => String(v ?? "").trim());
  const phoneScore = (i: number) => { const s = samples(i); return s.length ? s.filter(phoneLike).length / s.length : 0; };
  if (idx.requesterDept !== undefined && phoneScore(idx.requesterDept) > .6) {
    if (idx.contact !== undefined && phoneScore(idx.contact) < .4) {
      const t = idx.requesterDept; idx.requesterDept = idx.contact; idx.contact = t;
    } else {
      const alt = header.findIndex((h, j) => !used.has(j) && phoneScore(j) > .6);
      if (alt >= 0) { used.delete(idx.requesterDept); idx.contact = alt; used.add(alt); }
    }
  }
  if (idx.assignees === undefined) {
    const i = header.findIndex((h, j) => {
      if (used.has(j)) return false;
      const s = samples(j);
      if (!s.length) return false;
      const hit = s.filter(v => db.staff.some(st => String(v).includes(st.firstName) || String(v).includes(st.lastName))).length;
      return hit / s.length >= .5;
    });
    if (i >= 0) { idx.assignees = i; used.add(i); }
  }
  const mmOpts: string[] = (db.portal as any)?.mmServices ?? [];
  const avOpts: string[] = (db.portal as any)?.avServices ?? [];
  const svcScore = (i: number, opts: string[]) => {
    const s = samples(i);
    if (!s.length || !opts.length) return 0;
    const hit = s.filter(v => splitMulti(v).some(x => opts.some(o => o.includes(x) || x.includes(o)))).length;
    return hit / s.length;
  };
  if (idx.servicesMM === undefined) {
    const i = header.findIndex((h, j) => !used.has(j) && svcScore(j, mmOpts) >= .5);
    if (i >= 0) { idx.servicesMM = i; used.add(i); }
  }
  if (idx.servicesAV === undefined) {
    const i = header.findIndex((h, j) => !used.has(j) && svcScore(j, avOpts) >= .5);
    if (i >= 0) { idx.servicesAV = i; used.add(i); }
  }
  return idx;
}

const STATUS_FIX: Record<string, string> = { "เสร็จ": "เสร็จสิ้น", "เสร็จแล้ว": "เสร็จสิ้น", "กำลังทำ": "กำลังดำเนินการ", "รับเรื่อง": "รับเรื่องแล้ว" };

export default function CrudPage(props: any) {
  const {
    db, update, session, dbKey, title,
    fields = [] as FieldDef[], columns = [] as ColDef[],
    searchKeys = [] as string[], statusKey = "status", statusOptions,
    filenFolder,
  } = props;

  const rows: Row[] = (db[dbKey] ?? []) as Row[];
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState<{ matrix: string[][] } | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [defStatus, setDefStatus] = useState("ใหม่");
  const [dedupe, setDedupe] = useState(true);
  const [delMode, setDelMode] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  useFocusScroll(rows.length);

  const statuses: string[] = useMemo(() => {
    if (Array.isArray(statusOptions) && statusOptions.length) return statusOptions;
    return Array.from(new Set(rows.map(r => String(r[statusKey] ?? "")).filter(Boolean)));
  }, [rows, statusOptions, statusKey]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows
      .filter(r => !statusF || String(r[statusKey] ?? "") === statusF)
      .filter(r => {
        if (!t) return true;
        const keys = searchKeys.length ? searchKeys : Object.keys(r);
        return keys.some(k => String(r[k] ?? "").toLowerCase().includes(t));
      })
      .slice()
      .sort((a, b) => String(b.receivedAt ?? b.createdAt ?? "").localeCompare(String(a.receivedAt ?? a.createdAt ?? "")));
  }, [rows, q, statusF, statusKey, searchKeys]);

  const cols: ColDef[] = useMemo(() => {
    const list = [...columns];
    if (filenFolder && !list.some(c => c.key === "__atts")) {
      list.push({
        key: "__atts", label: "ไฟล์แนบ",
        render: (r: Row) => (r.atts ?? []).length
          ? <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>{(r.atts ?? []).map((a: any) => (
              <button key={a.id} className="btn" style={{ padding: "2px 8px", fontSize: ".78em" }} onClick={() => downloadAttachment(a.path)}>{a.name}</button>
            ))}</span>
          : "-",
      });
    }
    return list;
  }, [columns, filenFolder]);

  const previewRows: Row[] = useMemo(() => {
    if (!preview) return [];
    const matrix = preview.matrix;
    const out: Row[] = [];
    for (const cols2 of matrix.slice(1)) {
      const get = (k: string) => (map[k] !== undefined && map[k] >= 0 ? cols2[map[k]] : undefined);
      const mm = splitMulti(get("servicesMM"));
      const av = splitMulti(get("servicesAV"));
      const rawNames = splitMulti(get("assignees"));
      const matched: string[] = [];
      for (const n of rawNames) {
        const s = db.staff.find(st => `${st.firstName} ${st.lastName}`.includes(n) || st.firstName === n || st.lastName === n);
        matched.push(s ? `${s.firstName} ${s.lastName}` : n);
      }
      const sd = parseDateCell(get("serviceDate"));
      const tf = parseTimeCell(get("timeFrom")) || "09:00";
      const tt = parseTimeCell(get("timeTo"));
      const recv = parseDateTimeCell(get("receivedAt")) || nowISO();
      const detail = String(get("detail") ?? "").trim();
      const name = String(get("requesterName") ?? "").trim();
      const dept = String(get("requesterDept") ?? "").trim();
      if (!name && !dept && !mm.length && !av.length && !detail) continue;
      const services = [...mm, ...av];
      const rawStatus = String(get("status") ?? "").trim();
      out.push({
        id: uid(), createdAt: nowISO(), updatedAt: nowISO(), source: "import",
        receivedAt: recv,
        dueAt: sd ? new Date(`${sd}T${tf}:00`).toISOString() : undefined,
        requesterName: name, requesterDept: dept,
        contact: String(get("contact") ?? "").trim(),
        servicesMM: mm, servicesAV: av,
        serviceDate: sd, timeFrom: parseTimeCell(get("timeFrom")), timeTo: tt,
        assignee1: matched[0] ?? "", assignee2: matched[1] ?? "", assignee3: matched[2] ?? "",
        description: detail,
        title: String(get("title") ?? "").trim() || services.join(", ") || detail || "นำเข้าจากฟอร์ม",
        workType: String(get("workType") ?? "").trim() || (mm.length ? "สื่อมัลติมีเดีย" : av.length ? "โสตทัศนูปกรณ์" : ""),
        status: STATUS_FIX[rawStatus] ?? (rawStatus || defStatus),
        notes: String(get("notes") ?? "").trim() || "นำเข้าจาก Google Form / Excel",
      });
    }
    return out;
  }, [preview, map, defStatus, db.staff]);

  const unmapped = preview ? preview.matrix[0].filter((h, i) => String(h ?? "").trim() && !Object.values(map).includes(i)) : [];

  function openPreview(matrix: string[][]) {
    if (matrix.length < 2) { alert("ไม่พบแถวข้อมูล (ต้องมีหัวตาราง + อย่างน้อย 1 แถว)"); return; }
    setPreview({ matrix });
    setMap(guessMap(matrix[0].map(norm), matrix, db));
  }

  function confirmImport() {
    let add = previewRows;
    if (dedupe) {
      const keyOf = (r: Row) => `${r.requesterName}|${r.serviceDate}|${r.title}`;
      const exist = new Set(rows.map(keyOf));
      add = add.filter(r => !exist.has(keyOf(r)));
    }
    if (!add.length) { alert("ไม่มีรายการใหม่ (ซ้ำทั้งหมดหรือว่าง)"); setPreview(null); return; }
    update((d: DB) => ({ ...d, [dbKey]: [...add, ...(d[dbKey] as Row[])] }),
      { action: "นำเข้ารายการ", entity: dbKey, summary: `${add.length} รายการจากฟอร์ม` });
    alert(`นำเข้าสำเร็จ ${add.length} รายการ`);
    setPreview(null); setPaste(""); setShowImport(false);
  }

  async function onFile(f: File) {
    const name = f.name.toLowerCase();
    if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
      try {
        const X: any = await import("xlsx");
        const wb = X.read(await f.arrayBuffer(), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        openPreview(X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" }) as string[][]);
      } catch (e: any) {
        alert("อ่านไฟล์ Excel ไม่สำเร็จ: " + (e?.message ?? e) + " — ลองบันทึกเป็น .csv หรือใช้การวางข้อความ");
      }
      return;
    }
    openPreview(parseTable(await f.text()));
  }

  const blank = (): Row => {
    const r: Row = { id: uid(), createdAt: nowISO(), updatedAt: nowISO() };
    for (const f of fields) r[f.key] = f.type === "select" ? (f.options?.[0] ?? "") : "";
    if (fields.some(f => f.key === statusKey)) r[statusKey] = statuses[0] ?? r[statusKey];
    return r;
  };

  function updSeg(i: number, patch: any) {
    setEditing(d => (d ? { ...d, segments: (d.segments ?? []).map((s: any, j: number) => (j === i ? { ...s, ...patch } : s)) } : d));
  }

  function saveDraft() {
    if (!editing) return;
    for (const f of fields) {
      if (f.required && !String(editing[f.key] ?? "").trim()) { alert(`กรุณากรอก: ${f.label}`); return; }
    }
    const segs = (editing.segments ?? [])
      .filter((s: any) => s.startDate)
      .map((s: any) => ({ ...s, endDate: s.endDate || s.startDate }))
      .sort((a: any, b: any) => String(a.startDate).localeCompare(String(b.startDate)));
    const payload: Row = { ...editing, segments: segs.length ? segs : undefined, updatedAt: nowISO() };
    if (segs.length && !payload.dueAt) payload.dueAt = new Date(`${segs[0].startDate}T${segs[0].timeFrom || "09:00"}:00`).toISOString();
    const exists = rows.some(r => r.id === payload.id);
    update((d: DB) => ({
      ...d,
      [dbKey]: exists
        ? (d[dbKey] as Row[]).map(r => (r.id === payload.id ? payload : r))
        : [payload, ...(d[dbKey] as Row[])],
    }), { action: exists ? "แก้ไขรายการ" : "เพิ่มรายการ", entity: dbKey, summary: String(payload[fields[0]?.key ?? "title"] ?? payload.id) });
    setEditing(null);
  }

  function toggleDelMode() { setDelMode(m => !m); setSel([]); }
  function toggleSel(id: string) { setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id])); }
  function confirmDelete() {
    if (!sel.length) { alert("ยังไม่ได้เลือกรายการที่จะลบ"); return; }
    if (!confirm(`ลบ ${sel.length} รายการที่เลือก? การลบไม่สามารถย้อนกลับได้`)) return;
    update((d: DB) => ({ ...d, [dbKey]: (d[dbKey] as Row[]).filter(r => !sel.includes(r.id)) }),
      { action: "ลบหลายรายการ", entity: dbKey, summary: `${sel.length} รายการ` });
    setSel([]); setDelMode(false);
  }

  async function attach(f: File, rowId: string) {
    try {
      const path = await uploadAttachment(f, filenFolder ?? dbKey, rowId);
      const att = { id: uid(), name: f.name, path, size: f.size };
      update((d: DB) => ({
        ...d,
        [dbKey]: (d[dbKey] as Row[]).map(r => (r.id === rowId ? { ...r, atts: [...(r.atts ?? []), att] } : r)),
      }), { action: "แนบไฟล์", entity: dbKey, summary: f.name });
      setEditing(d => (d && d.id === rowId ? { ...d, atts: [...(d.atts ?? []), att] } : d));
    } catch (e: any) { alert("แนบไฟล์ไม่สำเร็จ: " + (e?.message ?? e)); }
  }

  const cellOf = (r: Row, c: ColDef) => {
    if (c.render) return c.render(r);
    if (c.key === "dueAt" && (r.segments ?? []).length) {
      return (
        <div style={{ display: "grid", gap: 2 }}>
          <span>{r.dueAt ? fmtDateTime(String(r.dueAt)) : "-"}</span>
          <span className="muted" style={{ fontSize: ".78em" }}>🗓️ {(r.segments ?? []).map(segLabel).join(" • ")}</span>
        </div>
      );
    }
    if (c.key === "assignee" || c.key === "assignees" || c.key === "assignee1" || String(c.label).includes("ผู้รับผิดชอบ")) {
      const names = [r.assignee1, r.assignee2, r.assignee3].filter(Boolean);
      if (names.length) return names.join(", ");
    }
    const v = r[c.key];
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDateTime(v);
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
    if (c.type === "datetime") return v ? fmtDateTime(String(v)) : "-";
    if (c.badge) return <Badge>{String(v ?? "-")}</Badge>;
    return String(v ?? "-") || "-";
  };

  return (
    <>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>{title} ({filtered.length} รายการ)</h3>
          {can.edit(session.role) && (
            <button className="btn primary" onClick={() => setEditing(blank())}>+ เพิ่มรายการ</button>
          )}
        </div>

        {can.edit(session.role) && (
          <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: "wrap" }}>
            <button className="btn" onClick={() => setShowImport(s => !s)}>นำเข้าแบบวางข้อความ (ตาราง/CSV)</button>
            <label className="btn" style={{ cursor: "pointer" }}>
              📄 เลือกไฟล์ Excel / CSV
              <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" style={{ display: "none" }}
                onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
            </label>
          </div>
        )}
        {showImport && !preview && (
          <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
            <textarea rows={5} placeholder={"วางตารางจาก Excel/Sheets ได้เลย (แถวแรก = หัวคอลัมน์)\nระบบจับคู่หัวคอลัมน์อัตโนมัติ และให้คุณตรวจ/แก้การจับคู่ได้ในพรีวิว"}
              value={paste} onChange={e => setPaste(e.target.value)} />
            <div className="row">
              <button className="btn primary" onClick={() => openPreview(parseTable(paste))}>ตรวจและพรีวิวก่อนนำเข้า</button>
              <button className="btn" onClick={() => { setShowImport(false); setPaste(""); }}>ยกเลิก</button>
            </div>
          </div>
        )}
        {preview && (
          <div className="card" style={{ marginTop: 10, borderColor: "var(--accent)" }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <strong>🔎 พรีวิวการนำเข้า: {previewRows.length} แถวที่ใช้ได้</strong>
              <button className="btn" onClick={() => setPreview(null)}>← แก้ไขแหล่งข้อมูล</button>
            </div>
            <p className="muted" style={{ fontSize: ".85em" }}>ตรวจการจับคู่คอลัมน์ด้านล่าง — ถ้าช่องไหนได้ข้อมูลผิด เลือกคอลัมน์ที่ถูกต้องจาก dropdown ได้ทันที พรีวิวจะอัปเดตสด</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {MAP_FIELDS.map(f => (
                <label key={f.key} className="muted" style={{ fontSize: ".82em" }}>{f.label}
                  <select value={map[f.key] ?? -1} onChange={e => setMap({ ...map, [f.key]: +e.target.value })}>
                    <option value={-1}>— ไม่ใช้ —</option>
                    {preview.matrix[0].map((h, i) => <option key={i} value={i}>{String(h || "").trim() || `คอลัมน์ ${i + 1}`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {unmapped.length > 0 && (
              <p className="muted" style={{ fontSize: ".85em" }}>คอลัมน์ที่ไม่ได้ใช้: {unmapped.join(", ")}</p>
            )}
            <div className="row" style={{ gap: 12, flexWrap: "wrap", marginTop: 8 }}>
              <label className="muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                สถานะแถวที่ว่าง:
                <select style={{ width: "auto" }} value={defStatus} onChange={e => setDefStatus(e.target.value)}>
                  {["ใหม่", "รับเรื่องแล้ว", "กำลังดำเนินการ", "เสร็จสิ้น"].map(s => <option key={s}>{s}</option>)}
                </select>
              </label>
              <label className="muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={dedupe} onChange={e => setDedupe(e.target.checked)} /> ข้ามรายการซ้ำ (ชื่อ+วันที่+หัวข้อ)
              </label>
            </div>
            <table style={{ marginTop: 10 }}>
              <thead><tr><th>ผู้ขอ</th><th>หน่วยงาน</th><th>เบอร์โทร</th><th>หัวข้อ/บริการ</th><th>วันที่/เวลา</th><th>ผู้รับผิดชอบ</th><th>ประเภท</th></tr></thead>
              <tbody>
                {previewRows.slice(0, 6).map(r => (
                  <tr key={r.id}>
                    <td>{r.requesterName || "-"}</td>
                    <td>{r.requesterDept || "-"}</td>
                    <td>{r.contact || "-"}</td>
                    <td style={{ maxWidth: 260 }}>{r.title}</td>
                    <td>{r.serviceDate || "-"} {r.timeFrom || ""}{r.timeTo ? `–${r.timeTo}` : ""}</td>
                    <td>{[r.assignee1, r.assignee2, r.assignee3].filter(Boolean).join(", ") || "-"}</td>
                    <td>{r.workType || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {previewRows.length > 6 && <p className="muted" style={{ fontSize: ".85em" }}>…และอีก {previewRows.length - 6} แถว</p>}
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={confirmImport}>✅ ยืนยันนำเข้า {previewRows.length} รายการ</button>
              <button className="btn" onClick={() => setPreview(null)}>ยกเลิก</button>
            </div>
          </div>
        )}

        <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
          <input placeholder="ค้นหา..." value={q} onChange={e => setQ(e.target.value)} />
          <select value={statusF} onChange={e => setStatusF(e.target.value)}>
            <option value="">ทุกสถานะ</option>
            {statuses.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {editing && (
        <Modal title={rows.some(r => r.id === editing.id) ? "✏️ แก้ไขรายการ" : "➕ เพิ่มรายการ"} onClose={() => setEditing(null)} wide>
          {fields.map(f => (
            <div className="field" key={f.key}>
              <label>{f.label}{f.required ? " *" : ""}</label>
              {f.type === "select" ? (
                <select value={String(editing[f.key] ?? "")} onChange={e => setEditing({ ...editing, [f.key]: e.target.value })}>
                  <option value="">— เลือก —</option>
                  {(f.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === "textarea" ? (
                <textarea rows={3} value={String(editing[f.key] ?? "")} onChange={e => setEditing({ ...editing, [f.key]: e.target.value })} />
              ) : f.type === "datetime" ? (
                <input type="datetime-local" value={toLocalInput(String(editing[f.key] ?? ""))}
                  onChange={e => setEditing({ ...editing, [f.key]: e.target.value ? new Date(e.target.value).toISOString() : "" })} />
              ) : (
                <input placeholder={f.placeholder ?? ""} value={String(editing[f.key] ?? "")} onChange={e => setEditing({ ...editing, [f.key]: e.target.value })} />
              )}
            </div>
          ))}

          {dbKey === "requests" && (
            <div className="card" style={{ gridColumn: "1 / -1" }}>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <strong>🗓️ ช่วงวันปฏิบัติงาน ({(editing.segments ?? []).length} ช่วง)</strong>
                <button className="btn" onClick={() => setEditing({ ...editing, segments: [...(editing.segments ?? []), { id: uid(), startDate: "", endDate: "", timeFrom: "", timeTo: "", note: "" }] })}>+ เพิ่มช่วงงาน</button>
              </div>
              <p className="muted" style={{ fontSize: ".82em" }}>หนึ่งใบขอใช้บริการแบ่งได้หลายช่วง (เช่น งานประชุม 1–3 พ.ย. / 5–6 ธ.ค. / 7–9 ม.ค.) — ปฏิทินทั้งภายในและหน้าสาธารณะ รวมถึงการแจ้งเตือน จะแสดงทุกช่วงอัตโนมัติ</p>
              <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                {(editing.segments ?? []).map((s: any, i: number) => (
                  <div key={s.id ?? i} className="seg-row">
                    <label className="muted">เริ่ม<input type="date" value={s.startDate ?? ""} onChange={e => updSeg(i, { startDate: e.target.value })} /></label>
                    <label className="muted">สิ้นสุด<input type="date" value={s.endDate ?? ""} onChange={e => updSeg(i, { endDate: e.target.value })} /></label>
                    <label className="muted">เวลาเริ่ม<input type="time" value={s.timeFrom ?? ""} onChange={e => updSeg(i, { timeFrom: e.target.value })} /></label>
                    <label className="muted">เวลาเลิก<input type="time" value={s.timeTo ?? ""} onChange={e => updSeg(i, { timeTo: e.target.value })} /></label>
                    <label className="muted">หมายเหตุช่วง<input value={s.note ?? ""} placeholder="เช่น วันsetup / วันจริง" onChange={e => updSeg(i, { note: e.target.value })} /></label>
                    <button className="btn danger" title="ลบช่วงนี้" onClick={() => setEditing({ ...editing, segments: (editing.segments ?? []).filter((_: any, j: number) => j !== i) })}>✕</button>
                  </div>
                ))}
                {(editing.segments ?? []).length === 0 && <p className="muted" style={{ fontSize: ".85em" }}>ยังไม่มีช่วงงาน — ระบบใช้ "กำหนดเสร็จ" เป็นวันเดียวตามเดิม</p>}
              </div>
            </div>
          )}

          {filenFolder && filenConnected() && rows.some(r => r.id === editing.id) && (
            <div className="card" style={{ gridColumn: "1 / -1" }}>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <strong>📎 ไฟล์แนบ ({(editing.atts ?? []).length})</strong>
                <label className="btn" style={{ cursor: "pointer" }}>
                  แนบไฟล์
                  <input type="file" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) attach(f, editing.id); e.target.value = ""; }} />
                </label>
              </div>
              <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                {(editing.atts ?? []).map((a: any) => (
                  <div className="row" key={a.id} style={{ justifyContent: "space-between" }}>
                    <span className="muted" style={{ fontSize: ".85em" }}>{a.name}</span>
                    <button className="btn" onClick={() => downloadAttachment(a.path)}>ดาวน์โหลด</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="row" style={{ gridColumn: "1 / -1" }}>
            <button className="btn primary" onClick={saveDraft}>บันทึก</button>
            <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
          </div>
        </Modal>
      )}

      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>📋 รายการทั้งหมด ({filtered.length})</h3>
          {can.edit(session.role) && (
            <button className={delMode ? "btn" : "btn danger"} onClick={toggleDelMode}>
              {delMode ? "ออกจากโหมดลบ" : "🗑 ลบรายการ"}
            </button>
          )}
        </div>
        {delMode && <p className="muted" style={{ fontSize: ".85em" }}>โหมดลบ: แตะแถวหรือติ๊กช่องเพื่อเลือกหลายรายการ แล้วกดยืนยันที่แถบลอยด้านล่างจอ</p>}
        <table>
          <thead>
            <tr>
              {delMode && <th style={{ width: 36 }}></th>}
              {cols.map(c => <th key={c.key}>{c.label}</th>)}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(r => (
              <tr key={r.id} data-rowid={r.id}
                className={sel.includes(r.id) ? "row-sel" : ""}
                style={delMode ? { cursor: "pointer" } : undefined}
                onClick={delMode ? () => toggleSel(r.id) : undefined}>
                {delMode && (
                  <td>
                    <input type="checkbox" checked={sel.includes(r.id)}
                      onClick={e => e.stopPropagation()} onChange={() => toggleSel(r.id)} />
                  </td>
                )}
                {cols.map(c => <td key={c.key}>{cellOf(r, c)}</td>)}
                <td>
                  <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    {can.edit(session.role) && (
                      <button className="btn" onClick={e => { e.stopPropagation(); setEditing({ ...r }); }}>แก้ไข</button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={cols.length + 1 + (delMode ? 1 : 0)} className="muted">ไม่พบรายการตามตัวกรอง</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {delMode && (
        <div className="del-bar">
          <strong>เลือกแล้ว {sel.length} รายการ</strong>
          <button className="btn" onClick={() => setSel(filtered.map(r => r.id))}>เลือกทั้งหมดที่แสดง</button>
          <button className="btn" onClick={() => setSel([])}>ล้าง</button>
          <button className="btn danger" onClick={confirmDelete}>ยืนยันลบ ({sel.length})</button>
          <button className="btn" onClick={toggleDelMode}>ยกเลิก</button>
        </div>
      )}
    </>
  );
}