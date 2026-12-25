// Small helpers used by the public menu, the client panel and the agency panel.

// ---------- plans and the payment lock
// Two tiers, each billed monthly or yearly. The tier is stored on the cafe ("tier"); the paid period on "sub".
export const TIERS = {
  standard: { label: "Standard", monthly: 239, yearly: 2629 },
  premium: { label: "Premium", monthly: 400, yearly: 4400 }
};
export const PERIODS = {
  monthly: { label: "Monthly", months: 1, per: "month" },
  yearly: { label: "Yearly", months: 12, per: "year" }
};
export function priceOf(tier, period) { return (TIERS[tier] || TIERS.standard)[period === "yearly" ? "yearly" : "monthly"]; }
// Every cafe can have its own monthly price (set by the agency in rest.price.monthly). A year costs 11 months: one month free.
export function monthlyOf(rest) {
  var c = rest && rest.price && Number(rest.price.monthly);
  return c > 0 ? Math.round(c) : (TIERS[tierOf(rest)] || TIERS.standard).monthly;
}
export function priceFor(rest, period) {
  var hasCustom = rest && rest.price && Number(rest.price.monthly) > 0;
  if (!hasCustom) return priceOf(tierOf(rest), period);
  var m = monthlyOf(rest);
  return period === "yearly" ? m * 11 : m;
}
// Short note for paying the agency by UPI, e.g. "Menu monthly Al Arabian Coffee Shop" (UPI apps cut notes at about 50 characters)
export function billNote(cafe, period) { return ("Menu " + (period === "yearly" ? "yearly" : "monthly") + " " + String(cafe || "").trim()).slice(0, 48).trim(); }
export function tierOf(rest) { return rest && rest.tier === "premium" ? "premium" : "standard"; }
export function isPremium(rest) { return tierOf(rest) === "premium"; }
export const STANDARD_FEATURES = [
  "Clean digital menu on any phone, opened by QR code",
  "Edit dishes, prices, photos and sold-out items yourself",
  "Your own colors and logo",
  "Instagram, WhatsApp and Google review buttons"
];
export const PREMIUM_FEATURES = [
  "Everything in Standard",
  "Customers order from their table: a separate QR code per table",
  "Live orders panel with a sound alert for new orders",
  "Reception ordering panel (POS) with printable receipts",
  "Loyalty stamp card that brings customers back",
  "App-style menu with a photo slider, like the delivery apps",
  "Your logo on the menu and on every table QR"
];
export const GRACE_DAYS = 3;
export const UPI_ID = "8019314110@fam";
export const PAY_WHATSAPP = "918019314110";
// Cloudflare address that sends push alerts to staff phones (Pro). Works from both the Cloudflare and GitHub copies of the site.
export const PUSH_BASE = "https://bb-menu.brandbooststudio.workers.dev";
var DAY = 86400000;

