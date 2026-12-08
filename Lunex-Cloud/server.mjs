import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, 'data');
const envPath = path.join(root, '.env');
try {
  for (const line of (await fs.readFile(envPath, 'utf8')).split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}

const sessions = new Map();
// Sitzungen dauerhaft speichern (Login bleibt nach Neustart/Sitzungsablauf bestehen,
// bis Discord die Verbindung kappt oder der Nutzer sich ausloggt).
const sessionsFile = path.join(dataDir, 'sessions.json');
async function persistSessions() {
  const obj = {};
  for (const [id, s] of sessions) obj[id] = s;
  try { await fs.writeFile(sessionsFile, JSON.stringify(obj), { encoding: 'utf8', mode: 0o600 }); } catch {}
}
try {
  const raw = JSON.parse(await fs.readFile(sessionsFile, 'utf8'));
  const now = Date.now();
  for (const [id, s] of Object.entries(raw || {})) {
    if (s && s.sessionExpiresAt > now) sessions.set(id, s);
  }
} catch {}
function destroySession(session) {
  for (const [id, s] of sessions) {
    if (s === session) { sessions.delete(id); persistSessions(); return; }
  }
}
const pendingStates = new Map();
const rateWindows = new Map();
const ADMIN_IDS = new Set(String(process.env.ADMIN_DISCORD_IDS || '1322191083303731201').split(',').map(s => s.trim()).filter(Boolean));
let dynamicAdminIds = new Set();
async function loadDynamicAdminIds() {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(dataDir, 'admin-ids.json'), 'utf8'));
    dynamicAdminIds = new Set((Array.isArray(raw.ids) ? raw.ids : []).map(String).filter(id => /^\d{5,25}$/.test(id)));
  } catch { dynamicAdminIds = new Set(); }
}
loadDynamicAdminIds();
setInterval(loadDynamicAdminIds, 60_000).unref();
function isAdmin(session) {
  const id = String(session?.user?.id || '');
  return Boolean(id && (ADMIN_IDS.has(id) || dynamicAdminIds.has(id)));
}
const port = Number(process.env.PORT || 3210);
const production = process.env.NODE_ENV === 'production';
const cookieSecure = production ? '; Secure' : '';
const sessionMaxAge = 30 * 24 * 60 * 60; // 30 Tage – Login bleibt bestehen
const maxSessions = 10_000;
const sessionCookieName = production ? '__Host-lunex_session' : 'lunex_session';
const stateCookieName = production ? '__Host-lunex_oauth_state' : 'lunex_oauth_state';
const bodyLimit = 1_000_000;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT muss eine gültige Portnummer zwischen 1 und 65535 sein.');
const publicFiles = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/demo.html', 'demo.html'],
  ['/vorschau-serverauswahl.html', 'vorschau-serverauswahl.html'],
  ['/vorschau-serverauswahl.js', 'vorschau-serverauswahl.js'],
  ['/vorschau-dashboard.html', 'vorschau-dashboard.html'],
  ['/vorschau-dashboard.js', 'vorschau-dashboard.js'],
  ['/app.css', 'app.css'],
  ['/app.js', 'app.js'],
  ['/icons.js', 'icons.js'],
  ['/lunex-cloud.png', 'lunex-cloud.png'],
  ['/legal/impressum.html', 'legal/impressum.html'],
  ['/legal/datenschutz.html', 'legal/datenschutz.html']
]);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png'
};
const random = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

function applySecurityHeaders(res) {
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self' https://discord.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://cdn.discordapp.com",
    "font-src 'self' data:",
    "connect-src 'self'"
  ];
  if (production) csp.push('upgrade-insecure-requests');
  res.setHeader('Content-Security-Policy', csp.join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Origin-Agent-Cluster', '?1');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  if (production && process.env.PUBLIC_ORIGIN?.startsWith('https://')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
}

function readCookies(req) {
  const cookies = Object.create(null);
  for (const item of (req.headers.cookie || '').split(';')) {
    const i = item.indexOf('=');
    if (i < 1) continue;
    const key = item.slice(0, i).trim();
    const value = item.slice(i + 1).trim();
    if (/^[A-Za-z0-9_-]{1,80}$/.test(key)) cookies[key] = value;
  }
  return cookies;
}

function sendJson(res, status, value, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(value));
}

