// =====================================================
// 📅 BÜRO-TERMIN-SYSTEM (NeoCity)
// =====================================================
// Slash-Command: /bürotermin (Admin) -> Kanal-Auswahl -> Panel
// Button "📅 Termin erstellen" -> Teammitglied wählen -> Modal -> Termin
//
// Features:
//   - Fortlaufende Termin-Nummer (#1, #2, ...) persistent
//   - Alle Termine in buero-termine.json gespeichert
//   - Panel-Nachricht wird nach jedem Termin automatisch
//     gelöscht und als neue Nachricht ganz unten repostet
//   - Panel wird nach Bot-Neustart wiederhergestellt
// =====================================================

const fs = require("fs");
const path = require("path");
const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelSelectMenuBuilder,
    UserSelectMenuBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags,
    PermissionsBitField,
    SlashCommandBuilder
} = require("discord.js");

const DB_FILE = path.join(__dirname, "buero-termine.json");
const COLOR = 0x5865F2;
const PENDING_TTL = 10 * 60 * 1000;

// Ausgewähltes Teammitglied pro User (userId -> { targetId, at })
const pendingTargets = new Map();
let BOT_OWNER_ID = null;
let BOT_OWNER_IDS = [];

// showModal kann fehlschlagen, wenn das Interaction-Token abgelaufen ist
// (Button auf altem Panel, Bot-Neustart zwischendurch). Ruhig loggen.
async function safeShowModal(interaction, modal) {
    try {
        await interaction.showModal(modal);
    } catch (error) {
        if (error?.code === 10062 || error?.rawError?.code === 10062) {
            console.log("⚠️ [BÜRO-TERMIN] Interaction abgelaufen (altes Panel/Neustart) – Modal nicht geöffnet.");
            return;
        }
        console.error("❌ [BÜRO-TERMIN] Modal konnte nicht geöffnet werden:", error);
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
        console.error("❌ [BÜRO-TERMIN] Datenbank konnte nicht gelesen werden:", error);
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
            nextNumber: 1,
            panelChannelId: null,
            panelMessageId: null,
            appointments: [] // { id, number, creatorId, targetId, dateTime, reason, createdAt, channelId, messageId }
        };
    }
    return db.guilds[guildId];
}

// =====================================================
// EMBEDS / PANELS
// =====================================================

function buildPanelEmbed() {
    return new EmbedBuilder()
        .setColor(COLOR)
        .setTitle("📅 NeoCity Büro-Termin System")
        .setDescription(
            "Willst du einen Termin mit einem Teammitglied vereinbaren?\n\n" +
            "Klicke auf den Button **„📅 Termin erstellen“**, wähle das gewünschte Teammitglied " +
            "und gib Datum, Uhrzeit und Grund an. Der Termin wird anschließend in diesem Kanal veröffentlicht."
        )
        .setFooter({ text: "NeoCity Büro-Termin System" })
        .setTimestamp();
}

function panelComponents() {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("bterm_create")
                .setLabel("📅 Termin erstellen")
                .setStyle(ButtonStyle.Primary)
        )
    ];
}

function buildAppointmentEmbed(appointment, creatorTag, targetTag) {
    return new EmbedBuilder()
        .setColor(COLOR)
        .setTitle(`📅 **Neuer Büro-Termin #${appointment.number}**`)
        .setDescription("────────────────────")
        .addFields(
            { name: "👤 **Ersteller:**", value: creatorTag, inline: false },
            { name: "🤝 **Mit wem:**", value: targetTag, inline: false },
            { name: "🕒 **Wann:**", value: appointment.dateTime, inline: false },
            { name: "📝 **Grund:**", value: appointment.reason || "–", inline: false },
            { name: "\u200B", value: "────────────────────", inline: false }
        )
        .setFooter({ text: "NeoCity Büro-Termin System" })
        .setTimestamp(new Date(appointment.createdAt));
}

// =====================================================
// PANEL VERWALTUNG
// =====================================================

async function postPanelMessage(guild, channel) {
    const message = await channel.send({
        embeds: [buildPanelEmbed()],
        components: panelComponents(),
        allowedMentions: { parse: [] }
    });
    const db = loadDb();
    const data = guildData(db, guild.id);
    data.panelChannelId = channel.id;
    data.panelMessageId = message.id;
    saveDb(db);
    return message;
}

// Panel nach jedem Termin neu ganz unten posten:
// alte Panel-Nachricht löschen, neue unten anfügen.
async function movePanelToBottom(guild) {
    const db = loadDb();
    const data = guildData(db, guild.id);
    if (!data.panelChannelId) return;

    try {
        const channel = await guild.channels.fetch(data.panelChannelId);
        if (!channel?.isTextBased()) return;

        // Alte Panel-Nachricht löschen (falls vorhanden)
        if (data.panelMessageId) {
            const old = await channel.messages.fetch(data.panelMessageId).catch(() => null);
            if (old) await old.delete().catch(error =>
                console.error("❌ [BÜRO-TERMIN] Altes Panel konnte nicht gelöscht werden:", error.message)
            );
        }

        // Neue Panel-Nachricht ganz unten
        await postPanelMessage(guild, channel);
    } catch (error) {
        console.error("❌ [BÜRO-TERMIN] Panel-Verschiebung fehlgeschlagen:", error.message);
    }
}

