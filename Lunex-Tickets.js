"use strict";
// Lunex-Tickets: generisches, dashboard-gesteuertes Ticketsystem für jeden Server.
// Liest Lunex-Cloud/data/<guildId>.json -> config.tickets (panels, categories, fields, options)
// Commands/Interaktionen: lt_-Prefix, pro Guild isoliert.
const fs = require("fs"), path = require("path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
const cfgFile = id => path.join(DATA_DIR, `${id}.json`);
function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(cfgFile(gid), "utf8")) || {}; } catch { return {}; } }
const tcfg = gid => {
  const c = loadCfg(gid);
  const t = c.tickets || {};
  // Dashboard-Felder (ticket-log, ticket-color, ...) liegen in config.fields
  t.fields = { ...(c.fields || {}), ...(t.fields || {}) };
  return t;
};
const field = (t, k, d = "") => { const v = t?.fields?.[k]; return (v === undefined || v === null || v === "") ? d : String(v); };
const colorOf = t => { const m = /^#?([0-9a-f]{6})$/i.exec(field(t, "ticket-color")); return m ? parseInt(m[1], 16) : 0x5865f2; };

function resolveChannel(g, val) {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{17,20}$/.test(s)) return g.channels.cache.get(s) || null;
  const low = s.toLowerCase().replace(/^#/, "");
  return g.channels.cache.find(c => c.name && c.name.toLowerCase() === low) || null;
}
function resolveRole(g, val) {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{17,20}$/.test(s)) return g.roles.cache.get(s) || null;
  const low = s.toLowerCase().replace(/^@/, "");
  return g.roles.cache.find(r => r.name && r.name.toLowerCase() === low) || null;
}
function resolveRoles(g, val) {
  if (Array.isArray(val)) return val.map(v => resolveRole(g, v)).filter(Boolean);
  const r = resolveRole(g, val); return r ? [r] : [];
}
function buildPanel(t, p, color) {
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`🎫 ${p.name || "Support"}`)
    .setDescription(p.desc || "Klicke auf den Button, um ein Ticket zu erstellen.")
    .setFooter({ text: field(t, "ticket-footer", "Lunex Tickets") });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ltk_p_${p._i}`).setLabel((p.name || "Ticket").slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji("🎫")
  );
  return { embeds: [embed], components: [row] };
}

async function postTicketPanels(client, guild) {
  const t = tcfg(guild.id);
  const panels = Array.isArray(t.panels) ? t.panels : [];
  if (!panels.length) return { ok: false, error: "Keine Panels konfiguriert (Dashboard → Tickets → Panels)." };
  const color = colorOf(t);
  const posted = [], failed = [];
  for (let i = 0; i < panels.length; i++) {
    const p = { ...panels[i], _i: i };
    const ch = resolveChannel(guild, p.channel);
    if (!ch || ch.type !== ChannelType.GuildText) { failed.push(`${p.name}: Kanal nicht gefunden`); continue; }
    try {
      await ch.send(buildPanel(t, p, color));
      posted.push(`${p.name} → #${ch.name}`);
    } catch (e) { failed.push(`${p.name}: ${e.message}`); }
  }
  return { ok: posted.length > 0, posted, failed };
}

