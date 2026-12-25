// Brand Boost push helper. Runs on Cloudflare (same address as the site). Only /api/* reaches this code; every other URL is served as a plain file.
// Secrets to add in Cloudflare (Settings > Variables and Secrets):  FIREBASE_SA (the service-account .json text)  and  VAPID_JWK (made once, see PUSH-SETUP.txt).
// Routes:  GET /api/vapid  -> the public push key for the browser
//          POST /api/notify {rid, kind: "order"|"call", id} -> sends a push to that cafe's staff phones (once per order or call)

const GRACE_MS = 3 * 86400000;
const ALLOW_AGE_MS = 5 * 60000; // an order or call older than this never triggers a push

// Reads a secret that was pasted by hand: fixes curly quotes, stray spaces and surrounding quotes
function readJson(raw, name) {
  if (!raw) throw new Error(name + " is missing. Add it under Settings > Variables and Secrets, then deploy again.");
  let t = String(raw).trim().replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
  if ((t[0] === "'" && t.endsWith("'"))) t = t.slice(1, -1);
  try { let v = JSON.parse(t); if (typeof v === "string") v = JSON.parse(v); return v; } catch (e) { throw new Error(name + " is not valid JSON. Paste the whole value again, from the first { to the last }."); }
}
const enc = new TextEncoder();
const b64u = (buf) => { let s = ""; new Uint8Array(buf).forEach((c) => (s += String.fromCharCode(c))); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = (s) => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const cat = (...a) => { const n = a.reduce((t, x) => t + x.length, 0), o = new Uint8Array(n); let p = 0; a.forEach((x) => { o.set(x, p); p += x.length; }); return o; };

// ---------- Web Push encryption (RFC 8291, aes128gcm) and VAPID (RFC 8292)
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}
export async function encryptPayload(text, uaPublicB64, authB64, fixed) {
  const ua = unb64u(uaPublicB64), auth = unb64u(authB64);
  const salt = fixed && fixed.salt ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  let eph;
  if (fixed && fixed.privateJwk) {
    const priv = await crypto.subtle.importKey("jwk", fixed.privateJwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    eph = { privateKey: priv };
    const pubJwk = { kty: "EC", crv: "P-256", x: fixed.privateJwk.x, y: fixed.privateJwk.y };
    eph.publicKey = await crypto.subtle.importKey("jwk", pubJwk, { name: "ECDH", namedCurve: "P-256" }, true, []);
  } else eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(enc.encode("WebPush: info\0"), ua, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(enc.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);
  return cat(salt, rs, new Uint8Array([65]), asPub, body);
}
async function vapidHeader(endpoint, jwk, now) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://bb-menu.brandbooststudio.workers.dev" })));
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + claims));
  const pub = b64u(cat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y)));
  return "vapid t=" + head + "." + claims + "." + b64u(sig) + ", k=" + pub;
}
export function vapidPublic(jwk) { return b64u(cat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y))); }

// ---------- Firestore over REST, using the service account (this bypasses the rules, so it is only used for what is checked below)
let tokenCache = { t: "", exp: 0 };
async function googleToken(sa, now) {
  if (tokenCache.t && tokenCache.exp > now + 60000) return tokenCache.t;
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", unb64u(pem.replace(/\+/g, "-").replace(/\//g, "_")), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const head = b64u(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const iat = Math.floor(now / 1000);
  const claims = b64u(enc.encode(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600 })));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + claims));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + claims + "." + b64u(sig) });
  const j = await r.json();
  if (!j.access_token) throw new Error("token");
  tokenCache = { t: j.access_token, exp: now + (j.expires_in || 3600) * 1000 };
  return tokenCache.t;
}
const val = (f) => { if (!f) return undefined; if ("stringValue" in f) return f.stringValue; if ("booleanValue" in f) return f.booleanValue; if ("integerValue" in f) return Number(f.integerValue); if ("doubleValue" in f) return f.doubleValue; if ("timestampValue" in f) return Date.parse(f.timestampValue); if ("mapValue" in f) return fields(f.mapValue.fields); return undefined; };
const fields = (f) => { const o = {}; Object.keys(f || {}).forEach((k) => (o[k] = val(f[k]))); return o; };

