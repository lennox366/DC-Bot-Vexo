# Lunex – Migrationsplan (RP-Bot → Multi-Server Management-Bot)

Stand: 2026-11-26 · Projekt: `Neuer bott MBY Lennox` → **Lunex** (Dashboard: **Lunex Cloud**)

## 0. Sicherung

Vor allen Umbauarbeiten wurde eine Vollsicherung erstellt:

```
backups/lunex-pre-migration/   (3.215 Dateien, kompletter Projektstand)
```

Zusätzlich existieren Git-Backups (`index-SICHERUNG.js`, `index.js.backup-*`, `team-roles-config.json.backup-*`).

## 1. Projektanalyse (Phase 1 – Ist-Zustand)

### Architektur

- Monolithischer Entry-Point: `index.js` (~20.800 Zeilen) plus diverse Module in Unterordnern.
- Persistenz: JSON-Dateien (kein SQL-DB). Viele Dateien sind bereits pro `guildId` gekapselt, viele aber **global oder auf eine Default-Guild hartkodiert**.
- Commands: 80 Slash-Commands in `slash-commands.js` + modulare Commands (Roblox, Abmelde, Büro-Termin, Entertainment, Backup, Counting, Leaderboard, Akinator, Group-Management, Universal-Log, Verify, Kanal-Liste).
- Mehrere `interactionCreate`-Listener (Absicht, `setMaxListeners(50)`).

### Funktions-Inventar

#### A) RP-spezifisch (Kandidaten für Entfernung/Deaktivierung)

| Bereich | Commands/Dateien |
|---|---|
| RP-Status/Panel | `rppanel`, `rp-panel`, `rp-nachricht`, `rp-status*.json`, `bot-texts.json` (rpStart/rpStop) |
| RP-Logs | `rp-logs-einstellungen`, `web-logs`, `rp-logs-test`, `Rp-logs/`, `RP-Logs-System/` |
| Teamverwaltung (RP-Ränge) | `teampanel`, `teamliste*`, `teamstatistik`, `team-bewerbungen`, `teambewerbung*`, `name-tag-set`, `nickname-aktualisieren`, `Team-Management/`, `Team-Statistik/`, `team-roles-config.json`, `nametag-config.json`, `team-warns.json`, `team-*-history.json` |
| Fraktionen | `fraktion`, `Fraktions-System/`, `fraktionen.json` |
| Schichten | `schichtpanel`, `schichtliste`, `schichtsetup`, `Schicht-System/`, `schichten.json` |
| Gangs | `gang-panel`, `gang-liste`, `Gang-System/` |
| Häuser/Immobilien | `häuser-panel`, `häuserliste`, `immobilienpanel`, `houses*.json`, `Häuser*-Code in index.js` |
| Server-Codes / Roblox | `codes`, `Roblox-Namen-System.js`, `roblox-namen.json`, `server-codes-message.json` |
| Gruppen (Novex RP) | `Novex-Group-Management/` (ec-panel, Gruppen-Ränge) |
| Aktiv-Check (RP-Event) | `Aktiv-Check-System.js`, `aktiv-check-data.json` |
| Ausreise/Bürger | `bürgertext`, `LUNEX_AUSREISE_KANAL`, Buero-Warteraum (RP-Kontext prüfen) |
| Sonstige RP-Daten | `selfdestruct-pending.json` (prüfen), `houses-list*.json` |

#### B) Universal nutzbar (bleibt)

| Bereich | Commands/Module |
|---|---|
| Tickets/Support | `ticketsystem`, `ticketsetup`, `supportsetup`, `Ticket-System.js`, `Support-System/`, `support-tickets.json` |
| Verifizierung | `verify`, `verify-panel`, `entferne-verifiziere`, `Verify-System/`, `verification-*.json` |
| Entertainment | `setups`, `willkommen-panel`, `film-panel`, `umfrage-panel`, `spielkalender-panel`, `highscore-panel`, `spiele-vorschlaege-panel`, `ankuendigung-panel`, `event-kalender-panel`, `auto-nachrichten-panel`, `filmabend-panel`, `bewertung-panel`, `Entertainment-System/` |
| Abmelde-System | `abmeldepanel`, `abmeldeliste`, `abmeldestatistik`, `Abmelde-System/` |
| Büro-Termin | `bürotermin`, `Buero-Termin-System/` |
| Musik | `play`, `pause`, `resume`, `skip`, `stop`, `queue`, `Music-System/` |
| KI-Chat | `ki-chat`, `ki-chat-setup`, `KI-Chatbot/` |
| Logging | `log`, `logs`, `Universal-Log-System/`, `Log-Konfiguration/`, `Discord-Logger.js` |
| Basis-Tools | `rollen`, `clear`, `userinfo`, `serverinfo`, `kick`, `ban`, `gib-rolle`, `nimm-rolle`, `befehle`, `text-sende`, `profilbild-bot` |
| Sonstige | `giveaway`, `vorschläge` (Bürger-Vorschlag → generisch), `privatnachricht`, `counting`, `leaderboard`, `support-leaderboard`, `akinator`, `meeting`, `bot-status`, `neustart`, `herunterfahren`, `juck`, `vorlage`, `dev-kanal`, `dev-aufgaben*`, `kanal`, Backup-Modul |

