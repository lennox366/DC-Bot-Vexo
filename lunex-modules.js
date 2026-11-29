"use strict";

// =====================================================
// 🧩 LUNEX – MODUL-/COMMAND-KONFIGURATION (Multi-Server)
// =====================================================
// Zentrale Feature-Flag-Schicht für Lunex.
//
// Config-Datei: lunex-config.json
//   {
//     "modules": { "rp": false, "tickets": true, ... },   // globale Defaults
//     "guilds":  { "<guildId>": { "modules": { "rp": true } } }  // Overrides
//   }
//
// Ein Command gehört genau einem Modul. Pro Guild kann jedes
// Modul separat an/aus geschaltet werden – die Einstellung
// von Server A beeinflusst niemals Server B.
// =====================================================

const fs = require("fs");
const path = require("path");

const CONFIG_FILE = path.join(__dirname, "lunex-config.json");

// -----------------------------------------------------
// MODUL-DEFINITIONEN
//   enabled: globaler Default (true = an, false = aus)
//   commands: Slash-Command-Namen, die zu diesem Modul gehören
// -----------------------------------------------------
const LUNEX_MODULES = {
    moderation: {
        label: "Moderation",
        enabled: true,
        commands: ["kick", "ban", "clear", "rollen"]
    },
    tools: {
        label: "Tools",
        enabled: true,
        commands: [
            "userinfo", "serverinfo", "gib-rolle", "nimm-rolle",
            "befehle", "text-sende", "profilbild-bot", "vorlage",
            "bot-status", "neustart", "herunterfahren", "juck",
            "selbstzerstörung", "selbstzerstörung-panel"
        ]
    },
    tickets: {
        label: "Tickets & Support",
        enabled: true,
        commands: ["ticketsystem", "ticketsetup", "supportsetup"]
    },
    verification: {
        label: "Verifizierung",
        enabled: true,
        commands: ["verify", "verify-panel", "entferne-verifiziere"]
    },
    community: {
        label: "Community",
        enabled: true,
        commands: [
            "setups", "willkommen-panel", "film-panel", "umfrage-panel",
            "spielkalender-panel", "highscore-panel", "spiele-vorschlaege-panel",
            "ankuendigung-panel", "event-kalender-panel", "auto-nachrichten-panel",
            "filmabend-panel", "bewertung-panel", "giveaway", "counting",
            "leaderboard", "support-leaderboard", "akinator",
            "vorschläge", "privatnachricht", "kanal", "log", "logs"
        ]
    },
    entertainment: {
        label: "Entertainment (Musik & KI)",
        enabled: true,
        commands: ["play", "pause", "resume", "skip", "stop", "queue", "ki-chat", "ki-chat-setup"]
    },
    absence: {
        label: "Abmelde-System",
        enabled: true,
        commands: ["abmeldepanel", "abmeldeliste", "abmeldestatistik"]
    },
    office: {
        label: "Büro-Termine",
        enabled: true,
        commands: ["bürotermin"]
    },
    backup: {
        label: "Backup & Dashboard",
        enabled: true,
        commands: [] // Backup-Commands werden separat registriert
    },
    // -------------------------------------------------
    // RP-MODULE – standardmäßig DEAKTIVIERT (Lunex = Management-Bot)
    // -------------------------------------------------
    rp: {
        label: "RP-System (Legacy)",
        enabled: false,
        commands: [
            "rppanel", "rp-panel", "rp-nachricht",
            "rp-logs-einstellungen", "web-logs", "rp-logs-test",
            "immobilienpanel", "häuser-panel", "häuserliste", "codes",
            "teambewerbung", "teambewerbungtext", "teambewerbung-test",
            "team-panel", "teampanel", "teamliste", "teamlistepanel",
            "teamliste-update-start", "teamliste-update-stop",
            "teamstatistik", "team-bewerbungen",
            "gang-panel", "gang-liste", "fraktion",
            "schichtpanel", "schichtliste", "schichtsetup", "statistik",
            "name-tag-set", "nickname-aktualisieren", "bürgertext", "meeting"
        ]
    },
    rpRoblox: {
        label: "RP Roblox/Namen",
        enabled: false,
        commands: [] // wird über robloxCommands-Liste ergänzt
    },
    rpGroup: {
        label: "RP Gruppen (Novex)",
        enabled: false,
        commands: ["ec-panel"]
    },
    rpCheck: {
        label: "RP Aktiv-Check",
        enabled: false,
        commands: [] // wird über aktivCheckCommands-Liste ergänzt
    },
    rpDev: {
        label: "RP Dev-Kanal/-Aufgaben",
        enabled: false,
        commands: ["dev-kanal", "dev-aufgaben-panel", "dev-aufgaben", "dev-antwort"]
    }
};

