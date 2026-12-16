// Savera: turns the text read from a screenshot into expense candidates.
// No DOM in here, so it can be tested on its own with node.
(function (root) {
"use strict";

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])";
const RX_DAY_MON = new RegExp("(?:^|[^\\d])(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-\\/.,]*" + MON + "(?:[\\s\\-\\/.,']+(\\d{4}|\\d{2})(?![:\\d]))?", "i");
const RX_MON_DAY = new RegExp("(?:^|[^a-z])" + MON + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s*(\\d{4})(?![:\\d]))?", "i");
const RX_NUMERIC = /(?:^|[^\d])(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})(?!\d)/;
const RX_HAS_MONTH = new RegExp("(?:^|[^a-z])" + MON, "i");

const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

// A date counts only if it is real, not in the future, and not more than about two years old.
function plausible(y, m, d, now) {
  if (y < 100) y += 2000;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return "";
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((dt - today) / 864e5);
  return diff <= 1 && diff > -800 ? iso(dt) : "";
}
function guessYear(m, d, now) {
  const y = now.getFullYear();
  return new Date(y, m - 1, d) - now > 864e5 ? y - 1 : y;
}
const monthNo = word => MONTH_NAMES.indexOf(word.slice(0, 3).toLowerCase()) + 1;

function findDate(text, now) {
  now = now || new Date();
  const t = String(text || "");
  let m = RX_DAY_MON.exec(t), r = "";
  if (m) { const mo = monthNo(m[2]); r = plausible(m[3] ? +m[3] : guessYear(mo, +m[1], now), mo, +m[1], now); if (r) return r; }
  m = RX_MON_DAY.exec(t);
  if (m) { const mo = monthNo(m[1]); r = plausible(m[3] ? +m[3] : guessYear(mo, +m[2], now), mo, +m[2], now); if (r) return r; }
  m = RX_NUMERIC.exec(t);
  if (m) { r = plausible(+m[3], +m[2], +m[1], now); if (r) return r; }
  return "";
}