## 2. Multi-Server-Status (Phase 4/5 – Befund)

**Bereits guild-isoliert:** die meisten neuen Module (`Abmelde-System`, `Buero-Termin-System`, `Entertainment-System`, `Ticket-System` u. a.) speichern Daten unter `guilds[guildId]`.

**Problemstellen (nicht isoliert / hartkodiert):**

- `index.js`: Dutzende Konstanten mit festen Guild/Rollen/Kanal-IDs (`RP_*`, `TEAMLIST_AUTO_UPDATE_CHANNEL_ID`, `DEFAULT_GUILD_ID`, `NOVEX_COMMAND_ROLE_ID`, `HOUSES_*`, `SERVER_NAME = "Novex RP"` usw.)
- `team-roles-config.json`, `nametag-config.json`: globale Rollen-IDs einer einzelnen RP-Community
- `bot-settings.json`/`server-configs.json`: teils pro Guild, teils mit stale IDs
- `Team-Management`, `Team-Statistik`, `Rp-logs`, `houses*`: gemischte/unklare Isolation – im Detail zu prüfen
- `LUNEX_STATS_*` in index.js: fest auf eine Guild-ID
- Permission-Gate: `hasNovexCommandPermission` verlangt eine feste Rollen-ID → muss pro Guild konfigurierbar werden

## 3. Plan (Phasen 2–8)

### Phase 2 – RP entfernen (kontrolliert, nicht blind)

1. **Feature-Flags einführen** (`lunex-config.json` / `server-configs.json`): pro Guild `modules: { rp: false, tickets: true, ... }`.
2. RP-Slash-Commands **aus der Registrierung nehmen**, wenn `rp` deaktiviert ist (Code bleibt vorerst dormant – jederzeit reaktivierbar, kein Datenverlust).
3. RP-Events/Listener hinter dieselben Flags stellen.
4. Erst nach Stabilität: tote RP-Dateien in `archive-rp/` verschieben (nicht löschen).

### Phase 3 – Branding Lunex

- Bot-Name: **Lunex** (Display-Name wird beim Start gesetzt – bereits umgesetzt).
- Dashboard-Name: **Lunex Cloud** (Dashboard-Modul umbenennen/später anbinden).
- Palette: `#05030A`, `#160025`, `#FF00D4`, `#D000FF`, `#7900FF`, `#3525FF`, `#FFFFFF`.
- `SERVER_NAME = "Novex RP"` → entkoppeln; pro-Guild Servername.
- Restliche RP-Texte in übrig bleibenden Modulen neutralisieren.

### Phase 4/5 – Multi-Server

- Zentrale `GuildConfig`-Schicht: `config/guilds/<guildId>.json` (oder eine `lunex-db.json` mit `guilds`-Sektion).
- Jede Konstante `*_ROLE_ID`/`*_CHANNEL_ID` in index.js → Guild-Config mit Fallback.
- Permission-Gate: pro Guild „Command-Rolle" konfigurierbar; Owner-IDs global.
- Datenbank-Migration: bestehende JSONs in Guild-Strukturen überführen (`guildId` ergänzen, wo nur eine Guild bekannt ist).

### Phase 6 – Modulstruktur

- Ordnerstruktur nach Kategorien: `modules/moderation`, `modules/community`, `modules/support`, `modules/verification`, `modules/tools` (Inkrementell, bestehende Module verschieben nur wenn risikoarm).

### Phase 7 – Lunex Cloud API

- `Lunex-API/` (Express, bereits `Dashboard/server.js` als Basis):
  - Auth: Session/OAuth + API-Keys (SHA-256 gehasht), keine Bot-Tokens im Frontend.
  - Endpunkte: `GET/PUT /api/guilds/:id/config`, `/api/guilds/:id/modules`, `/api/guilds/:id/logs`, `/api/stats`.
  - Bot-seitiger `LunexAPI`-Service liest/schreibt dieselbe Guild-Config (keine Parallel-Konfiguration).

### Phase 8 – Tests & Doku

- `README.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `MIGRATION.md`, `ENVIRONMENT.md`.

## 4. Offene Entscheidungen (vor Phase 2)

1. **RP hart löschen oder Feature-Flag deaktivieren?** → Empfehlung: erst Flags, später Archiv.
2. **Welche RP-Module definitiv weg?** Vorschlag: Teamverwaltung, Fraktionen, Schichten, Gangs, Häuser/Immobilien, Server-Codes/Roblox, RP-Logs, RP-Status, Aktiv-Check, Group-Management (Novex-RP-Gruppen).
3. **Bleiben:** Tickets, Verify, Entertainment, Abmelde, Büro-Termin, Musik, KI-Chat, Logs, Basis-Tools, Giveaways, Vorschläge, Zähler/Leaderboard, Privatnachricht, Dev-Aufgaben (generisch), Bot-Status.
