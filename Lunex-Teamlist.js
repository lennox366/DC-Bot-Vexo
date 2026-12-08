"use strict";
// Lunex-Teamlist: generische, dashboard-gesteuerte Teamliste für jeden Server.
// Liest Lunex-Cloud/data/<guildId>.json -> config.teamlist (Design/Rollen/Kanal)
// Publish-Status (Message-ID) liegt in data/<guildId>-teamlist-runtime.json,
// damit Dashboard-Saves die Discord-Nachricht nie verlieren.
const fs = require("fs"), path = require("path");
const { EmbedBuilder } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
const cfgFile = id => path.join(DATA_DIR, `${id}.json`);
const rtFile = id => path.join(DATA_DIR, `${id}-teamlist-runtime.json`);

function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(cfgFile(gid), "utf8")) || {}; } catch { return {}; } }
function loadRt(gid) { try { return JSON.parse(fs.readFileSync(rtFile(gid), "utf8")) || {}; } catch { return {}; } }
function saveRt(gid, rt) { try { fs.writeFileSync(rtFile(gid), JSON.stringify(rt, null, 2)); } catch (e) { console.warn("⚠️ Teamlist-Runtime konnte nicht gespeichert werden:", e.message); } }

const tlCfg = gid => {
  const c = loadCfg(gid);
  const t = c.teamlist && typeof c.teamlist === "object" ? c.teamlist : {};
  return {
    enabled: !!t.enabled,
    title: String(t.title || "Team"),
    description: String(t.description || ""),
    color: String(t.color || "#5865f2"),
    channelId: String(t.channelId || ""),
    roles: Array.isArray(t.roles) ? t.roles.filter(r => r && r.id) : [],
    showMembers: t.showMembers !== false,
    showCounts: t.showCounts !== false
  };
};

const colorOf = t => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(t.color || ""));
  return m ? parseInt(m[1], 16) : 0x5865f2;
};
const roleColor = r => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(r?.color || ""));
  return m ? `#${m[1].toLowerCase()}` : "#99aab5";
};

async function fetchMembersSafe(guild) {
  try { await guild.members.fetch(); } catch (e) { console.warn("⚠️ Teamlist: Mitgliederabruf unvollständig:", e.message); }
}

// Baut die Embed-Seiten (max. 10 à ~3800 Zeichen, wie das eingebautete Team-System).
function buildEmbeds(guild, t) {
  const color = colorOf(t);
  const now = new Date();
  const embeds = [];
  let lines = [], size = 0, section = 1;
  const pushPage = () => {
    if (!lines.length) return;
    embeds.push(new EmbedBuilder()
      .setColor(color)
      .setTitle(section === 1 ? `👥 ${t.title || "TEAM"}` : `👥 ${t.title || "TEAM"} (${section})`)
      .setDescription(lines.join("\n"))
      .setTimestamp(now));
    section++; lines = []; size = 0;
  };
  const append = line => {
    if (size + line.length + 1 > 3800) pushPage();
    lines.push(line); size += line.length + 1;
  };

  if (t.description) append(String(t.description).slice(0, 500));

  for (const cfgRole of t.roles) {
    const role = guild.roles.cache.get(String(cfgRole.id));
    if (!role) continue;
    const members = [...guild.members.cache.values()]
      .filter(m => !m.user.bot && m.roles.cache.has(role.id))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "de"));
    const countTxt = t.showCounts ? ` • ${members.length} Mitglied${members.length === 1 ? "" : "er"}` : "";
    // Discord rendert <@&ID> als farbigen Rollen-Chip.
    append(`\n**<@&${role.id}>**${countTxt}`);
    if (t.showMembers) {
      if (!members.length) append("└ Niemand");
      else {
        const shown = members.slice(0, 150);
        for (const m of shown) append(`└ <@${m.id}>`);
        if (members.length > shown.length) append(`└ … und ${members.length - shown.length} weitere`);
      }
    }
  }
  pushPage();
  if (!embeds.length) {
    embeds.push(new EmbedBuilder().setColor(color).setTitle(`👥 ${t.title || "TEAM"}`)
      .setDescription("Keine Rollen konfiguriert."));
  }
  if (embeds.length > 10) {
    console.warn(`⚠️ Teamlist hat ${embeds.length} Seiten; Discord erlaubt nur 10 Embeds pro Nachricht.`);
    return { embeds: embeds.slice(0, 9).concat([new EmbedBuilder().setColor(color)
      .setDescription("… Liste wurde gekürzt (Discord-Limit).")]) };
  }
  return { embeds };
}

async function publish(client, guild) {
  const t = tlCfg(guild.id);
  if (!t.enabled) return { ok: false, error: "Teamliste ist deaktiviert — Modul-Schalter oben aktivieren und speichern." };
  if (!t.roles.length) return { ok: false, error: "Keine Rollen konfiguriert." };
  const channelId = String(t.channelId || "");
  if (!/^\d{17,20}$/.test(channelId)) return { ok: false, error: "Kein gültiger Ausgabekanal konfiguriert." };
  const channel = guild.channels.cache.get(channelId);
  if (!channel || (channel.type !== 0 && channel.type !== 5)) {
    return { ok: false, error: "Ausgabekanal nicht gefunden oder kein Textkanal." };
  }
  const me = guild.members.me;
  if (!me || !channel.permissionsFor(me)?.has("SendMessages")) {
    return { ok: false, error: "Bot darf in diesem Kanal nicht schreiben." };
  }
  await fetchMembersSafe(guild);
  const payload = buildEmbeds(guild, t);

  const rt = loadRt(guild.id);
  let edited = false;
  if (rt.messageId && rt.channelId === channelId) {
    try {
      const msg = await channel.messages.fetch(rt.messageId);
      await msg.edit(payload);
      edited = true;
    } catch {
      // Nachricht gelöscht oder nicht erreichbar -> neu posten
    }
  }
  let messageId = rt.messageId;
  if (!edited) {
    const msg = await channel.send(payload);
    messageId = msg.id;
  }
  saveRt(guild.id, { messageId, channelId, publishedAt: new Date().toISOString(), title: t.title });
  return {
    ok: true, edited,
    messageId,
    jumpUrl: `https://discord.com/channels/${guild.id}/${channelId}/${messageId}`
  };
}

async function remove(client, guild) {
  const rt = loadRt(guild.id);
  if (!rt.messageId) return { ok: true, removed: false };
  const channel = guild.channels.cache.get(String(rt.channelId || ""));
  if (channel) {
    try {
      const msg = await channel.messages.fetch(rt.messageId);
      await msg.delete();
    } catch { /* bereits gelöscht */ }
  }
  saveRt(guild.id, {});
  return { ok: true, removed: true };
}

async function previewCounts(guild, roleIds) {
  await fetchMembersSafe(guild);
  const counts = {};
  for (const id of roleIds.slice(0, 50)) {
    const rid = String(id);
    counts[rid] = [...guild.members.cache.values()]
      .filter(m => !m.user.bot && m.roles.cache.has(rid)).length;
  }
  return counts;
}

module.exports = { tlCfg, publish, remove, previewCounts, loadRt };