function sendError(res, status, message, extraHeaders = {}) {
  return sendJson(res, status, { error: message }, extraHeaders);
}

function pruneState() {
  const now = Date.now();
  let sessionRemoved = false;
  for (const [id, session] of sessions) {
    if (session.sessionExpiresAt <= now) { sessions.delete(id); sessionRemoved = true; }
  }
  if (sessionRemoved) persistSessions();
  for (const [state, createdAt] of pendingStates) {
    if (now - createdAt > 5 * 60_000) pendingStates.delete(state);
  }
  for (const [key, bucket] of rateWindows) {
    if (now - bucket.startedAt > bucket.windowMs) rateWindows.delete(key);
  }
}

function clientAddress(req) {
  if (process.env.TRUST_PROXY === 'true' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded.length > 0 && forwarded.length <= 64 && /^[0-9a-fA-F:.]+$/.test(forwarded)) return forwarded;
  }
  return req.socket.remoteAddress || 'unknown';
}

function allowRate(req, res, purpose, max, windowMs) {
  const now = Date.now();
  if (rateWindows.size > 5000) pruneState();
  const key = `${purpose}:${clientAddress(req)}`;
  if (rateWindows.size >= 25_000 && !rateWindows.has(key)) {
    sendError(res, 503, 'Anfragedienst ist gerade ausgelastet. Bitte später erneut versuchen.');
    return false;
  }
  let bucket = rateWindows.get(key);
  if (!bucket || now - bucket.startedAt >= windowMs) {
    bucket = { startedAt: now, count: 0, windowMs };
    rateWindows.set(key, bucket);
  }
  if (bucket.count >= max) {
    const retryAfter = Math.max(1, Math.ceil((windowMs - (now - bucket.startedAt)) / 1000));
    sendError(res, 429, 'Zu viele Anfragen. Bitte später erneut versuchen.', { 'retry-after': String(retryAfter) });
    return false;
  }
  bucket.count++;
  return true;
}

function sessionFor(req) {
  pruneState();
  const id = readCookies(req)[sessionCookieName];
  return id ? sessions.get(id) || null : null;
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      req.resume();
      reject(Object.assign(new Error('Content-Type application/json erforderlich.'), { status: 415 }));
      return;
    }
    const length = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(length) && length > bodyLimit) {
      req.resume();
      reject(Object.assign(new Error('Anfrage zu groß.'), { status: 413 }));
      return;
    }
    let data = '';
    let settled = false;
    req.on('data', chunk => {
      if (settled) return;
      data += chunk;
      if (Buffer.byteLength(data) > bodyLimit) {
        settled = true;
        data = '';
        req.resume();
        reject(Object.assign(new Error('Anfrage zu groß.'), { status: 413 }));
      }
    });
    req.on('end', () => {
      if (settled) return;
      try {
        resolve(JSON.parse(data || '{}'));
      } catch {
        reject(Object.assign(new Error('Ungültiges JSON.'), { status: 400 }));
      }
    });
    req.on('error', error => {
      if (!settled) reject(error);
    });
  });
}

function validConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  let nodes = 0;
  function inspect(item, depth) {
    if (++nodes > 50_000 || depth > 32) return false;
    if (typeof item === 'string') return item.length <= 200_000;
    if (item === null || typeof item !== 'object') return true;
    const keys = Object.keys(item);
    if (keys.length > 10_000 || keys.some(key => ['__proto__', 'prototype', 'constructor'].includes(key))) return false;
    return keys.every(key => inspect(item[key], depth + 1));
  }
  return inspect(value, 0);
}

function oauthConfiguration() {
  const { DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret, DISCORD_REDIRECT_URI: redirectUri } = process.env;
  if (!clientId || !clientSecret || !redirectUri) return null;
  if (!/^\d{17,20}$/.test(clientId) || /put-your|placeholder|example/i.test(clientSecret)) return null;
  try {
    const redirect = new URL(redirectUri);
    if (!['https:', 'http:'].includes(redirect.protocol) || redirect.pathname !== '/auth/callback' || redirect.username || redirect.password || redirect.search || redirect.hash) return null;
    if (production) {
      const publicOrigin = new URL(process.env.PUBLIC_ORIGIN || '');
      if (publicOrigin.protocol !== 'https:' || publicOrigin.pathname !== '/' || publicOrigin.search || publicOrigin.hash || redirect.protocol !== 'https:' || redirect.origin !== publicOrigin.origin) return null;
    }
    return { clientId, clientSecret, redirectUri, redirect };
  } catch {
    return null;
  }
}