export function rupees(n) { return "₹" + Number(n).toLocaleString("en-IN"); }
export function fmtDate(ms) {
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
export function endOfDay(ms) { var d = new Date(ms); d.setHours(23, 59, 59, 999); return d.getTime(); }

// Adds whole months and keeps the day when it can (31 Jan + 1 month = 28 Feb). Result is the end of that day.
export function addMonths(ms, n) {
  var d = new Date(ms), day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return endOfDay(d.getTime());
}

// none: no plan set, never locks. active: paid. grace: overdue but still live. locked: switched off.
// Pro bundle (staff passcodes, reports, activity log, daily summary, customer offers, combos). Premium cafes only. Stored on the cafe as "pro" = { plan, paidUntil, paidOn, amount }. Only the agency can set it.
export const PRO = { label: "Pro", monthly: 200, yearly: 2200 };
export const PRO_FEATURES = [
  "Staff logins with a passcode for each person: Manager, Waiter and Kitchen screens",
  "Waiters see only their own tables",
  "Excel report of orders, sales, top dishes and hours",
  "Activity log: who cancelled, paid or changed what",
  "Daily summary of sales you can send on WhatsApp",
  "Customer list and offers on WhatsApp",
  "Combo suggestions in the cart",
  "Alerts for orders that wait too long",
  "Phone alerts for new orders and table calls, even with the POS closed",
  "Customers get an alert when their order is ready",
  "Slow dishes report and weekly sales summary on WhatsApp",
  "Pay by UPI and tip buttons for customers",
  "All your branches in one place"
];
// Pro items that are new: shown with a NEW badge
export const PRO_NEW = ["push", "ready", "insights", "upi", "branches"];
export function proPrice(period) { return period === "yearly" ? PRO.yearly : PRO.monthly; }
// "active", "grace" (paid period just ended, still works), "none" (never bought) or "off" (lapsed). Pro needs Premium.
export function proStatus(rest, now) {
  now = now == null ? Date.now() : now;
  if (!rest || rest.tier !== "premium" || !rest.pro || !isFinite(Number(rest.pro.paidUntil))) return { state: "none", on: false };
  var due = Number(rest.pro.paidUntil);
  if (now <= due) return { state: "active", on: true, due: due, daysLeft: Math.ceil((due - now) / DAY) };
  if (now <= due + GRACE_DAYS * DAY) return { state: "grace", on: true, due: due, daysLeft: Math.ceil((due + GRACE_DAYS * DAY - now) / DAY) };
  return { state: "off", on: false, due: due };
}
export function subStatus(sub, now) {
  now = now == null ? Date.now() : now;
  if (!sub || !isFinite(Number(sub.paidUntil))) return { state: "none" };
  var due = Number(sub.paidUntil), lockAt = due + GRACE_DAYS * DAY;
  if (now <= due) return { state: "active", due: due, lockAt: lockAt, daysLeft: Math.ceil((due - now) / DAY) };
  if (now <= lockAt) return { state: "grace", due: due, lockAt: lockAt, daysLeft: Math.ceil((lockAt - now) / DAY) };
  return { state: "locked", due: due, lockAt: lockAt };
}

// The next due date when a payment is marked (periodKey is "monthly" or "yearly"). Paid or in grace: continue from the old due date. Locked or new: start today.
export function nextDue(sub, periodKey, now) {
  now = now == null ? Date.now() : now;
  var st = subStatus(sub, now);
  var base = st.state === "active" || st.state === "grace" ? st.due : now;
  return addMonths(base, PERIODS[periodKey].months);
}

// ---------- cafe colours
export var DEFAULT_THEME = { bar: "#8E1409", accent: "#F4A300", bg: "#FFF1DC" };
export var PRESETS = [
  { name: "Chili red", bar: "#8E1409", accent: "#F4A300", bg: "#FFF1DC" },
  { name: "Forest", bar: "#1F4D36", accent: "#E9B44C", bg: "#F5F1E6" },
  { name: "Ocean", bar: "#12395B", accent: "#F28F3B", bg: "#EEF4F8" },
  { name: "Plum", bar: "#4B1D4F", accent: "#F2A65A", bg: "#FBF3F4" },
  { name: "Charcoal", bar: "#1E1E1E", accent: "#E0B04B", bg: "#F4F1EC" },
  { name: "Night", bar: "#0A0A0D", accent: "#F4A300", bg: "#1B1B21" }
];

var HEX = /^#[0-9a-f]{6}$/i;
export function validTheme(t) {
  if (!t || !HEX.test(t.bar) || !HEX.test(t.accent) || !HEX.test(t.bg)) return null;
  return { bar: t.bar.toUpperCase(), accent: t.accent.toUpperCase(), bg: t.bg.toUpperCase() };
}

function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
function toHex(c) { return "#" + c.map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? "0" : "") + v.toString(16); }).join("").toUpperCase(); }
function mix(a, b, t) { var x = rgb(a), y = rgb(b); return toHex(x.map(function (v, i) { return v + (y[i] - v) * t; })); }
function lum(h) {
  var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) {
  var x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function readable(bg, light, dark) { return contrast(bg, dark) >= contrast(bg, light) ? dark : light; }

// Turns three chosen colours into every colour the page uses, so text always stays readable.
export function themeVars(t) {
  t = validTheme(t) || DEFAULT_THEME;
  var dark = lum(t.bg) < 0.3;
  var ink = dark ? mix(t.bg, "#FFFFFF", 0.92) : mix(t.bg, "#000000", 0.9);
  var muted = ink;
  for (var k = 0.4; k >= 0; k -= 0.05) {
    muted = mix(ink, t.bg, k);
    if (contrast(muted, t.bg) >= 4.6) break;
  }
  var onBar = readable(t.bar, "#FFF8EF", "#1F130C");
  var price = contrast(t.bar, t.bg) >= 4.5 ? t.bar : (contrast(t.accent, t.bg) >= 4.5 ? t.accent : ink);
  return {
    dark: dark,
    vars: {
      "--bg": t.bg,
      "--surface": dark ? mix(t.bg, "#FFFFFF", 0.06) : mix(t.bg, "#FFFFFF", 0.55),
      "--ink": ink,
      "--muted": muted,
      "--line": mix(t.bg, ink, dark ? 0.2 : 0.14),
      "--bar": t.bar,
      "--on-bar": onBar,
      "--chip-line": mix(t.bar, onBar, 0.35),
      "--price": price,
      "--saffron": t.accent,
      "--on-saffron": readable(t.accent, "#FFFFFF", "#2A160E")
    }
  };
}

// Applies a cafe's colours to a page (or to a preview box). With no valid colours it clears them, so the default look returns.
export function applyTheme(el, theme, root) {
  var names = ["--bg", "--surface", "--ink", "--muted", "--line", "--bar", "--on-bar", "--chip-line", "--price", "--saffron", "--on-saffron"];
  var t = validTheme(theme);
  if (!t) {
    names.forEach(function (n) { el.style.removeProperty(n); });
    if (root) { root.removeAttribute("data-theme"); el.style.colorScheme = ""; }
    return;
  }
  var v = themeVars(t);
  names.forEach(function (n) { el.style.setProperty(n, v.vars[n]); });
  if (root) { root.setAttribute("data-theme", "light"); el.style.colorScheme = v.dark ? "dark" : "light"; }
}

// ---------- orders, phones, pictures
export function normPhone(v) {
  var d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.indexOf("91") === 0) d = d.slice(2);
  if (d.length === 11 && d.charAt(0) === "0") d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}