const RX_NUM = /(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?!\d)/gi;
const RX_PAY = /\b(total|amount|amt|paid|payable|debited|debit|spent|bill|price|charges?|fare|mrp|net|sent|payment|purchase|dr)\b/i;
const RX_TOTAL = /\b(grand total|total|net payable|amount payable|bill amount|net amount)\b/i;
const RX_SUBTOTAL = /\bsub\s*-?\s*total\b/i;
const RX_BALANCE = /\b(balance|bal|avl|available|limit|closing|opening)\b/i;
const RX_CREDIT = /\b(credited|received|refund(?:ed)?|cashback|reversal|deposit(?:ed)?)\b|\d\s*cr\b/i;
const RX_DEBIT = /\b(debited|debit|paid|sent|spent|withdrawn|purchase|dr)\b/i;
const RX_PLUS_BEFORE = /\+\s*(?:₹|rs\.?|inr)?\s*$/i;
// A word right before a bare number that says it is not a price: "Table 12", "Sector 21", "Order no 48".
const RX_NOT_PRICE = /\b(qty|quantity|table|token|page|no|number|order|invoice|gstin?|pin|otp|floor|room|sector|plot|house|flat|shop|road|street|phone|mob|mobile|ph|code|id|ref|ac|upi|txn|age|ward|block|step|year)\b[\s.:#-]*$/i;
const RX_UNIT_AFTER = /^\s?(%|am\b|pm\b|kg\b|kgs\b|g\b|gm\b|ml\b|l\b|ltr\b|pcs\b|nos\b|x\b|th\b|st\b|nd\b|rd\b|hrs?\b|mins?\b|days?\b|months?\b|yrs?\b|years?\b|items?\b|km\b)/i;
const RX_CUR_AFTER = /^\s?(\/-|rs\b|inr\b|₹)/i;

// Every number in the lines that could be money, with what the line says about it.
// lines: [{text}]. Returns [{line, value, raw, score, text, total, bal, credit}].
function findAmounts(lines) {
  const out = [];
  (lines || []).forEach((ln, li) => {
    const text = String((ln && ln.text) || "").replace(/\s+/g, " ").trim();
    if (!text) return;
    const hasMonth = RX_HAS_MONTH.test(text);
    const found = [];
    RX_NUM.lastIndex = 0;
    let m;
    while ((m = RX_NUM.exec(text))) {
      const raw = m[2].replace(/,+$/, "");
      const numEnd = m.index + m[0].length - (m[2].length - raw.length), numStart = numEnd - raw.length;
      const before = text.slice(0, numStart), after = text.slice(numEnd);
      const prev = before.slice(-1), next = after.charAt(0);
      let cur = !!m[1];
      if (cur && /[a-z]/i.test(m[1].charAt(0)) && /[a-z]$/i.test(text.slice(0, m.index))) cur = false; // "orders 5" is not "Rs 5"
      if (!cur && RX_CUR_AFTER.test(after)) cur = true; // "500/-", "500 Rs"
      const hasDec = /\.\d{1,2}$/.test(raw);
      const intPart = raw.split(".")[0].replace(/,/g, "");
      const value = parseFloat(raw.replace(/,/g, ""));
      if (!(value > 0) || value > 5e7) continue;
      if (/^\.\d/.test(after)) continue; // 1.2.3, or a number with three decimals
      if (prev === "." && /\d\.$/.test(before)) continue;
      if (/^[\/:]\d/.test(after) || /^-\d/.test(after)) continue; // first part of a date, time or id
      if (!cur) {
        if (intPart.length >= 8) continue; // phone numbers, reference numbers
        if (prev === "/" || prev === ":" || prev === "#") continue; // later part of a date or time, or an order number
        if (prev === "-" && !/(^|\s)-$/.test(before)) continue; // 16-12-2026, but keep "-500.00"
        if (/^[a-z]/i.test(next)) continue; // 4G, 12th
        // XX4821 is not money, but one stray letter glued to "2,400" or "85.50" is a misread rupee sign
        if (/[a-z]/i.test(prev) && !(/(^|\s)[a-z]$/i.test(before) && /[.,]\d/.test(raw))) continue;
        if (RX_UNIT_AFTER.test(after)) continue; // 5 kg, 10:30 am, 18%
        if (!hasDec && hasMonth && (value <= 31 || (value >= 1900 && value <= 2100))) continue; // the 16 and the 2026 in "16 Dec 2026"
      }
      const grouped = /,\d{2,3}/.test(raw);
      const score = cur ? 3 : (hasDec || grouped) ? 2 : (RX_PAY.test(text) && !RX_NOT_PRICE.test(before)) ? 2 : 1;
      // "Petrol 500": a name followed by a bare number that ends the line, as in a hand-typed list
      const tail = score === 1 && /^[\s.)\]]*$/.test(after) && /[a-z]{2,}/i.test(before) && value >= 10 && value < 100000 && !RX_NOT_PRICE.test(before);
      found.push({
        line: li, value, raw, score, tail, text,
        total: RX_TOTAL.test(text) && !RX_SUBTOTAL.test(text),
        bal: RX_BALANCE.test(before.slice(-32)),
        credit: (RX_CREDIT.test(text) && !RX_DEBIT.test(text)) || RX_PLUS_BEFORE.test(before)
      });
    }
    if (found.length === 1 && RX_BALANCE.test(text)) found[0].bal = true; // "45,210.55 available balance"
    found.forEach(c => out.push(c));
  });
  return out;
}

// The date each line belongs to: its own, or the short date heading above it ("Today", "14 Dec").
function lineDates(lines, now) {
  now = now || new Date();
  let carried = "";
  return (lines || []).map(ln => {
    const text = String((ln && ln.text) || "").trim();
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const own = /^today\b/i.test(text) ? iso(now) : /^yesterday\b/i.test(text) ? iso(yest) : findDate(text, now);
    if (own && text.length <= 24) carried = own;
    return own || carried;
  });
}

