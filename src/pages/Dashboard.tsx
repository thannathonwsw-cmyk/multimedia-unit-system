import React, { useMemo, useState } from "react";
import { DB, Row, STAFF_COLORS } from "../types";
import { Session } from "../lib/auth";
import { fmtDateTime, Badge } from "../ui";

export interface AlertItem { icon: string; text: string; sub: string; persons?: string[]; tab?: string; id?: string; level?: string }

const thShort = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" });
const segLabel = (s: any) => (s.endDate && s.endDate !== s.startDate ? `${thShort(s.startDate)}–${thShort(s.endDate)}` : thShort(s.startDate));

export function computeAlerts(db: DB): AlertItem[] {
  const out: AlertItem[] = [];
  const now = Date.now();
  const week = 7 * 86400000;
  const names = (r: Row) => [r.assignee1, r.assignee2, r.assignee3].filter(Boolean) as string[];
  for (const r of db.requests) {
    if (["เสร็จสิ้น", "ยกเลิก"].includes(r.status)) continue;
    if (r.dueAt) {
      const t = new Date(r.dueAt).getTime();
      if (t < now) out.push({ icon: "🔴", text: `เลยกำหนดส่ง: ${r.title}`, sub: `กำหนด ${fmtDateTime(r.dueAt)} • สถานะ ${r.status}`, persons: names(r), tab: "requests", id: r.id, level: "over" });
      else if (t - now < week) out.push({ icon: "🟠", text: `ครบกำหนดใน ${Math.max(1, Math.ceil((t - now) / 86400000))} วัน: ${r.title}`, sub: `กำหนด ${fmtDateTime(r.dueAt)} • สถานะ ${r.status}`, persons: names(r), tab: "requests", id: r.id, level: "warn" });
    }
    for (const s of (r.segments ?? [])) {
      if (!s.startDate) continue;
      const t = new Date(s.startDate + "T00:00:00").getTime();
      if (t >= now - 86400000 && t - now < week) {
        const days = Math.ceil((t - now) / 86400000);
        out.push({
          icon: "🟠",
          text: days <= 0 ? `วันนี้มีงาน: ${r.title}` : `งานใกล้ถึงใน ${days} วัน: ${r.title}`,
          sub: `ช่วง ${segLabel(s)}${s.timeFrom ? ` • ${s.timeFrom} น.` : ""}${s.note ? ` • ${s.note}` : ""}`,
          persons: names(r), tab: "requests", id: r.id, level: "warn",
        });
      }
    }
  }
  for (const a of db.assets) for (const b of (a.borrows ?? [])) {
    if (b.returnedAt || !b.dueAt) continue;
    const t = new Date(b.dueAt).getTime();
    if (t < now) out.push({ icon: "🔴", text: `คืนเกินกำหนด: ${a.name}`, sub: `ผู้ยืม ${b.borrower} • กำหนด ${fmtDateTime(b.dueAt)}`, persons: [b.borrower], tab: "assets", id: a.id, level: "over" });
    else if (t - now < week) out.push({ icon: "🟠", text: `ครบกำหนดคืนใน ${Math.max(1, Math.ceil((t - now) / 86400000))} วัน: ${a.name}`, sub: `ผู้ยืม ${b.borrower}`, persons: [b.borrower], tab: "assets", id: a.id, level: "warn" });
  }
  for (const a of db.assets) for (const b of (a.borrows ?? [])) {
    if (!b.returnedAt && b.state === "pending") out.push({ icon: "🟠", text: `คำขอยืมรอยืนยัน: ${a.name}`, sub: `ผู้ยืม ${b.borrower} • ยื่น ${fmtDateTime(b.borrowAt)}`, persons: [b.borrower], level: "warn", tab: "assets", id: a.id });
  }
  for (const i of (db.inquiries ?? [])) {
    if (!i.done) out.push({ icon: "🔵", text: `ข้อความสอบถามใหม่: ${i.name || "ไม่ระบุชื่อ"} (${i.phone})`, sub: String(i.message).slice(0, 80), persons: [], level: "info", tab: "dashboard" });
  }
  return out;
}