export function orderCode(id) { return String(id || "").slice(-4).toUpperCase(); }
export function fmtTime(ms) { return new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }); }
export function lineTotal(lines) { return (lines || []).reduce(function (t, l) { return t + Number(l.v) * Number(l.q); }, 0); }
export function cleanTable(t) { t = String(t || "").trim(); return /^[A-Za-z0-9 -]{1,12}$/.test(t) ? t : ""; }
export function safeImg(u) { u = String(u || "").trim(); return /^(https:\/\/|data:image\/)/i.test(u) ? u : ""; }

// Reads a photo file, crops it to w x h and shrinks it until the text of the picture is at most maxChars long.
// opts.contain keeps the whole picture (for logos) instead of cropping.
export async function shrinkPhoto(file, w, h, maxChars, opts) {
  opts = opts || {};
  var bmp;
  try { bmp = await createImageBitmap(file); }
  catch (e) {
    bmp = await new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }
  var sw = bmp.width, sh = bmp.height;
  var c = document.createElement("canvas");
  c.width = w; c.height = h;
  var g = c.getContext("2d");
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, w, h);
  if (opts.contain) {
    var k = Math.min(w / sw, h / sh);
    g.drawImage(bmp, 0, 0, sw, sh, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
    if (opts.png) { var png = c.toDataURL("image/png"); if (png.length <= maxChars) return png; }
  } else {
    var r = Math.max(w / sw, h / sh), cw = w / r, ch = h / r;
    g.drawImage(bmp, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
  }
  var q = 0.8, out = c.toDataURL("image/jpeg", q);
  while (out.length > maxChars && q > 0.35) { q -= 0.1; out = c.toDataURL("image/jpeg", q); }
  return out;
}

// Loyalty expiry. `days` is the cafe's setting (0 or empty = stamps never expire).
// Stamps lapse when no stamp has been added for `days` days; the last stamp time is the doc's updatedAt.
export function stampState(d, days) {
  var n = Math.max(0, Number(d && d.stamps) || 0);
  days = Number(days) || 0;
  var at = d && d.updatedAt && d.updatedAt.toMillis ? d.updatedAt.toMillis() : 0;
  if (!days || !at || !n) return { n: n, expired: false, lost: 0, until: null };
  var until = at + days * 86400000;
  if (Date.now() > until) return { n: 0, expired: true, lost: n, until: until };
  return { n: n, expired: false, lost: 0, until: until };
}

// The combined menu: every dish in one document (restaurants/{rid}/menu/all), so a customer's menu view costs 1 read instead of one per dish.
export function menuItems(list) {
  return (list || []).map(function (it) {
    return { id: it.id, cat: it.cat, n: it.n, d: it.d || "", p: (it.p || []).map(function (x) { return { l: x.l || "", v: Number(x.v) }; }), t: it.t || "", sold: !!it.sold, pair: Array.isArray(it.pair) ? it.pair.filter(function (x) { return typeof x === "string"; }).slice(0, 2) : [], order: Number(it.order) || 0 };
  }).sort(function (a, b) { return a.order - b.order || String(a.id).localeCompare(String(b.id)); });
}

// ---------- Pro: reports, daily summary and activity log (India time, UTC+5:30)
var IST = 19800000;
export function istDate(ms) { var d = new Date(ms + IST); return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0"); }
export function istHour(ms) { return new Date(ms + IST).getUTCHours(); }
// Start (inclusive) and end (exclusive) of a day or a run of days, as milliseconds. from and to are "YYYY-MM-DD".
export function dayRange(from, to) {
  var a = Date.parse(from + "T00:00:00+05:30"), b = Date.parse((to || from) + "T00:00:00+05:30") + DAY;
  return { start: a, end: b, days: Math.round((b - a) / DAY) };
}
export function tsMs(t) { return t && t.toMillis ? t.toMillis() : (isFinite(Number(t)) ? Number(t) : 0); }
// Adds up a list of orders. Sales count paid orders only; cancelled orders are listed separately.
export function summarize(list) {
  var out = { orders: 0, paid: 0, cancelled: 0, open: 0, sales: 0, avg: 0, dishes: [], hours: [], tables: [], days: [], staff: [] };
  for (var h = 0; h < 24; h++) out.hours.push({ h: h, orders: 0, sales: 0 });
  var dish = {}, tbl = {}, day = {}, stf = {};
  (list || []).forEach(function (o) {
    var t = tsMs(o.createdAt), total = Number(o.total) || 0, st = o.status;
    if (st === "cancelled") { out.cancelled++; return; }
    out.orders++;
    var dk = istDate(t), d = day[dk] || (day[dk] = { date: dk, orders: 0, paid: 0, sales: 0, cancelled: 0 });
    d.orders++;
    if (st === "done") {
      out.paid++; out.sales += total; d.paid++; d.sales += total;
      out.hours[istHour(t)].sales += total;
      var tb = tbl[o.table || "-"] || (tbl[o.table || "-"] = { table: o.table || "-", orders: 0, sales: 0 }); tb.orders++; tb.sales += total;
      (o.items || []).filter(Boolean).forEach(function (l) { var k = l.n || "?", x = dish[k] || (dish[k] = { n: k, q: 0, sales: 0 }); x.q += Number(l.q) || 0; x.sales += (Number(l.q) || 0) * (Number(l.v) || 0); });
    } else out.open++;
    out.hours[istHour(t)].orders++;
    if (o.by) { var sx = stf[o.by] || (stf[o.by] = { by: o.by, orders: 0, sales: 0 }); sx.orders++; if (st === "done") sx.sales += total; }
  });
  (list || []).forEach(function (o) { if (o.status === "cancelled") { var dk = istDate(tsMs(o.createdAt)), d = day[dk] || (day[dk] = { date: dk, orders: 0, paid: 0, sales: 0, cancelled: 0 }); d.cancelled++; } });
  out.avg = out.paid ? Math.round(out.sales / out.paid) : 0;
  out.dishes = Object.keys(dish).map(function (k) { return dish[k]; }).sort(function (a, b) { return b.q - a.q || b.sales - a.sales; });
  out.tables = Object.keys(tbl).map(function (k) { return tbl[k]; }).sort(function (a, b) { return b.sales - a.sales; });
  out.days = Object.keys(day).sort().map(function (k) { return day[k]; });
  out.staff = Object.keys(stf).map(function (k) { return stf[k]; }).sort(function (a, b) { return b.orders - a.orders; });
  return out;
}
export function busiestHour(sum) {
  var best = null; sum.hours.forEach(function (x) { if (x.orders && (!best || x.orders > best.orders)) best = x; });
  return best;
}
export function hourLabel(h) { var a = h % 12 || 12; return a + (h < 12 ? " am" : " pm"); }
// The plain text of the daily summary (for WhatsApp).
export function summaryText(sum, cafe, label, title) {
  var L = [];
  L.push((title || "Daily summary") + " · " + label); L.push(cafe); L.push("");
  L.push("Orders: " + sum.orders + "  (paid " + sum.paid + (sum.open ? ", still open " + sum.open : "") + (sum.cancelled ? ", cancelled " + sum.cancelled : "") + ")");
  L.push("Sales: " + rupees(sum.sales)); L.push("Average bill: " + rupees(sum.avg));
  if (sum.dishes.length) { L.push(""); L.push("Top dishes"); sum.dishes.slice(0, 5).forEach(function (d, i) { L.push((i + 1) + ". " + d.n + " · " + d.q + " sold"); }); }
  var b = busiestHour(sum); if (b) { L.push(""); L.push("Busiest hour: " + hourLabel(b.h) + " to " + hourLabel((b.h + 1) % 24)); }
  return L.join("\n");
}
// One line of the activity log. entry = { by, role, act: "order" | "menu" | "staff", text }
export function logEntry(fs, entry) {
  return { at: fs.serverTimestamp(), by: String(entry.by || "").slice(0, 30), role: entry.role, act: entry.act, text: String(entry.text || "").slice(0, 140) };
}

// Pro: customers from a list of orders (grouped by mobile number). Only people who ticked "send me offers" can be messaged.
export function customersFrom(list) {
  var map = {};
  (list || []).forEach(function (o) {
    var ph = String(o.phone || ""); if (ph.length !== 10 || o.status === "cancelled") return;
    var t = tsMs(o.createdAt), c = map[ph] || (map[ph] = { phone: ph, name: "", visits: 0, spent: 0, first: t, last: t, offers: false });
    c.visits++; if (o.status === "done") c.spent += Number(o.total) || 0;
    if (t < c.first) c.first = t;
    if (t >= c.last) { c.last = t; if (o.name) c.name = o.name; }
    if (o.offers === true) c.offers = true;
  });
  return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.last - a.last; });
}
// kind: "all" (opted in), "regular" (3 or more visits), "new" (first visit in the last 30 days), "lapsed" (not seen for 14 days or more)
export function customerFilter(list, kind, now) {
  now = now == null ? Date.now() : now;
  return list.filter(function (c) {
    if (!c.offers) return false;
    if (kind === "regular") return c.visits >= 3;
    if (kind === "new") return now - c.first <= 30 * DAY;
    if (kind === "lapsed") return now - c.last >= 14 * DAY;
    return true;
  });
}