async function handleLunexTicketInteraction(interaction) {
  const id = interaction.customId || "";
  if (!id.startsWith("ltk_")) return;
  const guild = interaction.guild;
  if (!guild) return;
  const t = tcfg(guild.id);
  const color = colorOf(t);

  // Ticket-Aktionen (claim/close/reopen) werden unten in handleTicketAction behandelt

  // Panel-Button → Kategorie-Auswahl (ephemeral)
  const pm = id.match(/^ltk_p_(\d+)$/);
  if (pm && interaction.isButton()) {
    const pIdx = Number(pm[1]);
    const panels = Array.isArray(t.panels) ? t.panels : [];
    const cats = Array.isArray(t.categories) ? t.categories : [];
    const panel = panels[pIdx];
    if (!panel) return;
    if (!cats.length) {
      // Keine Kategorien → direktes Ticket ohne Auswahl
      return createTicket(interaction, panel, cats[0] || null, t, color);
    }
    const select = new (require("discord.js").StringSelectMenuBuilder)()
      .setCustomId(`ltk_c_${pIdx}`)
      .setPlaceholder("Wähle eine Kategorie …")
      .addOptions(cats.slice(0, 25).map((c, i) => ({
        label: String(c.name || `Kategorie ${i + 1}`).slice(0, 100),
        value: String(i),
        emoji: c.emoji || undefined,
        description: (c.desc ? String(c.desc) : (c.channel ? `#${String(c.channel).replace(/^#/, "")}` : "")).slice(0, 100) || undefined
      })));
    const row = new ActionRowBuilder().addComponents(select);
    return interaction.reply({ content: `**${panel.name || "Ticket"}**\nWähle eine Kategorie:`, components: [row], flags: 64 }).catch(() => {});
  }

  // Kategorie-Select → Ticket erstellen
  const cm = id.match(/^ltk_c_(\d+)$/);
  if (cm && interaction.isStringSelectMenu()) {
    const pIdx = Number(cm[1]);
    const panels = Array.isArray(t.panels) ? t.panels : [];
    const cats = Array.isArray(t.categories) ? t.categories : [];
    const panel = panels[pIdx];
    const cat = cats[Number(interaction.values[0])];
    if (!panel) return interaction.update({ content: "❌ Panel nicht mehr vorhanden.", components: [] }).catch(() => {});
    await interaction.update({ content: "⏳ Ticket wird erstellt …", components: [] }).catch(() => {});
    return createTicket(interaction, panel, cat || null, t, color, "update");
  }

  // Ticket-Aktionen: Übernehmen / Schließen / Wieder öffnen
  if (["ltk_claim", "ltk_close", "ltk_reopen"].includes(id) && interaction.isButton()) {
    return handleTicketAction(interaction, id, t, color);
  }
}

const claimedTickets = new Map(); // channelId -> {by, at}
const pendingClose = new Map();   // channelId -> timestamp (Zweitklick innerhalb 60s)
const lastDmNotify = new Map();   // channelId -> timestamp

function ticketCreatorId(channel) {
  const m = /uid:(\d{5,25})/.exec(channel?.topic || "");
  return m ? m[1] : null;
}
function isStaff(member, cat) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages) || member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const staff = resolveRoles(member.guild, cat?.roles || "");
  return staff.some(r => member.roles.cache.has(r.id));
}

async function handleTicketAction(interaction, id, t, color) {
  const ch = interaction.channel;
  if (!ch || !/^ticket-/i.test(ch.name) && !/^closed-/i.test(ch.name)) {
    return interaction.reply({ content: "❌ Kein Ticket-Kanal.", flags: 64 }).catch(() => {});
  }
  const member = interaction.member;
  const creatorId = ticketCreatorId(ch);
  const isCreator = creatorId && interaction.user.id === creatorId;
  // Kategorie über Topic-Namen grob zuordnen (für Rollenprüfung)
  const cats = Array.isArray(t.categories) ? t.categories : [];
  const topicCat = cats.find(c => ch.topic && ch.topic.includes(c.name || "§§§")) || null;
  const staff = isStaff(member, topicCat);
  const closed = /^closed-/i.test(ch.name);

  if (id === "ltk_claim") {
    if (closed) return interaction.reply({ content: "❌ Ticket ist geschlossen.", flags: 64 }).catch(() => {});
    if (!staff) return interaction.reply({ content: "❌ Nur das Team kann Tickets übernehmen.", flags: 64 }).catch(() => {});
    const cur = claimedTickets.get(ch.id);
    if (cur && cur.by !== interaction.user.id) {
      return interaction.reply({ content: `✅ Bereits übernommen von <@${cur.by}>.`, flags: 64 }).catch(() => {});
    }
    claimedTickets.set(ch.id, { by: interaction.user.id, at: Date.now() });
    await ch.send(`🙋 <@${interaction.user.id}> hat dieses Ticket übernommen.`).catch(() => {});
    return interaction.reply({ content: "✅ Ticket übernommen.", flags: 64 }).catch(() => {});
  }

  if (id === "ltk_reopen") {
    if (!closed) return interaction.reply({ content: "❌ Ticket ist bereits offen.", flags: 64 }).catch(() => {});
    if (!staff && !isCreator) return interaction.reply({ content: "❌ Keine Berechtigung.", flags: 64 }).catch(() => {});
    const newName = ch.name.replace(/^closed-/, "").slice(0, 100);
    await ch.setName(newName, "Ticket wieder geöffnet").catch(() => {});
    await ch.send("🔓 Ticket wurde wieder geöffnet.").catch(() => {});
    return interaction.reply({ content: "✅ Ticket wieder geöffnet.", flags: 64 }).catch(() => {});
  }

  // ltk_close – zweistufig mit Bestätigung (60s Fenster)
  if (!staff && !isCreator) return interaction.reply({ content: "❌ Nur das Team oder der Ersteller darf schließen.", flags: 64 }).catch(() => {});
  if (closed) return interaction.reply({ content: "❌ Ticket ist bereits geschlossen.", flags: 64 }).catch(() => {});
  const last = pendingClose.get(ch.id) || 0;
  if (Date.now() - last > 60_000) {
    pendingClose.set(ch.id, Date.now());
    return interaction.reply({ content: "⚠️ **Wirklich schließen?** Klicke erneut innerhalb von 60 Sekunden auf den Button.", flags: 64 }).catch(() => {});
  }
  pendingClose.delete(ch.id);
  const newName = `closed-${ch.name}`.slice(0, 100);
  await ch.setName(newName, "Ticket geschlossen").catch(() => {});
  const logCh = resolveChannel(interaction.guild, (t.fields || {})["ticket-log"]);
  if (logCh) {
    await logCh.send({ embeds: [new EmbedBuilder().setColor(0xed4245).setTitle("🔒 Ticket geschlossen").addFields(
      { name: "Kanal", value: `${ch} (${ch.id})` },
      { name: "Geschlossen von", value: `<@${interaction.user.id}>` }
    ).setTimestamp()] }).catch(() => {});
  }
  await interaction.reply({ content: "🔒 Ticket geschlossen. Nutze **Wieder öffnen** zum Reaktivieren.", flags: 64 }).catch(() => {});
}

