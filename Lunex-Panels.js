"use strict";
// Lunex-Panels: generische Dashboard-Panels (Verify u. a.) für jeden Server.
// Liest Lunex-Cloud/data/<guildId>.json -> config.fields['mod-<module>-*'],
// config.enabled, config.toggles. Publish-Status in data/<guildId>-<module>-runtime.json.
const fs = require("fs"), path = require("path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");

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

// ---- Formular-Panel ----
function formsRuntimeFile(gid) { return path.join(DATA_DIR, `${gid}-forms-runtime.json`); }
function loadFormsRt(gid) { try { return JSON.parse(fs.readFileSync(formsRuntimeFile(gid), "utf8")) || { panels: {} }; } catch { return { panels: {} }; } }
function saveFormsRt(gid, rt) { try { fs.writeFileSync(formsRuntimeFile(gid), JSON.stringify(rt, null, 2)); } catch {} }

function formCfg(gid, idx) {
  const c = loadCfg(gid);
  const forms = Array.isArray(c.forms) ? c.forms : [];
  const form = forms[Number(idx)] || null;
  return {
    enabled: !!c.enabled?.forms,
    index: Number(idx) || 0,
    form,
    panelChannelId: f(c, "form-panel-channel"),
    teamChannelId: f(c, "form-team-channel"),
    name: form?.name || "Formular",
    buttonLabel: (form?.button || "Absenden").slice(0, 80),
    title: form?.title || form?.name || "Formular",
    color: /^#?([0-9a-f]{6})$/i.test(String(form?.color || "")) ? parseInt(String(form.color).replace("#", ""), 16) : 0xa838ff,
    description: form?.description || "",
    questions: (form?.questions || []).slice(0, 5).map(q => ({
      label: String(q.label || "Frage").slice(0, 45),
      placeholder: String(q.placeholder || "").slice(0, 100),
      type: q.type === "long" ? "paragraph" : "short",
      required: q.required !== false
    })),
    // Entscheidung (Annehmen/Ablehnen)
    acceptRoleId: /^\d{17,20}$/.test(String(form?.acceptRoleId || "")) ? String(form.acceptRoleId) : "",
    acceptMessage: String(form?.acceptMessage || "").slice(0, 1900),
    declineRoleId: /^\d{17,20}$/.test(String(form?.declineRoleId || "")) ? String(form.declineRoleId) : "",
    declineMessage: String(form?.declineMessage || "").slice(0, 1900),
    reviewRoleId: /^\d{17,20}$/.test(f(c, "form-review-role")) ? f(c, "form-review-role") : "",
    dm: form?.dm !== false
  };
}

function formPayload(cfg) {
  const embed = new EmbedBuilder()
    .setColor(cfg.color)
    .setTitle(`▤ ${cfg.title}`)
    .setDescription(cfg.description || "Fülle das Formular über den Button aus.")
    .setFooter({ text: `Lunex Cloud · ${cfg.name}` })
    .setTimestamp();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lvp_form_${cfg.index}`).setLabel(cfg.buttonLabel).setStyle(ButtonStyle.Primary).setEmoji("📝")
  );
  return { embeds: [embed], components: [row] };
}

async function publishForm(client, guild, idx) {
  const cfg = formCfg(guild.id, idx);
  if (!cfg.enabled) return { ok: false, error: "Formular-Modul ist deaktiviert." };
  if (!cfg.form) return { ok: false, error: "Formular nicht gefunden." };
  if (!/^\d{17,20}$/.test(cfg.panelChannelId)) return { ok: false, error: "Kein gültiger Panel-Kanal konfiguriert." };
  const channel = guild.channels.cache.get(cfg.panelChannelId);
  if (!channel || (channel.type !== 0 && channel.type !== 5)) return { ok: false, error: "Panel-Kanal nicht gefunden." };
  const me = guild.members.me;
  if (!me?.permissionsIn(channel).has("SendMessages")) return { ok: false, error: "Bot darf in diesem Kanal nicht schreiben." };
  const payload = formPayload(cfg);
  const rt = loadFormsRt(guild.id);
  rt.panels = rt.panels || {};
  const prev = rt.panels[cfg.index];
  let edited = false;
  if (prev?.messageId && prev.channelId === cfg.panelChannelId) {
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
  }
  rt.panels[cfg.index] = { messageId, channelId: cfg.panelChannelId, publishedAt: new Date().toISOString(), name: cfg.name };
  saveFormsRt(guild.id, rt);
  return { ok: true, edited, messageId, jumpUrl: `https://discord.com/channels/${guild.id}/${cfg.panelChannelId}/${messageId}` };
}

async function removeForm(client, guild, idx) {
  const rt = loadFormsRt(guild.id);
  const prev = rt.panels?.[Number(idx) || 0];
  if (!prev?.messageId) return { ok: true, removed: false };
  const channel = guild.channels.cache.get(String(prev.channelId || ""));
  if (channel) {
    try { await (await channel.messages.fetch(prev.messageId)).delete(); } catch {}
  }
  delete rt.panels[Number(idx) || 0];
  saveFormsRt(guild.id, rt);
  return { ok: true, removed: true };
}