// Command-Name -> Modul-Key (schneller Lookup)
const COMMAND_MODULE = {};
for (const [key, mod] of Object.entries(LUNEX_MODULES)) {
    for (const cmd of mod.commands) COMMAND_MODULE[cmd] = key;
}

// -----------------------------------------------------
// CONFIG LADEN / SPEICHERN
// -----------------------------------------------------

let cachedConfig = null;
let cacheTime = 0;
const CACHE_TTL = 30 * 1000;

function defaultConfig() {
    const modules = {};
    for (const [key, mod] of Object.entries(LUNEX_MODULES)) {
        modules[key] = mod.enabled !== false;
    }
    return { modules, guilds: {} };
}

function loadConfig(force = false) {
    if (!force && cachedConfig && Date.now() - cacheTime < CACHE_TTL) {
        return cachedConfig;
    }
    try {
        if (!fs.existsSync(CONFIG_FILE)) {
            cachedConfig = defaultConfig();
        } else {
            const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
            const base = defaultConfig();
            cachedConfig = {
                modules: { ...base.modules, ...(data.modules || {}) },
                guilds: data.guilds && typeof data.guilds === "object" ? data.guilds : {}
            };
        }
    } catch (error) {
        console.error("❌ [LUNEX] lunex-config.json konnte nicht gelesen werden:", error.message);
        cachedConfig = defaultConfig();
    }
    cacheTime = Date.now();
    return cachedConfig;
}

function saveConfig(config) {
    const temp = CONFIG_FILE + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(config, null, 2), "utf8");
    fs.renameSync(temp, CONFIG_FILE);
    cachedConfig = config;
    cacheTime = Date.now();
}

// -----------------------------------------------------
// ABFRAGEN
// -----------------------------------------------------

// -----------------------------------------------------
// DASHBOARD-BRIDGE: Lunex-Cloud/data/<guildId>.json
// Die enabled-Map des neuen Dashboards wird als weitere
// Override-Quelle pro Guild eingemergt (nur explizite Booleans).
// -----------------------------------------------------
const DASH_TO_LUNEX_MODULE = {
    moderation: "moderation",
    automod: "moderation", "anti-nuke": "moderation", logging: "moderation",
    honeypot: "moderation", "account-age": "moderation", "anti-ghost-ping": "moderation",
    tickets: "tickets", "sort-support": "tickets", "support-notify": "tickets",
    "support-hours": "tickets", "support-call": "tickets", "support-entries": "tickets",
    verify: "verification",
    "auto-role": "community", "reaction-roles": "community",
    giveaways: "entertainment", minigames: "entertainment", polls: "entertainment",
    "level-system": "entertainment", "ai-chat": "entertainment",
    forms: "community", suggestions: "community", "member-messages": "community",
    partnership: "community", changelog: "community", "server-newsletter": "community",
    voucher: "community", reminders: "community", birthday: "community",
    starboard: "community", "auto-responder": "community", "invite-tracker": "community",
    absences: "absence", "activity-check": "absence", "team-calendar": "absence",
    "temp-voice": "tools", "voice-roles": "tools", "embed-creator": "tools",
    "custom-commands": "tools", automations: "tools",
    "server-backup": "backup",
    frak: "rp",
    teamlist: "office", "team-updates": "office", ap: "office",
    "team-feedback": "office", "voice-activity": "office"
};
const dashBridgeCache = new Map(); // guildId -> { mtimeMs, enabled }
const adminBridgeCache = new Map(); // "global" -> { mtimeMs, locked }

function getDashboardEnabled(guildId) {
    if (!guildId) return null;
    try {
        const file = path.join(__dirname, "Lunex-Cloud", "data", `${guildId}.json`);
        const stat = fs.statSync(file);
        const hit = dashBridgeCache.get(guildId);
        if (hit && hit.mtimeMs === stat.mtimeMs) return hit.enabled;
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        const enabled = data && typeof data.enabled === "object" ? data.enabled : null;
        dashBridgeCache.set(guildId, { mtimeMs: stat.mtimeMs, enabled });
        return enabled;
    } catch {
        dashBridgeCache.delete(guildId);
        return null;
    }
}