function api(env, now) {
  const sa = readJson(env.FIREBASE_SA, "FIREBASE_SA"), base = "https://firestore.googleapis.com/v1/projects/" + sa.project_id + "/databases/(default)/documents/";
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { Authorization: "Bearer " + (await googleToken(sa, now)), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("firestore " + r.status);
    return method === "DELETE" ? {} : r.json();
  };
  return {
    get: async (path) => { const d = await call("GET", path); return d ? fields(d.fields) : null; },
    list: async (path) => { const d = await call("GET", path + "?pageSize=60"); return ((d && d.documents) || []).map((x) => Object.assign(fields(x.fields), { _id: x.name.split("/").pop() })); },
    markPushed: (path, field) => call("PATCH", path + "?updateMask.fieldPaths=" + (field || "pushed"), { fields: { [field || "pushed"]: { booleanValue: true } } }),
    del: (path) => call("DELETE", path)
  };
}

export function proOn(rest, now) {
  if (!rest || (rest.tier !== "premium" && !(rest.sub && rest.sub.tier === "premium"))) return false;
  const p = rest.pro; return !!(p && Number(p.paidUntil) + GRACE_MS > now);
}
function tableMatch(sub, table) {
  const list = String(sub.tables || "").split(/[,\s]+/).filter(Boolean).map((t) => t.toLowerCase());
  if (!list.length) return true;
  const t = String(table || "").toLowerCase().replace(/^table\s*/, "").trim();
  return list.indexOf(t) >= 0;
}