function oauthConfigured() {
  return Boolean(oauthConfiguration());
}

function allowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin || origin === 'null') return false;
  const known = new Set([
    process.env.PUBLIC_ORIGIN,
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`
  ].filter(Boolean));
  if (production) return Boolean(process.env.PUBLIC_ORIGIN && origin === process.env.PUBLIC_ORIGIN);
  return known.has(origin);
}

async function discordRequest(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
}

async function discordFetch(url, token) {
  const response = await discordRequest(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  if (!response.ok) { const err = new Error(`Discord API antwortete mit ${response.status}`); err.status = response.status; throw err; }
  return response.json();
}

// ---------------------------------------------------------------
// LUNEX-BOT BRIDGE: Installationsstatus + Einladungslink
// Fragt die Bot-API serverseitig ab (API-Key verlässt den Server nie).
// ---------------------------------------------------------------
let botGuildCache = { at: 0, ids: new Set() };
async function botGuildIds() {
  if (Date.now() - botGuildCache.at < 60_000) return botGuildCache.ids;
  try {
    const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
    const key = process.env.LUNEX_API_KEY || '';
    if (!key) return botGuildCache.ids;
    const response = await discordRequest(`${api}/api/lunex/guilds`, {
      headers: { 'x-lunex-api-key': key, accept: 'application/json' }
    });
    if (response.ok) {
      const data = await response.json();
      const list = Array.isArray(data?.guilds) ? data.guilds : [];
      botGuildCache = { at: Date.now(), ids: new Set(list.map(g => String(g.id))) };
    }
  } catch { /* Bot-API nicht erreichbar: Status bleibt "unbekannt" */ }
  return botGuildCache.ids;
}

async function guildsFor(session) {
  if (session.expiresAt && session.expiresAt < Date.now() + 60_000) {
    if (!session.refreshToken) throw new Error('Discord-Anmeldung abgelaufen. Bitte erneut anmelden.');
    const oauth = oauthConfiguration();
    if (!oauth) throw new Error('Discord-OAuth ist nicht verfügbar.');
    const form = new URLSearchParams({
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken
    });
    const refreshed = await discordRequest('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form
    });
    if (!refreshed.ok) {
      // Discord hat die App-Verbindung widerrufen (z. B. unter „Verbundene Geräte“ entfernt)
      destroySession(session);
      throw new Error('Discord-Verbindung wurde getrennt. Bitte erneut anmelden.');
    }
    const token = await refreshed.json();
    session.accessToken = token.access_token;
    session.refreshToken = token.refresh_token || session.refreshToken;
    session.expiresAt = Date.now() + token.expires_in * 1000;
  }
  if (!Array.isArray(session.guilds) || !session.guildsFetchedAt || session.guildsFetchedAt < Date.now() - 60_000) {
    try {
      session.guilds = await discordFetch('https://discord.com/api/v10/users/@me/guilds', session.accessToken);
    } catch (e) {
      // 401 = Token ungültig (Verbindung zu Discord gekappt) -> Session vernichten
      if (e.status === 401 || e.status === 403) destroySession(session);
      throw e;
    }
    session.guildsFetchedAt = Date.now();
  }
  const botIds = await botGuildIds();
  const inviteClientId = oauthConfiguration()?.clientId || process.env.DISCORD_CLIENT_ID || '';
  return session.guilds.map(guild => ({
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    owner: Boolean(guild.owner),
    canManage: Boolean(guild.owner) || (BigInt(guild.permissions || '0') & (8n | 32n)) !== 0n,
    botInstalled: botIds.has(String(guild.id)),
    inviteUrl: `https://discord.com/oauth2/authorize?client_id=${inviteClientId}&permissions=8&scope=bot%20applications.commands&integration_type=0&guild_id=${guild.id}&disable_guild_select=false`
  }));
}

