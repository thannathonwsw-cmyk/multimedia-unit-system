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

  function importMatrix(matrix: string[][]) {
    if (matrix.length < 2) { alert("ไม่พบแถวข้อมูล (ต้องมีหัวตาราง + อย่างน้อย 1 แถว)"); return; }
    const header = matrix[0];
    const mapIdx: Record<string, number> = {};
    fields.forEach(f => {
      const i = header.findIndex(h => h === f.label || h === f.key);
      if (i >= 0) mapIdx[f.key] = i;
    });
    if (!Object.keys(mapIdx).length) { alert("หัวตารางไม่ตรงกับช่องในระบบ — คอลัมน์ควรใช้ชื่อ: " + fields.map(f => f.label).join(", ")); return; }
    const added: Row[] = matrix.slice(1).map(cols2 => {
      const r: Row = { id: uid(), createdAt: nowISO(), updatedAt: nowISO() };
      for (const f of fields) r[f.key] = mapIdx[f.key] !== undefined ? (cols2[mapIdx[f.key]] ?? "") : (f.type === "select" ? (f.options?.[0] ?? "") : "");
      return r;
    });
    update((d: DB) => ({ ...d, [dbKey]: [...added, ...(d[dbKey] as Row[])] }),
      { action: "นำเข้ารายการ", entity: dbKey, summary: `${added.length} รายการ` });
    setPaste(""); setShowImport(false);
    alert(`นำเข้าสำเร็จ ${added.length} รายการ`);
  }

  async function onFile(f: File) {
    const name = f.name.toLowerCase();
    if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
      try {
        const X: any = await import(/* @vite-ignore */ "xlsx");
        const wb = X.read(await f.arrayBuffer(), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        importMatrix(X.utils.sheet_to_json(ws, { header: 1, raw: false }) as string[][]);
      } catch {
        alert("อ่านไฟล์ Excel ในเบราว์เซอร์นี้ไม่ได้ — กรุณาบันทึกไฟล์เป็น .csv แล้วนำเข้าอีกครั้ง หรือใช้การวางข้อความ");
      }
      return;
    }
    importMatrix(parseTable(await f.text()));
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
        {showImport && (
          <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
            <textarea rows={5} placeholder={"วางตารางจาก Excel/Sheets ได้เลย (แถวแรก = หัวคอลัมน์)\n" + fields.map(f => f.label).join("\t")}
              value={paste} onChange={e => setPaste(e.target.value)} />
            <div className="row">
              <button className="btn primary" onClick={() => importMatrix(parseTable(paste))}>นำเข้าข้อความที่วาง</button>
              <button className="btn" onClick={() => { setShowImport(false); setPaste(""); }}>ยกเลิก</button>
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