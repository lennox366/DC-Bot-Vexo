"use strict";
// Lunex-Tickets: generisches, dashboard-gesteuertes Ticketsystem für jeden Server.
// Liest Lunex-Cloud/data/<guildId>.json -> config.tickets (panels, categories, fields, options)
// Commands/Interaktionen: lt_-Prefix, pro Guild isoliert.
const fs = require("fs"), path = require("path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } = require("discord.js");

const DATA_DIR = path.join(__dirname, "Lunex-Cloud", "data");
const cfgFile = id => path.join(DATA_DIR, `${id}.json`);
function loadCfg(gid) { try { return JSON.parse(fs.readFileSync(cfgFile(gid), "utf8")) || {}; } catch { return {}; } }
const tcfg = gid => (loadCfg(gid).tickets) || {};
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

  // Schließen-Button im Ticket
  if (id === "ltk_close" && interaction.isButton()) {
    const ch = interaction.channel;
    if (!/^ticket-/i.test(ch?.name || "")) return interaction.reply({ content: "❌ Kein Ticket-Kanal.", flags: 64 }).catch(() => {});
    await interaction.reply({ content: "🔒 Ticket wird geschlossen …" }).catch(() => {});
    setTimeout(() => ch.delete("Ticket geschlossen").catch(() => {}), 5000);
    return;
  }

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
        description: (c.channel ? `#${String(c.channel).replace(/^#/, "")}` : "").slice(0, 100) || undefined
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
}

async function createTicket(interaction, panel, cat, t, color, mode) {
  const guild = interaction.guild, user = interaction.user;
  const isUpdate = mode === "update";
  const fail = (msg) => isUpdate
    ? interaction.editReply({ content: msg, components: [] }).catch(() => {})
    : interaction.reply({ content: msg, flags: 64 }).catch(() => {});
  if (guild.channels.cache.find(c => c.name === `ticket-${user.username.toLowerCase().replace(/[^a-z0-9-_]/g, "-")}`)) {
    return fail("❌ Du hast bereits ein offenes Ticket.");
  }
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
  const safeName = `ticket-${user.username.toLowerCase().replace(/[^a-z0-9\-_]/g, "-").slice(0, 20)}`;
  let channel;
  try {
    channel = await guild.channels.create({
      name: safeName, type: ChannelType.GuildText, parent: parentId || undefined,
      topic: `Ticket von ${user.tag} · ${cat?.name || panel?.name || "Support"}`,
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
    new ButtonBuilder().setCustomId("ltk_close").setLabel("Schließen").setStyle(ButtonStyle.Danger).setEmoji("🔒")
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
  console.log("🎫 Lunex-Tickets initialisiert (Dashboard-gesteuert).");
}

module.exports = { initializeLunexTickets, postTicketPanels, handleLunexTicketInteraction };
