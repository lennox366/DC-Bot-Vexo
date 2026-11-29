// =====================================================
// 🚪 ABMELDE-SYSTEM (NoVex RP)
// =====================================================
// Slash-Commands:
//   /abmeldepanel      -> Abmelde-Panel mit Buttons
//   /abmeldeliste      -> Liste aller aktiven Abmeldungen
//   /abmeldestatistik  -> Statistik über Abmeldungen
//
// Funktionen:
//   - Abmelden / Abmeldung beenden / Abbrechen per Buttons
//   - Grund optional per Modal, Bestätigung vor dem Speichern
//   - Nickname-Kennzeichnung "(AB) Name" (Original wird gespeichert)
//   - Dauerhafte Speicherung in abmeldungen.json
//   - Auto-Update der Liste nach jeder Änderung
// =====================================================

const fs = require("fs");
const path = require("path");
const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags,
    PermissionsBitField,
    SlashCommandBuilder
} = require("discord.js");

const DB_FILE = path.join(__dirname, "abmeldungen.json");
const PANEL_COLOR = 0x5865F2;
const PANEL_COLOR_OK = 0x57F287;
const PANEL_COLOR_WARN = 0xFEE75C;
const PANEL_COLOR_ERR = 0xED4245;

// Pending-Gründe für die Bestätigung (userId -> reason)
const pendingAbsenceReasons = new Map();
const PENDING_TTL = 5 * 60 * 1000;

// showModal kann fehlschlagen, wenn das Interaction-Token abgelaufen ist
// (Button auf altem Panel, Bot-Neustart zwischendurch). Ruhig loggen.
async function safeShowModal(interaction, modal) {
    try {
        await interaction.showModal(modal);
    } catch (error) {
        if (error?.code === 10062 || error?.rawError?.code === 10062) {
            console.log("⚠️ [ABMELDE] Interaction abgelaufen (altes Panel/Neustart) – Modal nicht geöffnet.");
            return;
        }
        console.error("❌ [ABMELDE] Modal konnte nicht geöffnet werden:", error);
    }
}

// =====================================================
// SPEICHER
// =====================================================

function loadDb() {
    try {
        if (!fs.existsSync(DB_FILE)) return { guilds: {} };
        const data = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
        return data && typeof data === "object" && data.guilds ? data : { guilds: {} };
    } catch (error) {
        console.error("❌ [ABMELDE] Datenbank konnte nicht gelesen werden:", error);
        return { guilds: {} };
    }
}

function saveDb(db) {
    const temp = DB_FILE + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(temp, DB_FILE);
}

function guildData(db, guildId) {
    if (!db.guilds[guildId]) {
        db.guilds[guildId] = {
            active: {},      // userId -> { since, reason, originalNickname }
            endedCount: 0,   // wie oft Abmeldungen insgesamt beendet wurden
            panelChannelId: null,
            panelMessageId: null,
            lastListChannelId: null,
            lastListMessageIds: []
        };
    }
    return db.guilds[guildId];
}

function getActiveAbsence(db, guildId, userId) {
    const data = guildData(db, guildId);
    return data.active[userId] || null;
}

// =====================================================
// HILFSFUNKTIONEN
// =====================================================

function formatDuration(ms) {
    if (ms < 0) ms = 0;
    const minutes = Math.floor(ms / 60000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;

    const parts = [];
    if (days) parts.push(`${days} Tag${days === 1 ? "" : "e"}`);
    if (hours) parts.push(`${hours} Stunde${hours === 1 ? "" : "n"}`);
    if (mins && days === 0) parts.push(`${mins} Minute${mins === 1 ? "" : "n"}`);
    if (!parts.length) parts.push("weniger als 1 Minute");
    return parts.slice(0, 2).join(" und ");
}

function germanDateTime(date) {
    return date.toLocaleString("de-DE", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
    });
}

