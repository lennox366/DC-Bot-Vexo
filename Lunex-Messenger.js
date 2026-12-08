"use strict";
// Lunex-Messenger: Dashboard-gesteuerte Bot-Nachrichten für jeden Server.
// Liest Lunex-Cloud/data/<guildId>.json -> state.messages (Array),
// state.enabled.nachrichten. Publish-Status in data/<guildId>-messages-runtime.json.
const fs = require("fs"), path = require("path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
const cfgFile = id => path.join(DATA_DIR, `${id}.json`);
const rtFile = id => path.join(DATA_DIR, `${id}-messages-runtime.json`);

function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(cfgFile(gid), "utf8")) || {}; } catch { return {} } }
function loadRt(gid) { try { return JSON.parse(fs.readFileSync(rtFile(gid), "utf8")) || { messages: {} }; } catch { return { messages: {} }; } }
function saveRt(gid, rt) { try { rt.messages = rt.messages || {}; fs.writeFileSync(rtFile(gid), JSON.stringify(rt, null, 2)); } catch {} }

function messagesCfg(gid) {
  const c = loadCfg(gid);
  const list = Array.isArray(c.messages) ? c.messages : [];
  return {
    enabled: !!c.enabled?.nachrichten,
    messages: list.map((m, i) => normMsg(m, i))
  };
}