async function createTicket(interaction, panel, cat, t, color, mode) {
  const guild = interaction.guild, user = interaction.user;
  const isUpdate = mode === "update";
  const fail = (msg) => isUpdate
    ? interaction.editReply({ content: msg, components: [] }).catch(() => {})
    : interaction.reply({ content: msg, flags: 64 }).catch(() => {});
  const openTickets = [...guild.channels.cache.values()].filter(c =>
    !c.name.startsWith("closed-") && (c.topic || "").includes(`uid:${user.id}`)
  );
  if (openTickets.length) return fail("❌ Du hast bereits ein offenes Ticket.");
  const maxTickets = Math.max(0, parseInt(cat?.maxTickets, 10) || 0);
  if (maxTickets > 0 && openTickets.length >= maxTickets) return fail(`❌ Limit erreicht: maximal ${maxTickets} offene Tickets pro Nutzer.`);
  // Ziel-Kanal: Kategorie-Kanal → dessen Kategorie; sonst Panel-Kanal → dessen Kategorie; sonst erster Textkanal
  const targetCh = resolveChannel(guild, cat?.channel) || resolveChannel(guild, panel?.channel);
  let parentId = null;
  if (targetCh?.type === ChannelType.GuildCategory) parentId = targetCh.id;
  else if (targetCh?.parentId) parentId = targetCh.parentId;
  else {
    const catCh = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory);
    if (catCh) parentId = catCh.id;
  }
  const staffRoles = resolveRoles(guild, cat?.roles || field(t, "ticket-delete-roles"));
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
    ...staffRoles.map(r => ({ id: r.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels] }))
  ];
  const me = guild.members.me;
  if (me && me.permissions.has(PermissionFlagsBits.ManageChannels)) {
    overwrites.push({ id: me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] });
  }
  const safeUser = user.username.toLowerCase().replace(/[^a-z0-9\-_]/g, "-").slice(0, 20);
  const tpl = String(cat?.nameTemplate || "").trim();
  let safeName;
  if (tpl) {
    const seq = [...guild.channels.cache.values()].filter(c => /^(ticket|closed|[a-z])/i.test(c.name)).length + 1;
    const catSlug = String(cat?.name || "ticket").toLowerCase().replace(/[^a-z0-9\-_]/g, "-").slice(0, 20) || "ticket";
    safeName = tpl.replaceAll("{user}", safeUser).replaceAll("{number}", String(seq)).replaceAll("{category}", catSlug)
      .toLowerCase().replace(/[^a-z0-9\-_]/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, 90) || `ticket-${safeUser}`;
  } else {
    safeName = `ticket-${safeUser}`;
  }
  let channel;
  try {
    channel = await guild.channels.create({
      name: safeName, type: ChannelType.GuildText, parent: parentId || undefined,
      topic: `Ticket von ${user.tag} · ${cat?.name || panel?.name || "Support"} · uid:${user.id}`,
      permissionOverwrites: overwrites
    });
  } catch (e) {
    return fail(`❌ Ticket-Kanal konnte nicht erstellt werden: ${e.message}`);
  }
  const logCh = resolveChannel(guild, field(t, "ticket-log"));
  const welcome = new EmbedBuilder()
    .setColor(color)
    .setTitle(`🎫 ${panel?.name || "Ticket"}${cat?.name ? ` · ${cat.name}` : ""}`)
    .setDescription(`Hallo ${user}! Ticket wurde erstellt.\n\n**Kategorie:** ${cat?.name || "—"}\n**Kanal:** ${channel}\n\nTeam wird sich bald bei dir melden.`)
    .setFooter({ text: field(t, "ticket-footer", "Lunex Tickets") })
    .setTimestamp();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ltk_claim").setLabel("Übernehmen").setStyle(ButtonStyle.Secondary).setEmoji("🙋"),
    new ButtonBuilder().setCustomId("ltk_close").setLabel("Schließen").setStyle(ButtonStyle.Danger).setEmoji("🔒"),
    new ButtonBuilder().setCustomId("ltk_reopen").setLabel("Wieder öffnen").setStyle(ButtonStyle.Success).setEmoji("🔓")
  );
  await channel.send({ content: `${user} ${staffRoles.map(r => `<@&${r.id}>`).join(" ")}`.trim(), embeds: [welcome], components: [row] }).catch(() => {});
  if (logCh) {
    await logCh.send({ embeds: [new EmbedBuilder().setColor(color).setTitle("🎫 Ticket erstellt").addFields(
      { name: "Ersteller", value: `${user.tag} (${user.id})` },
      { name: "Panel", value: panel?.name || "—" },
      { name: "Kategorie", value: cat?.name || "—" },
      { name: "Kanal", value: `${channel} (${channel.id})` }
    ).setTimestamp()] }).catch(() => {});
  }
  if (isUpdate) {
    await interaction.editReply({ content: `✅ Dein Ticket wurde erstellt: ${channel}`, components: [] }).catch(() => {});
  } else {
    await interaction.reply({ content: `✅ Dein Ticket wurde erstellt: ${channel}`, flags: 64 }).catch(() => {});
  }
}