function buildPanelEmbed() {
    return new EmbedBuilder()
        .setColor(PANEL_COLOR)
        .setTitle("🚪 ・ ABMELDUNG ・ LunexCloud")
        .setDescription(
            "▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬\n" +
            "📋 Melde dich für einen bestimmten Zeitraum ab, wenn du nicht erreichbar bist.\n" +
            "Während der Abmeldung trägt dein Name das Kürzel **(AB)**.\n" +
            "▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬"
        )
        .addFields(
            { name: "🚪 Abmelden", value: "Startet deine Abmeldung (Grund optional)", inline: true },
            { name: "↩️ Abmeldung beenden", value: "Beendet deine laufende Abmeldung", inline: true },
            { name: "❌ Abbrechen", value: "Bricht den aktuellen Vorgang ab", inline: true }
        )
        .setFooter({ text: "LunexCloud • Abmelde-System" })
        .setTimestamp();
}

function panelRows() {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("abm_abschreiben").setLabel("🚪 Abmelden").setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId("abm_beenden").setLabel("↩️ Abmeldung beenden").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId("abm_abbrechen").setLabel("❌ Abbrechen").setStyle(ButtonStyle.Secondary)
        )
    ];
}

// =====================================================
// NICKNAME (AB)
// =====================================================

async function applyAbsenceNickname(member, reason) {
    const current = member.nickname || member.user.globalName || member.user.username;
    // Doppeltes (AB) verhindern
    const base = current.replace(/^\(AB\)\s*/i, "");
    const desired = `(AB) ${base}`.slice(0, 32);
    if (member.nickname === desired) return { changed: false };
    await member.setNickname(desired, `Abmelde-System: Abmeldung gestartet (${reason || "kein Grund"})`);
    return { changed: true };
}

async function removeAbsenceNickname(member, originalNickname) {
    // Exakt den gespeicherten Original-Nickname wiederherstellen.
    const desired = originalNickname === null || originalNickname === undefined
        ? null
        : String(originalNickname).slice(0, 32);
    if ((member.nickname || null) === desired) return { changed: false };
    await member.setNickname(desired, "Abmelde-System: Abmeldung beendet");
    return { changed: true };
}

// =====================================================
// ABMELDELISTE (Auto-Update)
// =====================================================

function buildAbsenceListEmbeds(guild, data) {
    const entries = Object.entries(data.active || {})
        .map(([userId, info]) => ({ userId, ...info }))
        .sort((a, b) => new Date(a.since) - new Date(b.since));

    const embeds = [];
    let lines = [];
    let size = 0;
    let page = 1;

    const pushPage = () => {
        if (!lines.length) return;
        embeds.push(new EmbedBuilder()
            .setColor(PANEL_COLOR)
            .setTitle(page === 1 ? "🚪 ABMELDELISTE" : `🚪 ABMELDELISTE (${page})`)
            .setDescription(lines.join("\n"))
            .setFooter({ text: `${entries.length} abgemeldet • ${data.endedCount || 0} Abmeldungen beendet` })
            .setTimestamp(new Date()));
        page++;
        lines = [];
        size = 0;
    };

    const append = line => {
        if (size + line.length + 1 > 3800) pushPage();
        lines.push(line);
        size += line.length + 1;
    };

    if (!entries.length) {
        embeds.push(new EmbedBuilder()
            .setColor(PANEL_COLOR_OK)
            .setTitle("🚪 ABMELDELISTE")
            .setDescription("✅ Aktuell ist **niemand** abgemeldet.")
            .setTimestamp(new Date()));
        return embeds;
    }

    for (const entry of entries) {
        const since = new Date(entry.since);
        const duration = formatDuration(Date.now() - since.getTime());
        append(
            `👤 **<@${entry.userId}>**\n` +
            `└ 🆔 \`${entry.userId}\`\n` +
            `└ 🕐 Abgemeldet seit: <t:${Math.floor(since.getTime() / 1000)}:F> (${germanDateTime(since)})\n` +
            `└ ⏳ Dauer: **${duration}**\n` +
            (entry.reason ? `└ 📝 Grund: ${entry.reason.slice(0, 200)}` : `└ 📝 Grund: –`) +
            `\n`
        );
    }
    pushPage();
    return embeds.slice(0, 10);
}

