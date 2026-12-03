"use strict";
// Lunex-Nametags: generisches Auto-Nametag-System, gesteuert über
// Lunex-Cloud/data/<guildId>.json -> config.nametag
// Format-Platzhalter: {tag} {name} {username} {displayName}
const fs = require("fs"), path = require("path");
const { PermissionFlagsBits } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${gid}.json`), "utf8")) || {}; } catch { return {}; } }
const ncfg = gid => (loadCfg(gid).nametag) || {};

const baseNames = new Map(); // guildId:userId -> Basis-Name ohne Tag
const busy = new Set();

function tagFor(member, tags) {
  let best = null;
  for (const r of member.roles.cache.values()) {
    const tag = tags[r.id];
    if (tag && String(tag).trim() && (!best || r.position > best.role.position)) best = { role: r, tag: String(tag).trim() };
  }
  return best;
}

// Entfernt bekannte Tag-Präfixe, um den Basis-Namen zu finden
function stripTags(nick, tags) {
  let s = String(nick || "");
  const known = Object.values(tags).map(t => String(t).trim()).filter(Boolean);
  for (let i = 0; i < 3; i++) {
    const before = s;
    for (const tag of known) {
      for (const pre of [`[${tag}] `, `${tag} `, `「${tag}」 `, `»${tag}« `]) {
        if (s.startsWith(pre)) { s = s.slice(pre.length); break; }
      }
      // Format-Varianten wie "TAG | Name" oder "TAG - Name"
      if (s.startsWith(tag)) {
        const rest = s.slice(tag.length);
        const m = rest.match(/^[^\p{L}\p{N}]{1,4}/u);
        if (m) s = rest.slice(m[0].length);
      }
    }
    s = s.replace(/^\[[^\]]{1,24}\]\s+/, "");
    if (s === before) break;
  }
  return s.trim();
}

async function applyNametag(member) {
  const guild = member?.guild, user = member?.user;
  if (!guild || !user || busy.has(`${guild.id}:${user.id}`)) return;
  const cfg = ncfg(guild.id);
  if (!cfg.enabled) return;
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!me?.permissions.has(PermissionFlagsBits.ChangeNickname)) return;
  if (member.id === guild.ownerId || member.roles.highest.position >= me.roles.highest.position) return;

  busy.add(`${guild.id}:${user.id}`);
  try {
    const tags = cfg.roleTags && typeof cfg.roleTags === "object" ? cfg.roleTags : {};
    const hit = tagFor(member, tags);
    const key = `${guild.id}:${user.id}`;
    const current = member.nickname || user.globalName || user.username;

    if (hit) {
      if (!baseNames.has(key)) baseNames.set(key, stripTags(current, tags) || user.globalName || user.username);
      const base = baseNames.get(key);
      const finalNick = String(cfg.format || "[{tag}] {name}")
        .replaceAll("{tag}", hit.tag)
        .replaceAll("{displayName}", base)
        .replaceAll("{name}", base)
        .replaceAll("{username}", user.username)
        .replaceAll("{discriminator}", user.discriminator || "0")
        .replaceAll("{id}", user.id)
        .replace(/@everyone|@here/g, "")
        .slice(0, 32).trim();
      if (member.nickname !== finalNick) await member.setNickname(finalNick, "Lunex Nametag");
    } else if (baseNames.has(key) || stripTags(current, tags) !== current) {
      const base = baseNames.get(key) || stripTags(current, tags) || user.globalName || user.username;
      baseNames.delete(key);
      const desired = base === (user.globalName || user.username) ? null : base.slice(0, 32);
      if (member.nickname !== desired) await member.setNickname(desired, "Lunex Nametag entfernt");
    }
  } catch (e) {
    console.error(`❌ Lunex-Nametag ${user.id}:`, e.message);
  } finally {
    busy.delete(`${guild.id}:${user.id}`);
  }
}

let initialized = false;
function initializeLunexNametags(client) {
  if (initialized || !client) return;
  initialized = true;
  client.on("guildMemberAdd", m => setTimeout(() => applyNametag(m).catch(() => {}), 4000));
  client.on("guildMemberUpdate", (o, n) => {
    if (o.roles.cache.map(r => r.id).join() !== n.roles.cache.map(r => r.id).join()) {
      setTimeout(() => applyNametag(n).catch(() => {}), 1500);
    }
  });
  client.on("clientReady", () => {
    for (const g of client.guilds.cache.values()) {
      const cfg = ncfg(g.id);
      if (!cfg.enabled) continue;
      g.members.fetch().then(ms => ms.forEach(m => setTimeout(() => applyNametag(m).catch(() => {}), 300 + Math.floor(Math.random() * 2000)))).catch(() => {});
    }
  });
  console.log("🏷️ Lunex-Nametags initialisiert (Dashboard-gesteuert).");
}

module.exports = { initializeLunexNametags, applyNametag };