function formStatus(guild, idx) {
  const rt = loadFormsRt(guild.id);
  const prev = rt.panels?.[Number(idx) || 0];
  if (!prev?.messageId) return null;
  const ch = guild.channels.cache.get(String(prev.channelId || ""));
  return {
    messageId: prev.messageId, channelId: prev.channelId,
    channelName: ch?.name || null, publishedAt: prev.publishedAt || null,
    jumpUrl: `https://discord.com/channels/${guild.id}/${prev.channelId}/${prev.messageId}`
  };
}

// ---- Interaktionen ----
function registerLunexPanels(client) {
  client.on("interactionCreate", async interaction => {
    if (interaction.isButton() && String(interaction.customId).startsWith("lvp_form_")) {
      const idx = Number(String(interaction.customId).slice(9)) || 0;
      const cfg = formCfg(interaction.guild?.id, idx);
      if (!cfg.enabled || !cfg.form) {
        return interaction.reply({ content: "❌ Dieses Formular ist nicht eingerichtet.", flags: 64 }).catch(() => {});
      }
      if (!cfg.questions.length) {
        return interaction.reply({ content: "❌ Das Formular hat keine Fragen.", flags: 64 }).catch(() => {});
      }
      try {
        const modal = new ModalBuilder()
          .setCustomId(`lvp_formsubmit_${idx}`)
          .setTitle((cfg.title || "Formular").slice(0, 45));
        // Discord-Modals: jede Frage braucht eine eigene ActionRow
        // (max. 1 TextInput pro Row, max. 5 Rows)
        cfg.questions.forEach((q, i) => {
          const actionRow = new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId(`q${i}`)
              .setLabel(q.label || `Frage ${i + 1}`)
              .setStyle(q.type === "paragraph" ? TextInputStyle.Paragraph : TextInputStyle.Short)
              .setRequired(q.required)
              .setPlaceholder(q.placeholder || "Deine Antwort")
          );
          modal.addComponents(actionRow);
        });
        await interaction.showModal(modal);
      } catch (e) {
        console.error("❌ Formular-Modal Fehler:", e.message);
        await interaction.reply({ content: "❌ Formular konnte nicht geöffnet werden.", flags: 64 }).catch(() => {});
      }
      return;
    }
    if (interaction.isModalSubmit() && String(interaction.customId).startsWith("lvp_formsubmit_")) {
      const idx = Number(String(interaction.customId).slice(15)) || 0;
      const guild = interaction.guild;
      if (!guild) return;
      const cfg = formCfg(guild.id, idx);
      try {
        await interaction.deferReply({ flags: 64 });
        const answers = cfg.questions.map((q, i) => `**${q.label}**\n${interaction.fields.getTextInputValue(`q${i}`) || "—"}`);
        const embed = new EmbedBuilder()
          .setColor(cfg.color)
          .setTitle(`📋 ${cfg.title} — ${interaction.user.tag}`)
          .setDescription(answers.join("\n\n"))
          .setFooter({ text: `Einsendung von ${interaction.user.id}` })
          .setTimestamp();
        let delivered = false;
        const teamCh = /^\d{17,20}$/.test(cfg.teamChannelId) ? guild.channels.cache.get(cfg.teamChannelId) : null;
        const target = teamCh || (/^\d{17,20}$/.test(cfg.panelChannelId) ? guild.channels.cache.get(cfg.panelChannelId) : null);
        if (target) {
          // Entscheidungs-Buttons (Annehmen/Ablehnen) + Submission merken
          const subId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
          const decideRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`lvp_dec_${subId}_a`).setLabel("Annehmen").setStyle(ButtonStyle.Success).setEmoji("✅"),
            new ButtonBuilder().setCustomId(`lvp_dec_${subId}_d`).setLabel("Ablehnen").setStyle(ButtonStyle.Danger).setEmoji("❌")
          );
          const sent = await target.send({ embeds: [embed], components: [decideRow] });
          const rt = loadFormsRt(guild.id);
          rt.submissions = rt.submissions || {};
          rt.submissions[subId] = {
            form: cfg.index, userId: interaction.user.id,
            channelId: target.id, messageId: sent.id, decided: null
          };
          saveFormsRt(guild.id, rt);
          delivered = true;
        }
        // Optional: Bestätigungs-DM an den Bewerber
        const rawForm = cfg.form || {};
        if (rawForm.dm !== false) {
          try {
            await interaction.user.send({ embeds: [new EmbedBuilder().setColor(cfg.color).setTitle(`✅ ${cfg.title}`).setDescription("Deine Einsendung wurde erfolgreich übermittelt. Das Team meldet sich bei dir.").setTimestamp()] });
          } catch { /* DMs geschlossen */ }
        }
        await interaction.editReply({ content: delivered ? "✅ Deine Einsendung wurde übermittelt. Das Team meldet sich bei dir." : "✅ Deine Einsendung wurde gespeichert, aber kein Team-Kanal ist konfiguriert." });
      } catch (e) {
        console.error("❌ Formular-Einsendung Fehler:", e.message);
        await interaction.editReply({ content: "❌ Einsendung fehlgeschlagen. Bitte erneut versuchen." }).catch(() => {});
      }
      return;
    }
    // ---- Annehmen/Ablehnen unter Formular-Einsendungen ----
    if (interaction.isButton() && String(interaction.customId).startsWith("lvp_dec_")) {
      const parts = String(interaction.customId).slice(8).split("_"); // <subId>_<a|d>
      const action = parts.pop();
      const subId = parts.join("_");
      const guild = interaction.guild;
      if (!guild) return;
      const rt = loadFormsRt(guild.id);
      const sub = rt.submissions?.[subId];
      if (!sub) {
        return interaction.reply({ content: "❌ Diese Einsendung wurde nicht gefunden.", flags: 64 }).catch(() => {});
      }
      if (sub.decided) {
        return interaction.reply({ content: `ℹ️ Diese Einsendung wurde bereits ${sub.decided.action === "a" ? "angenommen" : "abgelehnt"} von ${sub.decided.by || "jemandem"}.`, flags: 64 }).catch(() => {});
      }
      const cfg = formCfg(guild.id, sub.form);
      // Wer darf entscheiden: Owner/Admin/ManageGuild oder konfigurierte Reviewer-Rolle
      const member = interaction.member;
      const perms = member?.permissions;
      const isStaff = interaction.user.id === guild.ownerId ||
        !!(perms && (perms.has("Administrator") || perms.has("ManageGuild")));
      const hasReviewRole = cfg.reviewRoleId && member?.roles?.cache?.has(cfg.reviewRoleId);
      if (!isStaff && !hasReviewRole) {
        return interaction.reply({ content: "🔒 Du hast keine Berechtigung, diese Einsendung zu entscheiden.", flags: 64 }).catch(() => {});
      }
      try {
        await interaction.deferReply({ flags: 64 });
        const accept = action === "a";
        const roleId = accept ? cfg.acceptRoleId : cfg.declineRoleId;
        const customMsg = accept ? cfg.acceptMessage : cfg.declineMessage;
        const applicant = await guild.members.fetch(sub.userId).catch(() => null);
        let roleNote = "";
        if (roleId && /^\d{17,20}$/.test(roleId)) {
          const role = guild.roles.cache.get(roleId);
          if (role && applicant) {
            try {
              await applicant.roles.add(role, `Formular-Entscheidung (${cfg.name})`);
              roleNote = ` und die Rolle **${role.name}**`;
            } catch (e) {
              roleNote = " (Rolle konnte nicht vergeben werden — Rollen-Hierarchie prüfen)";
            }
          } else if (!role) {
            roleNote = " (konfigurierte Rolle nicht gefunden)";
          }
        }
        // DM an den Bewerber
        const dmText = customMsg || (accept
          ? `✅ Deine Einsendung **${cfg.name}** auf **${guild.name}** wurde angenommen${roleNote.replace(/\*\*/g, "")}.`
          : `❌ Deine Einsendung **${cfg.name}** auf **${guild.name}** wurde abgelehnt.`);
        if (cfg.dm !== false && applicant) {
          try {
            await applicant.send({ content: dmText });
          } catch { /* DMs geschlossen */ }
        }
        // Entscheidungs-Buttons entfernen + Status ins Embed
        const channel = guild.channels.cache.get(String(sub.channelId));
        if (channel) {
          try {
            const msg = await channel.messages.fetch(sub.messageId);
            let embed = null;
            if (msg.embeds?.length) {
              embed = EmbedBuilder.from(msg.embeds[0]);
              embed.setColor(accept ? 0x2ecc71 : 0xe74c3c)
                .addFields({ name: "Entscheidung", value: `${accept ? "✅ Angenommen" : "❌ Abgelehnt"} von **${interaction.user.tag}**`, inline: false });
            }
            await msg.edit({ embeds: embed ? [embed] : msg.embeds, components: [] });
          } catch { /* Nachricht weg */ }
        }
        sub.decided = { action, by: interaction.user.tag, at: new Date().toISOString() };
        saveFormsRt(guild.id, rt);
        await interaction.editReply({ content: accept ? `✅ Einsendung angenommen${roleNote}. DM wurde ${applicant ? "versucht" : "nicht möglich (Mitglied nicht gefunden)"}.` : `❌ Einsendung abgelehnt${roleNote}.` });
      } catch (e) {
        console.error("❌ Formular-Entscheidung Fehler:", e.message);
        await interaction.editReply({ content: "❌ Entscheidung fehlgeschlagen. Bitte erneut versuchen." }).catch(() => {});
      }
      return;
    }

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

module.exports = { verifyCfg, publishVerify, removeVerify, verifyStatus, formCfg, publishForm, removeForm, formStatus, registerLunexPanels };
