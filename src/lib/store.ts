import { DB, emptyDB, defaultPortal, DEFAULT_CLINIC_PRESETS } from "../types";

const KEY = "mm-system-db-v1";

export function normalizeDB(d: any): DB {
  const base = emptyDB();
  const out: DB = { ...base, ...d };
    (["requests", "worklogs", "assets", "portfolio", "users", "audit", "staff", "inquiries", "clinic"] as const).forEach(k => {
    if (!Array.isArray((out as any)[k])) (out as any)[k] = [];
  });
    const dp = defaultPortal();
  out.portal = { ...dp, ...(out.portal ?? {}) };
  (["mmServices", "avServices"] as const).forEach(k => { if (!Array.isArray((out.portal as any)[k])) (out.portal as any)[k] = dp[k]; });
    if (!Array.isArray((out.portal as any).slides)) (out.portal as any).slides = [];
      if (!Array.isArray((out.portal as any).events)) (out.portal as any).events = dp.events;
        if (!Array.isArray((out as any).clinicPresets)) (out as any).clinicPresets = [...DEFAULT_CLINIC_PRESETS];
  out.meta = { ...base.meta, ...(d?.meta ?? {}) };
  return out;
}

export function loadDB(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeDB(JSON.parse(raw));
  } catch {}
  return emptyDB();
}

export function saveDB(db: DB) { localStorage.setItem(KEY, JSON.stringify(db)); }
export function clearLocal() { localStorage.removeItem(KEY); }