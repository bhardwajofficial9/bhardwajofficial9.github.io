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

function blank() {
  return {
    v: 1,
    settings: {name: "", extra: 0, mailUrl: "", mailKey: "", mailEmail: "", mailQuery: DEFAULT_QUERY, emailReminders: true, lastMailSync: 0},
    tasks: [], payables: [], accounts: [], expenses: [], reminders: [], alerts: [],
    fired: {}, mailSeen: {}
  };
}
function normalize(d) {
  const b = blank();
  if (!d || typeof d !== "object") return b;
  const clean = arr => (Array.isArray(arr) ? arr : []).filter(x => x && typeof x === "object" && typeof x.id === "string");
  for (const k of ["tasks", "payables", "accounts", "expenses", "reminders", "alerts"]) b[k] = clean(d[k]);
  for (const t of b.tasks) if (!LANES[t.lane]) t.lane = "office";
  if (d.settings && typeof d.settings === "object") Object.assign(b.settings, d.settings);
  if (d.fired && typeof d.fired === "object") b.fired = d.fired;
  if (d.mailSeen && typeof d.mailSeen === "object") b.mailSeen = d.mailSeen;
  return b;
}
function load() {
  try { const raw = localStorage.getItem(KEY); return raw ? normalize(JSON.parse(raw)) : blank(); }
  catch (e) { return blank(); }
}
let S = load();
let storageOK = true;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); storageOK = true; }
  catch (e) { storageOK = false; }
}
function commit() {
  save();
  if (!storageOK) toast("Could not save on this device. Browser storage is blocked or full.");
  render();
  schedulePush();
}
window.addEventListener("storage", e => { if (e.key === KEY && e.newValue) { S = load(); render(); } });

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
// Rings everything whose time has come. Runs every 20 s and when the tab comes back.
function tick() {
  const now = Date.now(), rang = [];
  let marked = false;
  for (const r of allReminders()) {
    const t = r.at.getTime();
    if (t > now || S.fired[r.key]) continue;
    S.fired[r.key] = now; marked = true;
    if (r.ref.type !== "reminder" && t < (r.created || 0) - 60000) continue; // its time had already passed when it was added: stay silent
    rang.push(r);
    S.alerts.unshift({id: uid(), title: r.title, kind: r.kind, at: t});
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

/* --------------------------------------------------- Gmail connector (Apps Script) */
// The script the user pastes into script.new. It runs in their own Google account.
const SCRIPT_TEMPLATE = String.raw`/**
 * Savera - Gmail connector. Runs in YOUR Google account.
 * It lets your Savera app do two things:
 *   1. read the subject, sender and first lines of recent inbox mail
 *   2. email your reminders to you at the time you set
 * It does not delete or change any mail, and it only emails you.
 */
var KEY = '__KEY__';

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.key !== KEY) return out({ ok: false, error: 'bad_key' });
  if (p.action === 'ping') return out({ ok: true, email: Session.getEffectiveUser().getEmail() });
  if (p.action === 'mail') {
    var max = Math.min(Math.max(parseInt(p.max, 10) || 20, 1), 30);
    var threads = GmailApp.search(p.q || 'in:inbox category:primary newer_than:3d', 0, max);
    var list = threads.map(function (th) {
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
    return out({ ok: true, threads: list });
  }
  return out({ ok: false, error: 'unknown_action' });
}

function doPost(e) {
  var b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad_json' }); }
  if (!b || b.key !== KEY) return out({ ok: false, error: 'bad_key' });
  if (b.action === 'reminders') {
    var items = (b.items || []).slice(0, 40).map(function (x) {
      return { k: String(x.k).slice(0, 60), t: Number(x.t) || 0, s: String(x.s).slice(0, 80) };
    }).filter(function (x) { return x.t > 0; });
    PropertiesService.getScriptProperties().setProperty('reminders', JSON.stringify(items));
    ensureTrigger();
    return out({ ok: true, count: items.length });
  }
  return out({ ok: false, error: 'unknown_action' });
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
const connectorScript = () => SCRIPT_TEMPLATE.replace("__KEY__", S.settings.mailKey);

async function readReply(res) {
  let j;
  try { j = JSON.parse(await res.text()); } catch (e) { throw new Error("not_json"); }
  if (!j || !j.ok) throw new Error((j && j.error) || "failed");
  return j;
}
async function gasGet(params) {
  const qs = new URLSearchParams(Object.assign({key: S.settings.mailKey}, params));
  return readReply(await fetch(S.settings.mailUrl + "?" + qs, {redirect: "follow"}));
}
async function gasPost(body) {
  // text/plain keeps this a "simple" request, which Apps Script web apps accept cross-origin.
  return readReply(await fetch(S.settings.mailUrl, {method: "POST", redirect: "follow", headers: {"Content-Type": "text/plain;charset=utf-8"}, body: JSON.stringify(Object.assign({key: S.settings.mailKey}, body))}));
}
function mailErrorText(err) {
  const m = err && err.message;
  if (m === "bad_key") return "The script has a different key. Copy the script from Settings again, paste it over the old one, and deploy a new version.";
  if (m === "not_json") return "Google did not return data. In the deployment, set \"Who has access\" to Anyone and deploy again.";
  if (err instanceof TypeError) return "Could not reach the Gmail script. Check the internet connection, and that the deployment's access is set to Anyone.";
  return "Gmail check failed (" + (m || "unknown error") + ").";
}
let syncing = false, mailError = "";
async function syncMail(manual) {
  if (!S.settings.mailUrl || syncing) return;
  syncing = true; renderMailBar();
  try {
    const j = await gasGet({action: "mail", q: S.settings.mailQuery || DEFAULT_QUERY, max: 20});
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
        S.tasks.push({id: uid(), lane: "office", title: (seen ? "New reply: " : "") + subject, note: snippet, due: "", remindAt: "", priority: "normal", done: false, doneAt: 0, created: Date.now(), source: "mail", mail: {id: th.id, from, link}});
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
    mailError = mailErrorText(err);
    render();
    if (manual) toast(mailError);
  }
}
let pushTimer = null, lastPush = "";
try { lastPush = localStorage.getItem(KEY + ".push") || ""; } catch (e) { /* storage blocked */ }
function schedulePush() {
  if (!S.settings.mailUrl) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushReminders, 4000);
}
// Hands the upcoming reminders to the script so it can email them while this app is closed.
async function pushReminders() {
  if (!S.settings.mailUrl) return;
  const from = Date.now() - 10 * 60000;
  const items = S.settings.emailReminders ? allReminders().filter(r => r.at.getTime() > from).slice(0, 40).map(r => ({k: r.key, t: r.at.getTime(), s: cut(r.title, 80)})) : [];
  const sig = S.settings.mailUrl + JSON.stringify(items);
  if (sig === lastPush) return;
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
    office: S.settings.mailUrl ? "Nothing on the office desk." : "Nothing on the office desk. Connect Gmail in Settings and mail work lands here.",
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
function upRow(r) {
  const side = [h("span", {class: "tag quiet"}, relTime(r.at.getTime())), h("a", {class: "btn-link", href: calLink(r.title, r.at), target: "_blank", rel: "noopener"}, "Add to Google Calendar")];
  if (r.ref.type !== "account") side.push(h("button", {type: "button", onclick: () => openRem(r.ref)}, "Change"));
  if (r.ref.type === "reminder") side.push(h("button", {type: "button", class: "ghost icon-btn", "aria-label": "Delete reminder " + r.title, title: "Delete", onclick: () => removeItem("reminders", r.ref.id, "Reminder")}, icon("x")));
  return h("div", {class: "row nocheck"},
    h("div", {class: "row-main"}, h("span", {class: "t"}, r.title), h("span", {class: "m"}, r.kind + " · " + fmtWhen(r.at))),
    h("div", {class: "row-side"}, side));
}
function renderReminders() {
  const st = $("#notifState"), en = $("#notifEnable"), te = $("#notifTest");
  if (!notifSupported()) {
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
  $("#emailRemNote").textContent = on ? "Emails go to " + (S.settings.mailEmail || "your Gmail") + " within about 5 minutes of the set time." : "Needs Gmail connected in Settings.";
  fill($("#alertList"), S.alerts.map(alertRow), "Nothing has rung recently.");
  const now = Date.now(), until = now + 30 * 864e5;
  fill($("#upcomingList"), allReminders().filter(r => r.at.getTime() > now && r.at.getTime() < until).map(upRow), "No reminders in the next 30 days. Use the bell on any task or payment, or add one above.");
}

/* ----------------------------------------------------------------- settings */
function renderSettings() {
  const n = $("#nameInput");
  if (document.activeElement !== n) n.value = S.settings.name || "";
  const on = !!S.settings.mailUrl;
  $("#gmailSetup").hidden = on;
  $("#gmailOn").hidden = !on;
  $("#gmailState").textContent = on
    ? "Connected" + (S.settings.mailEmail ? " as " + S.settings.mailEmail : "") + ". " + (mailError || (S.settings.lastMailSync ? "Last checked " + relTime(S.settings.lastMailSync) + "." : ""))
    : "Not connected. Five steps, done once, about three minutes.";
  const q = $("#gmailQuery");
  if (document.activeElement !== q) q.value = S.settings.mailQuery || DEFAULT_QUERY;
  const txt = connectorScript(), ta = $("#scriptText");
  if (ta.value !== txt) ta.value = txt;
  $("#storeNote").textContent = storageOK
    ? "Everything you enter is saved in this browser on this device. Download a backup now and then, and before you clear browser data."
    : "This browser is blocking storage, so nothing can be saved. Leave private mode or allow site data for this page.";
}
function renderChrome() {
  $$(".alert-count").forEach(el => { el.hidden = !S.alerts.length; el.textContent = S.alerts.length; });
  $("#sideSync").textContent = !storageOK ? "Not saving: storage is blocked." : S.settings.mailUrl ? (S.settings.lastMailSync ? "Gmail checked " + relTime(S.settings.lastMailSync) : "Gmail connected") : "Saved on this device";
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
window.addEventListener("hashchange", () => { route(); window.scrollTo(0, 0); });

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
  if (notifSupported() && Notification.permission === "default") toast("Reminder set for " + fmtWhen(d) + ".", "Turn on notifications", () => { location.hash = "#reminders"; });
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
  toast("Reminder added.");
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
    const j = await gasGet({action: "ping"});
    S.settings.mailEmail = cut(j.email, 120);
    mailError = "";
    commit();
    toast("Gmail connected.");
    $("#gmailUrl").value = "";
    syncMail(true);
  } catch (err) {
    S.settings.mailUrl = prev;
    toast(mailErrorText(err));
  }
  btn.disabled = false; btn.textContent = "Connect";
});
$("#gmailOpts").addEventListener("submit", e => {
  e.preventDefault();
  S.settings.mailQuery = $("#gmailQuery").value.trim() || DEFAULT_QUERY;
  commit(); toast("Search saved."); syncMail(true);
});
$("#gmailSync").addEventListener("click", () => syncMail(true));
$("#gmailOff").addEventListener("click", async () => {
  if (!(await confirmBox("Disconnect Gmail? Mail tasks already in Office work stay. Emailed reminders stop.", "Disconnect"))) return;
  try { await gasPost({action: "reminders", items: []}); } catch (e) { /* the script may already be gone */ }
  S.settings.mailUrl = ""; S.settings.mailEmail = ""; S.settings.lastMailSync = 0; mailError = ""; lastPush = "";
  commit(); toast("Gmail disconnected.");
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
  if (!(await confirmBox("Replace everything on this device with the backup \"" + file.name + "\"? What is here now will be lost.", "Replace"))) return;
  S = normalize(data); ensureKey(); commit(); toast("Backup restored.");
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
setTimeout(tick, 1200);
setInterval(tick, 20000);
setInterval(() => { if (!document.hidden) render(); }, 60000); // moves the sun and refreshes "in 5 min" labels
document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); render(); } });
let resizeTimer;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderHome, 150); });
setTimeout(() => syncMail(false), 2500);
setInterval(() => syncMail(false), 5 * 60000);
schedulePush();
})();