// ---------- Stage 5
// Dishes sold in a list of orders (cancelled ones are ignored). Returns the best sellers and the menu dishes nobody ordered.
export function dishInsights(orders, items) {
  var sold = {};
  (orders || []).forEach(function (o) {
    if (o.status === "cancelled") return;
    (o.items || []).filter(Boolean).forEach(function (l) { sold[l.id || l.n] = (sold[l.id || l.n] || 0) + (Number(l.q) || 0); });
  });
  var rows = (items || []).map(function (it) { return { id: it.id, n: it.n, q: sold[it.id] || sold[it.n] || 0, sold: !!it.sold }; });
  var top = rows.filter(function (r) { return r.q > 0; }).sort(function (a, b) { return b.q - a.q; });
  var slow = rows.filter(function (r) { return r.q === 0 && !r.sold; });
  return { top: top, slow: slow, orders: (orders || []).filter(function (o) { return o.status !== "cancelled"; }).length };
}
// UPI pay link: opens GPay, PhonePe or Paytm with the amount filled in. Returns "" if the UPI id looks wrong.
export function validUpi(id) { return /^[a-zA-Z0-9._-]{2,40}@[a-zA-Z0-9]{2,30}$/.test(String(id || "").trim()); }
export function upiLink(upi, name, amount, note) {
  if (!validUpi(upi)) return "";
  var a = Number(amount); if (!(a > 0)) return "";
  return "upi://pay?pa=" + encodeURIComponent(String(upi).trim()).replace("%40", "@") + "&pn=" + encodeURIComponent(String(name || "").slice(0, 40)) + "&am=" + a.toFixed(2) + "&cu=INR&tn=" + encodeURIComponent(String(note || "").slice(0, 40));
}

// Short note for the UPI payment: "Cafe name T2 WZ5D" (most UPI apps cut notes at about 50 characters)
export function upiNote(cafe, table, code, prefix) {
  var t = String(table || "").trim().replace(/^table\s*/i, ""), tail = (t ? " T" + t : "") + (code ? " " + code : ""), pre = prefix ? prefix + " " : "";
  var room = Math.max(0, 48 - pre.length - tail.length);
  return (pre + String(cafe || "").trim().slice(0, room).trim() + tail).trim();
}
