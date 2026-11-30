import React, { useEffect } from "react";
import { createPortal } from "react-dom";

export function fmtDateTime(v?: string) {
  if (!v) return "-";
  const d = new Date(v);
  if (isNaN(+d)) return String(v);
  return d.toLocaleString("th-TH", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit"
  });
}

export function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function Badge({ children }: { children: React.ReactNode }) {
  return <span className="badge">{children}</span>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: any; wide?: boolean }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className={"modal modal-center" + (wide ? " wide" : "")} role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} title="ปิด (Esc)">✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// เลื่อนจอไปหาแถวที่ถูกระบุ + กะพริบแถบไฟ (ใช้ร่วมกับการกระโดดข้ามหน้า)
export function useFocusScroll(dep?: any) {
  useEffect(() => {
    const id = sessionStorage.getItem("mms-focus");
    if (!id) return;
    sessionStorage.removeItem("mms-focus");
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-rowid="${id}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("focus-flash");
        setTimeout(() => el.classList.remove("focus-flash"), 2400);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [dep]);
}