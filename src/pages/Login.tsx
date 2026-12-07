import React, { useEffect, useMemo, useRef, useState } from "react";
import { DB, Row, uid, nowISO, defaultPortal, STAFF_COLORS } from "../types";
import { hashPassword, verifyPassword } from "../lib/auth";
import { bridgeEnabled } from "../lib/bridge";
import { pullDB } from "../lib/filen";
import { clearLocal, saveDB, normalizeDB } from "../lib/store";
import { loadPrefs, savePrefs, applyPrefs, stepFontScale, Prefs } from "../lib/prefs";
import { fmtDateTime, Badge } from "../ui";
import logoUrl from "../assets/logo.png";

type Props = {
  db: DB;
  update: (fn: (d: DB) => DB, audit?: any) => void;
  onLoggedIn: (s: any) => void;
  onLoginFail: (u: string) => void;
  onConnectFilen: (email: string, pass: string, twoFa?: string) => any;
  onPull?: () => Promise<void> | void;
};

const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const toISO = (v: string) => (v ? new Date(v).toISOString() : undefined);
const STATUS_COLOR: Record<string, string> = {
  "ใหม่": "#0a84ff", "รับเรื่องแล้ว": "#5ac8fa", "กำลังดำเนินการ": "#ff9f0a",
  "รอข้อมูลเพิ่มเติม": "#bf5af2", "รอตรวจงาน": "#ff9f0a", "เสร็จสิ้น": "#30d158", "ยกเลิก": "#98a2b3",
};

