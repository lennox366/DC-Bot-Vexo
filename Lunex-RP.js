"use strict";
// Lunex-RP: RP-Start / RP-Stop für jeden Server (Dashboard-gesteuert).
// Config: Lunex-Cloud/data/<guildId>.json -> state.rp, state.enabled['rp-status'].
// Status:  data/<guildId>-rp-runtime.json
const fs = require("fs"), path = require("path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
const cfgFile = id => path.join(DATA_DIR, `${id}.json`);
const rtFile = id => path.join(DATA_DIR, `${id}-rp-runtime.json`);

function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(cfgFile(gid), "utf8")) || {}; } catch { return {} } }
function loadRt(gid) { try { return JSON.parse(fs.readFileSync(rtFile(gid), "utf8")) || {}; } catch { return {} } }
function saveRt(gid, rt) { try { fs.writeFileSync(rtFile(gid), JSON.stringify(rt, null, 2)); } catch {} }

const hex = v => { const m = /^#?([0-9a-f]{6})$/i.exec(String(v || "")); return m ? parseInt(m[1], 16) : null; };

function rpCfg(gid) {
  const c = loadCfg(gid);
  const r = c.rp && typeof c.rp === "object" ? c.rp : {};
  const s = (k, d = "") => { const v = r[k]; return (v === undefined || v === null || v === "") ? d : String(v); };
  return {
    enabled: !!c.enabled?.["rp-status"],
    panelChannelId: s("panelChannelId"),
    targetChannelId: s("targetChannelId") || s("panelChannelId"),
    roleId: s("roleId"),
    panelTitle: s("panelTitle", "RP Status"),
    panelDesc: s("panelDesc", "Starte oder beende den Roleplay-Betrieb über die Buttons."),
    panelColor: hex(r.panelColor) ?? 0xa838ff,
    startTitle: s("startTitle", "RP gestartet"),
    startDesc: s("startDesc", "Der Roleplay-Betrieb wurde gestartet. Viel Spaß!"),
    startColor: hex(r.startColor) ?? 0x2ecc71,
    stopTitle: s("stopTitle", "RP beendet"),
    stopDesc: s("stopDesc", "Der Roleplay-Betrieb wurde beendet."),
    stopColor: hex(r.stopColor) ?? 0xe74c3c
  };
}

function rpStatus(guild) {
  const rt = loadRt(guild.id);
  const panel = rt.panel || null;
  const ch = panel?.channelId ? guild.channels.cache.get(String(panel.channelId)) : null;
  return {
    status: rt.status || null, // "active" | "stopped" | null
    panel: panel?.messageId ? {
      messageId: panel.messageId, channelId: panel.channelId,
      channelName: ch?.name || null, publishedAt: panel.publishedAt || null,
      jumpUrl: `https://discord.com/channels/${guild.id}/${panel.channelId}/${panel.messageId}`
    } : null,
    last: rt.last || null
  };
}

function panelPayload(cfg, status) {
  const active = status === "active";
  const stopped = status === "stopped";
  const embed = new EmbedBuilder()
    .setColor(cfg.panelColor)
    .setTitle(`🎭 ${cfg.panelTitle || "RP Status"}`)
    .setDescription(
      (cfg.panelDesc || "") +
      `\n\n**Aktueller Status:** ${active ? "🟢 **Aktiv**" : stopped ? "🔴 **Beendet**" : "⚪ **Nicht gestartet**"}`
    )
    .setFooter({ text: "Lunex Cloud · RP System" })
    .setTimestamp();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("lrp_start").setLabel("RP Start").setStyle(ButtonStyle.Success).setEmoji("🟢").setDisabled(active),
    new ButtonBuilder().setCustomId("lrp_stop").setLabel("RP Stop").setStyle(ButtonStyle.Danger).setEmoji("🔴").setDisabled(stopped || !active && !stopped)
  );
  return { embeds: [embed], components: [row] };
}

function chanOf(guild, id) {
  if (!/^\d{17,20}$/.test(String(id || ""))) return null;
  const ch = guild.channels.cache.get(String(id));
  return ch && (ch.type === 0 || ch.type === 5) ? ch : null;
}

