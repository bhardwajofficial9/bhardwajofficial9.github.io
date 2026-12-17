(() => {
"use strict";

/* ------------------------------------------------------------------ helpers */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

// Builds DOM with text nodes only, so stored or mailed text can never become markup.
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in (props || {})) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}
const SVGNS = "http://www.w3.org/2000/svg";
function sv(tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in (attrs || {})) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
const ICONS = {
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>'
};
function icon(name) {
  const e = sv("svg", {viewBox: "0 0 24 24", class: "ic", "aria-hidden": "true"});
  e.innerHTML = ICONS[name]; // constant strings from ICONS only
  return e;
}
const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-6);

const inr = new Intl.NumberFormat("en-IN", {style: "currency", currency: "INR", maximumFractionDigits: 0});
const money = n => inr.format(Math.round(Number(n) || 0));
const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const todayISO = () => iso(new Date());
const parse = str => { const p = String(str).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); };
const validDate = str => /^\d{4}-\d{2}-\d{2}$/.test(String(str || "")) && !isNaN(parse(str));
const daysUntil = str => Math.round((parse(str) - parse(todayISO())) / 864e5);
const monthKey = d => { d = d || new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1); };
const fmtDate = str => parse(str).toLocaleDateString("en-IN", {day: "numeric", month: "short"});
const fmtMonth = d => d.toLocaleDateString("en-IN", {month: "short", year: "numeric"});
const fmtTime = d => d.toLocaleTimeString("en-IN", {hour: "numeric", minute: "2-digit"});
const localDT = d => iso(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
function parseDT(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(str || "");
  if (!m) return null;
  const d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  return isNaN(d) ? null : d;
}
function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); }
function dayAt(plusDays, hour) { const d = new Date(); d.setDate(d.getDate() + plusDays); d.setHours(hour, 0, 0, 0); return d; }
function fmtWhen(d) {
  const ds = iso(d), t = fmtTime(d);
  if (ds === todayISO()) return "Today, " + t;
  if (ds === addDays(1)) return "Tomorrow, " + t;
  if (ds === addDays(-1)) return "Yesterday, " + t;
  return fmtDate(ds) + ", " + t;
}
function relTime(ms) {
  const diff = ms - Date.now(), mins = Math.round(Math.abs(diff) / 60000);
  if (mins < 1) return diff >= 0 ? "now" : "just now";
  const span = mins < 60 ? mins + " min" : mins < 1440 ? Math.round(mins / 60) + " hr" : Math.round(mins / 1440) + " d";
  return diff >= 0 ? "in " + span : span + " ago";
}
const cut = (str, n) => { str = String(str || ""); return str.length > n ? str.slice(0, n - 1).trimEnd() + "…" : str; };

/* -------------------------------------------------------------------- state */
const KEY = "hisaab-desk.v1";
const LANES = {office: "Office work", business: "Business", personal: "Personal"};
const LANE_KEYS = Object.keys(LANES);
const CATS = ["Material", "Transport", "Salary", "Rent", "Utilities", "Food", "Personal", "Other"];
const DEFAULT_QUERY = "in:inbox category:primary newer_than:3d";

const Sync = window.SaveraSync; // sync.js: change stamps and the rules for joining two devices' data

function blank() {
  return {
    v: 2,
    // mailTasks: turning inbox mail into tasks, off unless switched on in Settings (shared between devices).
    // ringHere: whether this device rings reminders. It stays on the device and is never synced.
    settings: {name: "", extra: 0, mailUrl: "", mailKey: "", mailEmail: "", mailQuery: DEFAULT_QUERY, emailReminders: false, mailTasks: false, ringHere: true, lastMailSync: 0},
    tasks: [], payables: [], accounts: [], expenses: [], reminders: [], alerts: [],
    fired: {}, mailSeen: {},
    gone: {}, stamp: {},                    // deletions and setting changes, so other devices can follow them
    sync: {rev: "", dirty: false, last: 0}  // this device's place in the sync; never sent anywhere
  };
}
function normalize(d) {
  const b = blank();
  if (!d || typeof d !== "object") return b;
  const plain = x => !!x && typeof x === "object" && !Array.isArray(x);
  const clean = arr => (Array.isArray(arr) ? arr : []).filter(x => x && typeof x === "object" && typeof x.id === "string");
  for (const k of Sync.COLLS) b[k] = clean(d[k]);
  for (const t of b.tasks) if (!LANES[t.lane]) t.lane = "office";
  if (plain(d.settings)) Object.assign(b.settings, d.settings);
  b.settings.mailTasks = b.settings.mailTasks === true;
  b.settings.ringHere = b.settings.ringHere !== false;
  if (plain(d.fired)) b.fired = d.fired;
  if (plain(d.mailSeen)) b.mailSeen = d.mailSeen;
  if (plain(d.gone)) b.gone = d.gone;
  if (plain(d.stamp)) b.stamp = d.stamp;
  else {
    // Data from before sync existed: anything already changed from the default should beat an untouched default elsewhere.
    const def = blank().settings;
    for (const f of Sync.FIELDS) if (b.settings[f] !== def[f]) b.stamp[f] = 1;
  }
  // Up to version 1, emailing reminders was on unless switched off. The owner wants pop-ups only, so it is now
  // off unless switched on. Data saved before that is turned off once; a later tick in Reminders is kept.
  if (!(Number(d.v) >= 2)) { b.settings.emailReminders = false; b.stamp.emailReminders = 2; }
  if (plain(d.sync)) b.sync = {rev: typeof d.sync.rev === "string" ? d.sync.rev : "", dirty: !!d.sync.dirty, last: Number(d.sync.last) || 0};
  return b;
}
function load() {
  try { const raw = localStorage.getItem(KEY); return raw ? normalize(JSON.parse(raw)) : blank(); }
  catch (e) { return blank(); }
}
let S = load();
let snap = Sync.snapshot(S); // what was last saved, to tell what a save changes
let changeSeq = 0;
let syncTimer = null, syncBusy = false, syncQueued = false, syncError = "";
let storageOK = true;
function save() {
  if (Sync.track(S, snap, Date.now())) { changeSeq++; S.sync.dirty = true; queueSync(); }
  try { localStorage.setItem(KEY, JSON.stringify(S)); storageOK = true; }
  catch (e) { storageOK = false; }
}
function commit() {
  save();
  if (!storageOK) toast("Could not save on this device. Browser storage is blocked or full.");
  render();
  schedulePush();
}
window.addEventListener("storage", e => { if (e.key === KEY && e.newValue) { S = load(); snap = Sync.snapshot(S); render(); } });

/* -------------------------------------------------------------- small UI kit */
let toastTimer;
function toast(msg, actionLabel, action) {
  const t = $("#toast");
  t.replaceChildren(h("span", null, msg));
  if (actionLabel) t.append(h("button", {type: "button", onclick: () => { t.hidden = true; action(); }}, actionLabel));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, actionLabel ? 7000 : 4500);
}
function openDlg(d) { if (d.showModal) d.showModal(); else d.setAttribute("open", ""); }
function closeDlg(d) { if (d.close) d.close(); else d.removeAttribute("open"); }
function confirmBox(msg, okLabel) {
  return new Promise(resolve => {
    const d = $("#confirmDlg"), ok = $("#confirmOk");
    $("#confirmMsg").textContent = msg;
    ok.textContent = okLabel || "OK";
    ok.onclick = () => { d.onclose = null; closeDlg(d); resolve(true); };
    d.onclose = () => resolve(false);
    openDlg(d);
  });
}
function fill(el, rows, emptyText) {
  el.replaceChildren(...(rows.length ? rows : [h("p", {class: "empty"}, emptyText)]));
}
function removeItem(coll, id, label) {
  const i = S[coll].findIndex(x => x.id === id);
  if (i < 0) return;
  const item = S[coll].splice(i, 1)[0];
  commit();
  toast(label + " deleted.", "Undo", () => { S[coll].splice(Math.min(i, S[coll].length), 0, item); commit(); });
}
function dueTag(due, done, doneWord) {
  if (done) return h("span", {class: "tag ok"}, doneWord || "Done");
  if (!due || !validDate(due)) return null;
  const d = daysUntil(due);
  const pair = d < 0 ? [(-d) + "d overdue", "bad"] : d === 0 ? ["Today", "bad"] : d === 1 ? ["Tomorrow", "warn"] : d <= 7 ? ["In " + d + "d", "warn"] : [fmtDate(due), "quiet"];
  return h("span", {class: "tag " + pair[1]}, pair[0]);
}
function bellBtn(remindAt, onclick, label) {
  const d = parseDT(remindAt), future = d && d.getTime() > Date.now();
  const when = future ? (iso(d) === todayISO() ? fmtTime(d) : fmtDate(iso(d))) : null;
  return h("button", {type: "button", class: "bell" + (future ? " on" : ""), onclick,
    title: future ? "Reminder: " + fmtWhen(d) : "Set a reminder",
    "aria-label": (future ? "Reminder " + fmtWhen(d) + ". Change it for: " : "Set a reminder for: ") + label},
    icon("bell"), when ? h("span", null, when) : null);
}
const byDue = (a, b) => (a.due || "9999").localeCompare(b.due || "9999");

/* -------------------------------------------------------------- money maths */
function nextDue(acc) {
  const now = new Date(), y = now.getFullYear();
  let m = now.getMonth();
  if (acc.paidMonth === monthKey(now)) m++;
  const last = new Date(y, m + 1, 0).getDate();
  return iso(new Date(y, m, Math.min(Number(acc.dueDay) || 1, last)));
}
// Avalanche payoff: a fixed monthly budget (all minimums + extra); spare money goes to the highest rate first.
function payoff(accs, extra) {
  const d = accs.filter(a => +a.outstanding > 0).map(a => ({bal: +a.outstanding, apr: +a.apr || 0, min: +a.minPay || 0}));
  if (!d.length) return {months: 0, interest: 0};
  const budget = d.reduce((sum, x) => sum + x.min, 0) + extra;
  if (budget <= 0) return null;
  d.sort((a, b) => b.apr - a.apr);
  let months = 0, interest = 0;
  while (d.some(x => x.bal > 0.5)) {
    if (++months > 600) return null;
    let left = budget;
    for (const x of d) { if (x.bal <= 0) continue; const i = x.bal * x.apr / 1200; x.bal += i; interest += i; }
    for (const x of d) { if (x.bal <= 0) continue; const p = Math.min(x.min, x.bal, left); x.bal -= p; left -= p; }
    for (const x of d) { if (left <= 0) break; if (x.bal <= 0) continue; const p = Math.min(x.bal, left); x.bal -= p; left -= p; }
  }
  return {months, interest};
}
const monthFromNow = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return d; };
function duesWithin(days) {
  const out = [];
  for (const p of S.payables) if (!p.paid && validDate(p.due) && daysUntil(p.due) <= days) out.push({due: p.due, title: p.supplier, kind: "Supplier", amount: +p.amount || 0});
  for (const a of S.accounts) {
    if (!(+a.outstanding > 0)) continue;
    const d = nextDue(a);
    if (daysUntil(d) <= days) out.push({due: d, title: a.name, kind: a.type === "loan" ? "Loan EMI" : "Card bill", amount: +a.minPay || 0});
  }
  return out.sort(byDue);
}