export default function Login({ db, update, onLoggedIn, onLoginFail }: Props) {
  const setup = (db.users ?? []).length === 0;
  const cfg = { ...defaultPortal(), ...(db.portal ?? {}) };
  const slides: any[] = Array.isArray(cfg.slides) ? cfg.slides : [];
  const rawEvents: any[] = Array.isArray((db.portal as any)?.events) ? (db.portal as any).events : [];
  const [mode, setMode] = useState<"portal" | "staff">("portal");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const [reqOpen, setReqOpen] = useState(false);
  const [rq, setRq] = useState({ requesterName: "", requesterDept: "", phone: "", detail: "", date: "", timeFrom: "", timeTo: "" });
    const [rqSegs, setRqSegs] = useState<any[]>([]);
  const [mmSel, setMmSel] = useState<string[]>([""]);
  const [avSel, setAvSel] = useState<string[]>([""]);
  const [asSel, setAsSel] = useState<string[]>([""]);
  const [reqDone, setReqDone] = useState<Row | null>(null);

  const [borrowOpen, setBorrowOpen] = useState(false);
  const [pickId, setPickId] = useState("");
  const [catF, setCatF] = useState("");
  const [bw, setBw] = useState({ borrower: "", dept: "", contact: "", borrowAt: nowLocal(), dueAt: "" });
  const [bwDone, setBwDone] = useState<string | null>(null);

  const [trackOpen, setTrackOpen] = useState(false);
  const [tk, setTk] = useState({ name: "", dept: "", phone: "" });
  const [trackResults, setTrackResults] = useState<Row[] | null>(null);
  const [trackTotal, setTrackTotal] = useState(0);
  const [inqOpen, setInqOpen] = useState(false);
  const [inq, setInq] = useState({ name: "", phone: "", message: "" });
  const [inqDone, setInqDone] = useState(false);

  const [pubPrefs, setPubPrefs] = useState<Prefs>(loadPrefs);
  const setPubPref = (p: Partial<Prefs>) => setPubPrefs(s => { const n = { ...s, ...p }; savePrefs(n); applyPrefs(n); return n; });
  const pScale = pubPrefs.fontScale;
  const pTheme = pubPrefs.theme;
  const [slideIdx, setSlideIdx] = useState(0);
  const [lightbox, setLightbox] = useState<any | null>(null);
  const [pubCur, setPubCur] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [pubDay, setPubDay] = useState<string | null>(null);

  const reqRef = useRef<HTMLDivElement | null>(null);
  const borrowRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const inqRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    applyPrefs(pubPrefs);
    const px = `${Math.round(15 * pubPrefs.fontScale * 10) / 10}px`;
    document.documentElement.style.fontSize = px;
    document.body.style.fontSize = px;
    const r = document.getElementById("root");
    if (r) r.style.fontSize = px;
  }, [pubPrefs]);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setSlideIdx(i => (i + 1) % slides.length), 6000);
    return () => clearInterval(t);
  }, [slides.length]);
  useEffect(() => {
    const target =
      (inqOpen || inqDone) ? inqRef.current :
      (trackOpen || trackResults !== null) ? trackRef.current :
      (borrowOpen || bwDone) ? borrowRef.current :
      (reqOpen || reqDone) ? reqRef.current : null;
    if (!target) return;
    const t = window.setTimeout(() => { target.scrollIntoView({ behavior: "smooth", block: "start" }); }, 90);
    return () => window.clearTimeout(t);
  }, [reqOpen, reqDone, borrowOpen, bwDone, trackOpen, trackResults, inqOpen, inqDone]);

  const staffNames = useMemo(() => db.staff.map(s => `${s.firstName} ${s.lastName}`), [db.staff]);
  const colorOf = (name?: string) => {
    if (!name) return "#98a2b3";
    const i = staffNames.indexOf(name);
    return i < 0 ? "#98a2b3" : (db.staff[i].color || STAFF_COLORS[i % STAFF_COLORS.length]);
  };
  const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  const pubEvents = useMemo(() => {
    const evs: { date: string; title: string; persons: string[]; color: string; time?: string; clinic?: boolean }[] = [];
    for (const r of db.requests) {
      const persons = [r.assignee1, r.assignee2, r.assignee3].filter(Boolean) as string[];
      if (r.dueAt && !["เสร็จสิ้น", "ยกเลิก"].includes(r.status)) evs.push({ date: r.dueAt, title: r.title, persons, color: colorOf(persons[0]), time: r.dueAt });
      if (r.receivedAt) evs.push({ date: r.receivedAt, title: `รับงาน: ${r.title}`, persons, color: colorOf(persons[0]) });
      for (const s of (r.segments ?? [])) {
        if (!s.startDate || ["เสร็จสิ้น", "ยกเลิก"].includes(r.status)) continue;
        const st = new Date(s.startDate + "T00:00:00");
        const en = new Date((s.endDate || s.startDate) + "T00:00:00");
        for (let d = new Date(st); d <= en; d.setDate(d.getDate() + 1)) {
          evs.push({ date: d.toISOString(), title: s.note ? `${r.title} (${s.note})` : r.title, persons, color: colorOf(persons[0]), time: s.timeFrom ? new Date(`${s.startDate}T${s.timeFrom}:00`).toISOString() : undefined });
        }
      }
    }
    for (const a of db.assets) for (const b of (a.borrows ?? [])) {
      if (!b.returnedAt && b.dueAt) evs.push({ date: b.dueAt, title: `คืน: ${a.name}`, persons: [b.borrower], color: colorOf(b.borrower), time: b.dueAt });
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
          for (const sl of ["am", "pm"]) {
            const cell = r.cells[`${dow}-${sl}`];
            if (!cell || cell.cancelled) continue;
            const txt = cell.items?.length ? cell.items.join(", ") : (cell.text ?? "");
            if (!txt.trim()) continue;
            const t = sl === "am" ? "08:00" : "13:00";
            evs.push({ date: new Date(`${k}T${t}:00`).toISOString(), title: `เวรคลินิก ${r.label}: ${txt}`, persons: [pname], color: staff?.color || r.color, time: new Date(`${k}T${t}:00`).toISOString(), clinic: true });
          }
        }
      }
    }
    return evs;
  }, [db, staffNames]);
    const [pubKind, setPubKind] = useState<"all" | "work" | "clinic">("all");
  const pubShown = useMemo(() => pubEvents.filter(e => pubKind === "all" ? true : pubKind === "clinic" ? !!e.clinic : !e.clinic), [pubEvents, pubKind]);

  const calEntries = useMemo(() => {
    const out: { date: string; title: string; kind: string; color: string }[] = [];
    for (const e of rawEvents) {
      const s = new Date(e.date + "T00:00:00");
      const en = e.endDate ? new Date(e.endDate + "T00:00:00") : s;
      for (let d = new Date(s); d <= en; d.setDate(d.getDate() + 1)) {
        out.push({ date: dayKey(d.toISOString()), title: e.title, kind: e.kind, color: e.kind === "holiday" ? "#ff375f" : e.kind === "unit" ? "#0a84ff" : "#30d158" });
      }
    }
    return out;
  }, [rawEvents]);

  const pubPrefix = `${pubCur.y}-${String(pubCur.m + 1).padStart(2, "0")}`;
  const pubFirst = new Date(pubCur.y, pubCur.m, 1);
  const pubStart = pubFirst.getDay();
  const pubDays = new Date(pubCur.y, pubCur.m + 1, 0).getDate();
  const pubCells: (number | null)[] = [...Array(pubStart).fill(null), ...Array.from({ length: pubDays }, (_, i) => i + 1)];
  const pubToday = dayKey(new Date().toISOString());

  const pubDayItems = pubDay ? [
    ...calEntries.filter(c => c.date === pubDay).map(c => ({ title: c.title, color: c.color, sub: c.kind === "holiday" ? "วันหยุดราชการ" : c.kind === "unit" ? "งานหน่วย" : "กิจกรรม", persons: [] as string[] })),
    ...pubShown.filter(e => dayKey(e.date) === pubDay).map(e => ({ title: e.title, color: e.color, sub: e.time ? new Date(e.time).toTimeString().slice(0, 5) + " น." : "งานบริการ", persons: e.persons })),
  ] : [];

  const upcoming = [
    ...pubShown.map(e => ({ ...e, kind: "work" })),
    ...calEntries.map(e => ({ date: e.date + "T00:00:00", title: e.title, persons: [] as string[], color: e.color, kind: e.kind, time: undefined as string | undefined })),
  ]
    .filter(e => { const t = new Date(e.date).getTime(); const n = Date.now(); return t >= n - 86400000 && t <= n + 7 * 86400000; })
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);

  const toggle = (list: string[], set: (v: string[]) => void, v: string, max?: number) => {
    if (list.includes(v)) set(list.filter(x => x !== v));
    else {
      if (max && list.length >= max) { alert(`เลือกได้สูงสุด ${max} รายการ`); return; }
      set([...list, v]);
    }
  };

  const SelectBars = ({ title, hint, values, set, options, max, addLabel }: {
    title: string; hint?: string; values: string[]; set: (v: string[]) => void;
    options: string[]; max?: number; addLabel?: string;
  }) => (
    <div className="portal-group">
      <h4>{title}</h4>
      <div style={{ display: "grid", gap: 8 }}>
        {values.map((v, i) => (
          <div className="row" key={i} style={{ gap: 8 }}>
            <select style={{ flex: 1 }} value={v} onChange={e => {
              const nv = e.target.value;
              if (nv && values.includes(nv)) { alert("เลือกรายการนี้ไปแล้ว"); return; }
              const next = values.slice(); next[i] = nv; set(next);
            }}>
              <option value="">— แตะเพื่อเลือกรายการ —</option>
              {options.filter(s => s === v || !values.includes(s)).map(s => <option key={s}>{s}</option>)}
            </select>
            <button className="btn danger" title="ลบแถวนี้" onClick={() => set(values.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        {(!max || values.filter(Boolean).length < max) && (
          <button className="btn" style={{ justifySelf: "start" }} onClick={() => set([...values, ""])}>
            {addLabel ?? "+ เพิ่มรายการที่เลือก"}
          </button>
        )}
      </div>
      {hint && <p className="muted" style={{ fontSize: ".85em", marginTop: 8 }}>{hint}</p>}
    </div>
  );

  async function submit() {
    setErr(""); setBusy(true);
    try {
      if (setup) {
        if (!username.trim() || !displayName.trim()) { setErr("กรอกชื่อผู้ใช้และชื่อที่แสดง"); return; }
        if (password.length < 8) { setErr("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร"); return; }
        if (password !== confirm) { setErr("รหัสผ่านยืนยันไม่ตรงกัน"); return; }
        const { hash, salt } = await hashPassword(password);
        const u = { id: uid(), username: username.trim(), displayName: displayName.trim(), role: "admin" as const, passHash: hash, salt, status: "active", createdAt: nowISO() };
        update(d => ({ ...d, users: [u] }), { action: "สร้างแอดมินคนแรก", entity: "users", summary: u.username });
        onLoggedIn({ userId: u.id, username: u.username, displayName: u.displayName, role: u.role, loginAt: nowISO() });
      } else {
        const u = (db.users ?? []).find(x => x.username === username.trim());
        if (!u) { setErr("ไม่พบชื่อผู้ใช้นี้"); onLoginFail(username); return; }
        if (u.status && u.status !== "active") { setErr("บัญชีนี้ถูกปิดใช้งาน กรุณาติดต่อแอดมิน"); onLoginFail(username); return; }
        const ok = await verifyPassword(password, u.salt, u.passHash ?? (u.hash as string));
        if (!ok) { setErr("รหัสผ่านไม่ถูกต้อง"); onLoginFail(username); return; }
        onLoggedIn({ userId: u.id, username: u.username, displayName: u.displayName, role: u.role, loginAt: nowISO() });
      }
    } finally { setBusy(false); }
  }

  function submitPublicRequest() {
    if (!rq.requesterName.trim() || !rq.requesterDept.trim() || !rq.phone.trim()) { alert("กรุณากรอก ชื่อผู้รับบริการ หน่วยงาน และเบอร์โทรศัพท์ ให้ครบ"); return; }
    const mm = mmSel.filter(Boolean);
    const av = avSel.filter(Boolean);
    const as = asSel.filter(Boolean);
    if (mm.length + av.length === 0) { alert("เลือกประเภทบริการอย่างน้อย 1 รายการ"); return; }
    if (!rq.detail.trim()) { alert("กรุณากรอกรายละเอียดของงาน"); return; }
    if (!rq.date || !rq.timeFrom) { alert("ระบุวันที่และเวลาเริ่มต้นที่ต้องการใช้บริการ"); return; }
    const services = [...mm, ...av];
    const row: Row = {
      id: uid(), createdAt: nowISO(), updatedAt: nowISO(), source: "portal", status: "ใหม่",
      receivedAt: nowISO(), dueAt: toISO(`${rq.date}T${rq.timeFrom}`),
      requesterName: rq.requesterName.trim(), requesterDept: rq.requesterDept.trim(), contact: rq.phone.trim(),
      title: services.join(", ").slice(0, 120),
      description: rq.detail.trim(),
      servicesMM: mm, servicesAV: av,
      serviceDate: rq.date, timeFrom: rq.timeFrom, timeTo: rq.timeTo || "",
      assignee1: as[0] ?? "", assignee2: as[1] ?? "", assignee3: as[2] ?? "",
      workType: mm.length ? "สื่อมัลติมีเดีย" : "โสตทัศนูปกรณ์",
            segments: rqSegs.filter(s => s.startDate).length
        ? [{ id: uid(), startDate: rq.date, endDate: rq.date, timeFrom: rq.timeFrom, timeTo: rq.timeTo },
          ...rqSegs.filter(s => s.startDate).map(s => ({ id: uid(), startDate: s.startDate, endDate: s.endDate || s.startDate, timeFrom: s.timeFrom || "", timeTo: s.timeTo || "", note: s.note || "" }))]
        : undefined,
      notes: "รับผ่านเว็บสาธารณะ",
    };
    update(d => ({ ...d, requests: [row, ...d.requests] }),
      { action: "คำขอจากภายนอก", entity: "คำขอใช้บริการ", summary: `${row.requesterName} (${row.requesterDept}) • ${row.title.slice(0, 60)}` });
    setReqDone(row);
  }

  function doTrack() {
    const n = tk.name.trim().toLowerCase();
    const dp = tk.dept.trim().toLowerCase();
    const digits = (s: string) => s.replace(/\D/g, "");
    const ph = digits(tk.phone);
    if (!n && !dp && ph.length < 6) { alert("กรอกอย่างน้อยหนึ่งช่อง: ชื่อผู้รับบริการ / หน่วยงาน / เบอร์โทรศัพท์"); return; }
    const matches = db.requests.filter(r => {
      const rn = String(r.requesterName ?? "").toLowerCase();
      const rd = String(r.requesterDept ?? "").toLowerCase();
      const rp = digits(String(r.contact ?? ""));
      const nameOk = !!n && !!rn && (rn.includes(n) || n.includes(rn));
      const deptOk = !!dp && !!rd && (rd.includes(dp) || dp.includes(rd));
      const phoneOk = ph.length >= 6 && !!rp && (rp.includes(ph) || ph.includes(rp));
      return nameOk || deptOk || phoneOk;
    }).sort((a, b) => String(b.receivedAt ?? b.createdAt ?? "").localeCompare(String(a.receivedAt ?? a.createdAt ?? "")));
    setTrackTotal(matches.length);
    setTrackResults(matches.slice(0, 3));
  }

  function submitInquiry() {
    if (!inq.phone.trim() || !inq.message.trim()) { alert("กรอกข้อความและเบอร์โทรติดต่อกลับ"); return; }
    update(d => ({
      ...d,
      inquiries: [{ id: uid(), createdAt: nowISO(), name: inq.name.trim() || tk.name.trim() || undefined, phone: inq.phone.trim(), message: inq.message.trim(), done: false }, ...(d.inquiries ?? [])],
    }), { action: "ข้อความสอบถามภายนอก", entity: "inquiries", summary: inq.phone.trim() });
    setInqDone(true);
  }

  const availableAssets = db.assets.filter(a => !["ส่งซ่อม", "ชำรุด"].includes(a.status) && !(a.borrows ?? []).some((b: any) => !b.returnedAt));
  const cats = Array.from(new Set(availableAssets.map(a => a.category || "อื่น ๆ")));
  const shownAssets = availableAssets.filter(a => !catF || (a.category || "อื่น ๆ") === catF);

  function submitBorrow() {
    const asset = db.assets.find(a => a.id === pickId);
    if (!asset) { alert("เลือกอุปกรณ์ที่ต้องการยืม"); return; }
    if (!bw.borrower.trim() || !bw.dept.trim() || !bw.dueAt) { alert("กรอกชื่อผู้ยืม หน่วยงาน และกำหนดคืน"); return; }
    const b = { id: uid(), borrower: bw.borrower.trim(), dept: bw.dept.trim(), contact: bw.contact.trim(), borrowAt: toISO(bw.borrowAt) ?? nowISO(), dueAt: toISO(bw.dueAt) as string, returnedAt: undefined, state: "pending" };
    update(d => ({ ...d, assets: d.assets.map(a => (a.id === asset.id ? { ...a, status: "ถูกยืม", borrows: [...(a.borrows ?? []), b] } : a)) }),
      { action: "ยืมอุปกรณ์(ภายนอก)", entity: "ครุภัณฑ์", summary: `${asset.name} → ${b.borrower} (${b.dept})` });
    setBwDone(`${asset.name} • กำหนดคืน ${fmtDateTime(b.dueAt)} • สถานะ: รอเจ้าหน้าที่ตรวจสอบสภาพและยืนยันการยืม`);
  }

  if (setup) {
    return (
      <div className="login-wrap page-enter">
        <div className="modal" style={{ maxWidth: 430 }}>
          <div className="modal-head"><h3>🎬 ตั้งค่าระบบครั้งแรก</h3></div>
          <div className="modal-body">
            <p className="muted">ยังไม่มีบัญชีผู้ใช้ในระบบ — สร้างบัญชีแอดมินคนแรกเพื่อเริ่มต้นใช้งาน หรือดึงข้อมูลเดิมจากส่วนกลางก่อนได้</p>
            <div className="field"><label>ชื่อผู้ใช้ (username)</label><input value={username} onChange={e => setUsername(e.target.value)} /></div>
            <div className="field"><label>ชื่อที่แสดง</label><input value={displayName} onChange={e => setDisplayName(e.target.value)} /></div>
            <div className="field"><label>รหัสผ่าน</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} /></div>
            <div className="field"><label>ยืนยันรหัสผ่าน</label><input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} /></div>
            {err && <p className="error">{err}</p>}
            <button className="btn primary" style={{ width: "100%" }} disabled={busy} onClick={submit}>
              {busy ? "กำลังตรวจสอบ..." : "สร้างแอดมินและเข้าสู่ระบบ"}
            </button>
            {bridgeEnabled() && (
              <button className="btn link" style={{ width: "100%", marginTop: 8 }} onClick={async () => {
                if (!window.confirm("ล้างข้อมูลในเบราว์เซอร์นี้แล้วดึงฐานข้อมูลส่วนกลางมาแทน?")) return;
                clearLocal();
                const remote = await pullDB();
                if (remote) saveDB(normalizeDB(remote));
                location.reload();
              }}>🔄 ดึงข้อมูลส่วนกลางทับเครื่องนี้</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === "staff") {
    return (
      <div className="login-wrap page-enter">
        <div className="modal" style={{ maxWidth: 430 }}>
          <div className="modal-head"><h3>🔐 เข้าสู่ระบบงานสื่อมัลติมีเดีย</h3></div>
          <div className="modal-body">
            <div className="field"><label>ชื่อผู้ใช้ (username)</label><input value={username} onChange={e => setUsername(e.target.value)} /></div>
            <div className="field">
              <label>รหัสผ่าน</label>
              <div className="row" style={{ gap: 6 }}>
                <input style={{ flex: 1 }} type={showPass ? "text" : "password"} value={password}
                  onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && submit()} />
                <button type="button" className="icon-btn" title={showPass ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  onClick={() => setShowPass(s => !s)}>{showPass ? "🙈" : "👁️"}</button>
              </div>
            </div>
            {err && <p className="error">{err}</p>}
            <button className="btn primary" style={{ width: "100%", marginTop: 14 }} disabled={busy} onClick={submit}>
              {busy ? "กำลังตรวจสอบ..." : "เข้าสู่ระบบ"}
            </button>
            <div style={{ textAlign: "center", marginTop: 12 }}>
              <button className="btn link" style={{ width: "auto", fontSize: ".85em" }} onClick={() => setMode("portal")}>← กลับหน้าสาธารณะ</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const mainSlide = slides[slideIdx % Math.max(1, slides.length)];
  const sideA = slides[(slideIdx + 1) % Math.max(1, slides.length)];
  const sideB = slides[(slideIdx + 2) % Math.max(1, slides.length)];

  return (
    <div className="portal-wrap page-enter">
      <header className="portal-top">
        <div className="row" style={{ gap: 12, alignItems: "center" }}>
          <img src={logoUrl} alt="โลโก้หน่วยพัฒนาสื่อมัลติมีเดีย" className="portal-logo" />
          <div>
            <div className="portal-brand">หน่วยพัฒนาสื่อมัลติมีเดีย</div>
            <div className="muted">คณะทันตแพทยศาสตร์ มหาวิทยาลัยสงขลานครินทร์</div>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" title="ลดขนาดตัวอักษร" onClick={() => setPubPref({ fontScale: stepFontScale(pScale, -1) })}>A-</button>
          <span className="fs-label">{Math.round(pScale * 100)}%</span>
          <button className="icon-btn" title="เพิ่มขนาดตัวอักษร" onClick={() => setPubPref({ fontScale: stepFontScale(pScale, 1) })}>A+</button>
          <button className="icon-btn" title="สลับธีม" onClick={() => setPubPref({ theme: pTheme === "dark" ? "light" : "dark" })}>{pTheme === "dark" ? "☀️" : "🌙"}</button>
          <button className="btn" onClick={() => setMode("staff")}>🔐 เจ้าหน้าที่เข้าสู่ระบบ</button>
        </div>
      </header>

      <section className="portal-hero2">
        <div className="hero-left">
          <span className="hero-eyebrow">🎬 Multimedia Development Unit · Dent PSU</span>
          <h1 className="hero-title">
            {cfg.heroTitle.split("\n").map((l, i) => (
              <span key={i} className={i === 1 ? "grad" : ""}>{l}<br /></span>
            ))}
          </h1>
          <p className="hero-motto">{cfg.motto}</p>
          <div className="hero-cta">
            <button className="btn primary portal-big" onClick={() => { setReqOpen(true); setReqDone(null); setBorrowOpen(false); setBwDone(null); setTrackOpen(false); setTrackResults(null); setInqOpen(false); setInqDone(false); }}>📝 ส่งคำขอใช้บริการ</button>
            <button className="btn portal-big" onClick={() => { setBorrowOpen(true); setBwDone(null); setPickId(""); setReqOpen(false); setReqDone(null); setTrackOpen(false); setTrackResults(null); setInqOpen(false); setInqDone(false); }}>🎒 ยืมอุปกรณ์หน่วย</button>
            <button className="btn portal-big" onClick={() => { setTrackOpen(true); setTrackResults(null); setReqOpen(false); setReqDone(null); setBorrowOpen(false); setBwDone(null); setInqOpen(false); setInqDone(false); }}>🔍 ติดตามสถานะงาน</button>
          </div>
        </div>
        <div className="hero-right">
          <div className="collage">
            <div className="collage-main">
              {mainSlide?.image
                ? <img src={mainSlide.image} alt={mainSlide.title || "ภาพกิจกรรมหน่วย"} />
                : <div className="fallback"><img src={logoUrl} alt="ตราหน่วย" /></div>}
            </div>
            <div className="collage-a">
              {sideA?.image ? <img src={sideA.image} alt={sideA.title || ""} /> : <div className="fb">🎬</div>}
            </div>
            <div className="collage-b">
              {sideB?.image ? <img src={sideB.image} alt={sideB.title || ""} /> : <div className="fb">📸</div>}
            </div>
            <div className="collage-badge">✨ บริการด้วยใจ For Everyone</div>
            {slides.length > 1 && (
              <div className="collage-nav">
                <button className="icon-btn" title="ภาพก่อนหน้า" onClick={() => setSlideIdx(i => (i - 1 + slides.length) % slides.length)}>‹</button>
                <button className="icon-btn" title="ภาพถัดไป" onClick={() => setSlideIdx(i => (i + 1) % slides.length)}>›</button>
              </div>
            )}
          </div>
          {slides.length > 1 && (
            <div className="carousel-dots">
              {slides.map((s, i) => (
                <button key={s.id} className={i === slideIdx % slides.length ? "on" : ""} title={s.title || `ภาพที่ ${i + 1}`} onClick={() => setSlideIdx(i)} />
              ))}
            </div>
          )}
        </div>
      </section>

      {(reqOpen || reqDone) && (
        <div ref={reqRef} style={{ display: "grid", gap: 16, scrollMarginTop: 14 }}>
          {reqOpen && !reqDone && (
            <section className="card portal-form">
              <h3>📝 ใบขอรับบริการ</h3>
              <p className="muted">งานสื่อสารองค์กร คณะทันตแพทยศาสตร์ (ขอล่วงหน้า 3 วันทำการ) • ช่องที่มี * จำเป็นต้องกรอก</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label className="muted">ชื่อผู้รับบริการ *<input value={rq.requesterName} onChange={e => setRq({ ...rq, requesterName: e.target.value })} /></label>
                <label className="muted">หน่วยงาน *<input value={rq.requesterDept} onChange={e => setRq({ ...rq, requesterDept: e.target.value })} /></label>
                <label className="muted" style={{ gridColumn: "1 / -1" }}>เบอร์โทรศัพท์หน่วยงานผู้ขอบริการ *<input value={rq.phone} onChange={e => setRq({ ...rq, phone: e.target.value })} /></label>
              </div>
              <SelectBars title="รูปแบบการขอรับบริการ: งานสื่อมัลติมีเดีย (เลือกได้มากกว่า 1)" addLabel="+ เพิ่มบริการที่ขอรับ" values={mmSel} set={setMmSel} options={cfg.mmServices} />
              <SelectBars title="งานสื่อโสตทัศนูปกรณ์ (เลือกได้มากกว่า 1)" addLabel="+ เพิ่มบริการที่ขอรับ" values={avSel} set={setAvSel} options={cfg.avServices} />
              <SelectBars title="ผู้รับผิดชอบงาน (สูงสุด 3 คน หรือไม่ระบุก็ได้)" hint="หากไม่ระบุ หัวหน้าหน่วยจะเป็นผู้แจกจ่ายงานให้เอง" addLabel="+ เพิ่มผู้รับผิดชอบ" values={asSel} set={setAsSel} options={db.staff.map(s => `${s.firstName} ${s.lastName}`)} max={3} />
              <label className="muted" style={{ display: "grid", gap: 6, marginTop: 12 }}>ข้อมูลรายละเอียดของงาน *
                <textarea rows={4} value={rq.detail} onChange={e => setRq({ ...rq, detail: e.target.value })} />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginTop: 10 }}>
                <label className="muted">วันที่ต้องการใช้บริการสื่อฯ / รับชิ้นงาน *<input type="date" value={rq.date} onChange={e => setRq({ ...rq, date: e.target.value })} /></label>
                <label className="muted">เวลาเริ่มต้นที่ต้องการใช้บริการฯ *<input type="time" value={rq.timeFrom} onChange={e => setRq({ ...rq, timeFrom: e.target.value })} /></label>
                <label className="muted">เวลาสิ้นสุดการขอใช้บริการโสตฯ<input type="time" value={rq.timeTo} onChange={e => setRq({ ...rq, timeTo: e.target.value })} /></label>
              </div>
                            <div className="portal-group">
                <h4>ช่วงวันเพิ่มเติม (กรณีงานหลายช่วง เช่น งานประชุมหลายวัน)</h4>
                <div style={{ display: "grid", gap: 8 }}>
                  {rqSegs.map((s, i) => (
                    <div key={i} className="seg-row">
                      <label className="muted">เริ่ม<input type="date" value={s.startDate} onChange={e => setRqSegs(rqSegs.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))} /></label>
                      <label className="muted">สิ้นสุด<input type="date" value={s.endDate} onChange={e => setRqSegs(rqSegs.map((x, j) => (j === i ? { ...x, endDate: e.target.value } : x)))} /></label>
                      <label className="muted">เวลาเริ่ม<input type="time" value={s.timeFrom} onChange={e => setRqSegs(rqSegs.map((x, j) => (j === i ? { ...x, timeFrom: e.target.value } : x)))} /></label>
                      <label className="muted">เวลาเลิก<input type="time" value={s.timeTo} onChange={e => setRqSegs(rqSegs.map((x, j) => (j === i ? { ...x, timeTo: e.target.value } : x)))} /></label>
                      <label className="muted">หมายเหตุ<input value={s.note ?? ""} onChange={e => setRqSegs(rqSegs.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} /></label>
                      <button className="btn danger" onClick={() => setRqSegs(rqSegs.filter((_, j) => j !== i))}>✕</button>
                    </div>
                  ))}
                </div>
                <button className="btn" style={{ marginTop: 8 }} onClick={() => setRqSegs([...rqSegs, { startDate: "", endDate: "", timeFrom: "", timeTo: "", note: "" }])}>+ เพิ่มช่วงวัน</button>
                <p className="muted" style={{ fontSize: ".82em" }}>วันที่/เวลาด้านบนนับเป็นช่วงแรกอัตโนมัติ • เพิ่มเฉพาะช่วงที่เกินจากนั้น</p>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <button className="btn primary portal-big" onClick={submitPublicRequest}>ส่งคำขอ</button>
                <button className="btn" onClick={() => setReqOpen(false)}>ยกเลิก</button>
              </div>
            </section>
          )}
          {reqDone && (
            <section className="card" style={{ borderColor: "#30d158" }}>
              <h3>✅ ส่งคำขอเรียบร้อย</h3>
              <p>หมายเลขคำขอ: <strong>#{reqDone.id.slice(0, 4).toUpperCase()}</strong> • {reqDone.title}</p>
              <p className="muted">หน่วยพัฒนาสื่อมัลติมีเดียได้รับคำขอของคุณแล้ว และจะติดต่อกลับตามเบอร์ที่ระบุไว้</p>
              <div className="row">
                <button className="btn" onClick={() => { setReqDone(null); setRq({ requesterName: "", requesterDept: "", phone: "", detail: "", date: "", timeFrom: "", timeTo: "" }); setMmSel([""]); setAvSel([""]); setAsSel([""]); setRqSegs([]); }}>ส่งคำขออื่น</button>
                <button className="btn link" onClick={() => { setReqDone(null); setReqOpen(false); }}>กลับหน้าหลัก</button>
              </div>
            </section>
          )}
        </div>
      )}

      {(borrowOpen || bwDone) && (
        <div ref={borrowRef} style={{ display: "grid", gap: 16, scrollMarginTop: 14 }}>
          {borrowOpen && !bwDone && (
            <section className="card">
              <h3>🎒 ยืมอุปกรณ์หน่วย</h3>
              <p className="muted">เลือกอุปกรณ์ที่ "พร้อมให้ยืม" แล้วกรอกข้อมูลการยืม — คำขอจะเข้าคิวให้เจ้าหน้าที่ตรวจสภาพและยืนยัน</p>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <button className={catF === "" ? "btn primary" : "btn"} onClick={() => setCatF("")}>ทั้งหมด</button>
                {cats.map(c => <button key={c} className={catF === c ? "btn primary" : "btn"} onClick={() => setCatF(c)}>{c}</button>)}
              </div>
              <div className="portal-assets">
                {shownAssets.map(a => (
                  <button key={a.id} className={"portal-asset" + (pickId === a.id ? " on" : "")} onClick={() => setPickId(a.id)}>
                    <strong>{a.name}</strong>
                    <span className="muted">{a.assetCode || "-"} • หมวด {a.category || "อื่น ๆ"}</span>
                    <span style={{ color: "#30d158", fontSize: ".85em" }}>● พร้อมให้ยืม</span>
                  </button>
                ))}
                {shownAssets.length === 0 && <p className="muted">ไม่มีอุปกรณ์พร้อมให้ยืมในหมวดนี้</p>}
              </div>
              {pickId && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
                  <label className="muted">ชื่อ-นามสกุล ผู้ยืม *<input value={bw.borrower} onChange={e => setBw({ ...bw, borrower: e.target.value })} /></label>
                  <label className="muted">หน่วยงาน / องค์กร *<input value={bw.dept} onChange={e => setBw({ ...bw, dept: e.target.value })} /></label>
                  <label className="muted">โทรศัพท์ ติดต่อกลับ<input value={bw.contact} onChange={e => setBw({ ...bw, contact: e.target.value })} /></label>
                  <label className="muted">วันเวลายืม<input type="datetime-local" value={bw.borrowAt} onChange={e => setBw({ ...bw, borrowAt: e.target.value })} /></label>
                  <label className="muted">กำหนดคืน *<input type="datetime-local" value={bw.dueAt} onChange={e => setBw({ ...bw, dueAt: e.target.value })} /></label>
                </div>
              )}
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn primary" onClick={submitBorrow}>ยืนยันการยืม</button>
                <button className="btn" onClick={() => setBorrowOpen(false)}>ยกเลิก</button>
              </div>
            </section>
          )}
          {bwDone && (
            <section className="card" style={{ borderColor: "#30d158" }}>
              <h3>✅ บันทึกการยืมเรียบร้อย</h3>
              <p>{bwDone}</p>
              <p className="muted">คำขอยืมถูกส่งเข้าระบบแล้ว — กรุณารอเจ้าหน้าที่ตรวจสอบสภาพอุปกรณ์และกดยืนยันการยืม จึงติดต่อรับอุปกรณ์ได้ที่หน่วยพัฒนาสื่อมัลติมีเดีย</p>
              <div className="row">
                <button className="btn" onClick={() => { setBwDone(null); setPickId(""); setBw({ borrower: "", dept: "", contact: "", borrowAt: nowLocal(), dueAt: "" }); }}>ยืมรายการอื่น</button>
                <button className="btn link" onClick={() => { setBwDone(null); setBorrowOpen(false); }}>กลับหน้าหลัก</button>
              </div>
            </section>
          )}
        </div>
      )}

      {(trackOpen || trackResults !== null) && (
        <div ref={trackRef} style={{ display: "grid", gap: 16, scrollMarginTop: 14 }}>
          {trackOpen && trackResults === null && (
            <section className="card">
              <h3>🔍 ติดตามสถานะงาน</h3>
              <p className="muted">กรอกเพียงช่องใดช่องหนึ่งก็ได้ (ชื่อผู้รับบริการ / หน่วยงาน / เบอร์โทรศัพท์) เพื่อค้นหาคำขอของคุณ • แสดงสูงสุด 3 รายการล่าสุด</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                <label className="muted">ชื่อผู้รับบริการ<input value={tk.name} onChange={e => setTk({ ...tk, name: e.target.value })} /></label>
                <label className="muted">หน่วยงาน<input value={tk.dept} onChange={e => setTk({ ...tk, dept: e.target.value })} /></label>
                <label className="muted">เบอร์โทรศัพท์<input value={tk.phone} onChange={e => setTk({ ...tk, phone: e.target.value })} /></label>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn primary" onClick={doTrack}>ค้นหาคำขอ</button>
                <button className="btn" onClick={() => setTrackOpen(false)}>ยกเลิก</button>
              </div>
            </section>
          )}
          {trackResults !== null && (
            <section className="card">
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <h3>🔍 ผลการติดตาม (พบ {trackTotal} รายการ • แสดง {trackResults.length} ล่าสุด)</h3>
                <button className="btn" onClick={() => setTrackResults(null)}>← ค้นหาใหม่</button>
              </div>
              <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
                {trackResults.map(r => (
                  <div key={r.id} className="day-bar" style={{ borderLeftColor: STATUS_COLOR[r.status] ?? "#0a84ff" }}>
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                      <strong>#{String(r.id).slice(0, 4).toUpperCase()} • {r.title}</strong>
                      <Badge>{r.status}</Badge>
                    </div>
                    <div className="muted" style={{ fontSize: ".85em" }}>
                      รับเรื่อง: {fmtDateTime(r.receivedAt)} • กำหนด: {r.dueAt ? fmtDateTime(r.dueAt) : "-"}
                    </div>
                    <div className="muted" style={{ fontSize: ".85em" }}>
                      ผู้รับผิดชอบ: {[r.assignee1, r.assignee2, r.assignee3].filter(Boolean).join(", ") || "หน่วยกำลังจัดสรร"}
                    </div>
                                        {(r.segments ?? []).length > 0 && (
                      <div className="muted" style={{ fontSize: ".85em" }}>
                        🗓️ ช่วงงาน: {(r.segments ?? []).map((s: any) => (s.endDate && s.endDate !== s.startDate
                          ? `${new Date(s.startDate + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" })}–${new Date(s.endDate + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" })}`
                          : new Date(s.startDate + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" }))).join(" • ")}
                      </div>
                    )}
                  </div>
                ))}
                {trackResults.length === 0 && <p className="muted">ไม่พบคำขอที่ตรงกับข้อมูล — หากเคยยื่นคำขอแล้ว กรุณาทิ้งข้อความสอบถามด้านล่าง</p>}
              </div>
              {(trackTotal > trackResults.length || trackResults.length === 0) && (
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn primary" onClick={() => { setInqOpen(true); setInqDone(false); }}>💬 ทิ้งข้อความสอบถามคำขอที่เก่ากว่า</button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {(inqOpen || inqDone) && (
        <div ref={inqRef} style={{ display: "grid", gap: 16, scrollMarginTop: 14 }}>
          {inqOpen && !inqDone && (
            <section className="card">
              <h3>💬 ข้อความสอบถาม</h3>
              <label className="muted" style={{ display: "grid", gap: 6 }}>ชื่อ-นามสกุล (ถ้ามี)
                <input value={inq.name} onChange={e => setInq({ ...inq, name: e.target.value })} />
              </label>
              <label className="muted" style={{ display: "grid", gap: 6, marginTop: 8 }}>เบอร์โทรติดต่อกลับ *
                <input value={inq.phone} onChange={e => setInq({ ...inq, phone: e.target.value })} />
              </label>
              <label className="muted" style={{ display: "grid", gap: 6, marginTop: 8 }}>ข้อความ *
                <textarea rows={3} value={inq.message} onChange={e => setInq({ ...inq, message: e.target.value })}
                  placeholder="เช่น ต้องการค้นหาคำขอเดือนที่ผ่านมา / สอบถามกำหนดส่งชิ้นงาน" />
              </label>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn primary" onClick={submitInquiry}>ส่งข้อความ</button>
                <button className="btn" onClick={() => setInqOpen(false)}>ยกเลิก</button>
              </div>
            </section>
          )}
          {inqDone && (
            <section className="card" style={{ borderColor: "#30d158" }}>
              <h3>✅ รับข้อความแล้ว</h3>
              <p className="muted">เจ้าหน้าที่จะตรวจสอบและติดต่อกลับตามเบอร์ที่ระบุไว้</p>
              <button className="btn link" onClick={() => { setInqDone(false); setInqOpen(false); setTrackOpen(false); setTrackResults(null); }}>กลับหน้าหลัก</button>
            </section>
          )}
        </div>
      )}

      <section className="card">
        <h2>🗓️ ปฏิทินการปฏิบัติงานของหน่วย</h2>
        <p className="muted">จุดสี = สีประจำตัวผู้รับผิดชอบ • เซลล์ชมพู = วันหยุด • แตะวันที่เพื่อดูรายละเอียด</p>
                <div className="seg" style={{ marginTop: 10 }}>
          <button className={pubKind === "all" ? "on" : ""} onClick={() => setPubKind("all")}>ทั้งหมด</button>
          <button className={pubKind === "work" ? "on" : ""} onClick={() => setPubKind("work")}>งานทั่วไปของหน่วย</button>
          <button className={pubKind === "clinic" ? "on" : ""} onClick={() => setPubKind("clinic")}>📷 งานถ่ายภาพคลินิก</button>
        </div>
        <div className="pub-cal" style={{ marginTop: 12 }}>
          <div>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>{new Date(pubCur.y, pubCur.m, 1).toLocaleDateString("th-TH", { month: "long", year: "numeric" })}</strong>
              <span className="row">
                <button className="icon-btn" onClick={() => { setPubCur(c => ({ y: c.m === 0 ? c.y - 1 : c.y, m: c.m === 0 ? 11 : c.m - 1 })); setPubDay(null); }}>‹</button>
                <button className="icon-btn" onClick={() => { const d = new Date(); setPubCur({ y: d.getFullYear(), m: d.getMonth() }); setPubDay(null); }}>•</button>
                <button className="icon-btn" onClick={() => { setPubCur(c => ({ y: c.m === 11 ? c.y + 1 : c.y, m: c.m === 11 ? 0 : c.m + 1 })); setPubDay(null); }}>›</button>
              </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6, marginTop: 10 }}>
              {["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].map(d => <div key={d} className="muted" style={{ textAlign: "center", fontSize: ".78em" }}>{d}</div>)}
              {pubCells.map((d, i) => {
                if (d === null) return <div key={"e" + i} />;
                const key = `${pubPrefix}-${String(d).padStart(2, "0")}`;
                const hol = calEntries.some(c => c.date === key && c.kind === "holiday");
                const colors = Array.from(new Set([
                  ...pubShown.filter(e => dayKey(e.date) === key).map(e => e.color),
                  ...calEntries.filter(c => c.date === key).map(c => c.color),
                ])).slice(0, 4);
                return (
                  <button key={d} className={"cal-cell" + (key === pubToday ? " today" : "") + (hol ? " cal-holiday" : "") + (pubDay === key ? " cal-sel" : "")}
                    onClick={() => setPubDay(pubDay === key ? null : key)}>
                    {d}
                    <span className="cal-dots">{colors.map(c => <i key={c} style={{ background: c }} />)}</span>
                  </button>
                );
              })}
            </div>
            <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 10 }}>
              {db.staff.map((s, i) => (
                <span key={s.id} className="muted" style={{ fontSize: ".82em" }}>
                  <i className="pdot" style={{ background: s.color || STAFF_COLORS[i % STAFF_COLORS.length] }} />{s.firstName} {s.lastName}
                </span>
              ))}
              <span className="muted" style={{ fontSize: ".82em" }}><i className="pdot" style={{ background: "#ff375f" }} />วันหยุด</span>
            </div>
          </div>
          <div>
            <h4>⏭️ ภารกิจและวันหยุด 7 วันข้างหน้า</h4>
            <div style={{ display: "grid", gap: 8 }}>
              {upcoming.map((e, i) => (
                <div key={i} className="day-bar" style={{ borderLeftColor: e.color }}>
                  <strong style={{ fontSize: ".92em" }}>{e.title}</strong>
                  <span className="muted" style={{ fontSize: ".82em" }}>
                    {new Date(e.date).toLocaleDateString("th-TH", { day: "numeric", month: "short" })}
                    {e.kind === "holiday" ? " • วันหยุด" : e.kind === "unit" ? " • งานหน่วย" : e.kind === "other" ? " • กิจกรรม" : ""}
                    {e.time ? ` • ${new Date(e.time).toTimeString().slice(0, 5)} น.` : ""}
                    {e.persons.length ? ` • ${e.persons.join(", ")}` : ""}
                  </span>
                </div>
              ))}
              {upcoming.length === 0 && <p className="muted">ช่วงนี้หน่วยยังไม่มีภารกิจค้าง — พร้อมรับคำขอใหม่เต็มกำลัง</p>}
            </div>
          </div>
        </div>
        {pubDay && (
          <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <strong>{new Date(pubDay + "T00:00:00").toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</strong>
              <button className="btn" onClick={() => setPubDay(null)}>ปิด</button>
            </div>
            {pubDayItems.map((it, i) => (
              <div key={i} className="day-bar" style={{ borderLeftColor: it.color }}>
                <strong style={{ fontSize: ".92em" }}>{it.title}</strong>
                <span className="muted" style={{ fontSize: ".82em" }}>{it.sub}{it.persons.length ? ` • ${it.persons.join(", ")}` : ""}</span>
              </div>
            ))}
            {pubDayItems.length === 0 && <p className="muted">ไม่มีรายการในวันนี้</p>}
          </div>
        )}
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <h2>📸 ผลงานและกิจกรรมของหน่วย</h2>
          <span className="muted" style={{ fontSize: ".85em" }}>แตะภาพเพื่อขยายดู</span>
        </div>
        {slides.length === 0 ? (
          <p className="muted">ยังไม่มีภาพกิจกรรม — แอดมินเพิ่มภาพได้ที่แท็บ "จัดการหน้าเว็บ" หลังเข้าสู่ระบบ</p>
        ) : (
          <div className="show-grid" style={{ marginTop: 12 }}>
            {slides.map(s => (
              <button key={s.id} className="show-card" onClick={() => setLightbox(s)}>
                <img src={s.image} alt={s.title || "ภาพกิจกรรม"} />
                <div className="show-body">
                  <span className="badge" style={{ justifySelf: "start" }}>{s.tag || "กิจกรรม"}</span>
                  <strong>{s.title || "ภาพกิจกรรมหน่วย"}</strong>
                  <span className="muted" style={{ fontSize: ".82em" }}>{s.date ? new Date(s.date + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" }) : ""}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="portal-pillars">
        <div className="card"><div style={{ fontSize: "1.8rem" }}>🎯</div><strong>คุณภาพระดับวิชาชีพ</strong><span className="muted">อุปกรณ์มาตรฐานอุตสาหกรรม ทีมงานเชี่ยวชาญ</span></div>
        <div className="card"><div style={{ fontSize: "1.8rem" }}>⏱️</div><strong>ส่งมอบตรงเวลา</strong><span className="muted">วางแผนการผลิตชัดเจน ติดตามสถานะได้ทุกขั้น</span></div>
        <div className="card"><div style={{ fontSize: "1.8rem" }}>🤝</div><strong>บริการด้วยใจ</strong><span className="muted">พร้อมสนับสนุนทุกหน่วยงานในคณะ</span></div>
      </section>

      <section className="card portal-services">
        <h2>🎬 การให้บริการ</h2>
        <div className="marquee" title="งานสื่อมัลติมีเดีย">
          <div className="marquee-track">
            <span className="marquee-label">🎬 งานสื่อมัลติมีเดีย:</span>
            {cfg.mmServices.map(s => <span key={s} className="chip">{s}</span>)}
            <span className="marquee-label">🎬 งานสื่อมัลติมีเดีย:</span>
            {cfg.mmServices.map(s => <span key={"b" + s} className="chip">{s}</span>)}
          </div>
        </div>
        <div className="marquee" title="งานโสตทัศนูปกรณ์">
          <div className="marquee-track marquee-slow">
            <span className="marquee-label">🎧 งานโสตทัศนูปกรณ์:</span>
            {cfg.avServices.map(s => <span key={s} className="chip">{s}</span>)}
            <span className="marquee-label">🎧 งานโสตทัศนูปกรณ์:</span>
            {cfg.avServices.map(s => <span key={"b" + s} className="chip">{s}</span>)}
          </div>
        </div>
        <p className="muted" style={{ textAlign: "center" }}>{cfg.note}</p>
      </section>

      <footer className="portal-foot muted">
        © 2569 หน่วยพัฒนาสื่อมัลติมีเดีย คณะทันตแพทยศาสตร์ ม.อ. • ระบบบริหารงานภายในและบริการสื่อครบวงจร
        <br />Design by Thannathon Wongsuwan
      </footer>

      {lightbox && (
        <div className="lightbox" onClick={() => setLightbox(null)}>
          <div className="lightbox-inner" onClick={e => e.stopPropagation()}>
            <img src={lightbox.image} alt={lightbox.title || "ภาพกิจกรรม"} />
            <div className="row" style={{ justifyContent: "center" }}>
              <span className="badge">{lightbox.tag || "กิจกรรม"}</span>
              <strong>{lightbox.title || "ภาพกิจกรรมหน่วย"}</strong>
            </div>
            <button className="btn" onClick={() => setLightbox(null)}>ปิด</button>
          </div>
        </div>
      )}
    </div>
  );
}