// Savera: the rules for keeping the same data on several devices.
// No DOM and no network in here, so it can be tested on its own with node.
//
// Every record carries "u", the time it was last changed. A deleted record leaves a
// tombstone in "gone". When two devices have both changed things, the two copies are
// joined record by record: the newer change wins, and nothing either side added is lost.
(function (root) {
"use strict";

const COLLS = ["tasks", "payables", "accounts", "expenses", "reminders", "alerts"];
const FIELDS = ["name", "extra", "mailQuery", "emailReminders", "mailTasks"]; // the settings that travel between devices
const GONE_MS = 180 * 864e5; // how long a deletion is remembered

const isObj = x => !!x && typeof x === "object" && !Array.isArray(x);
const str = x => JSON.stringify(x === undefined ? null : x);
// A record's content without its change stamp.
function body(rec) {
  const c = Object.assign({}, rec);
  delete c.u;
  return JSON.stringify(c);
}
const same = (a, b) => !!a && !!b && (a.u || 0) === (b.u || 0) && body(a) === body(b);
function numMap(o) {
  const out = {};
  if (!isObj(o)) return out;
  for (const k of Object.keys(o)) {
    const v = Number(o[k]);
    if (k !== "__proto__" && isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}
function maxMap(a, b) {
  const out = Object.assign({}, a);
  for (const k of Object.keys(b)) if (!(out[k] >= b[k])) out[k] = b[k];
  return out;
}
function sameMap(a, b) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
function cleanSettings(s) {
  const out = {};
  if (!isObj(s)) return out;
  if (typeof s.name === "string") out.name = s.name.slice(0, 40);
  if (typeof s.extra === "number" && isFinite(s.extra) && s.extra >= 0) out.extra = s.extra;
  if (typeof s.mailQuery === "string" && s.mailQuery) out.mailQuery = s.mailQuery.slice(0, 200);
  if (typeof s.emailReminders === "boolean") out.emailReminders = s.emailReminders;
  if (typeof s.mailTasks === "boolean") out.mailTasks = s.mailTasks;
  return out;
}

// The part of the app's state that is shared between devices.
// The connection itself (script address and key) stays on each device.
function doc(S) {
  const d = {v: 1};
  for (const c of COLLS) d[c] = S[c];
  d.gone = S.gone;
  d.stamp = S.stamp;
  d.settings = {};
  for (const f of FIELDS) d.settings[f] = S.settings[f];
  d.fired = S.fired;
  d.mailSeen = S.mailSeen;
  return d;
}

// Makes whatever came back from storage safe to join: right shapes, nothing else.
function clean(d) {
  const out = {v: 1};
  d = isObj(d) ? d : {};
  for (const c of COLLS) {
    const seen = new Set();
    out[c] = (Array.isArray(d[c]) ? d[c] : []).filter(x => {
      if (!isObj(x) || typeof x.id !== "string" || !x.id || seen.has(x.id)) return false;
      seen.add(x.id);
      return true;
    });
  }
  out.gone = numMap(d.gone);
  out.stamp = numMap(d.stamp);
  out.settings = cleanSettings(d.settings);
  out.fired = numMap(d.fired);
  out.mailSeen = numMap(d.mailSeen);
  return out;
}

// What the data looked like when it was last saved, so the next save can tell what changed.
function snapshot(S) {
  const snap = {set: {}};
  for (const c of COLLS) {
    const m = new Map();
    for (const r of S[c]) m.set(r.id, [body(r), r.u || 0]);
    snap[c] = m;
  }
  for (const f of FIELDS) snap.set[f] = str(S.settings[f]);
  snap.maps = JSON.stringify([S.fired, S.mailSeen]);
  return snap;
}

// Stamps whatever changed since the snapshot and remembers deletions. Returns true if anything did.
// A stamp is never older than the one it replaces, so a slow clock cannot lose an edit.
function track(S, snap, now) {
  let changed = false;
  for (const c of COLLS) {
    const old = snap[c], next = new Map();
    for (const r of S[c]) {
      const b = body(r), was = old.get(r.id);
      if (!was || was[0] !== b) {
        r.u = Math.max(now, (was ? was[1] : 0) + 1, (S.gone[r.id] || 0) + 1);
        delete S.gone[r.id];
        changed = true;
      }
      next.set(r.id, [b, r.u || 0]);
    }
    for (const [id, was] of old) {
      if (!next.has(id)) { S.gone[id] = Math.max(now, was[1] + 1); changed = true; }
    }
    snap[c] = next;
  }
  for (const f of FIELDS) {
    const v = str(S.settings[f]);
    if (snap.set[f] !== v) { S.stamp[f] = Math.max(now, (S.stamp[f] || 0) + 1); snap.set[f] = v; changed = true; }
  }
  const maps = JSON.stringify([S.fired, S.mailSeen]);
  if (maps !== snap.maps) { snap.maps = maps; changed = true; }
  return changed;
}

// Which of two versions of one record wins. A tie on time is broken the same way on every device.
function newer(a, b) {
  if (!a) return b;
  if (!b) return a;
  const ua = a.u || 0, ub = b.u || 0;
  if (ua !== ub) return ua > ub ? a : b;
  return body(a) >= body(b) ? a : b;
}
const byId = list => { const m = new Map(); for (const r of list) m.set(r.id, r); return m; };
const idOrder = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
const ORDER = {
  alerts: (x, y) => (Number(y.at) || 0) - (Number(x.at) || 0) || idOrder(x, y),
  other: (x, y) => (Number(x.created) || 0) - (Number(y.created) || 0) || idOrder(x, y)
};

// Joins this device's document (L) with the stored one (R).
// pull: this device's copy has to change. push: the stored copy is behind and needs sending.
function merge(L, R, now) {
  const out = {v: 1, settings: {}, stamp: {}};
  let pull = false, push = false;
  const fresh = m => { const o = {}; for (const k of Object.keys(m)) if (m[k] > now - GONE_MS) o[k] = m[k]; return o; };
  const goneL = fresh(L.gone), goneR = fresh(R.gone), gone = maxMap(goneL, goneR);

  for (const c of COLLS) {
    const lm = byId(L[c]), rm = byId(R[c]), list = [];
    for (const id of new Set([...lm.keys(), ...rm.keys()])) {
      const a = lm.get(id), b = rm.get(id), win = newer(a, b), g = gone[id] || 0;
      if (g && g >= (win.u || 0)) { // deleted after its last change
        if (a) pull = true;
        if (b) push = true;
        continue;
      }
      if (g) delete gone[id];
      list.push(win);
      if (!same(a, win)) pull = true;
      if (!same(b, win)) push = true;
    }
    out[c] = list.sort(ORDER[c] || ORDER.other);
  }
  out.gone = gone;
  if (!sameMap(gone, goneL)) pull = true;
  if (!sameMap(gone, goneR)) push = true;

  for (const f of FIELDS) {
    const lv = L.settings[f], rv = R.settings[f], ls = L.stamp[f] || 0, rs = R.stamp[f] || 0;
    let takeR;
    if (rv === undefined) takeR = false;
    else if (lv === undefined) takeR = true;
    else if (ls !== rs) takeR = rs > ls;
    else takeR = str(rv) > str(lv);
    const v = takeR ? rv : lv, s = Math.max(ls, rs);
    if (v !== undefined) out.settings[f] = v;
    if (s) out.stamp[f] = s;
    if (str(v) !== str(lv) || s !== ls) pull = true;
    if (str(v) !== str(rv) || s !== rs) push = true;
  }

  for (const k of ["fired", "mailSeen"]) {
    out[k] = maxMap(L[k], R[k]);
    if (!sameMap(out[k], L[k])) pull = true;
    if (!sameMap(out[k], R[k])) push = true;
  }
  return {doc: out, pull, push};
}

const api = {COLLS, FIELDS, doc, clean, snapshot, track, merge};
root.SaveraSync = api;
if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