// Beim Bot-Start: prüfen ob das Panel noch existiert,
// sonst im gespeicherten Kanal neu erstellen.
async function restorePanels(client) {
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
                console.log(`📅 [BÜRO-TERMIN] Panel für Guild ${guildId} fehlt – wird neu erstellt.`);
                await postPanelMessage(guild, channel);
            }
        } catch (error) {
            console.error(`❌ [BÜRO-TERMIN] Panel-Restore für Guild ${guildId} fehlgeschlagen:`, error.message);
        }
    }
}

// =====================================================
// TERMIN ERSTELLEN
// =====================================================

async function createAppointment(interaction, targetId, dateTime, reason) {
    if (!interaction.guild) {
        return interaction.reply({ content: "❌ Nur auf einem Server möglich.", flags: MessageFlags.Ephemeral });
    }

    const db = loadDb();
    const data = guildData(db, interaction.guildId);

    if (!data.panelChannelId) {
        return interaction.reply({
            content: "❌ Das Büro-Termin-System wurde auf diesem Server noch nicht eingerichtet.",
            flags: MessageFlags.Ephemeral
        });
    }

    // Teammitglied prüfen
    const target = await interaction.guild.members.fetch(targetId).catch(() => null);
    if (!target) {
        return interaction.reply({ content: "❌ Dieses Mitglied wurde nicht gefunden.", flags: MessageFlags.Ephemeral });
    }

    const number = data.nextNumber;
    data.nextNumber += 1;

    const creator = interaction.user;
    const creatorDisplay = interaction.member?.displayName || creator.username;
    const targetDisplay = target.displayName || target.user.username;

    const appointment = {
        id: `${interaction.guildId}-${number}-${Date.now()}`,
        number,
        creatorId: creator.id,
        creatorName: creatorDisplay,
        targetId: target.id,
        targetName: targetDisplay,
        dateTime,
        reason: reason || null,
        createdAt: new Date().toISOString(),
        channelId: data.panelChannelId,
        messageId: null
    };

    const channel = await interaction.guild.channels.fetch(data.panelChannelId).catch(() => null);
    if (!channel?.isTextBased()) {
        return interaction.reply({ content: "❌ Der Termin-Kanal ist nicht mehr verfügbar.", flags: MessageFlags.Ephemeral });
    }

    const embed = buildAppointmentEmbed(
        appointment,
        `<@${creator.id}> (${creatorDisplay})`,
        `<@${target.id}> (${targetDisplay})`
    );

    // Ping nur das ausgewählte Teammitglied
    const sent = await channel.send({
        content: `<@${target.id}>`,
        embeds: [embed],
        allowedMentions: { users: [target.id] }
    });

    appointment.messageId = sent.id;
    data.appointments.push(appointment);
    saveDb(db);

    // Panel nach unten verschieben (löscht altes Panel, postet neues)
    await movePanelToBottom(interaction.guild);

    await interaction.reply({
        content: `✅ Dein Termin **#${number}** wurde erstellt und <@${target.id}> wurde benachrichtigt.`,
        flags: MessageFlags.Ephemeral
    }).catch(console.error);
}

// =====================================================
// INTERACTIONS
// =====================================================

