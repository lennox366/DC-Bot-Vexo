"use strict";

// =====================================================
// ☁️ LUNEX API – Schnittstelle für Lunex Cloud
// =====================================================
// Authentifizierte REST-API, über die das spätere
// Web-Dashboard (Lunex Cloud) dieselben Konfigurationen
// liest/schreibt wie der Bot. Keine Parallel-Konfiguration.
//
// Start:  node Lunex-API/server.js
// Env:    LUNEX_API_PORT (default 3100)
//         LUNEX_API_KEYS  (kommagetrennte Keys, SHA-256-gehasht in lunex-api-keys.json)
// =====================================================

const express = require("express");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const lunexGuilds = require(path.join(ROOT, "lunex-guilds.js"));
const lunexModules = require(path.join(ROOT, "lunex-modules.js"));

const PORT = process.env.LUNEX_API_PORT || 3100;
const KEYS_FILE = path.join(__dirname, "lunex-api-keys.json");

const app = express();
app.use(express.json({ limit: "256kb" }));

// -----------------------------------------------------
// AUTH: API-Key (SHA-256)
// -----------------------------------------------------

function hashKey(key) {
    return crypto.createHash("sha256").update(String(key)).digest("hex");
}

function loadApiKeys() {
    try {
        if (!fs.existsSync(KEYS_FILE)) return new Set();
        const data = JSON.parse(fs.readFileSync(KEYS_FILE, "utf8"));
        return new Set((data.keys || []).map(hashKey));
    } catch {
        return new Set();
    }
}

// Aus ENV als Fallback (LUNEX_API_KEYS="key1,key2")
function envKeys() {
    return new Set(
        (process.env.LUNEX_API_KEYS || "")
            .split(",").map(k => k.trim()).filter(Boolean)
            .map(hashKey)
    );
}

function requireApiKey(req, res, next) {
    const header = req.headers["x-lunex-api-key"] || req.headers["authorization"]?.replace(/^Bearer\s+/i, "");
    if (!header) {
        return res.status(401).json({ ok: false, error: "API-Key fehlt (Header: X-Lunex-Api-Key)" });
    }
    const valid = loadApiKeys().has(hashKey(header)) || envKeys().has(hashKey(header));
    if (!valid) {
        return res.status(403).json({ ok: false, error: "Ungültiger API-Key" });
    }
    next();
}

app.use("/api", requireApiKey);

// -----------------------------------------------------
// ENDPOINTS
// -----------------------------------------------------

// Health
app.get("/api/health", (req, res) => {
    res.json({ ok: true, service: "Lunex API", time: new Date().toISOString() });
});

// Modul-Status (global)
app.get("/api/modules", (req, res) => {
    res.json({ ok: true, modules: lunexModules.LUNEX_MODULES, config: lunexModules.loadConfig() });
});

// Modul für Guild setzen: PUT /api/guilds/:guildId/modules/:moduleKey { enabled: bool }
app.put("/api/guilds/:guildId/modules/:moduleKey", (req, res) => {
    const { guildId, moduleKey } = req.params;
    if (!lunexModules.LUNEX_MODULES[moduleKey]) {
        return res.status(404).json({ ok: false, error: `Unbekanntes Modul: ${moduleKey}` });
    }
    const enabled = !!req.body?.enabled;
    const cfg = lunexModules.loadConfig(true);
    cfg.guilds = cfg.guilds || {};
    cfg.guilds[guildId] = cfg.guilds[guildId] || { modules: {} };
    cfg.guilds[guildId].modules = cfg.guilds[guildId].modules || {};
    cfg.guilds[guildId].modules[moduleKey] = enabled;
    lunexModules.saveConfig(cfg);
    res.json({ ok: true, guildId, module: moduleKey, enabled });
});

// Guild-Einstellungen lesen
app.get("/api/guilds/:guildId", (req, res) => {
    const { guildId } = req.params;
    res.json({
        ok: true,
        guildId,
        config: lunexGuilds.getAllGuildSettings(guildId),
        modules: lunexModules.getGuildModules(guildId)
    });
});

// Guild-Einstellung setzen: PUT /api/guilds/:guildId/settings { key: value, ... }
app.put("/api/guilds/:guildId/settings", (req, res) => {
    const { guildId } = req.params;
    const patch = req.body || {};
    // Sicherheits-Whitelist: nur bekannte Felder + settings-Keys
    const allowed = ["commandRoleId", "logChannelId", "welcomeChannelId"];
    const clean = {};
    for (const [k, v] of Object.entries(patch)) {
        if (allowed.includes(k) || /^[a-zA-Z0-9_.-]{1,64}$/.test(k)) clean[k] = v;
    }
    lunexGuilds.setGuildSettings(guildId, clean);
    res.json({ ok: true, guildId, settings: lunexGuilds.getAllGuildSettings(guildId) });
});

// Alle bekannten Guild-IDs
app.get("/api/guilds", (req, res) => {
    res.json({ ok: true, guildIds: lunexGuilds.listGuildIds() });
});

// Stats
app.get("/api/stats", (req, res) => {
    res.json({
        ok: true,
        guilds: lunexGuilds.listGuildIds().length,
        uptime: process.uptime()
    });
});

app.listen(PORT, "127.0.0.1", () => {
    console.log(`☁️ Lunex API läuft auf http://127.0.0.1:${PORT}`);
    if (loadApiKeys().size === 0 && envKeys().size === 0) {
        console.warn("⚠️  Keine API-Keys konfiguriert (lunex-api-keys.json oder LUNEX_API_KEYS).");
    }
});
