"use strict";

// =====================================================
// 🌩️ LUNEX – GUILD-KONFIGURATION (Multi-Server)
// =====================================================
// Pro-Guild-Einstellungen in lunex-guilds.json.
// Jeder Server hat eine eigene, isolierte Konfiguration –
// Guild A kann Guild B niemals beeinflussen.
//
// Aufbau:
//   {
//     "guilds": {
//       "<guildId>": {
//         "commandRoleId": "...",     // Rolle für Slash-Commands
//         "logChannelId": "...",
//         "welcomeChannelId": "...",
//         "settings": { ... }          // freie Modul-Einstellungen
//       }
//     }
//   }
// =====================================================

const fs = require("fs");
const path = require("path");

const DB_FILE = path.join(__dirname, "lunex-guilds.json");
const CACHE_TTL = 15 * 1000;

let cache = null;
let cacheTime = 0;

function loadDb(force = false) {
    if (!force && cache && Date.now() - cacheTime < CACHE_TTL) return cache;
    try {
        if (!fs.existsSync(DB_FILE)) {
            cache = { guilds: {} };
        } else {
            const data = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
            cache = data && typeof data === "object" && data.guilds ? data : { guilds: {} };
        }
    } catch (error) {
        console.error("❌ [LUNEX] lunex-guilds.json konnte nicht gelesen werden:", error.message);
        cache = { guilds: {} };
    }
    cacheTime = Date.now();
    return cache;
}

function saveDb(db) {
    const temp = DB_FILE + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(temp, DB_FILE);
    cache = db;
    cacheTime = Date.now();
}

function guildConfig(guildId, create = false) {
    const db = loadDb();
    if (!db.guilds[guildId]) {
        if (!create) return null;
        db.guilds[guildId] = {
            commandRoleId: null,
            logChannelId: null,
            welcomeChannelId: null,
            settings: {}
        };
        saveDb(db);
    }
    return db.guilds[guildId];
}

// -----------------------------------------------------
// LESEN
// -----------------------------------------------------

function getGuildSetting(guildId, key, fallback = null) {
    const g = guildConfig(guildId);
    if (!g) return fallback;
    if (key in g) return g[key];
    if (g.settings && key in g.settings) return g.settings[key];
    return fallback;
}

function getAllGuildSettings(guildId) {
    return guildConfig(guildId) || {};
}

// -----------------------------------------------------
// SCHREIBEN
// -----------------------------------------------------

function setGuildSetting(guildId, key, value) {
    const db = loadDb();
    const g = guildConfig(guildId, true);
    const known = ["commandRoleId", "logChannelId", "welcomeChannelId"];
    if (known.includes(key)) {
        g[key] = value;
    } else {
        g.settings = g.settings || {};
        g.settings[key] = value;
    }
    saveDb(db);
    return g;
}

function setGuildSettings(guildId, patch) {
    const db = loadDb();
    const g = guildConfig(guildId, true);
    const known = ["commandRoleId", "logChannelId", "welcomeChannelId"];
    for (const [key, value] of Object.entries(patch || {})) {
        if (known.includes(key)) g[key] = value;
        else {
            g.settings = g.settings || {};
            g.settings[key] = value;
        }
    }
    saveDb(db);
    return g;
}

// Guild-Config komplett löschen (z. B. Bot Kick)
function deleteGuildConfig(guildId) {
    const db = loadDb();
    if (db.guilds[guildId]) {
        delete db.guilds[guildId];
        saveDb(db);
    }
}

// Alle registrierten Guild-IDs (für Dashboard/API)
function listGuildIds() {
    return Object.keys(loadDb().guilds || {});
}

module.exports = {
    loadDb,
    guildConfig,
    getGuildSetting,
    getAllGuildSettings,
    setGuildSetting,
    setGuildSettings,
    deleteGuildConfig,
    listGuildIds
};