function getGuildModules(guildId) {
    const config = loadConfig();
    const result = { ...config.modules };
    const override = guildId && config.guilds?.[guildId]?.modules;
    if (override && typeof override === "object") {
        Object.assign(result, override);
    }
    const dashEnabled = getDashboardEnabled(guildId);
    if (dashEnabled) {
        for (const [dashKey, modKey] of Object.entries(DASH_TO_LUNEX_MODULE)) {
            if (typeof dashEnabled[dashKey] === "boolean") {
                result[modKey] = dashEnabled[dashKey];
            }
        }
    }
    // Admin-Panel: global gesperrte Module (Lunex-Cloud/data/admin-settings.json)
    try {
        const adminFile = path.join(__dirname, "Lunex-Cloud", "data", "admin-settings.json");
        const adminStat = fs.statSync(adminFile);
        let hit = adminBridgeCache.get("global");
        if (!hit || hit.mtimeMs !== adminStat.mtimeMs) {
            const data = JSON.parse(fs.readFileSync(adminFile, "utf8"));
            hit = { mtimeMs: adminStat.mtimeMs, locked: data && typeof data.locked === "object" ? data.locked : {} };
            adminBridgeCache.set("global", hit);
        }
        for (const [key, locked] of Object.entries(hit.locked)) {
            if (locked === true) result[key] = false;
        }
    } catch { }
    return result;
}

function isModuleEnabled(guildId, moduleKey) {
    const mods = getGuildModules(guildId);
    return mods[moduleKey] !== false;
}

function getModuleForCommand(commandName) {
    return COMMAND_MODULE[commandName] || null;
}

// Command für eine bestimmte Guild erlaubt?
function isCommandAllowed(guildId, commandName) {
    const modKey = getModuleForCommand(commandName);
    if (!modKey) return true; // unbekannte Commands sind erlaubt (werden ohnehin geblockt)
    return isModuleEnabled(guildId, modKey);
}

// Filtert eine Slash-Command-Liste für eine Guild.
// Commands aus deaktivierten Modulen werden entfernt.
// Zusätzliche Command-Listen (z. B. robloxCommands) können
// über extraCommandModules übergeben werden: { name: "robloxCommands", module: "rpRoblox" }
function filterCommandsForGuild(guildId, commands, extraCommandModules = []) {
    const mods = getGuildModules(guildId);
    const allowed = new Set();
    for (const [key, enabled] of Object.entries(mods)) {
        if (enabled) {
            for (const cmd of LUNEX_MODULES[key]?.commands || []) allowed.add(cmd);
        }
    }
    // Commands ohne Modul-Zuordnung bleiben erhalten (Sicherheit)
    return commands.filter(cmd => {
        const name = cmd.name || cmd.command?.name;
        if (!name) return true;
        const modKey = COMMAND_MODULE[name];
        if (modKey) return mods[modKey] !== false;
        // Extra-Listen (robloxCommands etc.)
        const extra = extraCommandModules.find(e => e.names?.has(name));
        if (extra) return mods[extra.module] !== false;
        return true;
    });
}

// -----------------------------------------------------
// PREFIX-COMMANDS (z. B. !team, !häuser)
// -----------------------------------------------------
// Prefix-Commands sind nicht Slash-Commands – wir mappen die
// häufigsten Aliase auf Modul-Keys.

const PREFIX_COMMAND_MODULE = {
    // RP
    "rp": "rp", "rp-panel": "rp", "rppanel": "rp", "rp-nachricht": "rp",
    "häuser": "rp", "haeuser": "rp", "häuserliste": "rp", "immobilien": "rp",
    "team": "rp", "teamliste": "rp", "teamstatistik": "rp",
    "team-bewerbungen": "rp", "teambewerbung": "rp",
    "gang": "rp", "fraktion": "rp", "schicht": "rp",
    "codes": "rp", "nametag": "rp", "nickname": "rp",
    "nickname-aktualisieren": "rp", "name-tag-set": "rp", "bürgertext": "rp",
    "bewertung": "rp",
    // Allgemein
    "ticket": "tickets", "support": "tickets",
    "verify": "verification",
    "abmelden": "absence",
    "bürotermin": "office", "buerotermin": "office"
};

function isPrefixCommandAllowed(guildId, commandName) {
    const key = String(commandName || "").toLowerCase();
    const modKey = PREFIX_COMMAND_MODULE[key];
    if (!modKey) return true;
    return isModuleEnabled(guildId, modKey);
}

module.exports = {
    LUNEX_MODULES,
    loadConfig,
    saveConfig,
    getGuildModules,
    isModuleEnabled,
    isCommandAllowed,
    getModuleForCommand,
    filterCommandsForGuild,
    isPrefixCommandAllowed
};
