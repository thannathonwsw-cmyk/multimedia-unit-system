import React, { useState } from "react";
import { DB, defaultPortal, uid } from "../types";
import { Session } from "../lib/auth";

type Props = { db: DB; update: (fn: (d: DB) => DB, audit?: any) => void; session: Session };

function compressImage(f: File, maxW: number, q: number): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext("2d");
        if (!ctx) { rej(new Error("canvas unsupported")); return; }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL("image/jpeg", q));
      };
      img.onerror = () => rej(new Error("อ่านภาพไม่สำเร็จ"));
      img.src = String(r.result);
    };
    r.onerror = () => rej(new Error("อ่านไฟล์ไม่สำเร็จ"));
    r.readAsDataURL(f);
  });
}

export default function PortalAdmin({ db, update }: Props) {
  const [draft, setDraft] = useState(() => ({ ...defaultPortal(), ...(db.portal ?? {}) }));
  const [newMM, setNewMM] = useState("");
  const [newAV, setNewAV] = useState("");
  const [busyImg, setBusyImg] = useState(false);
  const [newEv, setNewEv] = useState({ title: "", date: "", endDate: "", kind: "holiday" as "holiday" | "unit" | "other" });

  const slides: any[] = Array.isArray(draft.slides) ? draft.slides : [];
  const evs: any[] = Array.isArray((draft as any).events) ? (draft as any).events : [];
  const setSlides = (s: any[]) => setDraft({ ...draft, slides: s });

  const save = () => {
    update(d => ({ ...d, portal: { ...draft } }), { action: "แก้ไขหน้าเว็บสาธารณะ", entity: "portal", summary: "บันทึกการตั้งค่า" });
    alert("บันทึกแล้ว — หน้าสาธารณะจะเปลี่ยนทันทีทุกเครื่อง");
  };

  async function addSlide(f: File) {
    setBusyImg(true);
    try {
      const image = await compressImage(f, 1280, .82);
      setSlides([...slides, {
        id: uid(),
        title: f.name.replace(/\.[^.]+$/, ""),
        tag: "กิจกรรม",
        date: new Date().toISOString().slice(0, 10),
        image,
      }]);
    } catch (e: any) {
      alert("เพิ่มภาพไม่สำเร็จ: " + (e?.message ?? e));
    } finally { setBusyImg(false); }
  }

  const editor = (key: "mmServices" | "avServices", title: string, val: string, setVal: (v: string) => void) => (
    <div className="card">
      <h3>{title}</h3>
      <div style={{ display: "grid", gap: 8 }}>
        {draft[key].map((s, i) => (
          <div className="row" key={i} style={{ gap: 8 }}>
            <input style={{ flex: 1 }} value={s} onChange={e => {
              const next = draft[key].slice(); next[i] = e.target.value; setDraft({ ...draft, [key]: next });
            }} />
            <button className="btn danger" onClick={() => setDraft({ ...draft, [key]: draft[key].filter((_, j) => j !== i) })}>ลบ</button>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <input style={{ flex: 1 }} placeholder="เพิ่มรายการใหม่..." value={val} onChange={e => setVal(e.target.value)} />
        <button className="btn" onClick={() => {
          if (!val.trim()) return;
          setDraft({ ...draft, [key]: [...draft[key], val.trim()] }); setVal("");
        }}>+ เพิ่ม</button>
      </div>
    </div>
  );

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="card">
        <h3>🌐 ข้อความหน้าเว็บสาธารณะ</h3>
        <label className="muted">หัวข้อใหญ่ (Hero) — ขึ้นบรรทัดใหม่ได้ (บรรทัดที่ 2 จะไล่สี)
          <textarea rows={2} value={draft.heroTitle} onChange={e => setDraft({ ...draft, heroTitle: e.target.value })} />
        </label>
        <label className="muted" style={{ marginTop: 8 }}>ปรัชญา/คำขวัญ
          <input value={draft.motto} onChange={e => setDraft({ ...draft, motto: e.target.value })} />
        </label>
        <label className="muted" style={{ marginTop: 8 }}>หมายเหตุท้ายการ์ดบริการ
          <textarea rows={2} value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} />
        </label>
      </div>

      <div className="card">
        <h3>📸 ภาพกิจกรรม / ผลงาน (Carousel + แกลเลอรีหน้าสาธารณะ)</h3>
        <p className="muted">ภาพถูกย่อขนาดอัตโนมัติก่อนบันทึก เพื่อไม่ให้ฐานข้อมูลส่วนกลางบวม • แนะนำไม่เกิน 8-10 ภาพ</p>
        <div className="row" style={{ marginTop: 8 }}>
          <label className="btn primary" style={{ cursor: "pointer" }}>
            {busyImg ? "กำลังประมวลผลภาพ..." : "🖼️ เพิ่มภาพกิจกรรม"}
            <input type="file" accept="image/*" style={{ display: "none" }} disabled={busyImg}
              onChange={e => { const f = e.target.files?.[0]; if (f) addSlide(f); e.target.value = ""; }} />
          </label>
          <span className="muted">{slides.length} ภาพ</span>
        </div>
        <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
          {slides.map((s, i) => (
            <div key={s.id} className="row" style={{ gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
              <img src={s.image} alt={s.title} style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 12, border: "1px solid var(--edge)" }} />
              <div style={{ display: "grid", gap: 6, flex: 1, minWidth: 220 }}>
                <input value={s.title} placeholder="ชื่อภาพ/กิจกรรม" onChange={e => setSlides(slides.map(x => x.id === s.id ? { ...x, title: e.target.value } : x))} />
                <div className="row" style={{ gap: 6 }}>
                  <input style={{ flex: 1 }} value={s.tag} placeholder="ป้ายหมวด เช่น กิจกรรม/ผลงาน" onChange={e => setSlides(slides.map(x => x.id === s.id ? { ...x, tag: e.target.value } : x))} />
                  <input type="date" style={{ width: 160 }} value={s.date} onChange={e => setSlides(slides.map(x => x.id === s.id ? { ...x, date: e.target.value } : x))} />
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn" disabled={i === 0} onClick={() => { const n = slides.slice(); const [m] = n.splice(i, 1); n.splice(i - 1, 0, m); setSlides(n); }}>↑</button>
                <button className="btn" disabled={i === slides.length - 1} onClick={() => { const n = slides.slice(); const [m] = n.splice(i, 1); n.splice(i + 1, 0, m); setSlides(n); }}>↓</button>
                <button className="btn danger" onClick={() => setSlides(slides.filter(x => x.id !== s.id))}>ลบ</button>
              </div>
            </div>
          ))}
          {slides.length === 0 && <p className="muted">ยังไม่มีภาพ — หน้าสาธารณะจะแสดงคอลลาจตราหน่วยแทนอัตโนมัติ</p>}
        </div>
      </div>

      <div className="card">
        <h3>🗓️ ปฏิทินสาธารณะ: วันหยุดและกิจกรรมหน่วย</h3>
        <p className="muted">วันหยุดราชการใส่ไว้ให้เบื้องต้น — โปรดเทียบประกาศราชการประจำปี (เฉพาะวันจันทรคติ) แล้วแก้/ลบ/เพิ่มได้ที่นี่ • ช่วงวันใช้ endDate สำหรับวันหยุดต่อเนื่อง</p>
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr", gap: 8, marginTop: 8 }}>
          <input placeholder="ชื่อวันหยุด / กิจกรรม" value={newEv.title} onChange={e => setNewEv({ ...newEv, title: e.target.value })} />
          <input type="date" value={newEv.date} onChange={e => setNewEv({ ...newEv, date: e.target.value })} />
          <input type="date" value={newEv.endDate} onChange={e => setNewEv({ ...newEv, endDate: e.target.value })} />
          <select value={newEv.kind} onChange={e => setNewEv({ ...newEv, kind: e.target.value as any })}>
            <option value="holiday">วันหยุด</option>
            <option value="unit">งานหน่วย</option>
            <option value="other">กิจกรรมอื่น</option>
          </select>
        </div>
        <button className="btn" style={{ marginTop: 8 }} onClick={() => {
          if (!newEv.title.trim() || !newEv.date) { alert("กรอกชื่อและวันที่เริ่มต้น"); return; }
          setDraft({ ...draft, events: [...evs, { id: uid(), title: newEv.title.trim(), date: newEv.date, endDate: newEv.endDate || undefined, kind: newEv.kind }] } as any);
          setNewEv({ title: "", date: "", endDate: "", kind: "holiday" });
        }}>+ เพิ่มลงปฏิทิน</button>
        <div style={{ display: "grid", gap: 6, marginTop: 12 }}>
          {evs.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(e => (
            <div key={e.id} className="row" style={{ gap: 8, justifyContent: "space-between" }}>
              <span className="badge" style={{ color: e.kind === "holiday" ? "#ff375f" : e.kind === "unit" ? "#0a84ff" : "#30d158" }}>
                {e.kind === "holiday" ? "วันหยุด" : e.kind === "unit" ? "งานหน่วย" : "กิจกรรม"}
              </span>
              <span style={{ flex: 1 }}>{e.title}</span>
              <span className="muted" style={{ fontSize: ".82em" }}>{e.date}{e.endDate ? ` → ${e.endDate}` : ""}</span>
              <button className="btn danger" onClick={() => setDraft({ ...draft, events: evs.filter(x => x.id !== e.id) } as any)}>ลบ</button>
            </div>
          ))}
        </div>
      </div>

      {editor("mmServices", "🎬 รายการเลือก: งานสื่อมัลติมีเดีย", newMM, setNewMM)}
      {editor("avServices", "🎧 รายการเลือก: งานโสตทัศนูปกรณ์", newAV, setNewAV)}

      <div className="row">
        <button className="btn primary" onClick={save}>💾 บันทึกการตั้งค่าหน้าเว็บ</button>
      </div>
    </div>
  );
}