/* ---------------------------------------------------------------- reminders */
function accountTimes(a) {
  const out = [], base = parse(nextDue(a)), pre = Number(a.remindDays);
  for (let i = 0; i < 3; i++) {
    const y = base.getFullYear(), m = base.getMonth() + i;
    const due = new Date(y, m, Math.min(Number(a.dueDay) || 1, new Date(y, m + 1, 0).getDate()));
    if (pre > 0) { const d1 = new Date(due); d1.setDate(d1.getDate() - pre); d1.setHours(10, 0, 0, 0); out.push({at: d1, due: iso(due), pre}); }
    const d0 = new Date(due); d0.setHours(10, 0, 0, 0);
    out.push({at: d0, due: iso(due), pre: 0});
  }
  return out;
}
// Every reminder the app knows about, from all four sources, soonest first.
function allReminders() {
  const out = [];
  for (const t of S.tasks) {
    const d = !t.done && parseDT(t.remindAt);
    if (d) out.push({key: "t:" + t.id + ":" + t.remindAt, at: d, title: t.title, kind: LANES[t.lane] || "Task", lane: t.lane, created: t.created, ref: {type: "task", id: t.id}});
  }
  for (const p of S.payables) {
    const d = !p.paid && parseDT(p.remindAt);
    if (d) out.push({key: "p:" + p.id + ":" + p.remindAt, at: d, title: "Pay " + p.supplier + " " + money(p.amount) + (validDate(p.due) ? " (due " + fmtDate(p.due) + ")" : ""), kind: "Supplier payment", lane: "", created: p.created, ref: {type: "payable", id: p.id}});
  }
  for (const a of S.accounts) {
    if (!(+a.outstanding > 0) || a.remindDays === "off") continue;
    const amount = +a.minPay > 0 ? money(a.minPay) : "Payment";
    for (const o of accountTimes(a)) {
      const tail = o.pre ? " due in " + o.pre + (o.pre === 1 ? " day" : " days") + " (" + fmtDate(o.due) + ")" : " due today";
      out.push({key: "a:" + a.id + ":" + localDT(o.at), at: o.at, title: a.name + ": " + amount + tail, kind: a.type === "loan" ? "Loan EMI" : "Card bill", lane: "", created: a.created, ref: {type: "account", id: a.id}});
    }
  }
  for (const r of S.reminders) {
    const d = parseDT(r.at);
    if (d) out.push({key: "r:" + r.id + ":" + r.at, at: d, title: r.title, kind: r.repeat && r.repeat !== "none" ? "Repeats " + r.repeat : "Reminder", lane: "", created: r.created, ref: {type: "reminder", id: r.id}});
  }
  return out.sort((x, y) => x.at - y.at);
}
function advance(at, repeat) {
  const d = parseDT(at);
  if (!d || !repeat || repeat === "none") return "";
  const day = d.getDate(), now = Date.now();
  let guard = 0;
  do {
    if (repeat === "daily") d.setDate(d.getDate() + 1);
    else if (repeat === "weekly") d.setDate(d.getDate() + 7);
    else if (repeat === "monthly") { d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    else return "";
  } while (d.getTime() <= now && ++guard < 2000);
  return localDT(d);
}
function calLink(title, d) {
  const f = x => x.toISOString().replace(/[-:]|\.\d{3}/g, "");
  return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title) + "&dates=" + f(d) + "/" + f(new Date(d.getTime() + 15 * 60000));
}
const notifSupported = () => "Notification" in window && window.isSecureContext;
let swReg = null;
async function systemNotify(title, body, tag) {
  if (!notifSupported() || Notification.permission !== "granted") return false;
  const opts = {body, tag, icon: "icon-192.png", requireInteraction: true};
  try {
    if (swReg && swReg.showNotification) { await swReg.showNotification(title, opts); return true; }
    new Notification(title, opts);
    return true;
  } catch (e) {
    try { new Notification(title, opts); return true; } catch (e2) { return false; }
  }
}
let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [[0, 660], [0.24, 880]].forEach(pair => {
      const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
      osc.frequency.value = pair[1];
      osc.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.0001, t + pair[0]);
      g.gain.exponentialRampToValueAtTime(0.2, t + pair[0] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + pair[0] + 0.22);
      osc.start(t + pair[0]); osc.stop(t + pair[0] + 0.24);
    });
  } catch (e) { /* sound is optional */ }
}
// Whether this device rings reminders. A device with this off leaves every reminder untouched,
// so that a device which does ring (the phone, say) still gets to ring it.
const ringsHere = () => S.settings.ringHere !== false;
// A bill or task whose time had already passed when it was added never rings.
const silent = r => r.ref.type !== "reminder" && r.at.getTime() < (r.created || 0) - 60000;
// Rings everything whose time has come. Runs every 20 s and when the tab comes back.
let lastTick = 0;
function tick() {
  const now = Date.now(), rang = [];
  lastTick = now;
  if (!ringsHere()) return;
  let marked = false;
  for (const r of allReminders()) {
    const t = r.at.getTime();
    if (t > now || S.fired[r.key]) continue;
    S.fired[r.key] = now; marked = true;
    if (silent(r)) continue;
    rang.push(r);
    // The id comes from the reminder, so two devices that both ring it end up with one entry, not two.
    S.alerts = S.alerts.filter(x => x.id !== "al-" + r.key);
    S.alerts.unshift({id: "al-" + r.key, title: r.title, kind: r.kind, at: t});
    if (r.ref.type === "reminder") {
      const it = S.reminders.find(x => x.id === r.ref.id);
      if (it) {
        const next = advance(it.at, it.repeat);
        if (next) it.at = next; else S.reminders = S.reminders.filter(x => x.id !== it.id);
      }
    }
  }
  if (!marked) return;
  for (const k in S.fired) if (now - S.fired[k] > 400 * 864e5) delete S.fired[k];
  S.alerts = S.alerts.slice(0, 40);
  commit();
  if (!rang.length) return;
  beep();
  if (rang.length === 1) {
    toast("Reminder: " + rang[0].title);
    systemNotify(rang[0].title, rang[0].kind + " · " + fmtWhen(rang[0].at), rang[0].key);
  } else {
    toast(rang.length + " reminders are due. Open Reminders to see them.");
    systemNotify(rang.length + " reminders are due", rang.slice(0, 4).map(r => r.title).join("\n"), "many");
  }
}
function dropAlert(id) { S.alerts = S.alerts.filter(x => x.id !== id); commit(); }

