# Lunex – Architektur

## Übersicht

```
Discord <-> discord.js Client (index.js)
                |
   +------------+-------------+
   |          Module           |
   |  lunex-modules.js         |  Feature-Flags pro Guild
   |  lunex-guilds.js          |  Pro-Guild-Einstellungen
   |  Lunex-API/server.js      |  REST-API für Lunex Cloud
   +------------+-------------+
                |
        JSON-Dateien (persistenz)
```

## Komponenten

### index.js (Entry-Point)

- Bot-Login, Slash-Command-Registrierung (pro Guild, gefiltert nach Modulen)
- Zentrale Permission-Checks: `isBotOwnerId()`, `hasNovexCommandPermission()`
  (pro Guild konfigurierbare `commandRoleId`), `hasSlashCommandPermission()`
- RP-Button-/Prefix-Command-Filter (LUNEX_RP-Flags)
- `guildDelete`-Cleanup für Lunex-Configs

### lunex-modules.js

Feature-Flag-System. Module: `moderation`, `tools`, `tickets`,
`verification`, `community`, `entertainment`, `absence`, `office`,
`backup` (aktiv) sowie `rp`, `rpRoblox`, `rpGroup`, `rpCheck`, `rpDev`
(inaktiv). Config: `lunex-config.json` (globale Defaults + `guilds`-Overrides).

### lunex-guilds.js

Pro-Guild-Key-Value-Store (`lunex-guilds.json`). Felder:
`commandRoleId`, `logChannelId`, `welcomeChannelId`, `settings{}`.

### Lunex-API/server.js

Express-API (Port 3100, nur 127.0.0.1). Auth via `X-Lunex-Api-Key`
(SHA-256). Lesen/schreibt dieselben JSON-Configs wie der Bot.
Details: `API.md`.

## Server-Isolierung

- Commands werden **pro Guild** registriert und nach Guild-Modul-Config gefiltert.
- Interaktionen prüfen `isCommandAllowed(guildId, commandName)`.
- Prefix-Commands prüfen `isPrefixCommandAllowed(guildId, command)`.
- Guild-Configs werden bei `guildDelete` entfernt.

## Bekannte Grenzen (ausbaufähig)

- RP-Code ist dormant, nicht gelöscht (Reaktivierung möglich).
- Einige Alt-Module in index.js nutzen noch globale Konstanten
  (schrittweise auf `lunex-guilds` umstellen).
- JSON-Persistenz → bei sehr vielen Guilds später auf SQLite/Mongo migrieren.