async function requireGuild(req, guildId) {
  const session = sessionFor(req);
  if (!session) return { error: 'Bitte zuerst mit Discord anmelden.', status: 401 };
  if (!/^\d{17,20}$/.test(guildId)) return { error: 'Ungültige Server-ID.', status: 400 };
  let guilds;
  try {
    guilds = await guildsFor(session);
  } catch {
    return { error: 'Discord konnte die Serverliste gerade nicht laden. Bitte erneut anmelden.', status: 502 };
  }
  const guild = guilds.find(item => item.id === guildId && item.canManage);
  if (!guild) return { error: 'Für diesen Server fehlt die Berechtigung „Server verwalten“.', status: 403 };
  return { session, guild };
}

async function writeConfig(file, value) {
  await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
  await fs.chmod(dataDir, 0o700).catch(() => {});
  const temporary = `${file}.${random(8)}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function handle(req, res) {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  } catch {
    return sendError(res, 400, 'Ungültige Anfrage.');
  }

  if (req.method === 'GET' && url.pathname === '/auth/discord') {
    if (!allowRate(req, res, 'oauth-start', 12, 10 * 60_000)) return;
    const oauth = oauthConfiguration();
    if (!oauth) return sendError(res, 503, 'Discord-OAuth ist nicht eingerichtet oder die Produktions-URL ist unsicher.');
    pruneState();
    if (pendingStates.size >= 5000) return sendError(res, 503, 'Anmeldung ist gerade ausgelastet. Bitte später erneut versuchen.');
    const state = random(24);
    pendingStates.set(state, Date.now());
    const query = new URLSearchParams({
      client_id: oauth.clientId,
      redirect_uri: oauth.redirectUri,
      response_type: 'code',
      scope: 'identify guilds',
      state,
      prompt: 'consent'
    });
    res.writeHead(302, {
      location: `https://discord.com/oauth2/authorize?${query}`,
      'set-cookie': `${stateCookieName}=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=300${cookieSecure}`
    });
    return res.end();
  }

  if (req.method === 'GET' && url.pathname === '/auth/callback') {
    if (!allowRate(req, res, 'oauth-callback', 30, 10 * 60_000)) return;
    const oauth = oauthConfiguration();
    const { code, state, error } = Object.fromEntries(url.searchParams);
    const cookies = readCookies(req);
    if (!oauth || error || !code || !state || !safeEqual(cookies[stateCookieName], state) || !pendingStates.has(state)) {
      return sendError(res, 400, 'Discord-Anmeldung abgebrochen oder ungültig. Bitte erneut versuchen.');
    }
    pendingStates.delete(state);
    pruneState();
    if (sessions.size >= maxSessions) return sendError(res, 503, 'Zu viele aktive Sitzungen. Bitte später erneut versuchen.');
    try {
      const form = new URLSearchParams({
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: oauth.redirectUri
      });
      const tokenResponse = await discordRequest('https://discord.com/api/v10/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form
      });
      if (!tokenResponse.ok) throw new Error('Discord-OAuth-Tokenaustausch fehlgeschlagen.');
      const token = await tokenResponse.json();
      const user = await discordFetch('https://discord.com/api/v10/users/@me', token.access_token);
      const sessionId = random();
      sessions.set(sessionId, {
        user: { id: user.id, username: user.global_name || user.username, avatar: user.avatar },
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        expiresAt: Date.now() + token.expires_in * 1000,
        sessionExpiresAt: Date.now() + sessionMaxAge * 1000
      });
      persistSessions();
      res.writeHead(302, {
        location: '/',
        'set-cookie': [
          `${sessionCookieName}=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionMaxAge}${cookieSecure}`,
          `${stateCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${cookieSecure}`
        ]
      });
      return res.end();
    } catch {
      return sendError(res, 502, 'Discord-Anmeldung fehlgeschlagen. Bitte später erneut versuchen.');
    }
  }

  if (req.method === 'POST' && url.pathname === '/auth/logout') {
    if (!allowedOrigin(req)) return sendError(res, 403, 'Ungültiger Origin.');
    const cookies = readCookies(req);
    if (cookies[sessionCookieName]) { sessions.delete(cookies[sessionCookieName]); persistSessions(); }
    res.writeHead(204, {
      'set-cookie': `${sessionCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${cookieSecure}`
    });
    return res.end();
  }

  if (req.method === 'GET' && url.pathname === '/api/session') {
    const session = sessionFor(req);
    return sendJson(res, 200, { authenticated: Boolean(session), user: session?.user || null, oauthConfigured: oauthConfigured(), isAdmin: session ? isAdmin(session) : false });
  }

  // ---------------------------------------------------------------
  // ADMIN-API (nur eingetragene Discord-IDs)
  // ---------------------------------------------------------------
  async function readStore(name, fallback) {
    try { return JSON.parse(await fs.readFile(path.join(dataDir, name), 'utf8')); } catch { return fallback; }
  }
  async function writeStore(name, value) {
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    await writeConfig(path.join(dataDir, name), value);
  }

  if (url.pathname.startsWith('/api/admin/') || url.pathname === '/api/voucher/redeem' || url.pathname === '/api/me/premium') {
    const session = sessionFor(req);
    if (!session) return sendError(res, 401, 'Bitte zuerst anmelden.');
    const isVoucher = url.pathname === '/api/voucher/redeem' || url.pathname === '/api/me/premium';
    if (!isVoucher && !isAdmin(session)) return sendError(res, 403, 'Admin-Zugriff verweigert.');
    if (!allowRate(req, res, 'admin-api', isVoucher ? 20 : 60, 60_000)) return;

    // Nutzer: eigenen Premium-Status abfragen
    if (req.method === 'GET' && url.pathname === '/api/me/premium') {
      const premium = await readStore('premium.json', {});
      const p = premium[String(session.user.id)];
      return sendJson(res, 200, { premium: p && p.expiresAt > Date.now() ? { days: p.days, expiresAt: p.expiresAt } : null });
    }

    // Nutzer: Code einlösen
    if (req.method === 'POST' && url.pathname === '/api/voucher/redeem') {
      try {
        const body = await readJson(req);
        const code = String(body.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9-]{6,40}$/.test(code)) return sendError(res, 400, 'Ungültiges Code-Format (XXXX-XXXX-…).');
        const store = await readStore('codes.json', { codes: {} });
        const entry = store.codes[code];
        if (!entry) return sendError(res, 404, 'Code nicht gefunden.');
        if (entry.maxUses && (entry.uses || 0) >= entry.maxUses) return sendError(res, 410, 'Code wurde bereits eingelöst.');
        const premium = await readStore('premium.json', {});
        const uid = String(session.user.id);
        const now = Date.now();
        const existing = premium[uid] && premium[uid].expiresAt > now ? premium[uid].expiresAt : now;
        const days = Number(entry.days) || 30;
        premium[uid] = { days: Math.round((existing - now) / 86400000) + days, expiresAt: existing + days * 86400000, source: code, updatedAt: now };
        entry.uses = (entry.uses || 0) + 1;
        entry.lastUsedBy = uid;
        await writeStore('codes.json', store);
        await writeStore('premium.json', premium);
        return sendJson(res, 200, { ok: true, days, expiresAt: premium[uid].expiresAt });
      } catch (e) {
        return sendError(res, e.status || 500, e.status ? e.message : 'Code konnte nicht eingelöst werden.');
      }
    }

    // Admin: Übersicht
    if (req.method === 'GET' && url.pathname === '/api/admin/overview') {
      const [codes, premium, settings] = await Promise.all([
        readStore('codes.json', { codes: {} }),
        readStore('premium.json', {}),
        readStore('admin-settings.json', {})
      ]);
      const botIds = await botGuildIds();
      return sendJson(res, 200, {
        stats: {
          botGuilds: botIds.size,
          activeSessions: sessions.size,
          codes: Object.keys(codes.codes || {}).length,
          premiumUsers: Object.values(premium).filter(p => p.expiresAt > Date.now()).length,
          uptimeSec: Math.floor(process.uptime())
        },
        adminIds: [...ADMIN_IDS, ...dynamicAdminIds]
      });
    }

    // Admin: Admin-IDs verwalten (zusätzlich zu ADMIN_DISCORD_IDS)
    if (url.pathname === '/api/admin/admins') {
      if (req.method === 'GET') {
        return sendJson(res, 200, { ids: [...ADMIN_IDS, ...dynamicAdminIds], envIds: [...ADMIN_IDS], dynamicIds: [...dynamicAdminIds] });
      }
      if (req.method === 'POST') {
        try {
          const body = await readJson(req);
          const id = String(body.id || '').trim();
          if (!/^\d{5,25}$/.test(id)) return sendError(res, 400, 'Ungültige Discord-ID.');
          dynamicAdminIds.add(id);
          await writeStore('admin-ids.json', { ids: [...dynamicAdminIds] });
          return sendJson(res, 200, { ok: true, ids: [...ADMIN_IDS, ...dynamicAdminIds] });
        } catch (e) { return sendError(res, e.status || 400, 'Admin konnte nicht hinzugefügt werden.'); }
      }
      if (req.method === 'DELETE') {
        try {
          const body = await readJson(req);
          const id = String(body.id || '').trim();
          dynamicAdminIds.delete(id);
          await writeStore('admin-ids.json', { ids: [...dynamicAdminIds] });
          return sendJson(res, 200, { ok: true, ids: [...ADMIN_IDS, ...dynamicAdminIds] });
        } catch (e) { return sendError(res, e.status || 400, 'Admin konnte nicht entfernt werden.'); }
      }
    }

    // Admin: Globale Einstellungen (Modul-Sperren etc.)
    if (url.pathname === '/api/admin/settings') {
      if (req.method === 'GET') return sendJson(res, 200, { settings: await readStore('admin-settings.json', {}) });
      if (req.method === 'PUT') {
        try {
          const body = await readJson(req);
          await writeStore('admin-settings.json', body.settings && typeof body.settings === 'object' ? body.settings : {});
          return sendJson(res, 200, { saved: true });
        } catch (e) { return sendError(res, e.status || 400, 'Einstellungen konnten nicht gespeichert werden.'); }
      }
    }

    // Admin: Premium vergeben
    if (req.method === 'POST' && url.pathname === '/api/admin/premium') {
      try {
        const body = await readJson(req);
        const target = String(body.userId || body.guildId || '').trim();
        const days = Math.min(Math.max(parseInt(body.days, 10) || 30, 1), 3650);
        if (!/^\d{5,25}$/.test(target)) return sendError(res, 400, 'Ungültige Discord-ID.');
        const premium = await readStore('premium.json', {});
        const now = Date.now();
        const key = body.guildId ? `guild:${target}` : String(target);
        const existing = premium[key] && premium[key].expiresAt > now ? premium[key].expiresAt : now;
        premium[key] = { days: Math.round((existing - now) / 86400000) + days, expiresAt: existing + days * 86400000, source: 'admin', note: String(body.note || '').slice(0, 200), updatedAt: now };
        await writeStore('premium.json', premium);
        return sendJson(res, 200, { ok: true, key, expiresAt: premium[key].expiresAt });
      } catch (e) { return sendError(res, e.status || 400, 'Premium konnte nicht vergeben werden.'); }
    }

    // Admin: Codes verwalten
    if (url.pathname === '/api/admin/codes') {
      if (req.method === 'GET') {
        const store = await readStore('codes.json', { codes: {} });
        return sendJson(res, 200, { codes: Object.entries(store.codes || {}).map(([code, c]) => ({ code, ...c })) });
      }
      if (req.method === 'POST') {
        try {
          const body = await readJson(req);
          const days = Math.min(Math.max(parseInt(body.days, 10) || 30, 1), 3650);
          const maxUses = Math.min(Math.max(parseInt(body.maxUses, 10) || 1, 1), 10000);
          const count = Math.min(Math.max(parseInt(body.count, 10) || 1, 1), 50);
          const store = await readStore('codes.json', { codes: {} });
          const created = [];
          for (let i = 0; i < count; i++) {
            const code = `LUNEX-${crypto.randomBytes(4).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
            store.codes[code] = { days, maxUses, uses: 0, note: String(body.note || '').slice(0, 200), createdAt: Date.now(), createdBy: session.user.id };
            created.push(code);
          }
          await writeStore('codes.json', store);
          return sendJson(res, 200, { ok: true, codes: created });
        } catch (e) { return sendError(res, e.status || 400, 'Codes konnten nicht erstellt werden.'); }
      }
      if (req.method === 'DELETE') {
        try {
          const body = await readJson(req);
          const code = String(body.code || '').trim().toUpperCase();
          const store = await readStore('codes.json', { codes: {} });
          if (!store.codes[code]) return sendError(res, 404, 'Code nicht gefunden.');
          delete store.codes[code];
          await writeStore('codes.json', store);
          return sendJson(res, 200, { deleted: true });
        } catch (e) { return sendError(res, e.status || 400, 'Code konnte nicht gelöscht werden.'); }
      }
    }

    return sendError(res, 404, 'Nicht gefunden.');
  }

  if (req.method === 'GET' && url.pathname === '/api/guilds') {
    if (!allowRate(req, res, 'guild-list', 60, 60_000)) return;
    const session = sessionFor(req);
    if (!session) return sendError(res, 401, 'Bitte zuerst anmelden.');
    try {
      return sendJson(res, 200, { guilds: await guildsFor(session) });
    } catch {
      return sendError(res, 502, 'Serverliste konnte nicht geladen werden. Bitte erneut anmelden.');
    }
  }

  // POST /api/guilds/:id/bot/tickets-panel – Ticket-Panels im Discord-Kanal posten
  const tPanelMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/tickets-panel$/);
  if (tPanelMatch && req.method === 'POST') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, tPanelMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await fetch(`${api}/api/lunex/guilds/${tPanelMatch[1]}/tickets/panel`, {
        method: 'POST',
        headers: { 'x-lunex-api-key': key, 'content-type': 'application/json' },
        body: '{}'
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // GET /api/guilds/:id/bot/teamlist-counts?roles=… – Mitgliederzahlen für Vorschau
  const tlCountMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/teamlist-counts$/);
  if (tlCountMatch && req.method === 'GET') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, tlCountMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await fetch(`${api}/api/lunex/guilds/${tlCountMatch[1]}/teamlist/counts${url.search}`, {
        headers: { 'x-lunex-api-key': key, accept: 'application/json' }
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // POST /api/guilds/:id/bot/teamlist/(publish|delete) – Teamlist senden/löschen
  const tlActionMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/teamlist\/(publish|delete)$/);
  if (tlActionMatch && req.method === 'POST') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, tlActionMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await fetch(`${api}/api/lunex/guilds/${tlActionMatch[1]}/teamlist/${tlActionMatch[2]}`, {
        method: 'POST',
        headers: { 'x-lunex-api-key': key, 'content-type': 'application/json' },
        body: '{}'
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // POST /api/guilds/:id/bot/verify-panel/(publish|delete) – Verify-Panel senden/löschen
  const vpActionMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/verify-panel\/(publish|delete)$/);
  if (vpActionMatch && req.method === 'POST') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, vpActionMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await fetch(`${api}/api/lunex/guilds/${vpActionMatch[1]}/verify-panel/${vpActionMatch[2]}`, {
        method: 'POST',
        headers: { 'x-lunex-api-key': key, 'content-type': 'application/json' },
        body: '{}'
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // GET /api/guilds/:id/bot/form-panel-status?form=N – Formular-Panel-Status
  const fpStatusMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/form-panel-status$/);
  if (fpStatusMatch && req.method === 'GET') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, fpStatusMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await fetch(`${api}/api/lunex/guilds/${fpStatusMatch[1]}/form-panel${url.search}`, {
        headers: { 'x-lunex-api-key': key, accept: 'application/json' }
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // POST /api/guilds/:id/bot/form-panel/(publish|delete) – Formular-Panel senden/löschen
  const fpActionMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/form-panel\/(publish|delete)$/);
  if (fpActionMatch && req.method === 'POST') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, fpActionMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const body = await readJson(req).catch(() => ({}));
      const upstream = await fetch(`${api}/api/lunex/guilds/${fpActionMatch[1]}/form-panel/${fpActionMatch[2]}`, {
        method: 'POST',
        headers: { 'x-lunex-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ form: body?.form ?? 0 })
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // POST /api/guilds/:id/bot/messages/(publish|delete) – Bot-Nachricht senden/löschen
  const msgActionMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/messages\/(publish|delete)$/);
  if (msgActionMatch && req.method === 'POST') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, msgActionMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const body = await readJson(req).catch(() => ({}));
      const upstream = await fetch(`${api}/api/lunex/guilds/${msgActionMatch[1]}/messages/${msgActionMatch[2]}`, {
        method: 'POST',
        headers: { 'x-lunex-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ index: body?.index, id: body?.id })
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // POST /api/guilds/:id/bot/rp-panel/(publish|delete) – RP-Panel senden/löschen
  const rpActionMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/rp-panel\/(publish|delete)$/);
  if (rpActionMatch && req.method === 'POST') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, rpActionMatch[1]);
    if (error) return sendError(res, status, error);
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await fetch(`${api}/api/lunex/guilds/${rpActionMatch[1]}/rp-panel/${rpActionMatch[2]}`, {
        method: 'POST',
        headers: { 'x-lunex-api-key': key, 'content-type': 'application/json' },
        body: '{}'
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  // ---------------------------------------------------------------
  // BOT-BRIDGE: echte Discord-Daten des Servers (channels, detail,
  // members, modcases, config) – nur für Server mit Verwaltungsrecht.
  // ---------------------------------------------------------------
  const botMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/bot\/([a-z-]+)$/);
  if (botMatch && req.method === 'GET') {
    if (!allowRate(req, res, 'bot-bridge', 60, 60_000)) return;
    const { error, status } = await requireGuild(req, botMatch[1]);
    if (error) return sendError(res, status, error);
    const allowed = new Set(['detail', 'channels', 'roles', 'config', 'members', 'modcases', 'teamlist', 'verify-panel', 'form-panel', 'messages', 'rp-panel']);
    if (!allowed.has(botMatch[2])) return sendError(res, 404, 'Unbekannte Ressource.');
    try {
      const api = String(process.env.LUNEX_BOT_API || 'http://127.0.0.1:3100').replace(/\/+$/, '');
      const key = process.env.LUNEX_API_KEY || '';
      const upstream = await discordRequest(`${api}/api/lunex/guilds/${botMatch[1]}/${botMatch[2]}${url.search}`, {
        headers: { 'x-lunex-api-key': key, accept: 'application/json' }
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(text);
    } catch {
      return sendError(res, 502, 'Bot-API nicht erreichbar.');
    }
  }

  const configMatch = url.pathname.match(/^\/api\/guilds\/(\d{17,20})\/config$/);
  if (configMatch && ['GET', 'PUT', 'DELETE'].includes(req.method)) {
    if (!allowRate(req, res, 'guild-config', 60, 60_000)) return;
    const { session, guild, error, status } = await requireGuild(req, configMatch[1]);
    if (error) return sendError(res, status, error);
    const file = path.join(dataDir, `${guild.id}.json`);
    if (req.method === 'GET') {
      try {
        const value = JSON.parse(await fs.readFile(file, 'utf8'));
        return sendJson(res, 200, { guild, config: validConfig(value) ? value : null });
      } catch (readError) {
        if (readError.code === 'ENOENT') return sendJson(res, 200, { guild, config: null });
        return sendError(res, 500, 'Serverkonfiguration konnte nicht gelesen werden.');
      }
    }
    if (!allowedOrigin(req)) return sendError(res, 403, 'Ungültiger Origin.');
    if (req.method === 'DELETE') {
      await fs.rm(file, { force: true });
      return sendJson(res, 200, { deleted: true, guildId: guild.id });
    }
    try {
      const value = await readJson(req);
      if (!validConfig(value)) return sendError(res, 400, 'Ungültige Konfiguration.');
      await writeConfig(file, value);
      return sendJson(res, 200, { saved: true, guildId: guild.id });
    } catch (error) {
      return sendError(res, error.status || 400, error.status ? error.message : 'Konfiguration konnte nicht gespeichert werden.');
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendError(res, 405, 'Methode nicht erlaubt.', { allow: 'GET, HEAD' });
  }
  const relativePath = publicFiles.get(url.pathname);
  if (!relativePath) return sendError(res, 404, 'Nicht gefunden.');
  try {
    const target = path.join(root, relativePath);
    const data = await fs.readFile(target);
    res.writeHead(200, { 'content-type': mime[path.extname(target)] || 'application/octet-stream' });
    return req.method === 'HEAD' ? res.end() : res.end(data);
  } catch (error) {
    if (error.code === 'ENOENT') return sendError(res, 404, 'Nicht gefunden.');
    return sendError(res, 500, 'Datei konnte nicht gelesen werden.');
  }
}

const server = http.createServer((req, res) => {
  applySecurityHeaders(res);
  handle(req, res).catch(() => {
    if (!res.headersSent) sendError(res, 500, 'Interner Fehler.');
    else res.destroy();
  });
});
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.listen(port, '127.0.0.1', () => console.log(`Lunex Cloud local server listening at http://127.0.0.1:${port}`));