// Decides which candidates start ticked, and says why the others do not. Sets .on and .flag.
function choose(cands) {
  let live = cands.filter(c => c.score >= 2);
  // a plain "name number" list: accept it when the picture has nothing better, or has several such lines
  const tails = cands.filter(c => c.tail);
  if (tails.length && (!live.length || tails.length >= 3)) live = cands.filter(c => c.score >= 2 || c.tail);
  if (!live.length) {
    live = cands.filter(c => c.value >= 10);
    live.forEach(c => { c.on = false; c.flag = "Not clearly an amount"; });
    return live;
  }
  const lineUsed = {};
  for (const c of live) {
    c.on = true; c.flag = "";
    if (c.bal) { c.on = false; c.flag = "Looks like a balance or limit"; }
    else if (c.credit) { c.on = false; c.flag = "Looks like money received"; }
    else if (lineUsed[c.line]) { c.on = false; c.flag = "Second amount on the same line"; }
    lineUsed[c.line] = true;
  }
  let on = live.filter(c => c.on);
  const totals = on.filter(c => c.total);
  if (totals.length && on.length > 1) {
    // a bill with a total: count the total once, not the items as well
    const keep = totals.reduce((a, b) => (b.value >= a.value ? b : a));
    on.forEach(c => { if (c !== keep) { c.on = false; c.flag = c.total ? "Another total line" : "Counted inside the total"; } });
  } else if (on.length >= 3) {
    const sum = on.reduce((s, c) => s + c.value, 0);
    const whole = on.find(c => Math.abs(sum - 2 * c.value) < 1); // one amount equals all the others added up
    if (whole) on.forEach(c => { if (c !== whole) { c.on = false; c.flag = "Counted inside the total"; } });
  }
  on = live.filter(c => c.on);
  if (on.length <= 4) {
    // a single payment screen often shows the same amount twice
    const seen = {};
    on.forEach(c => { const k = c.value.toFixed(2); if (seen[k]) { c.on = false; c.flag = "Same amount shown again"; } seen[k] = true; });
  }
  return live;
}

const CAT_HINTS = [
  ["Transport", /petrol|diesel|fuel|indian oil|\biocl\b|\bbpcl\b|\bhpcl\b|uber|\bola\b|rapido|tempo|transport|freight|courier|toll|fastag|parking|\bcab\b|irctc|metro|\bbus\b/i],
  ["Food", /swiggy|zomato|restaurant|cafe|food|dhaba|\btea\b|chai|lunch|dinner|bakery|sweets|kitchen/i],
  ["Utilities", /electric|bijli|recharge|\bjio\b|airtel|vodafone|broadband|wifi|\bgas\b|water|\bdth\b|postpaid|prepaid/i],
  ["Rent", /\brent\b/i],
  ["Salary", /salary|wages|labour|labor/i],
  ["Material", /steel|material|hardware|traders|packag|cement|paint|tools|electricals|enterprises?|industries|supplier/i]
];
function guessCategory(text) {
  const t = String(text || "");
  for (const pair of CAT_HINTS) if (pair[1].test(t)) return pair[0];
  return "Other";
}