async function updateAbsenceList(guild) {
    const db = loadDb();
    const data = guildData(db, guild.id);

    // Fallback: Panel-Channel nutzen, falls noch keine Liste existiert
    if (!data.lastListChannelId && data.panelChannelId) {
        data.lastListChannelId = data.panelChannelId;
        data.lastListMessageIds = [];
        saveDb(db);
    }
    if (!data.lastListChannelId) return;

    try {
        const channel = await guild.channels.fetch(data.lastListChannelId);
        if (!channel?.isTextBased()) return;
        const embeds = buildAbsenceListEmbeds(guild, data);

        // Keine gespeicherte Liste -> neu im Channel erstellen
        if (!data.lastListMessageIds?.length) {
            for (const embed of embeds) {
                const sent = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
                data.lastListMessageIds.push(sent.id);
            }
            saveDb(db);
            return;
        }

        for (let i = 0; i < embeds.length; i++) {
            const messageId = data.lastListMessageIds[i];
            if (messageId) {
                const msg = await channel.messages.fetch(messageId).catch(() => null);
                if (msg) {
                    await msg.edit({ embeds: [embeds[i]], allowedMentions: { parse: [] } });
                    continue;
                }
            }
            const sent = await channel.send({ embeds: [embeds[i]], allowedMentions: { parse: [] } });
            data.lastListMessageIds[i] = sent.id;
            saveDb(db);
        }
        // Überschüssige Seiten löschen
        for (const oldId of data.lastListMessageIds.slice(embeds.length)) {
            const msg = await channel.messages.fetch(oldId).catch(() => null);
            if (msg) await msg.delete().catch(() => {});
        }
        data.lastListMessageIds = data.lastListMessageIds.slice(0, embeds.length);
        saveDb(db);
    } catch (error) {
        console.error("❌ [ABMELDE] Listen-Update fehlgeschlagen:", error.message);
    }
}

// =====================================================
// AKTIONEN
// =====================================================