type Ev = { id: string; kind: string; title: string; date: string; from?: string; to?: string; persons: string[]; color: string; status?: string };
type Props = { db: DB; session: Session; goTab: (t: string) => void; mine?: boolean; update: (fn: (d: DB) => DB, audit?: any) => void };

export default function Dashboard({ db, session, goTab, mine, update }: Props) {
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [dayView, setDayView] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);

  const staffNames = useMemo(() => db.staff.map(s => `${s.firstName} ${s.lastName}`), [db.staff]);
  const colorOf = (name?: string) => {
    if (!name) return "#98a2b3";
    const i = staffNames.indexOf(name);
    return i < 0 ? "#98a2b3" : (db.staff[i].color || STAFF_COLORS[i % STAFF_COLORS.length]);
  };
  const myName = useMemo(() => {
    const s = db.staff.find(st => st.username && st.username === session.username);
    return s ? `${s.firstName} ${s.lastName}` : undefined;
  }, [db.staff, session.username]);

  const namesOf = (r: Row) => [r.assignee1, r.assignee2, r.assignee3].filter(Boolean) as string[];

  const allEvents = useMemo<Ev[]>(() => {
    const evs: Ev[] = [];
    for (const r of db.requests) {
      const persons = namesOf(r);
      const color = colorOf(persons[0]);
      if (r.dueAt) evs.push({ id: "qd" + r.id, kind: "กำหนดส่ง", title: r.title, date: r.dueAt, from: r.dueAt, persons, color, status: r.status });
      if (r.receivedAt) evs.push({ id: "qr" + r.id, kind: "รับงาน", title: r.title, date: r.receivedAt, persons, color, status: r.status });
      for (const s of (r.segments ?? [])) {
        if (!s.startDate) continue;
        const st = new Date(s.startDate + "T00:00:00");
        const en = new Date((s.endDate || s.startDate) + "T00:00:00");
        for (let d = new Date(st); d <= en; d.setDate(d.getDate() + 1)) {
          const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          evs.push({
            id: `sg${r.id}${s.id ?? ""}${k}`, kind: "ช่วงงาน",
            title: s.note ? `${r.title} (${s.note})` : r.title,
            date: d.toISOString(),
            from: s.timeFrom ? `${k}T${s.timeFrom}:00` : undefined,
            to: s.timeTo ? `${k}T${s.timeTo}:00` : undefined,
            persons, color, status: r.status,
          });
        }
      }
    }
    for (const w of db.worklogs) {
      const d = (w as any).date || (w as any).finishedAt || w.createdAt;
      if (!d) continue;
      const persons = namesOf(w);
      evs.push({ id: "w" + w.id, kind: "งานผลิต", title: (w as any).title || "งานย้อนหลัง", date: d, from: (w as any).timeFrom, to: (w as any).timeTo, persons, color: colorOf(persons[0]) });
    }
    for (const a of db.assets) for (const b of (a.borrows ?? [])) {
      if (!b.dueAt || b.returnedAt) continue;
      evs.push({ id: "b" + b.id, kind: "กำหนดคืน", title: a.name, date: b.dueAt, from: b.dueAt, persons: [b.borrower], color: colorOf(b.borrower) });
    }
        for (const m of (db.clinic ?? [])) {
      const [yy, mm] = m.id.split("-").map(Number);
      const days = new Date(yy, mm, 0).getDate();
      for (let d = 1; d <= days; d++) {
        const dow = new Date(yy, mm - 1, d).getDay();
        if (dow < 1 || dow > 5) continue;
        const k = `${yy}-${String(mm).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        for (const r of m.rows) {
          const staff = db.staff.find(s => s.id === r.staffId);
          const pname = staff ? `${staff.firstName} ${staff.lastName}` : r.label;
          const pcolor = staff?.color || r.color;
          for (const sl of [{ k: "am", t: "08:00", e: "12:00" }, { k: "pm", t: "13:00", e: "16:00" }]) {
            const cell = r.cells[`${dow}-${sl.k}`];
            if (!cell || cell.cancelled) continue;
            const txt = cell.items?.length ? cell.items.join(", ") : (cell.text ?? "");
            if (!txt.trim()) continue;
            evs.push({
              id: `cl${m.id}${r.id}${k}${sl.k}`, kind: "เวรคลินิก",
              title: `${r.label}: ${txt}`,
              date: new Date(`${k}T${sl.t}:00`).toISOString(),
              from: `${k}T${sl.t}:00`, to: `${k}T${sl.e}:00`,
              persons: [pname], color: pcolor,
              status: cell.cover ? `แทน: ${cell.cover}` : undefined,
            });
          }
        }
      }
    }
    for (const e of ((db.portal as any)?.events ?? [])) {
      const s = new Date(e.date + "T00:00:00");
      const en = e.endDate ? new Date(e.endDate + "T00:00:00") : s;
      for (let d = new Date(s); d <= en; d.setDate(d.getDate() + 1)) {
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        evs.push({ id: "pe" + e.id + k, kind: e.kind === "holiday" ? "วันหยุด" : e.kind === "unit" ? "งานหน่วย" : "กิจกรรม", title: e.title, date: d.toISOString(), persons: [], color: e.kind === "holiday" ? "#ff375f" : e.kind === "unit" ? "#0a84ff" : "#30d158" });
      }
    }
    return evs;
  }, [db, staffNames]);

  const [calKind, setCalKind] = useState<"all" | "work" | "clinic">("all");
  const shownEvents = useMemo(() => {
    const base = mine && myName ? allEvents.filter(e => e.persons.includes(myName)) : allEvents;
    return base.filter(e => (calKind === "all" ? true : calKind === "clinic" ? e.kind === "เวรคลินิก" : e.kind !== "เวรคลินิก"));
  }, [allEvents, mine, myName, calKind]);

  const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const hhmm = (iso?: string) => (iso ? new Date(iso).toTimeString().slice(0, 5) : "");

  const first = new Date(cursor.y, cursor.m, 1);
  const startIdx = first.getDay();
  const daysIn = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(startIdx).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  const monthPrefix = `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`;
  const evOf = (day: number) => shownEvents.filter(e => dayKey(e.date) === `${monthPrefix}-${String(day).padStart(2, "0")}`);
  const todayKey = dayKey(new Date().toISOString());
  const dayEvents = dayView ? shownEvents.filter(e => dayKey(e.date) === dayView).sort((a, b) => (a.from ?? "99").localeCompare(b.from ?? "99")) : [];

  const ongoing = db.requests.filter(r => r.status === "กำลังดำเนินการ");
  const alerts = computeAlerts(db).filter(a => !mine || !myName || (a.persons ?? []).includes(myName));
  const now = Date.now();
  const due7 = db.requests.filter(r => !["เสร็จสิ้น", "ยกเลิก"].includes(r.status) && r.dueAt && new Date(r.dueAt).getTime() > now && new Date(r.dueAt).getTime() - now < 7 * 86400000).length;
  const overdue = db.requests.filter(r => !["เสร็จสิ้น", "ยกเลิก"].includes(r.status) && r.dueAt && new Date(r.dueAt).getTime() < now).length;
  const onLoan = db.assets.filter(a => (a.borrows ?? []).some((b: any) => !b.returnedAt)).length;
  const loanOver = db.assets.reduce((n, a) => n + (a.borrows ?? []).filter((b: any) => !b.returnedAt && b.dueAt && new Date(b.dueAt).getTime() < now).length, 0);
  const published = db.portfolio.filter(p => p.status === "เผยแพร่").length;

  const statDefs = [
    { key: "ongoing", n: ongoing.length, label: "งานค้างดำเนินการ", c: "#0a84ff" },
    { key: "due7", n: due7, label: "ครบกำหนดใน 7 วัน", c: "#ff9f0a" },
    { key: "overdue", n: overdue, label: "เลยกำหนดส่ง", c: "#ff453a" },
    { key: "onloan", n: onLoan, label: "อุปกรณ์ถูกยืมอยู่", c: "#0a84ff" },
    { key: "loanover", n: loanOver, label: "คืนเกินกำหนด", c: "#ff453a" },
    { key: "published", n: published, label: "ผลงานเผยแพร่", c: "#bf5af2" },
  ];
  const nowT = Date.now();
  const openReq = (r: Row) => ({ id: r.id, title: r.title, sub: `กำหนด ${r.dueAt ? fmtDateTime(r.dueAt) : "-"} • สถานะ ${r.status}`, tab: "requests", persons: namesOf(r) });
  const detailItems: { id: string; title: string; sub: string; tab: string; persons: string[] }[] =
    detail === "ongoing" ? db.requests.filter(r => r.status === "กำลังดำเนินการ").map(openReq)
    : detail === "due7" ? db.requests.filter(r => !["เสร็จสิ้น", "ยกเลิก"].includes(r.status) && r.dueAt && new Date(r.dueAt).getTime() > nowT && new Date(r.dueAt).getTime() - nowT < 7 * 86400000).map(openReq)
    : detail === "overdue" ? db.requests.filter(r => !["เสร็จสิ้น", "ยกเลิก"].includes(r.status) && r.dueAt && new Date(r.dueAt).getTime() < nowT).map(openReq)
    : detail === "onloan" ? db.assets.filter(a => (a.borrows ?? []).some((b: any) => !b.returnedAt)).map(a => ({ id: a.id, title: a.name, sub: `ผู้ยืม: ${(a.borrows ?? []).filter((b: any) => !b.returnedAt).map((b: any) => b.borrower).join(", ") || "-"}`, tab: "assets", persons: [] as string[] }))
    : detail === "loanover" ? db.assets.flatMap(a => (a.borrows ?? []).filter((b: any) => !b.returnedAt && b.dueAt && new Date(b.dueAt).getTime() < nowT).map((b: any) => ({ id: a.id, title: a.name, sub: `ผู้ยืม ${b.borrower} • กำหนดคืน ${fmtDateTime(b.dueAt)}`, tab: "assets", persons: [b.borrower] as string[] })))
    : detail === "published" ? db.portfolio.filter(p => p.status === "เผยแพร่").map(p => ({ id: p.id, title: p.title, sub: p.finishedAt ? fmtDateTime(p.finishedAt) : "-", tab: "portfolio", persons: [] as string[] }))
    : [];

  const monthLabel = new Date(cursor.y, cursor.m, 1).toLocaleDateString("th-TH", { month: "long", year: "numeric" });
  const thDate = (key: string) => new Date(key + "T00:00:00").toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const Persons = ({ list }: { list: string[] }) => (
    <span className="muted" style={{ fontSize: ".85em" }}>
      {list.length
        ? list.map(n => <span key={n} style={{ marginRight: 8, whiteSpace: "nowrap" }}><i className="pdot" style={{ background: colorOf(n) }} />{n}</span>)
        : <span>ยังไม่ระบุผู้รับผิดชอบ</span>}
    </span>
  );

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <h2>ภาพรวมงาน • {session.displayName}{mine && myName ? ` (เฉพาะงานของ ${myName})` : ""}</h2>
        <span className="muted">{new Date().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        {statDefs.map(s => (
          <div key={s.key} className={"card stat-card" + (detail === s.key ? " stat-on" : "")}
            style={{ cursor: "pointer" }} title={`คลิกดูรายการ: ${s.label}`}
            onClick={() => setDetail(d => (d === s.key ? null : s.key))}>
            <div style={{ fontSize: "1.6rem", fontWeight: 800, color: s.c }}>{s.n}</div>
            <div className="muted">{s.label}</div>
          </div>
        ))}
      </div>

      {detail && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <h3>📋 รายละเอียด: {statDefs.find(s => s.key === detail)?.label} ({detailItems.length} รายการ)</h3>
            <button className="btn" onClick={() => setDetail(null)}>ปิด</button>
          </div>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {detailItems.map((it, i) => (
              <div key={it.id + i} className="day-bar alert-click"
                style={{ borderLeftColor: statDefs.find(s => s.key === detail)?.c }}
                title="คลิกเพื่อกระโดดไปงานนี้"
                onClick={() => { sessionStorage.setItem("mms-focus", it.id); goTab(it.tab); }}>
                <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                  <strong>{it.title}</strong>
                  <Badge>{it.tab === "requests" ? "คำขอใช้บริการ" : it.tab === "assets" ? "ยืม-คืนอุปกรณ์" : "คลังผลงาน"}</Badge>
                </div>
                <div className="muted" style={{ fontSize: ".85em" }}>{it.sub}</div>
                {it.persons.length > 0 && <Persons list={it.persons} />}
              </div>
            ))}
            {detailItems.length === 0 && <div className="muted">ไม่มีรายการในกลุ่มนี้</div>}
          </div>
        </div>
      )}

      <div className="dash-cols" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr)", gap: 14 }}>
        <div className="card">
          <div className="seg" style={{ marginBottom: 10 }}>
            <button className={calKind === "all" ? "on" : ""} onClick={() => setCalKind("all")}>ทั้งหมด</button>
            <button className={calKind === "work" ? "on" : ""} onClick={() => setCalKind("work")}>งานทั่วไปของหน่วย</button>
            <button className={calKind === "clinic" ? "on" : ""} onClick={() => setCalKind("clinic")}>📷 งานถ่ายภาพคลินิก</button>
          </div>
          {!dayView ? (
            <>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3>📅 ปฏิทินงาน {monthLabel}</h3>
                <span className="row">
                  <button className="icon-btn" onClick={() => setCursor(c => ({ y: c.m === 0 ? c.y - 1 : c.y, m: c.m === 0 ? 11 : c.m - 1 }))}>‹</button>
                  <button className="icon-btn" onClick={() => { const d = new Date(); setCursor({ y: d.getFullYear(), m: d.getMonth() }); }}>เดือนนี้</button>
                  <button className="icon-btn" onClick={() => setCursor(c => ({ y: c.m === 11 ? c.y + 1 : c.y, m: c.m === 11 ? 0 : c.m + 1 }))}>›</button>
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6, marginTop: 10 }}>
                {["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].map(d => <div key={d} className="muted" style={{ textAlign: "center", fontSize: ".8em" }}>{d}</div>)}
                {cells.map((d, i) => d === null ? <div key={"e" + i} /> : (
                  <button key={d} className={"cal-cell" + (dayKey(new Date(cursor.y, cursor.m, d).toISOString()) === todayKey ? " today" : "")}
                    onClick={() => setDayView(`${monthPrefix}-${String(d).padStart(2, "0")}`)}>
                    {d}
                    <span className="cal-dots">
                      {Array.from(new Set(evOf(d).map(e => e.color))).slice(0, 4).map(c => <i key={c} style={{ background: c }} />)}
                    </span>
                  </button>
                ))}
              </div>
              <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 10 }}>
                {db.staff.map((s, i) => (
                  <span key={s.id} className="muted" style={{ fontSize: ".85em" }}>
                    <i className="pdot" style={{ background: s.color || STAFF_COLORS[i % STAFF_COLORS.length] }} />{s.firstName} {s.lastName}
                  </span>
                ))}
                <span className="muted" style={{ fontSize: ".8em" }}>• แตะวันที่เพื่อดูงานรายวัน</span>
              </div>
            </>
          ) : (
            <>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <h3>🗓️ {thDate(dayView)}</h3>
                <button className="btn" onClick={() => setDayView(null)}>← กลับปฏิทินเดือน</button>
              </div>
              <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                {dayEvents.map(e => (
                  <div key={e.id} className="day-bar" style={{ borderLeftColor: e.color }}>
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                      <strong>{e.title}</strong>
                      <Badge>{e.kind}</Badge>
                    </div>
                    <div className="muted" style={{ fontSize: ".9em" }}>
                      🕒 {e.from && e.to ? `${hhmm(e.from)} – ${hhmm(e.to)}` : e.from ? hhmm(e.from) : "ทั้งวัน"}
                      {e.status ? ` • ${e.status}` : ""}
                    </div>
                    <Persons list={e.persons} />
                  </div>
                ))}
                {dayEvents.length === 0 && <div className="muted">ไม่มีรายการในวันนี้</div>}
              </div>
            </>
          )}
        </div>

        <div style={{ display: "grid", gap: 14 }}>
          <div className="card">
            <h3>🔔 การแจ้งเตือน ({alerts.length})</h3>
            <div style={{ display: "grid", gap: 8 }}>
              {alerts.map((a, i) => (
                <div key={i} className="day-bar alert-click" style={{ borderLeftColor: a.icon === "🔴" ? "#ff453a" : a.icon === "🔵" ? "#0a84ff" : "#ff9f0a" }}
                  title="คลิกเพื่อเปิดหน้างานนี้" onClick={() => a.tab && goTab(a.tab)}>
                  <div>{a.icon} <strong>{a.text}</strong></div>
                  <div className="muted" style={{ fontSize: ".85em" }}>{a.sub}</div>
                  <Persons list={a.persons ?? []} />
                </div>
              ))}
              {alerts.length === 0 && <div className="muted">ไม่มีการแจ้งเตือน</div>}
            </div>
          </div>

          <div className="card">
            <h3>💬 สอบถามจากภายนอก ({(db.inquiries ?? []).filter(i => !i.done).length})</h3>
            <div style={{ display: "grid", gap: 8 }}>
              {(db.inquiries ?? []).filter(i => !i.done).slice(0, 5).map(i => (
                <div key={i.id} className="day-bar" style={{ borderLeftColor: "#5ac8fa" }}>
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                    <strong>{i.name || "ไม่ระบุชื่อ"} • {i.phone}</strong>
                    <button className="btn" onClick={() => update(d => ({ ...d, inquiries: (d.inquiries ?? []).map(x => (x.id === i.id ? { ...x, done: true } : x)) }), { action: "ปิดข้อความสอบถาม", entity: "inquiries", summary: i.phone })}>จัดการแล้ว</button>
                  </div>
                  <div className="muted" style={{ fontSize: ".85em" }}>{i.message}</div>
                  <div className="muted" style={{ fontSize: ".8em" }}>{fmtDateTime(i.createdAt)}</div>
                </div>
              ))}
              {(db.inquiries ?? []).filter(i => !i.done).length === 0 && <div className="muted">ไม่มีข้อความค้าง</div>}
            </div>
          </div>

          <div className="card">
            <h3>⚙️ งานที่กำลังดำเนินการ</h3>
            <div style={{ display: "grid", gap: 8 }}>
              {ongoing.map(r => (
                <div key={r.id} className="day-bar" style={{ borderLeftColor: colorOf(namesOf(r)[0]) }}>
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                    <strong>{r.title}</strong>
                    <button className="btn" onClick={() => goTab("requests")}>เปิด</button>
                  </div>
                  <div className="muted" style={{ fontSize: ".85em" }}>กำหนด {r.dueAt ? fmtDateTime(r.dueAt) : "-"}</div>
                  {(r.segments ?? []).length > 0 && (
                    <div className="muted" style={{ fontSize: ".8em" }}>🗓️ {(r.segments ?? []).map(segLabel).join(" • ")}</div>
                  )}
                  <Persons list={namesOf(r)} />
                </div>
              ))}
              {ongoing.length === 0 && <div className="muted">ไม่มีงานค้าง</div>}
            </div>
          </div>

          <div className="card">
            <h3>🕘 กิจกรรมล่าสุด</h3>
            <div style={{ display: "grid", gap: 6 }}>
              {db.audit.slice().sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? ""))).slice(0, 6).map(a => (
                <div key={a.id} className="day-bar" style={{ borderLeftColor: "#0a84ff" }}>
                  <strong>{a.action}</strong>
                  <div className="muted" style={{ fontSize: ".85em" }}>{fmtDateTime(a.at)} • {a.username} • {a.summary ?? ""}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}