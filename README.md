# ☁️ Lunex

Universeller, multi-server-fähiger Discord-Management-Bot.
Ehemaliger RP-Bot, umgebaut zur **Lunex**-Plattform. Dashboard: **Lunex Cloud**.

## Start

```bash
npm install
npm start        # BOT_TOKEN in .env erforderlich
```

## Architektur (kurz)

- `index.js` – Entry-Point, zentrale Permission-Checks, Command-Routing
- `lunex-modules.js` – Feature-Flags pro Guild (`lunex-config.json`)
- `lunex-guilds.js` – Pro-Guild-Einstellungen (`lunex-guilds.json`)
- `Lunex-API/server.js` – authentifizierte REST-API für Lunex Cloud
- Modul-Ordner: `Ticket-System`, `Verify-System`, `Entertainment-System`,
  `Abmelde-System`, `Buero-Termin-System`, `Music-System`, `KI-Chatbot`,
  `Universal-Log-System`, `Support-System`, u. a.

## Multi-Server

Jede Guild hat isolierte Einstellungen. Pro Guild schaltbar:
- Modul-Aktivierung (`lunex-config.json` → `guilds.<id>.modules`)
- Command-Rolle (`lunex-guilds.json` → `commandRoleId`)
- Logging/Welcome-Kanäle (`logChannelId`, `welcomeChannelId`)

RP-Module sind standardmäßig deaktiviert (`rp`, `rpRoblox`, `rpGroup`,
`rpCheck`, `rpDev` in `lunex-config.json`).

## Dokumentation

- `MIGRATION.md` – Umbauplan & Analyse
- `ARCHITECTURE.md` – Architekturdetails
- `DATABASE.md` – Datenspeicher
- `API.md` – Lunex-API
- `ENVIRONMENT.md` – Umgebungsvariablen