/* ------------------------------------------------- Google connector (Apps Script) */
// The script the user pastes into script.new. It runs in their own Google account.
// It is kept as plain as possible: all the joining of data happens in the app (sync.js),
// so the app can be improved without the user having to paste the script again.
const SCRIPT_TEMPLATE = String.raw`/**
 * Savera - Google connector. Runs in YOUR Google account.
 * It lets your Savera app do three things:
 *   1. keep your Savera data in one file in your Google Drive, "Savera data.json",
 *      so that your phone and your computer show the same thing
 *   2. read the subject, sender and first lines of recent inbox mail
 *   3. email your reminders to you at the time you set, but only if you
 *      switch that on in the app (it is off unless you tick it)
 * It does not delete or change any mail, it only emails you, and the only
 * Drive file it reads or writes is the one it creates.
 */
var FILE_NAME = 'Savera data.json';

function doGet() {
  return ContentService.createTextOutput('The Savera connector is running.');
}

// There is no key written in this script. The first Savera device that connects hands
// over its private key; the script keeps it and from then on answers only requests
// that carry that key. Other devices get it through "Link another device" in the app.
function keyOk(b) {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('key');
  if (key) return b.key === key;
  if (b.action !== 'ping' || !/^[0-9a-f]{40}$/.test(String(b.key))) return false;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return false;
  try {
    key = props.getProperty('key');
    if (!key) { key = String(b.key); props.setProperty('key', key); }
    return b.key === key;
  } finally {
    lock.releaseLock();
  }
}

// Only if you have lost every linked device: choose forgetKey in the function list above
// and press Run. The next device that connects becomes the first one again.
function forgetKey() {
  PropertiesService.getScriptProperties().deleteProperty('key');
}

function doPost(e) {
  var b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad_json' }); }
  if (!b || !keyOk(b)) return out({ ok: false, error: 'bad_key' });
  try {
    if (b.action === 'ping') return out({ ok: true, v: 2, email: Session.getEffectiveUser().getEmail() });
    if (b.action === 'sync') return out(syncData(b));
    if (b.action === 'mail') return out({ ok: true, threads: recentMail(b.q, b.max) });
    if (b.action === 'reminders') return out({ ok: true, count: saveReminders(b.items) });
  } catch (err) {
    return out({ ok: false, error: 'script_error', detail: String((err && err.message) || err).slice(0, 200) });
  }
  return out({ ok: false, error: 'unknown_action' });
}

// Keeps one copy of the app's data. A device says which version it last saw ("base").
// If that is still the current one, the data it sends is stored. If another device has
// saved since then, nothing is stored and the current data goes back, for the app to join up.
function syncData(b) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'busy' };
  try {
    var props = PropertiesService.getScriptProperties();
    var rev = props.getProperty('rev') || '';
    var file = rev ? dataFile(props) : null;
    if (rev && !file) rev = ''; // the file was deleted: start again from what the devices hold
    if (String(b.base || '') !== rev) return { ok: true, rev: rev, data: file ? file.getBlob().getDataAsString() : '' };
    if (typeof b.data !== 'string') return { ok: true, rev: rev };
    if (file) {
      file.setContent(b.data);
    } else {
      file = DriveApp.createFile(FILE_NAME, b.data, MimeType.PLAIN_TEXT);
      props.setProperty('fileId', file.getId());
    }
    rev = Utilities.getUuid();
    props.setProperty('rev', rev);
    return { ok: true, rev: rev };
  } finally {
    lock.releaseLock();
  }
}

function dataFile(props) {
  var id = props.getProperty('fileId');
  if (!id) return null;
  try {
    var f = DriveApp.getFileById(id);
    return f.isTrashed() ? null : f;
  } catch (err) {
    return null;
  }
}

function recentMail(q, max) {
  max = Math.min(Math.max(parseInt(max, 10) || 20, 1), 30);
  var threads = GmailApp.search(q || 'in:inbox category:primary newer_than:3d', 0, max);
  return threads.map(function (th) {
    var msgs = th.getMessages();
    var m = msgs[msgs.length - 1];
    return {
      id: th.getId(),
      subject: th.getFirstMessageSubject() || '(no subject)',
      from: m.getFrom(),
      date: th.getLastMessageDate().getTime(),
      snippet: (m.getPlainBody() || '').replace(/\s+/g, ' ').slice(0, 180),
      link: th.getPermalink()
    };
  });
}

function saveReminders(list) {
  var items = (list || []).slice(0, 40).map(function (x) {
    return { k: String(x.k).slice(0, 60), t: Number(x.t) || 0, s: String(x.s).slice(0, 80) };
  }).filter(function (x) { return x.t > 0; });
  PropertiesService.getScriptProperties().setProperty('reminders', JSON.stringify(items));
  ensureTrigger();
  return items.length;
}

// Runs every 5 minutes and emails you the reminders whose time has come.
function sendDueReminders() {
  var props = PropertiesService.getScriptProperties();
  var items = JSON.parse(props.getProperty('reminders') || '[]');
  var sent = JSON.parse(props.getProperty('sent') || '{}');
  var now = Date.now();
  var to = Session.getEffectiveUser().getEmail();
  items.forEach(function (r) {
    if (r.t <= now && now - r.t < 6 * 3600 * 1000 && !sent[r.k]) {
      GmailApp.sendEmail(to, 'Reminder: ' + r.s, r.s + '\n\nSent by Savera, your planner.');
      sent[r.k] = now;
    }
  });
  Object.keys(sent).forEach(function (k) { if (now - sent[k] > 3 * 24 * 3600 * 1000) delete sent[k]; });
  props.setProperty('sent', JSON.stringify(sent));
}

function ensureTrigger() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'sendDueReminders'; });
  if (!has) ScriptApp.newTrigger('sendDueReminders').timeBased().everyMinutes(5).create();
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
function ensureKey() {
  if (S.settings.mailKey) return;
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  S.settings.mailKey = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  save();
}
// The script carries no secret: this device's key goes to it in the first request, never in the script text.
const connectorScript = () => SCRIPT_TEMPLATE;

async function readReply(res) {
  let j;
  try { j = JSON.parse(await res.text()); } catch (e) { throw new Error("not_json"); }
  if (!j || !j.ok) {
    const err = new Error((j && j.error) || "failed");
    err.detail = j && j.detail;
    throw err;
  }
  return j;
}
// Every request is a POST with the key in its body, so the key never sits in a web address.
async function gasPost(body) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
  try {
    // text/plain keeps this a "simple" request, which Apps Script web apps accept cross-origin.
    return await readReply(await fetch(S.settings.mailUrl, {method: "POST", redirect: "follow", signal: stop.signal, headers: {"Content-Type": "text/plain;charset=utf-8"}, body: JSON.stringify(Object.assign({key: S.settings.mailKey}, body))}));
  } finally { clearTimeout(timer); }
}
function gasErrorText(err, what) {
  const m = err && err.message;
  if (m === "bad_key") return "The script in your Google account is tied to another key. Link this device again from a device that still works (Settings, then Link another device).";
  if (m === "unknown_action") return "The script in your Google account is an older one. Copy the script from Settings again, paste it over the old one, and deploy a new version.";
  if (m === "not_json") return "Google did not return data. In the deployment, set \"Who has access\" to Anyone and deploy again.";
  if (m === "busy") return "Google was busy. It will try again shortly.";
  if (m === "script_error") return "The script in your Google account reported an error: " + cut(err.detail || "unknown", 160);
  if (m === "too_big") return "There is too much data to sync. Delete old entries you no longer need.";
  if (err && err.name === "AbortError") return "Google took too long to answer. It will try again shortly.";
  if (err instanceof TypeError) {
    return navigator.onLine === false
      ? "You are offline."
      : "Could not reach your Google script. Check the internet connection, and that the deployment's access is set to Anyone.";
  }
  return what + " failed (" + (m || "unknown error") + ").";
}

/* ------------------------------------------------------ sync between devices */
// One copy of the data lives in the user's Google Drive, through their own script.
// Each device keeps everything too, so the app still works offline and sends changes later.
const SYNC_MAX = 8 * 1024 * 1024;
function queueSync(ms) {
  if (!S.settings.mailUrl) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncData(false), ms == null ? 2500 : ms);
}
// Takes a joined document as this device's data.
function adopt(d) {
  for (const c of Sync.COLLS) S[c] = d[c];
  for (const t of S.tasks) if (!LANES[t.lane]) t.lane = "office";
  S.gone = d.gone; S.stamp = d.stamp; S.fired = d.fired; S.mailSeen = d.mailSeen;
  Object.assign(S.settings, d.settings);
  snap = Sync.snapshot(S);
}
// Resolves to true when this device and Google hold the same data. Never rejects.
let syncRun = null;
function syncData(manual) {
  if (!S.settings.mailUrl) return Promise.resolve(false);
  if (syncRun) { syncQueued = true; return syncRun; } // one at a time; whoever asks meanwhile waits for the same run
  const run = syncRun = runSync(manual).catch(() => false);
  run.then(() => { if (syncRun === run) syncRun = null; syncBusy = false; });
  return run;
}
async function runSync(manual) {
  syncBusy = true; syncQueued = false;
  clearTimeout(syncTimer);
  renderSyncState();
  let pulled = false, done = false, failed = "";
  try {
    for (let round = 0; round < 5 && !done; round++) {
      const seq = changeSeq, sending = S.sync.dirty || !S.sync.rev;
      const req = {action: "sync", base: S.sync.rev};
      if (sending) {
        req.data = JSON.stringify(Sync.doc(S));
        if (req.data.length > SYNC_MAX) throw new Error("too_big");
      }
      const j = await gasPost(req);
      if (typeof j.rev !== "string") throw new Error("bad_reply");
      const was = S.sync.rev + (S.sync.dirty ? "+" : "");
      let joined = false;
      if (typeof j.data === "string") {
        // Another device has saved since this one last looked: nothing was stored. Join the two copies.
        let theirs = null;
        try { theirs = j.data ? JSON.parse(j.data) : null; } catch (e) { /* unreadable: this device's copy replaces it */ }
        const m = Sync.merge(Sync.clean(Sync.doc(S)), Sync.clean(theirs), Date.now());
        if (m.pull) { adopt(m.doc); pulled = joined = true; }
        S.sync.rev = j.rev;
        S.sync.dirty = m.push;
      } else {
        S.sync.rev = j.rev;
        if (sending) S.sync.dirty = changeSeq !== seq; // false unless something was changed while it was being sent
      }
      if (joined || was !== S.sync.rev + (S.sync.dirty ? "+" : "")) { S.sync.last = Date.now(); save(); }
      done = !S.sync.dirty && !!S.sync.rev;
    }
    if (done) S.sync.last = Date.now();
  } catch (err) {
    failed = gasErrorText(err, "Sync");
  }
  syncError = failed;
  syncBusy = false;
  if (pulled) { render(); schedulePush(); } else renderSyncState();
  if (manual) toast(failed || (done ? "Everything is in sync." : "Still syncing. It will finish shortly."));
  if (!failed && (syncQueued || S.sync.dirty)) queueSync(syncQueued ? 300 : 5000);
  return done;
}
function syncStateText() {
  if (syncBusy) return "Syncing…";
  if (syncError) return syncError + (S.sync.dirty ? " Your changes are safe on this device and will be sent when it works again." : "");
  if (S.sync.dirty) return "Changes on this device are waiting to be sent.";
  return S.sync.last ? "In sync with your Google Drive · checked " + relTime(S.sync.last - 1000) : "Not synced yet.";
}
function renderSyncState() {
  const on = !!S.settings.mailUrl;
  $("#syncState").textContent = on ? syncStateText() : "";
  $("#syncNow").disabled = syncBusy;
  const brief = !storageOK ? "Not saving: storage is blocked."
    : !on ? "Saved on this device"
    : syncBusy ? "Syncing…" : syncError ? "Sync is waiting. See Settings." : S.sync.dirty ? "Changes waiting to sync" : S.sync.last ? "Synced " + relTime(S.sync.last - 1000) : "Connected to Google";
  $("#sideSync").textContent = brief; // shown beside the menu on a wide screen
  $("#homeSync").textContent = brief; // and under Home on a phone, where there is no side menu
}

/* ------------------------------------------------- linking another device */
// The link carries the script address and the key after the "#", which browsers never send to a server.
const GAS_URL = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
const QR_SRC = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js";
const QR_HASH = "sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k";
const linkAddress = () => location.origin + location.pathname + "#link=" + btoa(S.settings.mailUrl + " " + S.settings.mailKey).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function readLink(text) {
  let code = String(text || "").trim();
  const at = code.indexOf("#link=");
  if (at >= 0) code = code.slice(at + 6);
  try {
    const parts = atob(code.replace(/-/g, "+").replace(/_/g, "/")).split(" ");
    if (parts.length === 2 && GAS_URL.test(parts[0]) && /^[0-9a-f]{40}$/.test(parts[1])) return {url: parts[0], key: parts[1]};
  } catch (e) { /* not a link code */ }
  return null;
}
// A link from another device was opened here, or typed into the address bar while the app was open.
// The key is taken out of the address bar and the history first; then the user is asked before anything is linked.
function takeLink() {
  if (!/^#link=/.test(location.hash)) return false;
  const found = readLink(location.hash);
  history.replaceState(null, "", location.pathname + location.search);
  route();
  if (found) linkDevice(found);
  else toast("That link is not complete. Copy it again from Settings on your other device.");
  return true;
}
let linking = false;
async function linkDevice(found) {
  if (linking) return;
  if (S.settings.mailUrl === found.url && S.settings.mailKey === found.key) { toast("This device is already linked."); return; }
  const question = S.settings.mailUrl
    ? "This device is connected to a different Google script. Switch it to the one in this link? What is on this device is kept and joined with the data in Google."
    : "Link this device to your Savera data in Google? What is on this device now is kept and joined with it.";
  if (!(await confirmBox(question, "Link this device"))) return;
  linking = true;
  const prev = {url: S.settings.mailUrl, key: S.settings.mailKey, email: S.settings.mailEmail};
  S.settings.mailUrl = found.url; S.settings.mailKey = found.key;
  toast("Linking…");
  try {
    const j = await gasPost({action: "ping"});
    S.settings.mailEmail = cut(j.email, 120);
    S.settings.lastMailSync = 0;
    S.sync = {rev: "", dirty: true, last: 0};
    mailError = ""; syncError = ""; lastPush = "";
    commit();
    const ok = await syncData(false);
    toast(ok ? "This device is linked. Your data is here." : "Linked. " + (syncError || "The first sync is still running."));
    syncMail(false);
  } catch (err) {
    S.settings.mailUrl = prev.url; S.settings.mailKey = prev.key; S.settings.mailEmail = prev.email;
    save(); render();
    toast(gasErrorText(err, "Linking"));
  }
  linking = false;
}
let qrLib = null;
function loadQr() {
  if (!qrLib) qrLib = new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = QR_SRC;
    el.integrity = QR_HASH; // the browser refuses the file if it is not byte for byte the one this was checked against
    el.crossOrigin = "anonymous";
    el.onload = () => (typeof window.qrcode === "function" ? resolve(window.qrcode) : reject(new Error("load_failed")));
    el.onerror = () => { qrLib = null; el.remove(); reject(new Error("load_failed")); };
    document.head.append(el);
  });
  return qrLib;
}
async function drawLinkCode() {
  const canvas = $("#linkQr"), note = $("#linkQrNote");
  canvas.hidden = true;
  note.textContent = "Drawing the code…";
  try {
    const make = await loadQr(), qr = make(0, "M");
    qr.addData(linkAddress());
    qr.make();
    const n = qr.getModuleCount(), quiet = 4, cell = Math.max(3, Math.floor(288 / (n + quiet * 2)));
    canvas.width = canvas.height = (n + quiet * 2) * cell;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); // always dark on white, so cameras can read it in dark mode too
    ctx.fillStyle = "#000000";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
    canvas.hidden = false;
    note.textContent = "";
  } catch (e) {
    note.textContent = "The code could not be drawn, because that needs the internet once. Use Copy link instead.";
  }
}

/* ------------------------------------------------------------ mail to tasks */
let syncing = false, mailError = "";
async function syncMail(manual) {
  if (!S.settings.mailUrl || !S.settings.mailTasks || syncing) return; // mail is only read when the user switched mail tasks on
  syncing = true; renderMailBar();
  try {
    const j = await gasPost({action: "mail", q: S.settings.mailQuery || DEFAULT_QUERY, max: 20});
    let added = 0;
    for (const th of (Array.isArray(j.threads) ? j.threads : [])) {
      if (!th || typeof th.id !== "string") continue;
      const date = Number(th.date) || Date.now(), seen = S.mailSeen[th.id];
      if (seen && date <= seen + 60000) continue; // nothing new on this thread
      const from = cut(th.from, 160), subject = cut(th.subject || "(no subject)", 200), snippet = cut(th.snippet, 200);
      const link = typeof th.link === "string" && th.link.indexOf("https://mail.google.com/") === 0 ? th.link : "";
      const open = S.tasks.find(t => t.source === "mail" && t.mail && t.mail.id === th.id && !t.done);
      if (open) { open.note = snippet; open.mail.from = from; }
      else {
        // The id comes from the mail itself, so two devices that both see it make one task, not two.
        const id = "mail-" + th.id + "-" + date;
        if (S.tasks.some(t => t.id === id) || S.gone[id]) { S.mailSeen[th.id] = date; continue; }
        S.tasks.push({id, lane: "office", title: (seen ? "New reply: " : "") + subject, note: snippet, due: "", remindAt: "", priority: "normal", done: false, doneAt: 0, created: Date.now(), source: "mail", mail: {id: th.id, from, link}});
        added++;
      }
      S.mailSeen[th.id] = date;
    }
    const ids = Object.keys(S.mailSeen);
    if (ids.length > 400) ids.sort((a, b) => S.mailSeen[a] - S.mailSeen[b]).slice(0, ids.length - 400).forEach(id => { delete S.mailSeen[id]; });
    S.settings.lastMailSync = Date.now();
    mailError = "";
    syncing = false;
    commit();
    if (added) {
      const msg = added + (added === 1 ? " new mail task" : " new mail tasks") + " in Office work";
      toast(msg + ".");
      if (!manual && document.hidden) systemNotify(msg, "Open Savera to see " + (added === 1 ? "it" : "them") + ".", "mail");
    } else if (manual) toast("No new mail work.");
  } catch (err) {
    syncing = false;
    mailError = gasErrorText(err, "Gmail check");
    render();
    if (manual) toast(mailError);
  }
}
let pushTimer = null, lastPush = "";
try { lastPush = localStorage.getItem(KEY + ".push") || ""; } catch (e) { /* storage blocked */ }
function schedulePush() {
  if (!S.settings.mailUrl) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => pushReminders(false), 4000);
}
// Emailing reminders is off unless the user ticks it in Reminders. When it is on, this hands the upcoming
// reminders to the script so it can email them while this app is closed.
// "again" sends them even when nothing changed here, in case another device cleared them.
async function pushReminders(again) {
  if (!S.settings.mailUrl) return;
  const on = !!S.settings.emailReminders;
  if (!on && !lastPush) return; // off, and this device never handed anything over: the script is left alone and never sets up its timer
  const from = Date.now() - 10 * 60000;
  const items = on ? allReminders().filter(r => r.at.getTime() > from).slice(0, 40).map(r => ({k: r.key, t: r.at.getTime(), s: cut(r.title, 80)})) : [];
  const sig = S.settings.mailUrl + JSON.stringify(items);
  if (sig === lastPush && !(again && on)) return;
  try {
    await gasPost({action: "reminders", items});
    lastPush = sig;
    try { localStorage.setItem(KEY + ".push", sig); } catch (e) { /* storage blocked */ }
  } catch (e) { /* tried again after the next change */ }
}

/* ------------------------------------------------------------------- tasks */
function addTask(d) {
  S.tasks.push(Object.assign({id: uid(), lane: "office", title: "", note: "", due: "", remindAt: "", priority: "normal", done: false, doneAt: 0, created: Date.now()}, d));
  commit();
}
function taskSort(a, b) {
  return byDue(a, b) || (a.priority === "high" ? 0 : 1) - (b.priority === "high" ? 0 : 1) || (b.created || 0) - (a.created || 0);
}
const openTasks = lane => S.tasks.filter(t => !t.done && t.lane === lane).sort(taskSort);
function senderName(from) {
  const str = String(from || "");
  const name = str.replace(/<[^>]*>/g, "").replace(/"/g, "").trim();
  return name || str.replace(/[<>]/g, "").trim() || "unknown sender";
}
function taskRow(t) {
  const cb = h("input", {type: "checkbox", class: "tick", "aria-label": (t.done ? "Reopen: " : "Mark done: ") + t.title});
  cb.checked = !!t.done;
  cb.addEventListener("change", () => { t.done = cb.checked; t.doneAt = t.done ? Date.now() : 0; commit(); });
  const meta = t.source === "mail" ? "Mail from " + senderName(t.mail && t.mail.from) + (t.note ? " · " + t.note : "") : t.note;
  return h("div", {class: "row" + (t.done ? " done" : "") + (t.priority === "high" && !t.done ? " high" : "")},
    cb,
    h("button", {type: "button", class: "row-main", onclick: () => openTask(t.id), title: "Edit"},
      h("span", {class: "t"}, t.title), meta ? h("span", {class: "m"}, meta) : null),
    h("div", {class: "row-side"}, dueTag(t.due, t.done),
      t.done ? null : bellBtn(t.remindAt, () => openRem({type: "task", id: t.id}), t.title)));
}
function buildFolders(host, home) {
  host.replaceChildren(...LANE_KEYS.map(k => {
    const body = [h("div", {id: (home ? "home-" : "board-") + k})];
    if (home) {
      const input = h("input", {id: "quick-" + k, "aria-label": "Quick add to " + LANES[k], placeholder: "Add to " + LANES[k], maxlength: "200", autocomplete: "off"});
      body.push(h("form", {class: "quick", onsubmit: e => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) return;
        input.value = "";
        addTask({lane: k, title: v});
      }}, input, h("button", {type: "submit"}, "Add")));
    } else {
      body.push(h("details", {class: "done-box", id: "doneBox-" + k}, h("summary", {id: "doneSum-" + k}, "Done"), h("div", {id: "done-" + k})));
    }
    return h("section", {class: "folder " + k, "aria-label": LANES[k]},
      h("div", {class: "folder-tab"}, h("span", null, LANES[k]), h("span", {class: "n", id: (home ? "homeN-" : "boardN-") + k})),
      h("div", {class: "folder-body"}, body));
  }));
}
function renderLanes() {
  const emptyText = {
    office: "Nothing on the office desk.",
    business: "No business tasks yet.",
    personal: "No personal tasks yet."
  };
  for (const k of LANE_KEYS) {
    const open = openTasks(k);
    const overdue = open.filter(t => validDate(t.due) && daysUntil(t.due) < 0).length;
    const label = open.length + " open" + (overdue ? " · " + overdue + " overdue" : "");
    $("#homeN-" + k).textContent = label;
    $("#boardN-" + k).textContent = label;
    const homeRows = open.slice(0, 5).map(taskRow);
    if (open.length > 5) homeRows.push(h("a", {class: "more", href: "#tasks"}, "+" + (open.length - 5) + " more"));
    fill($("#home-" + k), homeRows, emptyText[k]);
    fill($("#board-" + k), open.map(taskRow), emptyText[k]);
    const done = S.tasks.filter(t => t.done && t.lane === k).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    $("#doneBox-" + k).hidden = !done.length;
    $("#doneSum-" + k).textContent = "Done (" + done.length + ")";
    const rows = done.slice(0, 30).map(taskRow);
    if (done.length) rows.push(h("div", {class: "quick"}, h("button", {type: "button", onclick: () => clearDone(k)}, "Clear done tasks")));
    $("#done-" + k).replaceChildren(...rows);
  }
}
function clearDone(lane) {
  const gone = S.tasks.filter(t => t.done && t.lane === lane);
  if (!gone.length) return;
  S.tasks = S.tasks.filter(t => !(t.done && t.lane === lane));
  commit();
  toast(gone.length + " done " + (gone.length === 1 ? "task" : "tasks") + " cleared.", "Undo", () => { S.tasks = S.tasks.concat(gone); commit(); });
}
let taskTarget = null;
function openTask(id) {
  const t = S.tasks.find(x => x.id === id);
  if (!t) return;
  taskTarget = id;
  $("#tdTitle").value = t.title; $("#tdLane").value = t.lane; $("#tdPri").value = t.priority || "normal";
  $("#tdDue").value = validDate(t.due) ? t.due : ""; $("#tdNote").value = t.note || "";
  const link = t.source === "mail" && t.mail && typeof t.mail.link === "string" && t.mail.link.indexOf("https://mail.google.com/") === 0 ? t.mail.link : "";
  $("#tdMail").hidden = !link;
  if (link) { $("#tdMailLink").href = link; $("#tdFrom").textContent = "from " + senderName(t.mail.from); }
  openDlg($("#taskDlg"));
}
function renderMailBar() {
  const bar = $("#mailBar");
  bar.hidden = !S.settings.mailTasks; // mail tasks are off unless switched on in Settings: nothing to show
  if (bar.hidden) { bar.replaceChildren(); return; }
  if (!S.settings.mailUrl) {
    bar.replaceChildren(icon("mail"), h("span", null, "Mail work can land in Office work by itself."), h("a", {class: "btn-link", href: "#settings"}, "Connect Gmail"));
    return;
  }
  const text = syncing ? "Checking Gmail…" : mailError ? mailError
    : "Gmail connected" + (S.settings.mailEmail ? " as " + S.settings.mailEmail : "") + (S.settings.lastMailSync ? " · checked " + relTime(S.settings.lastMailSync) : "");
  bar.replaceChildren(icon("mail"), h("span", null, text), h("button", {type: "button", disabled: syncing, onclick: () => syncMail(true)}, "Check now"));
}

/* -------------------------------------------------------------------- home */
function drawArc(now) {
  const sky = $("#sky"), svg = $("#arc");
  const W = Math.max(280, Math.round(sky.clientWidth || 900));
  const H = Math.round(Math.min(330, Math.max(170, W * 0.34)));
  sky.classList.toggle("wide", W >= 820);
  const cx = W / 2, cy = H - 44, rx = W / 2 - Math.max(26, W * 0.06), ry = cy - 40;
  svg.setAttribute("viewBox", "0 0 " + W + " " + H);
  // The arc runs from 5 am (left) to 11 pm (right).
  const pt = hr => { const f = Math.min(1, Math.max(0, (hr - 5) / 18)), a = Math.PI * (1 - f); return {x: cx + rx * Math.cos(a), y: cy - ry * Math.sin(a), f}; };
  const hr = now.getHours() + now.getMinutes() / 60, night = hr < 6 || hr >= 19;
  const kids = [];
  if (night) [[.08, .2], [.2, .1], [.33, .3], [.47, .08], [.6, .24], [.72, .12], [.86, .28], [.93, .1], [.14, .46], [.8, .5]]
    .forEach((p, i) => kids.push(sv("circle", {cx: (p[0] * W).toFixed(1), cy: (p[1] * cy).toFixed(1), r: i % 3 ? 1.1 : 1.7, class: "star"})));
  const full = "M " + (cx - rx) + " " + cy + " A " + rx + " " + ry + " 0 0 1 " + (cx + rx) + " " + cy;
  kids.push(sv("path", {d: full + " Z", class: "dome"}));
  kids.push(sv("rect", {x: 0, y: cy, width: W, height: H - cy, class: "ground"}));
  kids.push(sv("line", {x1: 0, y1: cy, x2: W, y2: cy, class: "horizon"}));
  kids.push(sv("path", {d: full, class: "arc-future"}));
  const p = pt(hr);
  if (p.f > 0) kids.push(sv("path", {d: "M " + (cx - rx) + " " + cy + " A " + rx + " " + ry + " 0 0 1 " + p.x.toFixed(1) + " " + p.y.toFixed(1), class: "arc-past"}));
  [[6, "6 am"], [9, "9"], [12, "12 pm"], [15, "3"], [18, "6"], [21, "9 pm"]].forEach(tk => {
    const q = pt(tk[0]);
    kids.push(sv("line", {x1: q.x.toFixed(1), y1: cy, x2: q.x.toFixed(1), y2: cy + 7, class: "tick"}));
    kids.push(sv("text", {x: q.x.toFixed(1), y: cy + 27, class: "tick-label", "text-anchor": "middle"}, tk[1]));
  });
  const today = todayISO();
  let lastLabel = -999;
  allReminders().filter(r => iso(r.at) === today).forEach(r => {
    const q = pt(r.at.getHours() + r.at.getMinutes() / 60), past = r.at.getTime() <= now.getTime();
    const g = sv("g", {class: "pin" + (past ? " past" : "") + (LANES[r.lane] ? " " + r.lane : "")});
    g.append(sv("title", null, fmtTime(r.at) + " · " + r.title));
    g.append(sv("circle", {cx: q.x.toFixed(1), cy: q.y.toFixed(1), r: 7, class: "pin-dot"}));
    if (!past && Math.abs(q.x - lastLabel) > 78 && Math.abs(q.x - p.x) > 40) {
      g.append(sv("text", {x: q.x.toFixed(1), y: (q.y - 14).toFixed(1), class: "pin-label", "text-anchor": "middle"}, fmtTime(r.at)));
      lastLabel = q.x;
    }
    kids.push(g);
  });
  const mark = sv("g", {class: "now-mark"});
  if (night) {
    mark.append(sv("circle", {cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 28, class: "moon-glow"}));
    mark.append(sv("circle", {cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 13, class: "moon"}));
    mark.append(sv("circle", {cx: (p.x + 6).toFixed(1), cy: (p.y - 4).toFixed(1), r: 11, class: "moon-cut"}));
  } else {
    mark.append(sv("circle", {cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 30, class: "glow"}));
    mark.append(sv("circle", {cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 14, class: "sun"}));
  }
  kids.push(mark);
  svg.replaceChildren(...kids);
}
function renderHome() {
  const now = new Date(), hr = now.getHours() + now.getMinutes() / 60, today = todayISO();
  $("#sky").dataset.phase = hr >= 5 && hr < 7.5 ? "dawn" : hr >= 7.5 && hr < 16.5 ? "day" : hr >= 16.5 && hr < 19.5 ? "dusk" : "night";
  $("#skyDate").textContent = now.toLocaleDateString("en-IN", {weekday: "long", day: "numeric", month: "long"});
  const hello = hr >= 5 && hr < 12 ? "Good morning" : hr >= 12 && hr < 17 ? "Good afternoon" : hr >= 17 && hr < 21.5 ? "Good evening" : "Good night";
  const name = (S.settings.name || "").trim();
  $("#greet").textContent = name ? hello + ", " + name : hello;

  const open = S.tasks.filter(t => !t.done);
  const dueToday = open.filter(t => t.due === today).length;
  const overdue = open.filter(t => validDate(t.due) && t.due < today).length;
  const week = duesWithin(7), weekSum = week.reduce((sum, x) => sum + x.amount, 0);
  const bits = [];
  if (overdue) bits.push(overdue + " overdue");
  if (dueToday) bits.push(dueToday + (dueToday === 1 ? " task due today" : " tasks due today"));
  if (weekSum > 0) bits.push(money(weekSum) + " to pay this week");
  $("#skyLine").textContent = bits.length ? bits.join(" · ") : open.length ? open.length + (open.length === 1 ? " open task" : " open tasks") + ", none due today" : "A clear desk. Add your first task below.";
  const next = allReminders().find(r => r.at.getTime() > Date.now());
  $("#skyNext").textContent = next ? "Next reminder · " + cut(next.title, 44) + " · " + fmtWhen(next.at) + " (" + relTime(next.at.getTime()) + ")" : "No reminders coming up";
  drawArc(now);

  // reminders that rang and were not dismissed yet
  const strip = $("#alertStrip");
  if (!S.alerts.length) strip.replaceChildren();
  else {
    const rows = S.alerts.slice(0, 2).map(a => h("div", {class: "ring"}, icon("bell"), h("span", {class: "t"}, a.title),
      h("span", {class: "muted small"}, "rang " + fmtWhen(new Date(a.at))), h("button", {type: "button", onclick: () => dropAlert(a.id)}, "Dismiss")));
    if (S.alerts.length > 2) rows.push(h("a", {class: "btn-link", href: "#reminders"}, "See all " + S.alerts.length + " reminders that rang"));
    strip.replaceChildren(h("div", {class: "strip"}, rows));
  }

  fill($("#homePay"), week.slice(0, 5).map(d => h("div", {class: "mini"},
    h("div", {class: "row-main"}, h("span", {class: "t"}, d.title), h("span", {class: "m"}, d.kind)),
    h("div", {class: "row-side"}, h("span", {class: "amt"}, money(d.amount)), dueTag(d.due)))), "Nothing to pay in the next 7 days.");

  const month = monthKey(), exps = S.expenses.filter(x => validDate(x.date) && x.date.slice(0, 7) === month);
  $("#spendHead").textContent = "Spent in " + fmtMonth(now);
  $("#spendBig").textContent = money(exps.reduce((sum, x) => sum + (+x.amount || 0), 0));
  $("#homeBars").replaceChildren(...catBars(exps).slice(0, 3));
}
function catBars(exps) {
  const cats = {};
  for (const x of exps) cats[x.category] = (cats[x.category] || 0) + (+x.amount || 0);
  const rows = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  const top = rows.length ? rows[0][1] : 1;
  return rows.map(c => h("div", {class: "bar"}, h("span", null, c[0]),
    h("div", {class: "track"}, h("div", {class: "fill", style: "width:" + Math.max(2, Math.round(c[1] / top * 100)) + "%"})),
    h("span", {class: "amt"}, money(c[1]))));
}

/* -------------------------------------------------------- supplier payments */
function payRow(p) {
  return h("div", {class: "row nocheck" + (p.paid ? " done" : "")},
    h("div", {class: "row-main"}, h("span", {class: "t"}, p.supplier), p.note ? h("span", {class: "m"}, p.note) : null),
    h("div", {class: "row-side"}, h("span", {class: "amt"}, money(p.amount)), dueTag(p.due, p.paid, "Paid"),
      p.paid ? null : bellBtn(p.remindAt, () => openRem({type: "payable", id: p.id}), "Pay " + p.supplier),
      h("button", {type: "button", onclick: () => { p.paid = !p.paid; p.paidOn = p.paid ? todayISO() : ""; commit(); }}, p.paid ? "Mark unpaid" : "Mark paid"),
      h("button", {type: "button", class: "ghost icon-btn", "aria-label": "Delete payment to " + p.supplier, title: "Delete", onclick: () => removeItem("payables", p.id, "Payment")}, icon("x"))));
}
function renderPayments() {
  const unpaid = S.payables.filter(p => !p.paid).sort(byDue);
  const paid = S.payables.filter(p => p.paid).sort((a, b) => (b.paidOn || "").localeCompare(a.paidOn || ""));
  const total = unpaid.reduce((sum, p) => sum + (+p.amount || 0), 0);
  $("#payTotal").textContent = unpaid.length ? money(total) + " pending across " + unpaid.length + (unpaid.length === 1 ? " bill." : " bills.") : "Who you have to pay, how much, and by when.";
  const by = new Map();
  for (const p of unpaid) {
    const k = String(p.supplier).trim().toLowerCase(), e = by.get(k) || {name: String(p.supplier).trim(), sum: 0, n: 0};
    e.sum += +p.amount || 0; e.n++; by.set(k, e);
  }
  const groups = Array.from(by.values()).sort((a, b) => b.sum - a.sum);
  $("#supplierTotals").replaceChildren(...(groups.length > 1 ? groups.map(g => h("span", {class: "chip"}, h("b", null, g.name), " " + money(g.sum) + (g.n > 1 ? " · " + g.n + " bills" : ""))) : []));
  fill($("#payList"), unpaid.map(payRow), "No supplier payments pending. Add one above.");
  $("#paidBox").hidden = !paid.length;
  $("#paidSum").textContent = "Paid (" + paid.length + ")";
  $("#paidList").replaceChildren(...paid.slice(0, 40).map(payRow));
  const names = Array.from(new Set(S.payables.map(p => String(p.supplier).trim()).filter(Boolean)));
  $("#supplierNames").replaceChildren(...names.map(n => h("option", {value: n})));
}
function payRemindAt(due, days) {
  if (days === "") return "";
  const d = parse(due);
  d.setDate(d.getDate() - Number(days));
  d.setHours(10, 0, 0, 0);
  return d.getTime() > Date.now() ? localDT(d) : "";
}

/* ----------------------------------------------------------- cards and loans */
let payTarget = null;
function openPay(a) {
  payTarget = a.id;
  $("#payDlgTitle").textContent = "Record payment: " + a.name;
  $("#dlgPaid").value = +a.minPay || 0;
  $("#dlgOut").value = Math.max(0, Math.round((+a.outstanding || 0) - (+a.minPay || 0)));
  openDlg($("#payDlg"));
}
function accRow(a) {
  const due = nextDue(a);
  return h("div", {class: "row nocheck"},
    h("div", {class: "row-main"}, h("span", {class: "t"}, a.name),
      h("span", {class: "m"}, (a.type === "loan" ? "Loan" : "Credit card") + " · " + (+a.apr || 0) + "% a year · " + (a.type === "loan" ? "EMI " : "minimum ") + money(a.minPay) + " on " + fmtDate(due))),
    h("div", {class: "row-side"}, h("span", {class: "amt"}, money(a.outstanding)), +a.outstanding > 0 ? dueTag(due) : h("span", {class: "tag ok"}, "Cleared"),
      h("button", {type: "button", onclick: () => openPay(a)}, "Record payment"),
      h("button", {type: "button", class: "ghost icon-btn", "aria-label": "Delete " + a.name, title: "Delete", onclick: () => removeItem("accounts", a.id, a.type === "loan" ? "Loan" : "Card")}, icon("x"))));
}
function renderCards() {
  const accs = S.accounts, extra = Math.max(0, Number(S.settings.extra) || 0);
  const extraInput = $("#extra");
  if (document.activeElement !== extraInput) extraInput.value = extra;
  fill($("#accList"), accs.slice().sort((a, b) => (+b.apr || 0) - (+a.apr || 0)).map(accRow), "No cards or loans yet. Add one above to get due-date reminders and a payoff plan.");

  const debt = accs.reduce((sum, a) => sum + (+a.outstanding || 0), 0);
  const withExtra = payoff(accs, extra), minOnly = payoff(accs, 0);
  const planText = $("#planText"), order = $("#planOrder"), big = $("#debtBig"), sub = $("#debtSub");
  order.replaceChildren();
  if (!accs.length) {
    big.textContent = "Add your dues";
    sub.textContent = "Add your cards and loans to see the month you become debt-free.";
    planText.textContent = "Add a card or loan below to get a payoff plan.";
  } else if (debt <= 0) {
    big.textContent = "Now";
    sub.textContent = "Nothing outstanding on your cards and loans.";
    planText.textContent = "Nothing outstanding. Keep it that way.";
  } else if (!withExtra) {
    big.textContent = "Not at this pace";
    sub.textContent = "Your monthly payments do not cover the interest on " + money(debt) + ".";
    planText.textContent = "At these payments the balance never reaches zero, because the interest is larger than what you pay. Increase the extra monthly amount.";
  } else {
    const when = fmtMonth(monthFromNow(withExtra.months));
    big.textContent = when;
    sub.textContent = money(debt) + " outstanding across " + accs.length + (accs.length === 1 ? " account" : " accounts") + ", paying every minimum plus " + money(extra) + " extra a month.";
    let txt = "Debt-free in " + withExtra.months + " months (" + when + "), paying about " + money(withExtra.interest) + " in interest.";
    if (extra > 0 && minOnly) txt += " The extra " + money(extra) + " a month saves " + (minOnly.months - withExtra.months) + " months and about " + money(minOnly.interest - withExtra.interest) + " of interest.";
    else if (extra > 0) txt += " With minimums alone the balance would never clear.";
    else txt += " Add an extra monthly amount to see how much sooner you finish.";
    planText.textContent = txt + " Put all extra money on the first account in this list, then move down:";
    accs.filter(a => +a.outstanding > 0).sort((a, b) => (+b.apr || 0) - (+a.apr || 0))
      .forEach(a => order.append(h("li", null, a.name + " · " + (+a.apr || 0) + "% · " + money(a.outstanding))));
  }
}

/* ---------------------------------------------------------------- expenses */
let expOffset = 0;
function renderExpenses() {
  const d = monthFromNow(expOffset), key = monthKey(d);
  const exps = S.expenses.filter(x => validDate(x.date) && x.date.slice(0, 7) === key).sort((a, b) => b.date.localeCompare(a.date));
  $("#expHead").textContent = d.toLocaleDateString("en-IN", {month: "long", year: "numeric"}) + " · " + money(exps.reduce((sum, x) => sum + (+x.amount || 0), 0));
  $("#expNext").disabled = expOffset >= 0;
  $("#expBars").replaceChildren(...catBars(exps));
  fill($("#expList"), exps.map(x => h("div", {class: "row nocheck"},
    h("div", {class: "row-main"}, h("span", {class: "t"}, x.note || x.category), h("span", {class: "m"}, x.category + " · " + fmtDate(x.date))),
    h("div", {class: "row-side"}, h("span", {class: "amt"}, money(x.amount)),
      h("button", {type: "button", class: "ghost icon-btn", "aria-label": "Delete expense " + (x.note || x.category), title: "Delete", onclick: () => removeItem("expenses", x.id, "Expense")}, icon("x"))))),
    "No expenses in this month.");
}

/* ------------------------------------------------ expenses from a screenshot */
// The picture is read in the browser by Tesseract.js, which is fetched from a public CDN the first time.
// The picture itself is never uploaded. parse.js turns the text that was read into expense candidates.
const OCR_SRC = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const Parse = window.SaveraParse;
let ocrLib = null, ocrWorker = null, digitWorker = null, ocrProgress = null, shotItems = [], shotBusy = false;

function loadOcr() {
  if (!ocrLib) ocrLib = new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = OCR_SRC;
    el.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error("load_failed")));
    el.onerror = () => { ocrLib = null; el.remove(); reject(new Error("load_failed")); };
    document.head.append(el);
  });
  return ocrLib;
}
async function readCanvas(canvas) {
  const T = await loadOcr();
  if (!ocrWorker) ocrWorker = T.createWorker("eng", 1, {logger: m => { if (ocrProgress && m.status === "recognizing text") ocrProgress(m.progress); }});
  let worker;
  try { worker = await ocrWorker; } catch (e) { ocrWorker = null; throw new Error("load_failed"); }
  return (await worker.recognize(canvas)).data;
}
// Draws the picture at a size the reader handles well: small screenshots are enlarged, huge ones reduced.
async function fileToCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error("bad_image")); img.src = url; });
    const w = img.naturalWidth, ht = img.naturalHeight;
    if (!w || !ht) throw new Error("bad_image");
    let scale = w < 1100 ? Math.min(3, 1100 / w) : w > 2200 ? 2200 / w : 1;
    if (ht * scale > 7000) scale = 7000 / ht;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(ht * scale));
    const ctx = c.getContext("2d", {willReadFrequently: true});
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
// Where the ink is in one piece of the picture.
function inkOf(ctx, x, y, w, h) {
  const px = ctx.getImageData(x, y, w, h).data, gray = new Uint8Array(w * h);
  for (let p = 0, q = 0; q < gray.length; p += 4, q++) gray[q] = (px[p] * 77 + px[p + 1] * 150 + px[p + 2] * 29) >> 8;
  return Parse.inkMask(gray, w, h);
}
// Sorts the shapes of one amount into digits (the tall ones) and separators (the small ones), and
// works out how many digits follow the decimal point. cut drops shapes off the end, for "500/-".
function amountShapes(shapes, cut) {
  const list = cut ? shapes.slice(0, Math.max(1, shapes.length - cut)) : shapes;
  const tall = Math.max(...list.map(g => g.y1 - g.y0 + 1));
  const digits = list.filter(g => g.y1 - g.y0 + 1 >= tall * 0.62);
  const base = Math.max(...digits.map(g => g.y1));
  let dec = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const g = list[i];
    if (digits.indexOf(g) >= 0) continue;
    const after = digits.filter(d => d.x0 > g.x1).length;
    if (!after) continue; // a full stop after the amount
    // a point sits on the line and is about square; a comma hangs below the line
    if (after <= 2 && g.y1 <= base + tall * 0.1 && g.y1 - g.y0 + 1 <= (g.x1 - g.x0 + 1) * 1.5) dec = after;
    break;
  }
  return {digits, dec, tall};
}
// Reads amounts a second time, digits only. The reader has two habits that ruin amounts: it merges
// repeated digits ("11" becomes "1"), and it expects commas every three digits, so "1,10,000" comes back
// as "1,170,000". So each amount is redrawn clean, black on white, with its digits spaced apart and its
// commas left out, on its own row of a sheet, and read by a second reader that only knows 0-9.
const DIGIT_ROW = 110;
async function readDigitStrips(jobs) {
  const T = await loadOcr();
  if (!digitWorker) digitWorker = T.createWorker("eng", 1).then(async wk => {
    await wk.setParameters({tessedit_char_whitelist: "0123456789", tessedit_pageseg_mode: "6"});
    return wk;
  });
  let worker;
  try { worker = await digitWorker; } catch (e) { digitWorker = null; throw new Error("load_failed"); }
  const results = jobs.map(() => ({text: "", conf: 0}));
  for (let from = 0; from < jobs.length; from += 40) {
    const part = jobs.slice(from, from + 40);
    const sheet = document.createElement("canvas");
    sheet.width = Math.ceil(Math.max(...part.map(j => j.digits.reduce((sum, g) => sum + (g.x1 - g.x0 + 1) * j.scale + 22, 0)))) + 60;
    sheet.height = part.length * DIGIT_ROW;
    const sx = sheet.getContext("2d");
    sx.fillStyle = "#fff"; sx.fillRect(0, 0, sheet.width, sheet.height);
    sx.imageSmoothingQuality = "high";
    part.forEach((j, i) => {
      const c = document.createElement("canvas");
      c.width = j.w; c.height = j.h;
      const cx = c.getContext("2d"), img = cx.createImageData(j.w, j.h);
      for (let k = 0; k < j.mask.length; k++) {
        const v = j.mask[k] ? 0 : 255;
        img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = v; img.data[k * 4 + 3] = 255;
      }
      cx.putImageData(img, 0, 0);
      let x = 30;
      j.digits.forEach((g, n) => {
        const gw = g.x1 - g.x0 + 1;
        if (n) x += Math.min((g.x0 - j.digits[n - 1].x1 - 1) * j.scale, 12) + 10; // the gap that was there, and a little more
        sx.drawImage(c, g.x0, 0, gw, j.h, x, i * DIGIT_ROW + 25, gw * j.scale, j.h * j.scale);
        x += gw * j.scale;
      });
    });
    const data = (await worker.recognize(sheet)).data;
    (data.lines || []).forEach(ln => {
      if (!ln.bbox) return;
      const row = Math.floor((ln.bbox.y0 + ln.bbox.y1) / 2 / DIGIT_ROW), text = String(ln.text || "").replace(/\D/g, "");
      if (results[from + row] && text.length > results[from + row].text.length) results[from + row] = {text, conf: ln.confidence || 0};
    });
  }
  return results;
}
const withPoint = (d, dec) => (dec && d.length > dec ? d.slice(0, -dec) + "." + d.slice(-dec) : d);
// The reader was never taught the rupee sign. It turns "₹2,400" into "32,400" or "%2,400", and now and
// then swallows the digit after the sign. So each sign is found by its shape, and every amount is read a
// second time, digits only. Returns the lines as {text, bbox, words} with the amounts put right; a word is
// marked unsure when the two readings and the number of shapes in the picture do not agree.
async function restoreRupees(canvas, lines) {
  const ctx = canvas.getContext("2d"), jobs = [];
  const out = lines.map(ln => ({
    text: String(ln.text || ""), bbox: ln.bbox,
    words: (ln.words || []).map(w => ({text: String(w.text || ""), bbox: w.bbox}))
  }));
  const addJob = (job, x0, y0, x1, y1, first) => {
    if (x1 - x0 < 4 || y1 - y0 < 9) return false;
    const mask = inkOf(ctx, x0, y0, x1 - x0, y1 - y0), shapes = Parse.glyphBoxes(mask, x1 - x0, y1 - y0);
    if (!shapes.length) return false;
    const tail = /\d/.test(first) ? (/[\/\-*)\]:;]+$/.exec(first) || [""])[0].length : 0;
    const part = amountShapes(shapes, tail);
    jobs.push(Object.assign(job, part, {first, mask, w: x1 - x0, h: y1 - y0, scale: Math.max(0.2, Math.min(4, 40 / part.tall, 70 / (y1 - y0)))}));
    return true;
  };
  out.forEach((ln, li) => {
    const taken = {};
    ln.words.forEach((w, wi) => {
      const b = w.bbox;
      if (!b || taken[wi] || b.y1 - b.y0 < 9) return;
      const ht = b.y1 - b.y0, prev = ln.words[wi - 1], next = ln.words[wi + 1];
      // the word itself, and for a number a little room to its left, where a sign the reader dropped would be
      let left = Math.max(0, b.x0 - 2);
      if (/^\D{0,2}\d/.test(w.text)) {
        left = Math.max(0, b.x0 - Math.round(ht * 1.5));
        if (prev && prev.bbox) left = Math.max(left, Math.min(b.x0, prev.bbox.x1 + 1));
      }
      const top = Math.max(0, b.y0 - 2), right = Math.min(canvas.width, b.x1 + 3), bottom = Math.min(canvas.height, b.y1 + 3);
      const rw = right - left, rh = bottom - top;
      if (rw < 6 || rh < 9) return;
      const mask = inkOf(ctx, left, top, rw, rh), glyphs = Parse.glyphBoxes(mask, rw, rh);
      let k = -1;
      for (let i = 0; i < glyphs.length && i < 3 && k < 0; i++) {
        const rest = glyphs.slice(i + 1);
        const refH = rest.length ? Math.max(...rest.map(g => g.y1 - g.y0 + 1)) : (next && next.bbox ? (next.bbox.y1 - next.bbox.y0) * 0.9 : 0);
        if (refH && Parse.isRupeeGlyph(mask, rw, glyphs[i], refH)) k = i;
      }
      if (k < 0) {
        // no sign: a plain number is still read twice
        if (/^[-+]?[\d,.]*\d[\d,.]*$/.test(w.text) && w.text.replace(/\D/g, "").length >= 2 && w.text.length <= 16) {
          addJob({li, wi, sign: false}, Math.max(0, b.x0 - 2), top, right, bottom, w.text);
        }
        return;
      }
      const sign = glyphs[k], signH = sign.y1 - sign.y0 + 1, bbox = {x0: left + sign.x0, y0: b.y0, x1: b.x1, y1: b.y1};
      if (k < glyphs.length - 1) {
        addJob({li, wi, sign: true, drop: 1, bbox}, left + sign.x1 + 2, top, right, bottom, w.text);
      } else if (next && next.bbox && next.bbox.x0 - (left + sign.x1) <= signH * 1.6) {
        // the sign stands alone, as in "₹ 299": the amount is the next word
        const nb = next.bbox;
        bbox.x1 = nb.x1; bbox.y0 = Math.min(b.y0, nb.y0); bbox.y1 = Math.max(b.y1, nb.y1);
        if (addJob({li, wi, sign: true, drop: 2, bbox}, Math.max(left + sign.x1 + 2, nb.x0 - 2), Math.max(0, nb.y0 - 2),
          Math.min(canvas.width, nb.x1 + 3), Math.min(canvas.height, nb.y1 + 3), next.text)) taken[wi + 1] = true;
      }
    });
  });
  if (jobs.length) {
    const read = await readDigitStrips(jobs);
    for (let i = jobs.length - 1; i >= 0; i--) { // backwards, so earlier word positions stay right
      const j = jobs[i], d = read[i].text, words = out[j.li].words, n = j.digits.length;
      const firstDigits = j.first.replace(/\D/g, ""), exact = d.length === n;
      if (j.sign) {
        let text = "";
        if (d && (firstDigits || (exact && read[i].conf >= 60))) text = "₹" + withPoint(d, j.dec);
        else if (firstDigits) text = "₹" + j.first.replace(/^\D+/, ""); // nothing came back: keep the first reading
        else continue; // not an amount after all
        words.splice(j.wi, j.drop, {text, bbox: j.bbox, unsure: !d || !exact});
      } else if (exact && d !== firstDigits) {
        // the second reading fits the shapes in the picture and the first does not
        const num = Number(withPoint(d, j.dec));
        words[j.wi].text = (/^[-+]/.exec(j.first) || [""])[0] + num.toLocaleString("en-IN", {minimumFractionDigits: j.dec, maximumFractionDigits: j.dec});
        if (firstDigits.length === n) words[j.wi].unsure = true; // same length, different digits: one of them is wrong
      } else if (!exact && firstDigits.length !== n) words[j.wi].unsure = true;
    }
  }
  out.forEach(ln => { if (ln.words.length) ln.text = ln.words.map(w => w.text).join(" "); });
  return out;
}
// The word in a line that holds a given amount.
function wordOf(ln, raw) {
  const digits = raw.replace(/,/g, "");
  return ((ln && ln.words) || []).find(wd => wd && wd.bbox && String(wd.text || "").replace(/[^\d.]/g, "").indexOf(digits) >= 0);
}
// A strip of the picture showing the line an amount was read from, with that amount boxed.
function cropLine(src, ln, raw) {
  const b = ln && ln.bbox;
  if (!b || !(b.x1 > b.x0) || !(b.y1 > b.y0)) return null;
  const word = wordOf(ln, raw);
  let x = Math.max(0, b.x0 - 14), right = Math.min(src.width, b.x1 + 14);
  if (word) {
    // a long line is cut down to the amount and a few words before it, so it stays readable on a phone
    const wh = Math.max(12, word.bbox.y1 - word.bbox.y0);
    x = Math.max(x, Math.round(word.bbox.x0 - wh * 7)); right = Math.min(right, Math.round(word.bbox.x1 + wh * 3));
  }
  const y = Math.max(0, b.y0 - 10), w = right - x, ht = Math.min(src.height, b.y1 + 10) - y;
  if (w < 4 || ht < 4) return null;
  const scale = Math.min(1, 900 / w, 128 / ht);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(ht * scale));
  const ctx = c.getContext("2d");
  ctx.drawImage(src, x, y, w, ht, 0, 0, c.width, c.height);
  if (word) {
    ctx.strokeStyle = "#e0245e"; ctx.lineWidth = 2;
    ctx.strokeRect((word.bbox.x0 - x) * scale - 3, (word.bbox.y0 - y) * scale - 3, (word.bbox.x1 - word.bbox.x0) * scale + 6, (word.bbox.y1 - word.bbox.y0) * scale + 6);
  }
  c.className = "shot-crop";
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", "From the picture: " + String(ln.text || "").trim());
  return c;
}
function shotError(err) {
  const m = err && err.message;
  if (m === "bad_image") return "That file could not be opened as a picture.";
  if (m === "load_failed") return "The reader could not be downloaded. Check the internet connection and try again.";
  return "The picture could not be read. Try again, or add the expense by hand above.";
}
async function readShots(files) {
  files = files.filter(f => f && /^image\//.test(f.type));
  if (!files.length) return;
  if (shotBusy) { toast("Still reading the last picture."); return; }
  shotBusy = true;
  const status = $("#shotStatus"), items = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const label = files.length > 1 ? "Reading picture " + (i + 1) + " of " + files.length : "Reading the picture";
      status.textContent = label + "… the first time takes longer, the reader has to download.";
      ocrProgress = p => { status.textContent = label + "… " + Math.round(p * 100) + "%"; };
      const canvas = await fileToCanvas(files[i]);
      const data = await readCanvas(canvas);
      const read = (data.lines && data.lines.length ? data.lines : String(data.text || "").split("\n").map(t => ({text: t})))
        .filter(l => l && String(l.text || "").trim());
      const lines = await restoreRupees(canvas, read);
      const full = lines.map(l => l.text.trim()).join("\n");
      const dates = Parse.lineDates(lines), shotDate = Parse.findDate(full), payee = Parse.findPayee(full);
      const cands = Parse.choose(Parse.findAmounts(lines));
      const single = cands.filter(c => c.on).length <= 1; // one payment or one bill, rather than a list
      cands.forEach(c => {
        const own = Parse.cleanNote(c.text), word = wordOf(lines[c.line], c.raw);
        items.push({
          on: c.on, amount: c.value, flag: c.flag, text: c.text, unsure: !!(word && word.unsure),
          category: Parse.guessCategory(single ? full : c.text),
          note: cut(single ? (payee || own) : own, 80),
          date: dates[c.line] || shotDate || todayISO(),
          crop: cropLine(canvas, lines[c.line], c.raw)
        });
      });
    }
  } catch (err) {
    status.textContent = shotError(err);
    shotBusy = false; ocrProgress = null;
    return;
  }
  shotBusy = false; ocrProgress = null;
  shotItems = items;
  status.textContent = items.length ? "Found " + items.length + (items.length === 1 ? " amount." : " amounts.") : "No amounts were found in that picture. Add the expense by hand above.";
  renderShots();
}
function shotRow(it) {
  const row = h("div", {class: "shot-row" + (it.on ? "" : " off")});
  const cb = h("input", {type: "checkbox", class: "tick", "aria-label": "Include " + money(it.amount)});
  cb.checked = it.on;
  cb.addEventListener("change", () => { it.on = cb.checked; row.classList.toggle("off", !it.on); updateShotTotal(); });
  const amt = h("input", {type: "number", class: "shot-amt", min: "0", step: "any", value: it.amount, "aria-label": "Amount in rupees"});
  amt.addEventListener("input", () => { it.amount = +amt.value || 0; updateShotTotal(); });
  const cat = h("select", {"aria-label": "Category"}, CATS.map(c => h("option", null, c)));
  cat.value = it.category;
  cat.addEventListener("change", () => { it.category = cat.value; });
  const date = h("input", {type: "date", value: it.date, "aria-label": "Date"});
  date.addEventListener("change", () => { it.date = date.value; });
  const note = h("input", {class: "shot-note", value: it.note, maxlength: "200", placeholder: "Note", "aria-label": "Note", autocomplete: "off"});
  note.addEventListener("input", () => { it.note = note.value; });
  row.append(cb, h("div", {class: "shot-main"},
    it.crop || h("span", {class: "shot-text"}, it.text),
    h("div", {class: "shot-fields"}, amt, cat, date, note),
    it.unsure ? h("span", {class: "small shot-check"}, "Check this number against the picture. A digit or the ₹ sign may have been missed.") : null,
    it.flag ? h("span", {class: "small muted"}, "Left unticked: " + it.flag.charAt(0).toLowerCase() + it.flag.slice(1) + ".") : null));
  return row;
}
const shotPicked = () => shotItems.filter(i => i.on && i.amount > 0);
// Totals here keep the paise, so the sum matches the picture exactly.
const inrExact = new Intl.NumberFormat("en-IN", {style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2});
const moneyExact = n => (Math.abs(n - Math.round(n)) < 0.005 ? money(n) : inrExact.format(n));
function updateShotTotal() {
  const on = shotPicked(), total = on.reduce((sum, i) => sum + i.amount, 0);
  $("#shotTotal").textContent = on.length ? on.length + (on.length === 1 ? " amount" : " amounts") + " ticked · total " + moneyExact(total) : "Nothing ticked";
  $("#shotAddEach").disabled = !on.length;
  $("#shotAddEach").textContent = on.length === 1 ? "Add as an expense" : "Add each as an expense";
  $("#shotAddOne").hidden = on.length < 2;
}
function renderShots() {
  $("#shotReview").hidden = !shotItems.length;
  $("#shotRows").replaceChildren(...shotItems.map(shotRow));
  updateShotTotal();
}
function clearShots(message) {
  shotItems = [];
  renderShots();
  $("#shotStatus").textContent = message || "";
}
function addShots(asOne) {
  const on = shotPicked();
  if (!on.length) return;
  const total = on.reduce((sum, i) => sum + i.amount, 0), now = Date.now();
  const dateOf = i => (validDate(i.date) ? i.date : todayISO());
  if (asOne) {
    const notes = Array.from(new Set(on.map(i => i.note.trim()).filter(Boolean)));
    S.expenses.push({id: uid(), amount: Math.round(total * 100) / 100, category: on[0].category, date: dateOf(on[0]), note: cut(notes.join(", ") || on.length + " amounts from a screenshot", 200), created: now});
  } else {
    on.forEach(i => S.expenses.push({id: uid(), amount: i.amount, category: i.category, date: dateOf(i), note: i.note.trim(), created: now}));
  }
  const count = asOne ? 1 : on.length;
  clearShots();
  expOffset = 0;
  commit();
  toast(count + (count === 1 ? " expense" : " expenses") + " added · " + moneyExact(total) + ".");
}
$("#shotFile").addEventListener("change", e => { const files = Array.from(e.target.files || []); e.target.value = ""; readShots(files); });
$("#shotAddEach").addEventListener("click", () => addShots(false));
$("#shotAddOne").addEventListener("click", () => addShots(true));
$("#shotCancel").addEventListener("click", () => clearShots());
document.addEventListener("paste", e => {
  if (location.hash !== "#expenses" || !e.clipboardData) return;
  const files = Array.from(e.clipboardData.files || []).filter(f => /^image\//.test(f.type));
  if (files.length) { e.preventDefault(); readShots(files); }
});

/* ---------------------------------------------------------- reminders view */
let remTarget = null;
function findRef(ref) {
  const coll = ref.type === "task" ? S.tasks : ref.type === "payable" ? S.payables : S.reminders;
  return coll.find(x => x.id === ref.id);
}
const refField = ref => ref.type === "reminder" ? "at" : "remindAt";
function openRem(ref) {
  const it = findRef(ref);
  if (!it) return;
  remTarget = ref;
  const title = ref.type === "task" ? it.title : ref.type === "payable" ? "Pay " + it.supplier : it.title;
  $("#remDlgTitle").textContent = "Remind me: " + title;
  const cur = parseDT(it[refField(ref)]);
  $("#remDlgAt").value = cur && cur.getTime() > Date.now() ? it[refField(ref)] : "";
  $("#remDlgErr").hidden = true;
  $("#remDlgClear").hidden = ref.type === "reminder" || !it.remindAt;
  const quick = [["In 1 hour", new Date(Date.now() + 3600e3)], ["Today 6 pm", dayAt(0, 18)], ["Tomorrow 10 am", dayAt(1, 10)], ["In 3 days, 10 am", dayAt(3, 10)]]
    .filter(q => q[1].getTime() > Date.now());
  $("#remQuick").replaceChildren(...quick.map(q => h("button", {type: "button", onclick: () => { $("#remDlgAt").value = localDT(q[1]); updateCal(title); }}, q[0])));
  $("#remDlgAt").oninput = () => updateCal(title);
  updateCal(title);
  openDlg($("#remDlg"));
}
function updateCal(title) {
  const d = parseDT($("#remDlgAt").value), link = $("#remDlgCal");
  link.parentElement.hidden = !d;
  if (d) link.href = calLink(title, d);
}
function alertRow(a) {
  const snooze = (label, when) => h("button", {type: "button", onclick: () => {
    const d = when();
    S.reminders.push({id: uid(), title: a.title, at: localDT(d), repeat: "none", created: Date.now()});
    dropAlert(a.id);
    toast("Snoozed until " + fmtWhen(d) + ".");
  }}, label);
  return h("div", {class: "row nocheck"},
    h("div", {class: "row-main"}, h("span", {class: "t"}, a.title), h("span", {class: "m"}, a.kind + " · rang " + fmtWhen(new Date(a.at)))),
    h("div", {class: "row-side"}, snooze("+10 min", () => new Date(Date.now() + 600e3)), snooze("+1 hour", () => new Date(Date.now() + 3600e3)), snooze("Tomorrow 10 am", () => dayAt(1, 10)),
      h("button", {type: "button", class: "primary", onclick: () => dropAlert(a.id)}, "Dismiss")));
}
function upRow(r, waiting) {
  const side = waiting ? [h("span", {class: "tag warn"}, "Due " + relTime(r.at.getTime()) + ", not rung yet")]
    : [h("span", {class: "tag quiet"}, relTime(r.at.getTime())), h("a", {class: "btn-link", href: calLink(r.title, r.at), target: "_blank", rel: "noopener"}, "Add to Google Calendar")];
  if (r.ref.type !== "account") side.push(h("button", {type: "button", onclick: () => openRem(r.ref)}, "Change"));
  if (r.ref.type === "reminder") side.push(h("button", {type: "button", class: "ghost icon-btn", "aria-label": "Delete reminder " + r.title, title: "Delete", onclick: () => removeItem("reminders", r.ref.id, "Reminder")}, icon("x")));
  return h("div", {class: "row nocheck"},
    h("div", {class: "row-main"}, h("span", {class: "t"}, r.title), h("span", {class: "m"}, r.kind + " · " + fmtWhen(r.at))),
    h("div", {class: "row-side"}, side));
}
function renderReminders() {
  const st = $("#notifState"), en = $("#notifEnable"), te = $("#notifTest"), ring = ringsHere();
  $("#ringHere").checked = ring;
  if (!ring) {
    st.textContent = "Reminders do not ring on this device. They ring on your other devices where this is ticked, and show up below once they have rung.";
    en.hidden = true; te.hidden = true;
  } else if (!notifSupported()) {
    st.textContent = "This page cannot show system notifications here. Reminders still ring inside the app while it is open.";
    en.hidden = true; te.hidden = true;
  } else if (Notification.permission === "granted") {
    st.textContent = "Notifications are on. A reminder pops up on this device while the app is open in a tab or installed, even when you are in another window.";
    en.hidden = true; te.hidden = false;
  } else if (Notification.permission === "denied") {
    st.textContent = "Notifications are blocked for this site. Allow them from the icon at the left of the address bar, then reload.";
    en.hidden = true; te.hidden = true;
  } else {
    st.textContent = "Notifications are off. Turn them on so reminders pop up on this device.";
    en.hidden = false; te.hidden = true;
  }
  const er = $("#emailRem"), on = !!S.settings.mailUrl;
  er.disabled = !on;
  er.checked = on && !!S.settings.emailReminders;
  $("#emailRemNote").textContent = !on ? "Off. Reminders only pop up on your devices. Email needs Google connected in Settings."
    : S.settings.emailReminders ? "Emails go to " + (S.settings.mailEmail || "your Gmail") + " within about 5 minutes of the set time."
    : "Off. Reminders only pop up on your devices, and no email is sent.";
  fill($("#alertList"), S.alerts.map(alertRow), "Nothing has rung recently.");
  const now = Date.now(), until = now + 30 * 864e5, all = allReminders();
  // On a device that does not ring, what is due but has not rung anywhere yet is still listed, so it is not out of sight.
  const waiting = ring ? [] : all.filter(r => { const t = r.at.getTime(); return t <= now && t > now - 7 * 864e5 && !S.fired[r.key] && !silent(r); });
  fill($("#upcomingList"), waiting.map(r => upRow(r, true)).concat(all.filter(r => r.at.getTime() > now && r.at.getTime() < until).map(r => upRow(r, false))),
    "No reminders in the next 30 days. Use the bell on any task or payment, or add one above.");
}

/* ----------------------------------------------------------------- settings */
function renderSettings() {
  const n = $("#nameInput");
  if (document.activeElement !== n) n.value = S.settings.name || "";
  const on = !!S.settings.mailUrl, mail = on && !!S.settings.mailTasks;
  $("#gmailSetup").hidden = on;
  $("#gmailOn").hidden = !on;
  $("#gmailState").textContent = on
    ? "Connected" + (S.settings.mailEmail ? " as " + S.settings.mailEmail : "") + "." + (mail ? " " + (mailError || (S.settings.lastMailSync ? "Mail last checked " + relTime(S.settings.lastMailSync) + "." : "")) : "")
    : "Not connected. This device keeps its own data until you connect it.";
  if (!on) $("#linkBox").hidden = true;
  $("#mailOn").checked = mail;
  $("#mailOnNote").textContent = mail
    ? "Mail is checked every 5 minutes while this app is open. Each new thread becomes one task in Office work, with a link back to the mail."
    : "Off. Savera does not read your mail.";
  $("#gmailOpts").hidden = !mail;
  const fromMail = S.tasks.filter(t => t.source === "mail").length;
  $("#mailClearRow").hidden = mail || !fromMail;
  $("#mailClear").textContent = "Remove the " + fromMail + (fromMail === 1 ? " task" : " tasks") + " that came from mail";
  const q = $("#gmailQuery");
  if (document.activeElement !== q) q.value = S.settings.mailQuery || DEFAULT_QUERY;
  const txt = connectorScript(), ta = $("#scriptText");
  if (ta.value !== txt) ta.value = txt;
  $("#storeNote").textContent = !storageOK
    ? "This browser is blocking storage, so nothing can be saved. Leave private mode or allow site data for this page."
    : on ? "Everything you enter is saved in this browser and in the file \"Savera data.json\" in your Google Drive. A backup file is still worth downloading now and then."
    : "Everything you enter is saved in this browser on this device. Download a backup now and then, and before you clear browser data.";
}
function renderChrome() {
  $$(".alert-count").forEach(el => { el.hidden = !S.alerts.length; el.textContent = S.alerts.length; });
  renderSyncState();
}
function render() {
  renderHome(); renderLanes(); renderMailBar(); renderPayments(); renderCards(); renderExpenses(); renderReminders(); renderSettings(); renderChrome();
}

/* ------------------------------------------------------------------ routing */
const VIEWS = ["home", "tasks", "payments", "cards", "expenses", "reminders", "settings"];
function route() {
  const name = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home";
  for (const v of VIEWS) $("#v-" + v).classList.toggle("on", v === name);
  $$("a[data-nav]").forEach(a => { if (a.dataset.nav === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  document.title = name === "home" ? "Savera" : $("#v-" + name + " h2").textContent + " · Savera";
  renderHome(); // the arc is sized from the visible hero
}
window.addEventListener("hashchange", () => { if (!takeLink()) route(); window.scrollTo(0, 0); });

/* ------------------------------------------------------------------- wiring */
$$("dialog [data-close]").forEach(b => b.addEventListener("click", () => closeDlg(b.closest("dialog"))));

$("#taskForm").addEventListener("submit", e => {
  e.preventDefault();
  const title = $("#taskTitle").value.trim();
  if (!title) return;
  const remind = $("#taskRemind").value, rd = parseDT(remind);
  const lane = ($("#taskForm input[name=lane]:checked") || {}).value || "office";
  addTask({lane, title, due: $("#taskDue").value || "", remindAt: rd && rd.getTime() > Date.now() ? remind : "", priority: $("#taskPri").value});
  if (rd && rd.getTime() <= Date.now()) toast("Task added. That reminder time has already passed, so no reminder was set.");
  $("#taskTitle").value = ""; $("#taskDue").value = ""; $("#taskRemind").value = ""; $("#taskPri").value = "normal";
  $("#taskTitle").focus();
});
$("#taskDlgForm").addEventListener("submit", e => {
  e.preventDefault();
  const t = S.tasks.find(x => x.id === taskTarget);
  if (t) {
    t.title = $("#tdTitle").value.trim() || t.title; t.lane = $("#tdLane").value; t.priority = $("#tdPri").value;
    t.due = $("#tdDue").value || ""; t.note = $("#tdNote").value.trim();
  }
  closeDlg($("#taskDlg")); commit();
});
$("#tdDelete").addEventListener("click", () => { closeDlg($("#taskDlg")); removeItem("tasks", taskTarget, "Task"); });

$("#remDlgForm").addEventListener("submit", e => {
  e.preventDefault();
  const value = $("#remDlgAt").value, d = parseDT(value), it = remTarget && findRef(remTarget);
  if (!d || d.getTime() <= Date.now()) { $("#remDlgErr").hidden = false; return; }
  if (it) it[refField(remTarget)] = value;
  closeDlg($("#remDlg")); commit();
  if (!ringsHere()) toast("Reminder set for " + fmtWhen(d) + ". It rings on your other devices, not on this one.");
  else if (notifSupported() && Notification.permission === "default") toast("Reminder set for " + fmtWhen(d) + ".", "Turn on notifications", () => { location.hash = "#reminders"; });
  else toast("Reminder set for " + fmtWhen(d) + ".");
});
$("#remDlgClear").addEventListener("click", () => {
  const it = remTarget && findRef(remTarget);
  if (it && remTarget.type !== "reminder") it.remindAt = "";
  closeDlg($("#remDlg")); commit(); toast("Reminder removed.");
});

$("#payForm").addEventListener("submit", e => {
  e.preventDefault();
  const due = $("#payDue").value, days = $("#payRemind").value;
  if (!validDate(due)) return;
  const remindAt = payRemindAt(due, days);
  S.payables.push({id: uid(), supplier: $("#paySupplier").value.trim(), amount: +$("#payAmount").value, due, note: $("#payNote").value.trim(), paid: false, paidOn: "", remindAt, created: Date.now()});
  commit();
  if (days !== "" && !remindAt) toast("Payment added. The reminder time has already passed, so none was set. Use the bell to pick another time.");
  e.target.reset();
});
$("#accForm").addEventListener("submit", e => {
  e.preventDefault();
  S.accounts.push({id: uid(), name: $("#accName").value.trim(), type: $("#accType").value, outstanding: +$("#accOut").value, apr: +$("#accApr").value, minPay: +$("#accMin").value,
    dueDay: Math.min(31, Math.max(1, Math.round(+$("#accDay").value))), remindDays: $("#accRemind").value, paidMonth: $("#accPaid").checked ? monthKey() : "", created: Date.now()});
  commit();
  e.target.reset();
});
$("#extra").addEventListener("change", () => { S.settings.extra = Math.max(0, +$("#extra").value || 0); commit(); });
$("#dlgPaid").addEventListener("input", () => {
  const a = S.accounts.find(x => x.id === payTarget);
  if (a) $("#dlgOut").value = Math.max(0, Math.round((+a.outstanding || 0) - (+$("#dlgPaid").value || 0)));
});
$("#payDlgForm").addEventListener("submit", e => {
  e.preventDefault();
  const a = S.accounts.find(x => x.id === payTarget);
  if (a) { a.outstanding = Math.max(0, +$("#dlgOut").value || 0); a.paidMonth = monthKey(); a.lastPaid = +$("#dlgPaid").value || 0; a.lastPaidOn = todayISO(); }
  closeDlg($("#payDlg")); commit(); toast("Payment recorded.");
});

$("#expCat").replaceChildren(...CATS.map(c => h("option", null, c)));
$("#expForm").addEventListener("submit", e => {
  e.preventDefault();
  const date = $("#expDate").value;
  if (!validDate(date)) return;
  S.expenses.push({id: uid(), amount: +$("#expAmount").value, category: $("#expCat").value, date, note: $("#expNote").value.trim(), created: Date.now()});
  commit();
  $("#expAmount").value = ""; $("#expNote").value = ""; $("#expAmount").focus();
});
$("#expPrev").addEventListener("click", () => { expOffset--; renderExpenses(); });
$("#expNext").addEventListener("click", () => { if (expOffset < 0) expOffset++; renderExpenses(); });

$("#remForm").addEventListener("submit", e => {
  e.preventDefault();
  const at = $("#remAt").value, d = parseDT(at), repeat = $("#remRepeat").value;
  if (!d) return;
  if (d.getTime() <= Date.now() && repeat === "none") { toast("Pick a time that is still ahead."); return; }
  S.reminders.push({id: uid(), title: $("#remTitle").value.trim(), at: d.getTime() > Date.now() ? at : advance(at, repeat), repeat, created: Date.now()});
  commit();
  e.target.reset();
  toast(ringsHere() ? "Reminder added." : "Reminder added. It rings on your other devices, not on this one.");
});
$("#notifEnable").addEventListener("click", async () => {
  try { await Notification.requestPermission(); } catch (e) { /* older browsers */ }
  render();
  if (Notification.permission === "granted") systemNotify("Notifications are on", "Your reminders will pop up like this.", "test");
});
$("#notifTest").addEventListener("click", async () => {
  beep();
  const ok = await systemNotify("Test reminder", "This is how a reminder will look.", "test");
  toast(ok ? "Test sent. Look for the pop-up." : "The browser did not show it. Check that notifications are allowed for this site.");
});
$("#emailRem").addEventListener("change", e => { S.settings.emailReminders = e.target.checked; commit(); });
// Kept on this device only. Switching it back on rings whatever became due in the meantime.
$("#ringHere").addEventListener("change", e => { S.settings.ringHere = e.target.checked; save(); render(); if (e.target.checked) tickNow(); });

$("#nameInput").addEventListener("input", e => { S.settings.name = e.target.value.slice(0, 40); save(); renderHome(); });
$("#copyScript").addEventListener("click", async () => {
  const txt = connectorScript(), state = $("#copyState");
  try { await navigator.clipboard.writeText(txt); state.textContent = "Copied."; }
  catch (e) {
    const ta = $("#scriptText");
    ta.closest("details").open = true; ta.focus(); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e2) { /* fall through */ }
    state.textContent = ok ? "Copied." : "Could not copy. Select the script below and copy it yourself.";
  }
});
$("#gmailForm").addEventListener("submit", async e => {
  e.preventDefault();
  const url = $("#gmailUrl").value.trim();
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(url)) {
    toast("That is not a Web app URL. It starts with https://script.google.com/macros/s/ and ends with /exec.");
    return;
  }
  const btn = $("#gmailConnect"), prev = S.settings.mailUrl;
  btn.disabled = true; btn.textContent = "Connecting…";
  S.settings.mailUrl = url;
  try {
    const j = await gasPost({action: "ping"});
    S.settings.mailEmail = cut(j.email, 120);
    S.sync = {rev: "", dirty: true, last: 0};
    mailError = ""; syncError = "";
    commit();
    toast("Connected to Google.");
    $("#gmailUrl").value = "";
    await syncData(false);
    if (syncError) toast(syncError);
    syncMail(!syncError);
  } catch (err) {
    S.settings.mailUrl = prev;
    save();
    toast(err && err.message === "bad_key"
      ? "That script is already tied to another device. On that device open Settings, press \"Link another device\", and use its link here instead."
      : gasErrorText(err, "Connecting"));
  }
  btn.disabled = false; btn.textContent = "Connect";
});
$("#linkForm").addEventListener("submit", e => {
  e.preventDefault();
  const found = readLink($("#linkCode").value);
  if (!found) { toast("That is not a Savera link. Copy it again from Settings on your other device."); return; }
  $("#linkCode").value = "";
  linkDevice(found);
});
$("#syncNow").addEventListener("click", () => syncData(true));
$("#linkShow").addEventListener("click", () => {
  $("#linkBox").hidden = false;
  $("#linkShare").hidden = !navigator.share;
  drawLinkCode();
});
$("#linkHide").addEventListener("click", () => { $("#linkBox").hidden = true; });
$("#linkCopy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(linkAddress()); toast("Link copied. Send it only to yourself."); }
  catch (e) { toast("Could not copy here. Use the code with your phone's camera instead."); }
});
$("#linkShare").addEventListener("click", async () => {
  try { await navigator.share({title: "Savera", text: "Link for my other device", url: linkAddress()}); } catch (e) { /* closed without sharing */ }
});
$("#gmailOpts").addEventListener("submit", e => {
  e.preventDefault();
  S.settings.mailQuery = $("#gmailQuery").value.trim() || DEFAULT_QUERY;
  commit(); toast("Search saved."); syncMail(true);
});
$("#gmailSync").addEventListener("click", () => syncMail(true));
$("#mailOn").addEventListener("change", e => {
  S.settings.mailTasks = e.target.checked;
  mailError = "";
  commit();
  if (e.target.checked) syncMail(true);
});
$("#mailClear").addEventListener("click", async () => {
  const gone = S.tasks.filter(t => t.source === "mail");
  if (!gone.length) return;
  const what = gone.length + (gone.length === 1 ? " task" : " tasks");
  if (!(await confirmBox("Remove the " + what + " that came from mail" + (S.settings.mailUrl ? ", on all your linked devices" : "") + "? Your mail itself is not touched.", "Remove"))) return;
  S.tasks = S.tasks.filter(t => t.source !== "mail");
  commit();
  toast(what + " removed.", "Undo", () => { S.tasks = S.tasks.concat(gone); commit(); });
});
$("#gmailOff").addEventListener("click", async () => {
  const mailing = !!S.settings.emailReminders;
  if (!(await confirmBox("Disconnect this device from Google? Everything on this device stays here, but it stops syncing" + (S.settings.mailTasks ? " and mail stops coming in." : ".")
    + (mailing ? " Emailed reminders stop too. Other linked devices keep working, and set the emailed reminders again within the hour." : " Other linked devices keep working."), "Disconnect"))) return;
  if (S.sync.dirty) await syncData(false); // hand over what is still waiting, so the other devices get it
  if (lastPush) { try { await gasPost({action: "reminders", items: []}); } catch (e) { /* the script may already be gone */ } }
  S.settings.mailUrl = ""; S.settings.mailEmail = ""; S.settings.lastMailSync = 0; mailError = ""; syncError = ""; lastPush = "";
  S.sync = {rev: "", dirty: false, last: 0};
  clearTimeout(syncTimer);
  commit(); toast("This device is disconnected from Google.");
});

$("#exportBtn").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], {type: "application/json"}));
  const a = h("a", {href: url, download: "savera-backup-" + todayISO() + ".json"});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});
$("#importFile").addEventListener("change", async e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  let data = null;
  try { data = JSON.parse(await file.text()); } catch (err) { /* handled below */ }
  if (!data || typeof data !== "object" || !Array.isArray(data.tasks)) { toast("That file is not a Savera backup."); return; }
  const linked = !!S.settings.mailUrl;
  if (!(await confirmBox("Replace everything on this device with the backup \"" + file.name + "\"? What is here now will be lost."
    + (linked ? " This device syncs with Google, so your other linked devices will change to match the backup too." : ""), "Replace"))) return;
  const was = {url: S.settings.mailUrl, key: S.settings.mailKey, email: S.settings.mailEmail, rev: S.sync.rev, ring: S.settings.ringHere};
  S = normalize(data);
  S.settings.ringHere = was.ring; // whether this device rings is this device's own choice, not the backup's
  if (linked) {
    // Stay on this device's connection. The save below stamps everything the backup changes as new, so it reaches the other devices.
    S.settings.mailUrl = was.url; S.settings.mailKey = was.key; S.settings.mailEmail = was.email;
    S.sync = {rev: was.rev, dirty: true, last: 0};
  } else {
    // Not linked before: nothing to tell other devices. If the backup brings a connection, its data is joined with Google's by its own dates.
    if (!GAS_URL.test(S.settings.mailUrl)) { S.settings.mailUrl = ""; S.settings.mailEmail = ""; } // a file must not be able to point the app at some other server
    snap = Sync.snapshot(S);
    S.sync = {rev: "", dirty: !!S.settings.mailUrl, last: 0};
  }
  mailError = ""; syncError = ""; lastPush = "";
  ensureKey(); commit(); toast("Backup restored.");
  if (S.settings.mailUrl) syncData(false);
});
let installEvent = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; $("#installRow").hidden = false; });
$("#installBtn").addEventListener("click", async () => {
  if (!installEvent) return;
  installEvent.prompt();
  try { await installEvent.userChoice; } catch (e) { /* dismissed */ }
  installEvent = null; $("#installRow").hidden = true;
});

/* --------------------------------------------------------------------- boot */
ensureKey();
buildFolders($("#homeLanes"), true);
buildFolders($("#board"), false);
$("#expDate").value = todayISO();
render();
route();
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register("sw.js").then(r => { swReg = r; }).catch(() => { /* the app works without it */ });
}
const wait = ms => new Promise(done => setTimeout(done, ms));
// Rings what is due. After a long pause (app just opened, or the device slept) it first asks Google
// what the other devices already rang, so an old reminder does not ring a second time here.
let tickGate = null;
function tickNow() {
  if (tickGate) return;
  if (ringsHere() && S.settings.mailUrl && Date.now() - lastTick > 90000) {
    tickGate = Promise.race([syncData(false), wait(8000)]).then(() => { tickGate = null; tick(); });
  } else tick();
}
// A tab or installed app that is left open keeps running the code it started with, and after an update
// that leaves it out of step with the other devices. So it looks for a newer version on the server now and
// then and loads it, but never while a dialog is open or something is being typed.
let bootVersion = 0, versionAt = 0;
const busyTyping = () => {
  const a = document.activeElement;
  return !!document.querySelector("dialog[open]") || (!!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|file)$/.test(a.type) && !!a.value);
};
async function checkVersion() {
  if (!/^https?:$/.test(location.protocol) || Date.now() - versionAt < 60000) return;
  versionAt = Date.now();
  try {
    const r = await fetch("app.js", {method: "HEAD", cache: "no-store"});
    const t = r.ok ? Date.parse(r.headers.get("last-modified") || "") : 0;
    if (!t) return;
    if (!bootVersion) { bootVersion = t; return; }
    if (t <= bootVersion || busyTyping()) return;
    // Fetch the app's files fresh first, so the reload cannot pick the old ones out of the browser's cache.
    await Promise.all(["./", "styles.css", "parse.js", "sync.js", "app.js"].map(f => fetch(f, {cache: "reload"}).catch(() => null)));
    if (!busyTyping()) location.reload();
  } catch (e) { /* offline: it looks again later */ }
}
setTimeout(() => {
  tickNow();
  if (!tickGate) syncData(false); // a device that does not ring still fetches the other devices' changes as it opens
  (tickGate || Promise.resolve()).then(() => { syncMail(false); pushReminders(true); });
}, S.settings.mailUrl ? 300 : 1200);
setInterval(tickNow, 20000);
setInterval(() => { if (!document.hidden) { render(); syncData(false); } }, 60000); // moves the sun, refreshes "in 5 min" labels, picks up other devices' changes
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { tickNow(); render(); syncData(false); checkVersion(); }
  else if (S.sync.dirty) syncData(false); // going to the background: send what is waiting
});
checkVersion();
setInterval(checkVersion, 20 * 60000);
window.addEventListener("online", () => syncData(false));
let resizeTimer;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderHome, 150); });
setInterval(() => syncMail(false), 5 * 60000);
setInterval(() => pushReminders(true), 3600000);

takeLink();
})();