const RX_GENERIC_NOTE = /^(amount|amt|total|grand total|sub ?total|paid|debited|net payable|bill amount|payment successful|successful|completed|rs|inr|dr)?$/i;
// What the line says once the amount is taken out, to use as the expense note.
function cleanNote(text) {
  const t = String(text || "")
    .replace(/₹|\brs\b\.?|\binr\b/gi, " ")
    .replace(/[\d,]+(?:\.\d{1,2})?/g, " ")
    .replace(/[^\p{L}\s&.'-]/gu, " ")
    .replace(/\b(dr|cr|upi|neft|imps|rtgs|ref|txn|wdl)\b\.?/gi, " ")
    .replace(new RegExp("\\b" + MON, "gi"), " ")
    .replace(/(^|\s)[.'&-]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ").trim();
  return RX_GENERIC_NOTE.test(t) ? "" : t.slice(0, 60);
}
function findPayee(text) {
  const m = /(?:paid to|sent to|payment to|transferred to|transfer to|paying)[ \t]*:?[ \t]*\n?[ \t]*([A-Za-z][A-Za-z0-9 .&'-]{2,40})/i.exec(String(text || ""));
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

/* ---- finding the rupee sign in the pixels ----
   The text reader was never taught the rupee sign, so "₹2,400" comes back as "32,400", "%2,400" or "X2,400".
   These functions look at the shape instead: two bars across the top with nothing between their left ends,
   no flat bar along the bottom, and a leg that does not end at the far left. */

// gray: brightness 0-255 for each pixel, row by row. Returns 1 where there is ink, for dark or light text.
function inkMask(gray, w, h) {
  const mask = new Uint8Array(gray.length), hist = new Array(256).fill(0);
  let lo = 255, hi = 0, sum = 0;
  for (let i = 0; i < gray.length; i++) { const v = gray[i]; hist[v]++; sum += v; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 48) return mask; // nothing to tell apart
  let sumB = 0, wB = 0, best = -1, thr = 127;
  for (let t = 0; t < 256; t++) { // Otsu's threshold
    wB += hist[t];
    if (!wB) continue;
    const wF = gray.length - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const diff = sumB / wB - (sum - sumB) / wF, between = wB * wF * diff * diff;
    if (between > best) { best = between; thr = t; }
  }
  let dark = 0; // the background is what the top and bottom edge rows mostly are
  for (let x = 0; x < w; x++) { if (gray[x] <= thr) dark++; if (gray[(h - 1) * w + x] <= thr) dark++; }
  const inkIsDark = dark < w;
  for (let i = 0; i < gray.length; i++) mask[i] = (gray[i] <= thr) === inkIsDark ? 1 : 0;
  return mask;
}

// The separate shapes in a strip, left to right, each with its own tight box.
function glyphBoxes(mask, w, h) {
  const out = [];
  let start = -1;
  for (let x = 0; x <= w; x++) {
    let ink = false;
    if (x < w) for (let y = 0; y < h; y++) if (mask[y * w + x]) { ink = true; break; }
    if (ink && start < 0) start = x;
    if (!ink && start >= 0) {
      let y0 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let xx = start; xx < x; xx++) if (mask[y * w + xx]) { if (y0 < 0) y0 = y; y1 = y; break; }
      out.push({x0: start, x1: x - 1, y0, y1});
      start = -1;
    }
  }
  return out;
}

// True when the shape in box b is a rupee sign. refH is the height of the digits next to it.
function isRupeeGlyph(mask, w, b, refH) {
  const W = b.x1 - b.x0 + 1, H = b.y1 - b.y0 + 1;
  if (H < 9 || W < 5 || (refH && H < refH * 0.7)) return false;
  if (W / H < 0.36 || W / H > 1.05) return false;
  const at = (x, y) => mask[(b.y0 + y) * w + b.x0 + x];
  const leftW = Math.max(1, Math.round(W * 0.28)), run = [], leftInk = [];
  for (let y = 0; y < H; y++) {
    let best = 0, cur = 0, left = 0;
    for (let x = 0; x < W; x++) {
      if (at(x, y)) { cur++; if (cur > best) best = cur; if (x < leftW) left++; } else cur = 0;
    }
    run.push(best / W); leftInk.push(left / leftW);
  }
  const bars = []; // rows where the ink runs most of the way across
  let s = -1;
  for (let y = 0; y <= H; y++) {
    const on = y < H && run[y] >= 0.7;
    if (on && s < 0) s = y;
    if (!on && s >= 0) { bars.push([s, y - 1]); s = -1; }
  }
  if (bars.length < 2) return false;
  const first = bars[0], second = bars[1];
  if (first[0] > H * 0.12) return false; // the first bar is the top edge
  if ((second[0] + second[1]) / 2 > H * 0.45) return false; // the second sits in the upper half
  for (let y = Math.floor(H * 0.85); y < H; y++) if (run[y] >= 0.9) return false; // no flat bar along the bottom: not Z or E (a hooked leg is rounded)
  let gap = 0, gapRows = 0; // between the bars the left side is empty: not 5, F, P or R
  for (let y = first[1] + 1; y < second[0]; y++) { gap += leftInk[y]; gapRows++; }
  if (!gapRows || gap / gapRows > 0.2) return false;
  let mx = 0, mn = 0; // below the bars the stroke comes back to the left; a flat-topped 3 stays on the right
  for (let y = Math.floor(H * 0.55); y < Math.floor(H * 0.75); y++) for (let x = 0; x < W; x++) if (at(x, y)) { mx += x; mn++; }
  if (!mn || mx / mn > W * 0.6) return false;
  let sx = 0, n = 0; // the leg ends to the right, or in a hook: never at the far left
  for (let y = Math.floor(H * 0.85); y < H; y++) for (let x = 0; x < W; x++) if (at(x, y)) { sx += x; n++; }
  return n > 0 && sx / n >= W * 0.35;
}

const api = {findDate, lineDates, findAmounts, choose, guessCategory, cleanNote, findPayee, inkMask, glyphBoxes, isRupeeGlyph};
root.SaveraParse = api;
if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
