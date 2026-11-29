# Lunex Cloud – Status & Dokumentation

Standalone-Dashboard: `Lunex-Cloud.html` (eine Datei, lokal, keine Installation).
Bot-API: `http://127.0.0.1:3100/api/lunex/*` (Auth: `x-lunex-api-key` = `LUNEX_API_KEY` aus `.env`).

## Architektur

- **Frontend:** `Lunex-Cloud.html` – Vanilla JS, keine Dependencies, ruft die Bot-API direkt auf (CORS aktiviert).
- **Backend:** `index.js` – `/api/lunex/*` Endpunkte auf dem HTTP-Server (Port 3100; Port 3000 ist vom alten Express-Dashboard belegt).
- **Speicher:** `lunex-guilds.json` (Settings + modCases), `lunex-modules.json` (Modul-Toggles). **Es gibt keine separate Datenbank** – die JSON-Files sind der aktuelle Persistenz-Layer. Guild-Isolation ist sichergestellt (pro Guild-ID eigener Config-Block).

## API-Endpunkte (implementiert & getestet)

| Endpoint | Methode | Beschreibung |
|---|---|---|
| `/api/lunex/guilds` | GET | Alle Guilds mit Icon, Member-Count |
| `/api/lunex/guilds/:id/channels` | GET | Text+Announcement-Kanäle |
| `/api/lunex/guilds/:id/roles` | GET | Rollen (ohne managed/@everyone) |
| `/api/lunex/guilds/:id/config` | GET | Settings (geflattet) + Modul-Status |
| `/api/lunex/guilds/:id/detail` | GET | Guild-Details: Banner, Emoji, Kategorien, Stats, Bot-Permissions |
| `/api/lunex/guilds/:id/members?q=` | GET | Member-Suche (max. 50) |
| `/api/lunex/guilds/:id/moderation` | POST | timeout/untimeout/kick/ban/unban mit Checks + Case-Logging |
| `/api/lunex/guilds/:id/modcases` | GET | Moderationsverlauf (letzte 200) |
| `/api/lunex/guilds/:id/modules/:key` | PUT | Modul an/aus (persistiert in lunex-modules.json) |
| `/api/lunex/guilds/:id/settings` | PUT | Beliebige Settings pro Guild speichern |

## Dashboard-Seiten → Backend-Mapping

| Seite | Modul-Key | Funktioniert |
|---|---|---|
| Dashboard | – | ✅ Echte Daten (Member, Kanäle, Rollen, Module, Emojis, Kategorien) |
| Serverübersicht | – | ✅ Guild-Liste + Öffnen |
| Moderation | `moderation` | ✅ Settings + **echte Aktionen** (Timeout/Kick/Ban) + Verlauf |
| Rollenverwaltung | `tools` | ✅ Auto-/Reaktions-Rollen etc. als Settings |
| Custom Commands | `tools` | 🚧 Settings-Rahmen, Commands selbst nicht über API pflegbar |
| Einstellungen | – | ✅ Command-Rolle, Log-/Welcome-Kanal |
| AutoMod | `security` | ✅ 8 Filter-Toggles + Schwellen (als Settings; Bot-seitige Filter-Engine muss sie auswerten) |
| Anti-Nuke | `security` | ✅ Schutzregeln als Settings |
| Anti-Raid | `security` | ✅ Join-Limit etc. als Settings |
| Logs | `logging` | ✅ Alle Log-Kanäle, Aktionen, 18 Ereignisse, ignorierte Kanäle |
| Verifizierung | `verification` | ✅ Verify-Kanal, CAPTCHA, Rollen-Optionen |
| Tickets | `tickets` | ✅ Kategorie, Log, Transkripte etc. |
| Embeds | `tools` | ✅ Sende-Kanal, Builder-Optionen |
| Automationen | `community` | ✅ Auto-Nachrichten, Welcome, Events |
| Community | `community` | ✅ Welcome/Leave, Vorschläge, Level, AFK etc. |
| Team | `tools` | ✅ Team-Panel, Schichten, Logs |
| Premium | `premium` | 🚧 Status-Anzeige, keine Zahlungs-API |

## Was noch fehlt (ehrlich)

