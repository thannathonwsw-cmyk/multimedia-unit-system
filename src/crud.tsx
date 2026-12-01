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

/* ===== ตัวแกะข้อมูลจากฟอร์ม Google/Excel ===== */
const norm = (s: any) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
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

const IMPORT_TARGETS: { key: string; syn: string[]; kind: string }[] = [
  { key: "receivedAt", syn: ["ประทับเวลา", "timestamp", "วันที่บันทึก", "เวลาบันทึก"], kind: "datetime" },
  { key: "requesterName", syn: ["ชื่อผู้รับบริการ", "ชื่อผู้ขอรับบริการ", "ชื่อผู้ขอ", "ชื่อ-นามสกุล", "ชื่อ"], kind: "text" },
  { key: "requesterDept", syn: ["หน่วยงาน", "สังกัด", "องค์กร"], kind: "text" },
  { key: "contact", syn: ["เบอร์โทรศัพท์หน่วยงานผู้ขอบริการ", "เบอร์โทร", "โทรศัพท์", "contact"], kind: "text" },
  { key: "servicesMM", syn: ["รูปแบบการขอรับบริการ", "งานสื่อมัลติมีเดีย", "สื่อมัลติมีเดีย"], kind: "multi" },
  { key: "servicesAV", syn: ["งานสื่อโสตทัศนูปกรณ์", "งานโสตทัศนูปกรณ์", "โสตทัศนูปกรณ์"], kind: "multi" },
  { key: "assignees", syn: ["ผู้รับผิดชอบงาน", "ผู้รับผิดชอบ"], kind: "assignees" },
  { key: "serviceDate", syn: ["วันที่ต้องการใช้บริการ", "วันที่ต้องการรับชิ้นงาน", "วันที่ใช้บริการ", "วันที่"], kind: "date" },
  { key: "timeFrom", syn: ["เวลาเริ่มต้น", "เวลาเริ่ม"], kind: "time" },
  { key: "timeTo", syn: ["เวลาสิ้นสุด", "เวลาเลิก"], kind: "time" },
  { key: "detail", syn: ["ข้อมูลรายละเอียดของงาน", "รายละเอียดของงาน", "รายละเอียด"], kind: "text" },
  { key: "status", syn: ["สถานะ"], kind: "text" },
  { key: "title", syn: ["หัวข้องาน", "หัวข้อ", "ชื่อเรื่อง"], kind: "text" },
  { key: "workType", syn: ["ประเภทงาน", "ประเภท"], kind: "text" },
  { key: "notes", syn: ["หมายเหตุ"], kind: "text" },
];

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
  const [preview, setPreview] = useState<{ rows: Row[]; unmapped: string[] } | null>(null);
  const [defStatus, setDefStatus] = useState("ใหม่");
  const [dedupe, setDedupe] = useState(true);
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

  /* ===== สร้างแถวจากเมทริกซ์ฟอร์ม ===== */
  function buildImport(matrix: string[][]): { rows: Row[]; unmapped: string[] } {
    if (matrix.length < 2) return { rows: [], unmapped: [] };
    const header = matrix[0].map(norm);
    const used = new Set<number>();
    const idx: Record<string, number> = {};
    for (const t of IMPORT_TARGETS) {
      for (let i = 0; i < header.length; i++) {
        if (used.has(i) || !header[i]) continue;
        if (t.syn.some(s => header[i] === s || header[i].includes(s) || (s.length >= 4 && s.includes(header[i])))) {
          idx[t.key] = i; used.add(i); break;
        }
      }
    }
    fields.forEach(f => {
      if (idx[f.key] !== undefined) return;
      const i = header.findIndex((h, j) => !used.has(j) && (h === norm(f.label) || h === norm(f.key)));
      if (i >= 0) { idx[f.key] = i; used.add(i); }
    });
    const unmapped = matrix[0].filter((_, i) => !used.has(i) && String(matrix[0][i] ?? "").trim());
    const out: Row[] = [];
    for (const cols2 of matrix.slice(1)) {
      const get = (k: string) => (idx[k] !== undefined ? cols2[idx[k]] : undefined);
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
      const r: Row = {
        id: uid(), createdAt: nowISO(), updatedAt: nowISO(), source: "import",
        receivedAt: recv,
        dueAt: sd ? new Date(`${sd}T${tf}:00`).toISOString() : undefined,
        requesterName: name, requesterDept: dept,
        contact: String(get("contact") ?? "").trim(),
        servicesMM: mm, servicesAV: av,
        serviceDate: sd, timeFrom: parseTimeCell(get("timeFrom")), timeTo: tt,
        assignee1: matched[0] ?? "", assignee2: matched[1] ?? "", assignee3: matched[2] ?? "",
        description: detail,
        title: String(get("title") ?? "").trim() || services.join(", ").slice(0, 120) || detail.slice(0, 60) || "นำเข้าจากฟอร์ม",
        workType: String(get("workType") ?? "").trim() || (mm.length ? "สื่อมัลติมีเดีย" : av.length ? "โสตทัศนูปกรณ์" : ""),
        status: String(get("status") ?? "").trim() || defStatus,
        notes: String(get("notes") ?? "").trim() || "นำเข้าจาก Google Form / Excel",
      };
      out.push(r);
    }
    return { rows: out, unmapped };
  }

  function confirmImport() {
    if (!preview) return;
    let add = preview.rows;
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
        setPreview(buildImport(X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" }) as string[][]));
      } catch (e: any) {
        alert("อ่านไฟล์ Excel ไม่สำเร็จ: " + (e?.message ?? e) + " — ลองบันทึกเป็น .csv หรือใช้การวางข้อความ");
      }
      return;
    }
    setPreview(buildImport(parseTable(await f.text())));
  }

  const blank = (): Row => {
    const r: Row = { id: uid(), createdAt: nowISO(), updatedAt: nowISO() };
    for (const f of fields) r[f.key] = f.type === "select" ? (f.options?.[0] ?? "") : "";
    if (fields.some(f => f.key === statusKey)) r[statusKey] = statuses[0] ?? r[statusKey];
    return r;
  };

  function saveDraft() {
    if (!editing) return;
    for (const f of fields) {
      if (f.required && !String(editing[f.key] ?? "").trim()) { alert(`กรุณากรอก: ${f.label}`); return; }
    }
    const exists = rows.some(r => r.id === editing.id);
    update((d: DB) => ({
      ...d,
      [dbKey]: exists
        ? (d[dbKey] as Row[]).map(r => (r.id === editing.id ? { ...editing, updatedAt: nowISO() } : r))
        : [{ ...editing, updatedAt: nowISO() }, ...(d[dbKey] as Row[])],
    }), { action: exists ? "แก้ไขรายการ" : "เพิ่มรายการ", entity: dbKey, summary: String(editing[fields[0]?.key ?? "title"] ?? editing.id) });
    setEditing(null);
  }

  function removeRow(id: string) {
    if (!confirm("ลบรายการนี้?")) return;
    update((d: DB) => ({ ...d, [dbKey]: (d[dbKey] as Row[]).filter(r => r.id !== id) }),
      { action: "ลบรายการ", entity: dbKey, summary: id });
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
            <textarea rows={5} placeholder={"วางตารางจาก Excel/Sheets ได้เลย (แถวแรก = หัวคอลัมน์)\nระบบจับคู่หัวคอลัมน์อัตโนมัติ: ประทับเวลา / ชื่อผู้รับบริการ / หน่วยงาน / รูปแบบการขอรับบริการ / ผู้รับผิดชอบงาน / วันที่ / เวลา"}
              value={paste} onChange={e => setPaste(e.target.value)} />
            <div className="row">
              <button className="btn primary" onClick={() => setPreview(buildImport(parseTable(paste)))}>ตรวจและพรีวิวก่อนนำเข้า</button>
              <button className="btn" onClick={() => { setShowImport(false); setPaste(""); }}>ยกเลิก</button>
            </div>
          </div>
        )}
        {preview && (
          <div className="card" style={{ marginTop: 10, borderColor: "var(--accent)" }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <strong>🔎 พรีวิวการนำเข้า: พบ {preview.rows.length} แถวที่ใช้ได้</strong>
              <button className="btn" onClick={() => setPreview(null)}>← แก้ไขแหล่งข้อมูล</button>
            </div>
            {preview.unmapped.length > 0 && (
              <p className="muted" style={{ fontSize: ".85em" }}>คอลัมน์ที่ไม่รู้จัก (จะข้าม): {preview.unmapped.join(", ")}</p>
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
              <thead><tr><th>ผู้ขอ</th><th>หน่วยงาน</th><th>บริการ</th><th>วันที่/เวลา</th><th>ผู้รับผิดชอบ</th></tr></thead>
              <tbody>
                {preview.rows.slice(0, 6).map(r => (
                  <tr key={r.id}>
                    <td>{r.requesterName || "-"}</td>
                    <td>{r.requesterDept || "-"}</td>
                    <td style={{ maxWidth: 260 }}>{r.title}</td>
                    <td>{r.serviceDate || "-"} {r.timeFrom || ""}{r.timeTo ? `–${r.timeTo}` : ""}</td>
                    <td>{[r.assignee1, r.assignee2, r.assignee3].filter(Boolean).join(", ") || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.rows.length > 6 && <p className="muted" style={{ fontSize: ".85em" }}>…และอีก {preview.rows.length - 6} แถว</p>}
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={confirmImport}>✅ ยืนยันนำเข้า {preview.rows.length} รายการ</button>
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
                <input type="datetime-local" value={String(editing[f.key] ?? "").slice(0, 16)}
                  onChange={e => setEditing({ ...editing, [f.key]: e.target.value ? new Date(e.target.value).toISOString() : "" })} />
              ) : (
                <input placeholder={f.placeholder ?? ""} value={String(editing[f.key] ?? "")} onChange={e => setEditing({ ...editing, [f.key]: e.target.value })} />
              )}
            </div>
          ))}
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
        <h3>📋 รายการทั้งหมด ({filtered.length})</h3>
        <table>
          <thead>
            <tr>
              {cols.map(c => <th key={c.key}>{c.label}</th>)}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(r => (
              <tr key={r.id} data-rowid={r.id}>
                {cols.map(c => <td key={c.key}>{cellOf(r, c)}</td>)}
                <td>
                  <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    {can.edit(session.role) && <button className="btn" onClick={() => setEditing({ ...r })}>แก้ไข</button>}
                    {can.edit(session.role) && <button className="btn danger" onClick={() => removeRow(r.id)}>ลบ</button>}
                  </span>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={cols.length + 1} className="muted">ไม่พบรายการตามตัวกรอง</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}