function normMsg(m, i) {
  m = m || {};
  const hex = /^#?([0-9a-f]{6})$/i.exec(String(m.embedColor || ""))?.[1];
  return {
    index: i,
    id: String(m.id || `m${i}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || `m${i}`,
    name: String(m.name || `Nachricht ${i + 1}`).slice(0, 80),
    type: m.type === "embed" ? "embed" : "text",
    channelId: String(m.channelId || ""),
    content: String(m.content || "").slice(0, 2000),
    embedTitle: String(m.embedTitle || "").slice(0, 256),
    embedDesc: String(m.embedDesc || "").slice(0, 4096),
    embedFooter: String(m.embedFooter || "").slice(0, 2048),
    embedColor: hex ? parseInt(hex, 16) : 0xa838ff,
    buttons: (Array.isArray(m.buttons) ? m.buttons : []).slice(0, 4).map(b => ({
      label: String(b?.label || "").slice(0, 80),
      url: /^https:\/\//i.test(String(b?.url || "")) ? String(b.url).slice(0, 512) : ""
    })).filter(b => b.label && b.url),
    template: {
      enabled: !!m.template?.enabled,
      label: String(m.template?.label || "Vorlage kopieren").slice(0, 80) || "Vorlage kopieren",
      text: String(m.template?.text || "").slice(0, 1900)
    },
    auto: {
      enabled: !!m.auto?.enabled,
      delay: Math.min(60, Math.max(1, parseInt(m.auto?.delay, 10) || 2)),
      trigger: ["all", "mention"].includes(m.auto?.trigger) ? m.auto.trigger : "all",
      ignoreBots: m.auto?.ignoreBots !== false
    }
  };
}

function buildPayload(m) {
  const payload = {};
  const btns = [];
  if (m.template.enabled && m.template.text) {
    btns.push(new ButtonBuilder()
      .setCustomId(`lmsg_copy_${m.id}`)
      .setLabel(m.template.label || "Vorlage kopieren")
      .setStyle(ButtonStyle.Secondary)
      .setEmoji("📋"));
  }
  for (const b of m.buttons) {
    btns.push(new ButtonBuilder()
      .setLabel(b.label)
      .setStyle(ButtonStyle.Link)
      .setURL(b.url)
      .setEmoji("🔗"));
  }
  if (btns.length) {
    payload.components = [new ActionRowBuilder().addComponents(btns.slice(0, 5))];
  }
  if (m.type === "embed") {
    const hasEmbed = m.embedTitle || m.embedDesc || m.embedFooter;
    if (hasEmbed) {
      const e = new EmbedBuilder().setColor(m.embedColor).setTimestamp();
      if (m.embedTitle) e.setTitle(m.embedTitle);
      if (m.embedDesc) e.setDescription(m.embedDesc);
      if (m.embedFooter) e.setFooter({ text: m.embedFooter });
      payload.embeds = [e];
    }
    if (m.content) payload.content = m.content.slice(0, 2000);
  } else {
    if (!m.content) return null;
    payload.content = m.content;
  }
  if (!payload.content && !payload.embeds) return null;
  return payload;
}

function chanOf(guild, id) {
  if (!/^\d{17,20}$/.test(String(id || ""))) return null;
  const ch = guild.channels.cache.get(String(id));
  return ch && (ch.type === 0 || ch.type === 5) ? ch : null;
}

// Kürzlich vom Bot selbst gesendete Nachrichten — damit Auto-Refresh
// die eigene Neu-Veröffentlichung nicht erneut als Trigger wertet.
const ownSent = new Map(); // messageId -> timestamp
function markOwn(id) { if (id) ownSent.set(String(id), Date.now()); }
function isOwnRecent(id) {
  const t = ownSent.get(String(id));
  if (!t) return false;
  if (Date.now() - t > 60_000) { ownSent.delete(String(id)); return false; }
  return true;
}

function findMsg(cfg, ref) {
  const s = String(ref ?? "");
  if (/^\d+$/.test(s)) return cfg.messages[Number(s)] || null;
  return cfg.messages.find(x => x.id === s) || null;
}

async function publishMessage(client, guild, ref) {
  const cfg = messagesCfg(guild.id);
  if (!cfg.enabled) return { ok: false, error: "Nachrichten-Modul ist deaktiviert." };
  const m = findMsg(cfg, ref);
  if (!m) return { ok: false, error: "Nachricht nicht gefunden." };
  const channel = chanOf(guild, m.channelId);
  if (!channel) return { ok: false, error: "Kein gültiger Zielkanal konfiguriert." };
  const me = guild.members.me;
  if (!me?.permissionsIn(channel).has("SendMessages")) return { ok: false, error: "Bot darf in diesem Kanal nicht schreiben." };
  const payload = buildPayload(m);
  if (!payload) return { ok: false, error: "Nachricht ist leer — Text oder Embed-Inhalt ausfüllen." };
  const rt = loadRt(guild.id);
  const prev = rt.messages[m.id];
  let edited = false;
  if (prev?.messageId && String(prev.channelId) === String(channel.id)) {
    try {
      const msg = await channel.messages.fetch(prev.messageId);
      await msg.edit(payload);
      edited = true;
    } catch { /* neu posten */ }
  }
  let messageId = prev?.messageId;
  if (!edited) {
    const msg = await channel.send(payload);
    messageId = msg.id;
    markOwn(messageId);
  }
  rt.messages[m.id] = { messageId, channelId: channel.id, publishedAt: new Date().toISOString(), index: m.index };
  saveRt(guild.id, rt);
  return { ok: true, edited, messageId, channelName: channel.name, jumpUrl: `https://discord.com/channels/${guild.id}/${channel.id}/${messageId}` };
}

async function removeMessage(client, guild, ref) {
  const cfg = messagesCfg(guild.id);
  const m = findMsg(cfg, ref);
  if (!m) return { ok: false, error: "Nachricht nicht gefunden." };
  const rt = loadRt(guild.id);
  const prev = rt.messages[m.id];
  if (prev?.messageId) {
    const channel = chanOf(guild, prev.channelId);
    if (channel) {
      try {
        const msg = await channel.messages.fetch(prev.messageId);
        // Nur die eigene Bot-Nachricht löschen – niemals Nutzernachrichten
        if (msg.author?.id === client.user.id) await msg.delete();
      } catch {}
    }
    delete rt.messages[m.id];
    saveRt(guild.id, rt);
  }
  return { ok: true, removed: true };
}

function messageStatus(guild, ref) {
  const cfg = messagesCfg(guild.id);
  const m = findMsg(cfg, ref);
  if (!m) return null;
  const rt = loadRt(guild.id);
  const prev = rt.messages[m.id];
  if (!prev?.messageId) return null;
  const ch = guild.channels.cache.get(String(prev.channelId || ""));
  return {
    messageId: prev.messageId, channelId: prev.channelId,
    channelName: ch?.name || null, publishedAt: prev.publishedAt || null,
    jumpUrl: `https://discord.com/channels/${guild.id}/${prev.channelId}/${prev.messageId}`
  };
}

// ---------- Auto-Refresh ----------
const refreshTimers = new Map();   // "gid:msgIndex" -> timeout
const refreshBusy = new Set();     // „gid:msgIndex" während eines Laufs

function triggerMatches(m, message, client) {
  if (m.auto.trigger === "mention") {
    const cid = client.user.id;
    return !!(message.mentions?.users?.has(cid) ||
      (message.content || "").includes(`<@${cid}>`) ||
      (message.content || "").includes(`<@!${cid}>`));
  }
  return true; // "all"
}

function autoRefresh(client, message) {
  const guild = message.guild;
  if (!guild) return;
  const cfg = messagesCfg(guild.id);
  if (!cfg.enabled) return;
  const isBotMsg = !!(message.author?.bot || message.author?.id === client.user.id);
  const targets = cfg.messages.filter(m => {
    if (!m.auto.enabled || String(m.channelId) !== String(message.channel.id)) return false;
    if (m.auto.ignoreBots && isBotMsg) return false;
    return triggerMatches(m, message, client);
  });
  for (const m of targets) {
    const key = `${guild.id}:${m.index}`;
    clearTimeout(refreshTimers.get(key));
    refreshTimers.set(key, setTimeout(() => {
      refreshTimers.delete(key);
      runRefresh(client, guild.id, m.index).catch(e => console.error("❌ Lunex-Nachricht Auto-Refresh:", e.message));
    }, m.auto.delay * 1000));
  }
}

async function runRefresh(client, gid, idx) {
  const key = `${gid}:${idx}`;
  if (refreshBusy.has(key)) return;
  refreshBusy.add(key);
  try {
    const guild = client.guilds.cache.get(gid);
    if (!guild) return;
    const cfg = messagesCfg(gid);
    if (!cfg.enabled) return;
    const m = cfg.messages[Number(idx) || 0];
    if (!m || !m.auto.enabled) return;
    const channel = chanOf(guild, m.channelId);
    if (!channel) return;
    const rt = loadRt(gid);
    const prev = rt.messages[m.id];
    if (!prev?.messageId) return;
    let oldMsg = null;
    try { oldMsg = await channel.messages.fetch(prev.messageId); } catch { /* bereits weg */ }
    // Sicherheitsnetz: niemals eine fremde Nachricht anfassen
    if (oldMsg && oldMsg.author?.id !== client.user.id) {
      delete rt.messages[m.id];
      saveRt(gid, rt);
      return;
    }
    const payload = buildPayload(m);
    if (!payload) return;
    if (oldMsg) { try { await oldMsg.delete(); } catch {} }
    const sent = await channel.send(payload);
    markOwn(sent.id);
    rt.messages[m.id] = { messageId: sent.id, channelId: channel.id, publishedAt: new Date().toISOString(), index: m.index };
    saveRt(gid, rt);
  } finally {
    refreshBusy.delete(key);
  }
}

// ---------- Interaktionen ----------
function registerLunexMessenger(client) {
  client.on("messageCreate", message => {
    try {
      if (!message.guild) return;
      if (isOwnRecent(message.id)) { ownSent.delete(String(message.id)); return; }
      autoRefresh(client, message);
    } catch {}
  });

  client.on("interactionCreate", async interaction => {
    const cid = String(interaction.customId || "");
    if (interaction.isButton() && cid.startsWith("lmsg_copy_")) {
      const mid = cid.slice(10);
      const guild = interaction.guild;
      if (!guild) return;
      const cfg = messagesCfg(guild.id);
      const m = cfg.messages.find(x => x.id === mid) || cfg.messages[Number(mid) || 0];
      const tpl = m?.template;
      if (!tpl?.enabled || !tpl.text) {
        return interaction.reply({ content: "❌ Für diese Nachricht ist keine Vorlage konfiguriert.", flags: 64 }).catch(() => {});
      }
      const snippet = "```\n" + tpl.text.slice(0, 1800) + "\n```";
      return interaction.reply({
        content: `📋 **${tpl.label || "Vorlage"}** – kopiere den Text, fülle ihn aus und sende ihn im Kanal:\n${snippet}`,
        flags: 64
      }).catch(() => {});
    }
  });
}

module.exports = { messagesCfg, publishMessage, removeMessage, messageStatus, registerLunexMessenger };