export async function notify(env, body, now) {
  const rid = String(body.rid || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40), kind = body.kind === "call" ? "call" : "order", id = String(body.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  if (!rid || !id) return { sent: 0, why: "bad" };
  const fb = api(env, now), path = "restaurants/" + rid + "/" + (kind === "call" ? "calls" : "orders") + "/" + id;
  const rest = await fb.get("restaurants/" + rid);
  if (!proOn(rest, now)) return { sent: 0, why: "not pro" };
  const doc = await fb.get(path);
  if (!doc || doc.pushed) return { sent: 0, why: doc ? "already" : "missing" };
  if (!doc.createdAt || now - doc.createdAt > ALLOW_AGE_MS || doc.status !== "new") return { sent: 0, why: "stale" };
  await fb.markPushed(path);
  const jwk = readJson(env.VAPID_JWK, "VAPID_JWK"), subs = await fb.list("restaurants/" + rid + "/push");
  const title = kind === "call" ? (doc.kind === "bill" ? (doc.table || "A table") + " wants the bill" : (doc.table || "A table") + " needs a waiter") : "New order" + (doc.table ? " · " + doc.table : "");
  const text = kind === "call" ? "Tap to open the POS" : ((doc.total ? "₹" + doc.total : "") + " · tap to open the POS").replace(/^ · /, "");
  const payload = JSON.stringify({ title, body: text, tag: kind + id, url: "pos.html?r=" + rid });
  let sent = 0;
  for (const s of subs) {
    if (kind === "call" && s.role === "kitchen") continue;
    if (s.role === "waiter" && !tableMatch(s, doc.table)) continue;
    if (!s.endpoint || !s.p256dh || !s.auth) continue;
    try {
      const r = await fetch(s.endpoint, { method: "POST", headers: { Authorization: await vapidHeader(s.endpoint, jwk, now), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "300", Urgency: "high" }, body: await encryptPayload(payload, s.p256dh, s.auth) });
      if (r.status === 404 || r.status === 410) await fb.del("restaurants/" + rid + "/push/" + s._id); else if (r.ok) sent++;
    } catch (e) {}
  }
  return { sent };
}

// Tells the customer who asked ("Tell me when it is ready") that the order is ready. Called by the POS after it marks the order ready; checked against the database.
export async function readyPush(env, body, now) {
  const rid = String(body.rid || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40), id = String(body.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  if (!rid || !id) return { sent: 0, why: "bad" };
  const fb = api(env, now), op = "restaurants/" + rid + "/orders/" + id;
  const rest = await fb.get("restaurants/" + rid);
  if (!proOn(rest, now)) return { sent: 0, why: "not pro" };
  const o = await fb.get(op);
  if (!o || o.status !== "ready" || o.readyPushed) return { sent: 0, why: o ? "not ready or already sent" : "missing" };
  if (!o.createdAt || now - o.createdAt > 12 * 3600000) return { sent: 0, why: "stale" };
  const s = await fb.get("restaurants/" + rid + "/orderpush/" + id);
  if (!s || !s.endpoint) return { sent: 0, why: "no subscription" };
  await fb.markPushed(op, "readyPushed");
  const payload = JSON.stringify({ title: "Your order is ready", body: "#" + id.slice(-4).toUpperCase() + (o.table ? " · " + o.table : "") + " · " + ((rest && rest.name) || "our cafe") + "\nMenu by Brand Boost Studio", tag: "ready" + id, url: "index.html?r=" + rid + (o.table ? "&t=" + encodeURIComponent(o.table.replace(/^Table\s*/i, "")) : "") });
  let sent = 0;
  try {
    const r = await fetch(s.endpoint, { method: "POST", headers: { Authorization: await vapidHeader(s.endpoint, readJson(env.VAPID_JWK, "VAPID_JWK"), now), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "600", Urgency: "high" }, body: await encryptPayload(payload, s.p256dh, s.auth) });
    if (r.ok) sent = 1;
  } catch (e) {}
  try { await fb.del("restaurants/" + rid + "/orderpush/" + id); } catch (e) {}
  return { sent };
}
// Sends one test push to one saved phone (the id is a long hash only that phone knows)
export async function testPush(env, body, now) {
  const rid = String(body.rid || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40), pid = String(body.pid || "").replace(/[^a-f0-9]/g, "").slice(0, 64);
  if (!rid || !pid) return { sent: 0, why: "bad" };
  const fb = api(env, now), s = await fb.get("restaurants/" + rid + "/push/" + pid);
  if (!s || !s.endpoint) return { sent: 0, why: "unknown phone" };
  const payload = JSON.stringify({ title: "Test alert", body: "Sent at " + new Date(now + 19800000).toISOString().slice(11, 19) + " (India time)", tag: "test", url: "pos.html?r=" + rid });
  const r = await fetch(s.endpoint, { method: "POST", headers: { Authorization: await vapidHeader(s.endpoint, readJson(env.VAPID_JWK, "VAPID_JWK"), now), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "120", Urgency: "high" }, body: await encryptPayload(payload, s.p256dh, s.auth) });
  if (r.status === 404 || r.status === 410) await fb.del("restaurants/" + rid + "/push/" + pid);
  return { sent: r.ok ? 1 : 0, status: r.status };
}
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store" };
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: Object.assign({ "Content-Type": "application/json" }, CORS) });

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!u.pathname.startsWith("/api/")) return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
    try {
      if (u.pathname === "/api/vapid" && req.method === "GET") return json({ key: vapidPublic(readJson(env.VAPID_JWK, "VAPID_JWK")) });
      if (u.pathname === "/api/ready" && req.method === "POST") {
        let b; try { b = await req.json(); } catch (e) { return json({ error: "bad" }, 400); }
        return json(await readyPush(env, b, Date.now()));
      }
      if (u.pathname === "/api/test" && req.method === "POST") {
        let b; try { b = await req.json(); } catch (e) { return json({ error: "bad" }, 400); }
        return json(await testPush(env, b, Date.now()));
      }
      if (u.pathname === "/api/notify" && req.method === "POST") {
        let b; try { b = await req.json(); } catch (e) { return json({ error: "bad" }, 400); }
        return json(await notify(env, b, Date.now()));
      }
    } catch (e) { return json({ error: "server", why: String(e && e.message || e).slice(0, 160) }, 500); }
    return json({ error: "not found" }, 404);
  }
};
