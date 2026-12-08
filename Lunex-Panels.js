"use strict";
// Lunex-Panels: generische Dashboard-Panels (Verify u. a.) für jeden Server.
// Liest Lunex-Cloud/data/<guildId>.json -> config.fields['mod-<module>-*'],
// config.enabled, config.toggles. Publish-Status in data/<guildId>-<module>-runtime.json.
const fs = require("fs"), path = require("path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
const cfgFile = id => path.join(DATA_DIR, `${id}.json`);
const rtFile = (id, mod) => path.join(DATA_DIR, `${id}-${mod}-runtime.json`);

function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(cfgFile(gid), "utf8")) || {}; } catch { return {} } }
function loadRt(gid, mod) { try { return JSON.parse(fs.readFileSync(rtFile(gid, mod), "utf8")) || {}; } catch { return {} } }
function saveRt(gid, mod, rt) { try { fs.writeFileSync(rtFile(gid, mod), JSON.stringify(rt, null, 2)); } catch {} }

const f = (cfg, key, d = "") => {
  const v = cfg.fields?.[key];
  return (v === undefined || v === null || v === "") ? d : String(v);
};
const t = (cfg, key, d = false) => cfg.toggles?.[key] !== undefined ? !!cfg.toggles[key] : d;

// ---- Verify-Panel ----
function verifyCfg(gid) {
  const c = loadCfg(gid);
  return {
    enabled: !!c.enabled?.verify,
    channelId: f(c, "mod-verify-channel"),
    roleId: f(c, "mod-verify-role"),
    buttonLabel: f(c, "mod-verify-button", "Verifizieren") || "Verifizieren",
    title: f(c, "mod-verify-title", "Verifizierung"),
    description: f(c, "mod-verify-description", "Klicke auf den Button, um dich zu verifizieren und alle Kanäle freizuschalten.")
  };
}

const VERIFY_CID = "lvp_verify";

function verifyPayload(cfg, guild) {
  const color = /^#?([0-9a-f]{6})$/i.exec(f(loadCfg(guild.id), "mod-verify-color", ""))?.[1];
  const embed = new EmbedBuilder()
    .setColor(color ? parseInt(color, 16) : 0x5865f2)
    .setTitle(`🔐 ${cfg.title || "Verifizierung"}`)
    .setDescription(cfg.description || "Klicke auf den Button, um dich zu verifizieren.")
    .setFooter({ text: "Lunex Cloud" })
    .setTimestamp();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(VERIFY_CID).setLabel((cfg.buttonLabel || "Verifizieren").slice(0, 80)).setStyle(ButtonStyle.Success).setEmoji("✅")
  );
  return { embeds: [embed], components: [row] };
}

async function publishVerify(client, guild) {
  const cfg = verifyCfg(guild.id);
  if (!cfg.enabled) return { ok: false, error: "Verifizierungs-Modul ist deaktiviert." };
  if (!/^\d{17,20}$/.test(cfg.channelId)) return { ok: false, error: "Kein gültiger Verifizierungskanal konfiguriert." };
  if (!/^\d{17,20}$/.test(cfg.roleId)) return { ok: false, error: "Keine Verifizierungsrolle konfiguriert." };
  const channel = guild.channels.cache.get(cfg.channelId);
  if (!channel || (channel.type !== 0 && channel.type !== 5)) return { ok: false, error: "Kanal nicht gefunden oder kein Textkanal." };
  const me = guild.members.me;
  if (!me?.permissionsIn(channel).has("SendMessages")) return { ok: false, error: "Bot darf in diesem Kanal nicht schreiben." };
  const role = guild.roles.cache.get(cfg.roleId);
  if (!role) return { ok: false, error: "Verifizierungsrolle nicht gefunden." };
  if (role.managed || role.position >= me.roles.highest.position) {
    return { ok: false, error: "Bot-Rolle ist nicht hoch genug für die Verifizierungsrolle." };
  }
  const payload = verifyPayload(cfg, guild);
  const rt = loadRt(guild.id, "verify");
  let edited = false;
  if (rt.messageId && rt.channelId === cfg.channelId) {
    try {
      const msg = await channel.messages.fetch(rt.messageId);
      await msg.edit(payload);
      edited = true;
    } catch { /* neu posten */ }
  }
  let messageId = rt.messageId;
  if (!edited) {
    const msg = await channel.send(payload);
    messageId = msg.id;
  }
  saveRt(guild.id, "verify", { messageId, channelId: cfg.channelId, publishedAt: new Date().toISOString() });
  return { ok: true, edited, messageId, jumpUrl: `https://discord.com/channels/${guild.id}/${cfg.channelId}/${messageId}` };
}

async function removeVerify(client, guild) {
  const rt = loadRt(guild.id, "verify");
  if (!rt.messageId) return { ok: true, removed: false };
  const channel = guild.channels.cache.get(String(rt.channelId || ""));
  if (channel) {
    try { await (await channel.messages.fetch(rt.messageId)).delete(); } catch {}
  }
  saveRt(guild.id, "verify", {});
  return { ok: true, removed: true };
}

function verifyStatus(guild) {
  const rt = loadRt(guild.id, "verify");
  if (!rt.messageId) return null;
  const ch = guild.channels.cache.get(String(rt.channelId || ""));
  return {
    messageId: rt.messageId, channelId: rt.channelId,
    channelName: ch?.name || null, publishedAt: rt.publishedAt || null,
    jumpUrl: `https://discord.com/channels/${guild.id}/${rt.channelId}/${rt.messageId}`
  };
}

// ---- Interaktionen ----
function registerLunexPanels(client) {
  client.on("interactionCreate", async interaction => {
    if (!interaction.isButton() || interaction.customId !== VERIFY_CID) return;
    const guild = interaction.guild;
    if (!guild) return;
    const cfg = verifyCfg(guild.id);
    if (!cfg.enabled || !cfg.roleId) {
      return interaction.reply({ content: "❌ Verifizierung ist auf diesem Server nicht eingerichtet.", flags: 64 }).catch(() => {});
    }
    try {
      await interaction.deferReply({ flags: 64 });
      const member = interaction.member;
      const role = guild.roles.cache.get(cfg.roleId);
      if (!role) return interaction.editReply({ content: "❌ Verifizierungsrolle wurde nicht gefunden." });
      if (member.roles.cache.has(role.id)) {
        return interaction.editReply({ content: "ℹ️ Du bist bereits verifiziert." });
      }
      await member.roles.add(role, "Lunex Verify-Panel");
      await interaction.editReply({ content: `✅ Du wurdest verifiziert und hast die Rolle **${role.name}** erhalten. Willkommen!` });
    } catch (e) {
      console.error("❌ Lunex Verify-Button Fehler:", e.message);
      await interaction.editReply({ content: "❌ Verifizierung fehlgeschlagen. Bitte einen Admin informieren." }).catch(() => {});
    }
  });
}

module.exports = { verifyCfg, publishVerify, removeVerify, verifyStatus, registerLunexPanels };