let initialized = false;
function initializeLunexTickets(client) {
  if (initialized || !client) return;
  initialized = true;
  client.on("interactionCreate", handleLunexTicketInteraction);
  // DM an Ticket-Ersteller bei neuer Team-Antwort (max. 1×/30s pro Ticket)
  client.on("messageCreate", async (msg) => {
    try {
      if (msg.author?.bot || !msg.guild || !msg.channel?.name || !/^(ticket|closed)-/i.test(msg.channel.name)) return;
      if (Date.now() - (lastDmNotify.get(msg.channel.id) || 0) < 30_000) return;
      const creatorId = ticketCreatorId(msg.channel);
      if (!creatorId || msg.author.id === creatorId) return;
      const member = msg.member;
      const isTeam = member && (member.permissions.has(PermissionFlagsBits.ManageMessages) || member.permissions.has(PermissionFlagsBits.Administrator));
      if (!isTeam) return;
      lastDmNotify.set(msg.channel.id, Date.now());
      const user = await client.users.fetch(creatorId).catch(() => null);
      if (!user) return;
      await user.send(`💬 **Neue Antwort** in deinem Ticket ${msg.channel.name} auf **${msg.guild.name}**:\n„${msg.content.slice(0, 200)}“`).catch(() => {});
    } catch {}
  });
  console.log("🎫 Lunex-Tickets initialisiert (Dashboard-gesteuert).");
}

module.exports = { initializeLunexTickets, postTicketPanels, handleLunexTicketInteraction };