async function publishPanel(client, guild) {
  const cfg = rpCfg(guild.id);
  if (!cfg.enabled) return { ok: false, error: "RP-Start/Stop-Modul ist deaktiviert." };
  const channel = chanOf(guild, cfg.panelChannelId);
  if (!channel) return { ok: false, error: "Kein gültiger Panel-Kanal konfiguriert." };
  const me = guild.members.me;
  if (!me?.permissionsIn(channel).has("SendMessages")) return { ok: false, error: "Bot darf in diesem Kanal nicht schreiben." };
  const rt = loadRt(guild.id);
  const payload = panelPayload(cfg, rt.status);
  let edited = false;
  if (rt.panel?.messageId && String(rt.panel.channelId) === String(channel.id)) {
    try {
      const msg = await channel.messages.fetch(rt.panel.messageId);
      await msg.edit(payload);
      edited = true;
    } catch { /* neu posten */ }
  }
  let messageId = rt.panel?.messageId;
  if (!edited) {
    const msg = await channel.send(payload);
    messageId = msg.id;
  }
  rt.panel = { messageId, channelId: channel.id, publishedAt: new Date().toISOString() };
  saveRt(guild.id, rt);
  return { ok: true, edited, messageId, channelName: channel.name, jumpUrl: `https://discord.com/channels/${guild.id}/${channel.id}/${messageId}` };
}

async function removePanel(client, guild) {
  const rt = loadRt(guild.id);
  if (rt.panel?.messageId) {
    const channel = chanOf(guild, rt.panel.channelId);
    if (channel) {
      try { await (await channel.messages.fetch(rt.panel.messageId)).delete(); } catch {}
    }
    delete rt.panel;
    saveRt(guild.id, rt);
  }
  return { ok: true, removed: true };
}

function canManageRP(interaction) {
  const m = interaction.member;
  if (!m) return false;
  if (interaction.user?.id === interaction.guild?.ownerId) return true;
  const p = m.permissions;
  return !!(p && (p.has("Administrator") || p.has("ManageGuild") || p.has("ManageEvents")));
}

async function refreshPanelMessage(guild, client) {
  const cfg = rpCfg(guild.id);
  const rt = loadRt(guild.id);
  if (!rt.panel?.messageId) return;
  const channel = chanOf(guild, rt.panel.channelId);
  if (!channel) return;
  try {
    const msg = await channel.messages.fetch(rt.panel.messageId);
    await msg.edit(panelPayload(cfg, rt.status));
  } catch {}
}

async function applyAction(client, interaction, action) /* "start" | "stop" */ {
  const guild = interaction.guild;
  if (!guild) return;
  const cfg = rpCfg(guild.id);
  if (!cfg.enabled) {
    return interaction.reply({ content: "❌ RP-Start/Stop ist auf diesem Server nicht eingerichtet.", flags: 64 }).catch(() => {});
  }
  if (!canManageRP(interaction)) {
    return interaction.reply({ content: "🔒 Du hast keine Berechtigung, den RP-Status zu ändern.", flags: 64 }).catch(() => {});
  }
  await interaction.deferReply({ flags: 64 }).catch(() => {});
  const rt = loadRt(guild.id);
  rt.status = action === "start" ? "active" : "stopped";
  rt.last = { action, by: interaction.user.id, byTag: interaction.user.tag, at: new Date().toISOString() };
  saveRt(guild.id, rt);

  // Ankündigung im Zielkanal (Ping-Rolle + Embed)
  const target = chanOf(guild, cfg.targetChannelId) || chanOf(guild, cfg.panelChannelId);
  let announced = false;
  if (target) {
    const isStart = action === "start";
    const embed = new EmbedBuilder()
      .setColor(isStart ? cfg.startColor : cfg.stopColor)
      .setTitle(`🎭 ${isStart ? cfg.startTitle : cfg.stopTitle}`)
      .setDescription(cfg.roleId ? `<@&${cfg.roleId}>\n\n${isStart ? cfg.startDesc : cfg.stopDesc}` : (isStart ? cfg.startDesc : cfg.stopDesc))
      .setFooter({ text: `Ausgelöst von ${interaction.user.tag}` })
      .setTimestamp();
    try { await target.send({ embeds: [embed], allowedMentions: cfg.roleId ? { roles: [cfg.roleId] } : { parse: [] } }); announced = true; } catch {}
  }
  await refreshPanelMessage(guild, client);
  await interaction.editReply({ content: announced ? `✅ RP ${action === "start" ? "gestartet" : "beendet"} — Ankündigung wurde veröffentlicht.` : `✅ RP-Status gespeichert, aber kein Zielkanal erreichbar.` }).catch(() => {});
}

function registerLunexRP(client) {
  client.on("interactionCreate", async interaction => {
    if (!interaction.isButton()) return;
    const cid = String(interaction.customId || "");
    if (cid !== "lrp_start" && cid !== "lrp_stop") return;
    try {
      await applyAction(client, interaction, cid === "lrp_start" ? "start" : "stop");
    } catch (e) {
      console.error("❌ Lunex-RP Button Fehler:", e.message);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: "❌ Ein Fehler ist aufgetreten.", flags: 64 }).catch(() => {});
      }
    }
  });
}

module.exports = { rpCfg, rpStatus, publishPanel, removePanel, registerLunexRP };