async function startAbsence(interaction, reason) {
    if (!interaction.guild) {
        return interaction.reply({ content: "❌ Nur auf einem Server möglich.", flags: MessageFlags.Ephemeral });
    }

    const db = loadDb();
    const existing = getActiveAbsence(db, interaction.guildId, interaction.user.id);
    if (existing) {
        return interaction.reply({
            content: `❌ Du bist bereits abgemeldet (seit <t:${Math.floor(new Date(existing.since).getTime() / 1000)}:R>).`,
            flags: MessageFlags.Ephemeral
        });
    }

    const member = interaction.member;
    const originalNickname = member.nickname ?? null;

    const data = guildData(db, interaction.guildId);
    data.active[interaction.user.id] = {
        since: new Date().toISOString(),
        reason: reason || null,
        originalNickname
    };
    saveDb(db);

    let nickWarning = null;
    try {
        const nickResult = await applyAbsenceNickname(member, reason);
        if (!nickResult.changed) nickWarning = "Der Nickname war bereits aktuell.";
    } catch (error) {
        nickWarning = `⚠️ Nickname konnte nicht gesetzt werden: ${error.message}`;
    }

    await updateAbsenceList(interaction.guild);

    const embed = new EmbedBuilder()
        .setColor(PANEL_COLOR_OK)
        .setTitle("✅ ABMELDUNG GESTARTET")
        .setDescription(
            `Du bist jetzt abgemeldet.\n` +
            `🕐 Seit: <t:${Math.floor(Date.now() / 1000)}:F>\n` +
            (reason ? `📝 Grund: ${reason}` : "") +
            `\n\nDein Name trägt jetzt das Kürzel **(AB)**.`
        )
        .setFooter({ text: "LunexCloud • Abmelde-System" })
        .setTimestamp();

    await interaction.reply({
        embeds: [embed],
        components: panelRows(),
        flags: MessageFlags.Ephemeral
    }).catch(console.error);

    if (nickWarning) {
        await interaction.followUp({ content: nickWarning, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
}

async function endAbsence(interaction) {
    const db = loadDb();
    const data = guildData(db, interaction.guildId);
    const entry = data.active[interaction.user.id];

    if (!entry) {
        return interaction.reply({
            content: "❌ Du hast keine aktive Abmeldung.",
            flags: MessageFlags.Ephemeral
        });
    }

    const member = interaction.member;
    let nickWarning = null;
    try {
        await removeAbsenceNickname(member, entry.originalNickname);
    } catch (error) {
        nickWarning = `⚠️ Nickname konnte nicht wiederhergestellt werden: ${error.message}`;
    }

    const sinceDate = new Date(entry.since);
    const duration = formatDuration(Date.now() - sinceDate.getTime());

    delete data.active[interaction.user.id];
    data.endedCount = (data.endedCount || 0) + 1;
    saveDb(db);

    await updateAbsenceList(interaction.guild);

    const embed = new EmbedBuilder()
        .setColor(PANEL_COLOR)
        .setTitle("✅ ABMELDUNG BEENDET")
        .setDescription(
            `Deine Abmeldung wurde beendet.\n` +
            `🕐 Abgemeldet von: <t:${Math.floor(sinceDate.getTime() / 1000)}:F>\n` +
            `⏳ Gesamte Dauer: **${duration}**\n\n` +
            `Dein ursprünglicher Nickname wurde wiederhergestellt.`
        )
        .setFooter({ text: "LunexCloud • Abmelde-System" })
        .setTimestamp();

    await interaction.reply({ embeds: [embed], components: panelRows(), flags: MessageFlags.Ephemeral }).catch(console.error);

    if (nickWarning) {
        await interaction.followUp({ content: nickWarning, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
}

// =====================================================
// INTERACTION-HANDLER
// =====================================================

async function handleAbsenceInteraction(interaction) {
    // Buttons
    if (interaction.isButton()) {
        const id = interaction.customId;

        if (id === "abm_abschreiben") {
            const modal = new ModalBuilder()
                .setCustomId("abm_abschreib_modal")
                .setTitle("Abmeldung starten");
            modal.addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId("abm_reason")
                        .setLabel("Grund (optional)")
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(false)
                        .setMaxLength(500)
                        .setPlaceholder("z. B. Urlaub, Schule, Arbeit …")
                )
            );
            return safeShowModal(interaction, modal);
        }

        if (id === "abm_beenden") {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
            return endAbsence(interaction);
        }

        if (id === "abm_abbrechen") {
            return interaction.reply({
                content: "❌ Vorgang abgebrochen. Es wurde nichts verändert.",
                flags: MessageFlags.Ephemeral
            }).catch(console.error);
        }

        if (id === "abm_abschreib_confirm") {
            const reason = pendingAbsenceReasons.get(interaction.user.id) || null;
            pendingAbsenceReasons.delete(interaction.user.id);
            await interaction.deferUpdate().catch(() => {});
            return startAbsence(interaction, reason);
        }

        if (id === "abm_abschreib_cancel") {
            pendingAbsenceReasons.delete(interaction.user.id);
            return interaction.update({
                content: "❌ Abmeldung abgebrochen. Es wurde nichts verändert.",
                embeds: [],
                components: []
            }).catch(console.error);
        }
    }

    // Modal: Grund abfragen -> Bestätigung
    if (interaction.isModalSubmit() && interaction.customId === "abm_abschreib_modal") {
        const reason = (interaction.fields.getTextInputValue("abm_reason") || "").trim() || null;

        // Pending mit Timestamp speichern (TTL)
        pendingAbsenceReasons.set(interaction.user.id, { reason, at: Date.now() });

        // Alte Pending-Einträge aufräumen
        for (const [uid, p] of pendingAbsenceReasons) {
            if (Date.now() - p.at > PENDING_TTL) pendingAbsenceReasons.delete(uid);
        }

        const confirmEmbed = new EmbedBuilder()
            .setColor(PANEL_COLOR_WARN)
            .setTitle("⚠️ ABMELDUNG BESTÄTIGEN")
            .setDescription(
                `Möchtest du dich wirklich abmelden?\n\n` +
                (reason ? `📝 Grund: ${reason}` : "📝 Grund: –") +
                `\n\nDein Nickname erhält das Kürzel **(AB)**.`
            )
            .setFooter({ text: "LunexCloud • Abmelde-System" })
            .setTimestamp();

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("abm_abschreib_confirm").setLabel("✅ Ja, abmelden").setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId("abm_abschreib_cancel").setLabel("❌ Abbrechen").setStyle(ButtonStyle.Secondary)
        );

        return interaction.reply({ embeds: [confirmEmbed], components: [row], flags: MessageFlags.Ephemeral }).catch(console.error);
    }
}

// =====================================================
// SLASH-COMMANDS
// =====================================================

async function handleAbsenceSlash(interaction) {
    const { commandName } = interaction;

    if (commandName === "abmeldepanel") {
        if (!interaction.guild) {
            return interaction.reply({ content: "❌ Nur auf einem Server möglich.", flags: MessageFlags.Ephemeral });
        }

        // Altes Panel löschen (nur eine aktive Panel-Nachricht pro Server)
        const db = loadDb();
        const data = guildData(db, interaction.guildId);
        if (data.panelChannelId && data.panelMessageId && data.panelChannelId === interaction.channelId) {
            const old = await interaction.channel.messages.fetch(data.panelMessageId).catch(() => null);
            if (old) await old.delete().catch(() => {});
        }

        const panelMessage = await interaction.reply({
            embeds: [buildPanelEmbed()],
            components: panelRows(),
            allowedMentions: { parse: [] }
        }).catch(error => {
            console.error("❌ [ABMELDE] Panel konnte nicht erstellt werden:", error);
            return null;
        });

        if (panelMessage) {
            data.panelChannelId = interaction.channelId;
            data.panelMessageId = panelMessage.id;
            saveDb(db);
        }

        return interaction.followUp({
            content: "✅ Abmelde-Panel wurde erstellt.",
            flags: MessageFlags.Ephemeral
        }).catch(() => {});
    }

    if (commandName === "abmeldeliste") {
        if (!interaction.guild) {
            return interaction.reply({ content: "❌ Nur auf einem Server möglich.", flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply().catch(() => {});
        try {
            const db = loadDb();
            const data = guildData(db, interaction.guildId);
            const embeds = buildAbsenceListEmbeds(interaction.guild, data);
            const msg = await interaction.editReply({ embeds, allowedMentions: { parse: [] } });
            // Für Auto-Update speichern
            data.lastListChannelId = msg.channel.id;
            data.lastListMessageIds = [msg.id];
            saveDb(db);
        } catch (error) {
            console.error("❌ [ABMELDE] /abmeldeliste Fehler:", error);
            await interaction.editReply({ content: "❌ Die Abmelde-Liste konnte nicht erstellt werden." }).catch(() => {});
        }
        return;
    }

    if (commandName === "abmeldestatistik") {
        if (!interaction.guild) {
            return interaction.reply({ content: "❌ Nur auf einem Server möglich.", flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply().catch(() => {});
        try {
            const db = loadDb();
            const data = guildData(db, interaction.guildId);
            const entries = Object.entries(data.active || {})
                .map(([userId, info]) => ({ userId, ...info }))
                .sort((a, b) => new Date(a.since) - new Date(b.since));

            const embed = new EmbedBuilder()
                .setColor(PANEL_COLOR)
                .setTitle("📊 ABMELDE-STATISTIK")
                .setDescription(
                    `👥 Aktuell abgemeldet: **${entries.length}**\n` +
                    `✅ Bereits beendete Abmeldungen: **${data.endedCount || 0}**`
                )
                .setFooter({ text: "LunexCloud • Abmelde-System" })
                .setTimestamp();

            if (entries.length) {
                const fields = entries.slice(0, 25).map(entry => {
                    const since = new Date(entry.since);
                    const duration = formatDuration(Date.now() - since.getTime());
                    return {
                        name: `👤 <@${entry.userId}>`,
                        value:
                            `🕐 Abgemeldet seit: <t:${Math.floor(since.getTime() / 1000)}:F>\n` +
                            `⏳ Dauer: **${duration}**` +
                            (entry.reason ? `\n📝 Grund: ${entry.reason.slice(0, 100)}` : ""),
                        inline: false
                    };
                });
                embed.addFields(fields);
                if (entries.length > 25) {
                    embed.addFields({ name: "…", value: `+${entries.length - 25} weitere`, inline: false });
                }
            } else {
                embed.addFields({ name: "Status", value: "✅ Niemand ist aktuell abgemeldet.", inline: false });
            }

            await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
        } catch (error) {
            console.error("❌ [ABMELDE] /abmeldestatistik Fehler:", error);
            await interaction.editReply({ content: "❌ Die Statistik konnte nicht erstellt werden." }).catch(() => {});
        }
        return;
    }
}

// =====================================================
// INITIALISIERUNG
// =====================================================

const abmeldeCommands = [
    new SlashCommandBuilder().setName("abmeldepanel").setDescription("Erstellt das Abmelde-Panel"),
    new SlashCommandBuilder().setName("abmeldeliste").setDescription("Zeigt alle aktuellen Abmeldungen"),
    new SlashCommandBuilder().setName("abmeldestatistik").setDescription("Zeigt Abmelde-Statistiken")
].map(c => c.toJSON());

function initializeAbmeldeSystem(client) {
    if (client.__AbmeldeSystemRegistered) return;
    client.__AbmeldeSystemRegistered = true;

    client.on("interactionCreate", async (interaction) => {
        try {
            // Slash-Commands
            if (interaction.isChatInputCommand() &&
                ["abmeldepanel", "abmeldeliste", "abmeldestatistik"].includes(interaction.commandName)) {
                await handleAbsenceSlash(interaction);
                return;
            }

            // Buttons & Modals (nur eigene customIds)
            if (interaction.isButton() && String(interaction.customId).startsWith("abm_")) {
                await handleAbsenceInteraction(interaction);
                return;
            }
            if (interaction.isModalSubmit() && interaction.customId === "abm_abschreib_modal") {
                await handleAbsenceInteraction(interaction);
                return;
            }
        } catch (error) {
            console.error("❌ [ABMELDE] Interaktionsfehler:", error);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "❌ Ein Fehler ist im Abmelde-System aufgetreten.",
                    flags: MessageFlags.Ephemeral
                }).catch(() => {});
            }
        }
    });

    // Panel nach Neustart wiederherstellen, falls die Nachricht gelöscht wurde
    client.once("clientReady", () => {
        (async () => {
            const db = loadDb();
            for (const [guildId, data] of Object.entries(db.guilds || {})) {
                if (!data.panelChannelId) continue;
                try {
                    const guild = await client.guilds.fetch(guildId).catch(() => null);
                    if (!guild) continue;
                    const channel = await guild.channels.fetch(data.panelChannelId).catch(() => null);
                    if (!channel?.isTextBased()) continue;

                    let exists = false;
                    if (data.panelMessageId) {
                        const msg = await channel.messages.fetch(data.panelMessageId).catch(() => null);
                        exists = !!msg;
                    }
                    if (!exists) {
                        const sent = await channel.send({
                            embeds: [buildPanelEmbed()],
                            components: panelRows(),
                            allowedMentions: { parse: [] }
                        });
                        data.panelMessageId = sent.id;
                        saveDb(db);
                        console.log(`🚪 [ABMELDE] Panel für Guild ${guildId} neu erstellt.`);
                    }
                } catch (error) {
                    console.error(`❌ [ABMELDE] Panel-Restore für Guild ${guildId} fehlgeschlagen:`, error.message);
                }
            }
        })().catch(error => console.error("❌ [ABMELDE] Panel-Restore fehlgeschlagen:", error));
    });

    console.log("🚪 Abmelde-System initialisiert (/abmeldepanel, /abmeldeliste, /abmeldestatistik).");
}

module.exports = {
    initializeAbmeldeSystem,
    abmeldeCommands
};
