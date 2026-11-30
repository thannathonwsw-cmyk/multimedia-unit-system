import React, { useEffect, useRef } from "react";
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
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div ref={ref} className={"card modal-inline" + (wide ? " wide" : "")} style={{ scrollMarginTop: 14 }}>
      <div className="modal-inline-head">
        <h3>{title}</h3>
        <button className="icon-btn" onClick={onClose} title="ปิดฟอร์ม (ข้อมูลยังอยู่จนกว่าจะกดบันทึก/ยกเลิก)">✕</button>
      </div>
      <div className="modal-inline-body">{children}</div>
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