async function handleBueroInteraction(interaction) {
    const id = interaction.customId;

    // /bürotermin -> Kanal-Auswahl (Admin)
    if (interaction.isChatInputCommand() && interaction.commandName === "bürotermin") {
        const member = interaction.member;
        const isAdmin = member?.permissions?.has(PermissionsBitField.Flags.Administrator) ||
            member?.permissions?.has(PermissionsBitField.Flags.ManageGuild);
        const isOwner = (BOT_OWNER_ID && interaction.user.id === BOT_OWNER_ID) || BOT_OWNER_IDS.includes(interaction.user.id);

        if (!isAdmin && !isOwner) {
            return interaction.reply({
                content: "❌ Nur Administratoren dürfen das Büro-Termin-System einrichten.",
                flags: MessageFlags.Ephemeral
            });
        }

        const row = new ActionRowBuilder().addComponents(
            new ChannelSelectMenuBuilder()
                .setCustomId("bterm_setup_channel")
                .setPlaceholder("📍 Kanal für Büro-Termine auswählen")
                .addChannelTypes(0) // GuildText
        );

        return interaction.reply({
            content: "📍 Wähle den Kanal, in dem das Büro-Termin-System eingerichtet werden soll:",
            components: [row],
            flags: MessageFlags.Ephemeral
        }).catch(console.error);
    }

    // Kanal-Auswahl für Setup
    if (interaction.isChannelSelectMenu() && id === "bterm_setup_channel") {
        const channel = interaction.channels.first();
        if (!channel || !channel.isTextBased()) {
            return interaction.update({ content: "❌ Bitte wähle einen gültigen Textkanal.", components: [] }).catch(console.error);
        }

        await interaction.update({
            content: `✅ Panel wird in ${channel} erstellt …`,
            components: []
        }).catch(console.error);

        try {
            await postPanelMessage(interaction.guild, channel);
            await interaction.followUp({
                content: `✅ Büro-Termin-System wurde in ${channel} eingerichtet.`,
                flags: MessageFlags.Ephemeral
            }).catch(() => {});
        } catch (error) {
            console.error("❌ [BÜRO-TERMIN] Setup-Panel konnte nicht erstellt werden:", error);
            await interaction.followUp({
                content: "❌ Das Panel konnte nicht erstellt werden (Berechtigungen prüfen).",
                flags: MessageFlags.Ephemeral
            }).catch(() => {});
        }
        return;
    }

    // Button: Termin erstellen -> Teammitglied wählen
    if (interaction.isButton() && id === "bterm_create") {
        const row = new ActionRowBuilder().addComponents(
            new UserSelectMenuBuilder()
                .setCustomId("bterm_select_member")
                .setPlaceholder("🤝 Mit wem möchtest du den Termin vereinbaren?")
        );

        return interaction.reply({
            content: "🤝 **Mit wem** möchtest du den Termin vereinbaren?",
            components: [row],
            flags: MessageFlags.Ephemeral
        }).catch(console.error);
    }

    // Teammitglied ausgewählt -> Modal öffnen
    if (interaction.isUserSelectMenu() && id === "bterm_select_member") {
        const targetId = interaction.users.first()?.id;
        if (!targetId) {
            return interaction.update({ content: "❌ Bitte wähle ein Mitglied aus.", components: [] }).catch(console.error);
        }

        // Pending aufräumen
        for (const [uid, p] of pendingTargets) {
            if (Date.now() - p.at > PENDING_TTL) pendingTargets.delete(uid);
        }
        pendingTargets.set(interaction.user.id, { targetId, at: Date.now() });

        const modal = new ModalBuilder()
            .setCustomId("bterm_appointment_modal")
            .setTitle("📅 Büro-Termin erstellen");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("bterm_datetime")
                    .setLabel("⏱️ Wann? (z. B. 25.09.2026 um 18:00 Uhr)")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(100)
                    .setPlaceholder("25.09.2026 um 18:00 Uhr")
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("bterm_reason")
                    .setLabel("📝 Grund?")
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(1000)
                    .setPlaceholder("z. B. Besprechung über ein wichtiges Anliegen.")
            )
        );

        return safeShowModal(interaction, modal);
    }

    // Modal abgeschickt -> Termin erstellen
    if (interaction.isModalSubmit() && id === "bterm_appointment_modal") {
        const pending = pendingTargets.get(interaction.user.id);
        if (!pending || Date.now() - pending.at > PENDING_TTL) {
            return interaction.reply({
                content: "❌ Diese Terminauswahl ist abgelaufen. Bitte starte erneut über den Button.",
                flags: MessageFlags.Ephemeral
            }).catch(console.error);
        }
        pendingTargets.delete(interaction.user.id);

        const dateTime = interaction.fields.getTextInputValue("bterm_datetime").trim();
        const reason = interaction.fields.getTextInputValue("bterm_reason").trim();

        if (!dateTime || !reason) {
            return interaction.reply({
                content: "❌ Bitte fülle alle Pflichtfelder aus.",
                flags: MessageFlags.Ephemeral
            }).catch(console.error);
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        return createAppointment(interaction, pending.targetId, dateTime, reason);
    }
}

// =====================================================
// EXPORT
// =====================================================

const bueroCommands = [
    new SlashCommandBuilder()
        .setName("bürotermin")
        .setDescription("Richtet das NeoCity Büro-Termin-System ein (Admin)")
].map(c => c.toJSON());

function initializeBueroTerminSystem(client, options = {}) {
    BOT_OWNER_ID = options.botOwnerId || BOT_OWNER_ID;
    BOT_OWNER_IDS = Array.isArray(options.botOwnerIds) ? options.botOwnerIds : BOT_OWNER_IDS;
    if (client.__BueroTerminSystemRegistered) return;
    client.__BueroTerminSystemRegistered = true;

    client.on("interactionCreate", async (interaction) => {
        try {
            await handleBueroInteraction(interaction);
        } catch (error) {
            console.error("❌ [BÜRO-TERMIN] Interaktionsfehler:", error);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "❌ Ein Fehler ist im Büro-Termin-System aufgetreten.",
                    flags: MessageFlags.Ephemeral
                }).catch(() => {});
            }
        }
    });

    // Panel nach Neustart wiederherstellen
    client.once("clientReady", () => {
        restorePanels(client).catch(error =>
            console.error("❌ [BÜRO-TERMIN] Panel-Restore fehlgeschlagen:", error)
        );
    });

    console.log("📅 Büro-Termin-System initialisiert (/bürotermin).");
}

module.exports = {
    initializeBueroTerminSystem,
    bueroCommands
};