1. **Bot-seitige Auswertung der Settings** – Das Dashboard speichert z. B. `logs.msgDelete=true`, aber die Logging-/AutoMod-Module im Bot müssen diese Werte lesen und danach handeln. Teilweise vorhanden (lunex-guilds Settings), muss pro Modul geprüft/ergänzt werden.
2. **Discord OAuth2** – Das HTML-Dashboard nutzt den API-Key (lokal, akzeptabel). Für Multi-User/Remote braucht es OAuth2 (Code liegt im `lunexcloud`-TanStack-Projekt, nicht im HTML).
3. **Echte Datenbank** – Der Prompt verlangt SQL-Tabellen (users, moderation_cases, audit_logs …). Aktuell JSON-Files. Migration nur sinnvoll, wenn mehrere Dashboard-Nutzer oder Remote-Zugriff nötig werden.
4. **Zeitreihen-Statistiken** – Keine Usage-Daten (welches Modul wie oft). Würde ein Event-Log in der API erfordern.
5. **Moderations-Benachrichtigung im Discord-Log-Kanal** – Cases werden gespeichert, aber nicht automatisch in den Log-Kanal gepostet.
6. **Warn-System (kein Timeout)** – `warn` ist nicht als Aktion implementiert (Bot-interne Verwarnungen existieren teils in Team-Systemen, nicht als Guild-Moderation).
7. **AutoMod Discord-API-Integration** – Filter sind Dashboard-Settings; Discords natives AutoMod oder Bot-seitige Filter-Engine nicht angebunden.

## Sicherheit

- API-Key in `x-lunex-api-key`-Header, CORS `*` (nur lokal relevant), kein Token im Frontend.
- Moderations-Aktionen: Owner/Bot ausgeschlossen, Bot-Permissions geprüft, Member-Membership geprüft, Guild-Isolation (nur gespeicherte Cases pro Guild).
- Rate-Limits/CSRF: lokal nicht nötig; vor Remote-Einsatz ergänzen.

## Test-Status

- ✅ GET-Endpunkte alle mit echtem Key getestet (200 + korrekte Daten)
- ✅ Member-Suche getestet (findet `lennox.dev`)
- ✅ Syntax-Checks index.js + HTML-JS
- ⚠️ POST /moderation nicht live ausgeführt (kein Test-User auf Servern – Code-Pfad reviewed, Permission-Checks vorhanden)

---

## Discord OAuth2 (nachgerüstet)

**Architektur:** Bot-Health-Server (Port 3100) hostet OAuth-Flow + Dashboard.
- `GET /api/lunex/oauth/start?next=/dashboard` → Discord-Consent (Scopes: `identify guilds`, CSRF-State, 10 Min TTL)
- `GET /api/lunex/oauth/callback` → Token-Exchange, `/users/@me` + `/users/@me/guilds`, Session in `lunex-sessions.json`, Redirect → `/dashboard#s=SID`
- `GET /api/lunex/oauth/me`, `POST /api/lunex/oauth/logout`
- Sessions: zufällige 256-bit IDs, Access/Refresh-Token mit Auto-Refresh, Guild-Liste alle 5 Min neu von Discord
- **Berechtigungsprüfung serverseitig:** Session-Guilds nur mit `owner` oder `ADMINISTRATOR|MANAGE_GUILD` (0x28). Alle `:id`-Routen prüfen `guildAllowedFor()` → 403 bei fremden Servern. API-Key bleibt Owner-Master-Key.
- `/api/lunex/guilds` (Session) liefert NUR eigene Server, `botInstalled`-Flag echtem Bot-Cache
- `GET /dashboard` liefert `Lunex-Cloud.html` aus

**Noch nötig (Developer Portal, App 1529845533026287677):**
1. OAuth2 → General → **Client Secret** kopieren → in `.env` als `DASHBOARD_CLIENT_SECRET=` eintragen
2. OAuth2 → Redirects → `http://localhost:3100/api/lunex/oauth/callback` eintragen
3. `npm start`

**Einschränkungen:** `/users/@me/guilds` liefert max. 200 Server; Bot-Einladung erfordert manuellen Rücksprung (Discord-Consent hat keinen Return-Flow), Dashboard aktualisiert per Fenster-Fokus.
