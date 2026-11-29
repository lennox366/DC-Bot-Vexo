# Lunex – Datenbank

Persistenz erfolgt über JSON-Dateien (kein SQL). Jede serverbezogene
Struktur ist nach `guildId` gekapselt.

## Zentrale Lunex-Dateien

| Datei | Inhalt |
|---|---|
| `lunex-config.json` | Globale Modul-Defaults + `guilds.<id>.modules` Overrides |
| `lunex-guilds.json` | Pro-Guild: `commandRoleId`, `logChannelId`, `welcomeChannelId`, `settings{}` |
| `lunex-api-keys.json` | SHA-256-Hashes der Lunex-API-Keys (optional, alternativ `LUNEX_API_KEYS`) |

## Modul-Daten (beispiele)

| Datei/Ordner | Guild-Isolierung |
|---|---|
| `Abmelde-System/abmeldungen.json` | `guilds.<id>` |
| `Buero-Termin-System/buero-termine.json` | `guilds.<id>` |
| `Entertainment-System/data/entertainment-data.json` | pro Eintrag `guildId` |
| `Ticket-Daten.json`, `support-tickets.json` | pro Guild |
| `verification-*.json` | pro Guild |
| `team-*.json`, `houses*.json`, `fraktionen.json`, `schichten.json` | **Legacy/RP – dormant** |
| `bot-settings.json`, `server-configs.json` | gemischt, teils stale |

## Migration

- `backups/lunex-pre-migration/` – Vollbackup vor dem Umbau.
- `MIGRATION.md` – Phasenplan.
- Empfehlung für Scale: SQLite (`better-sqlite3`) oder MongoDB,
  sobald tausende Guilds adressiert werden sollen.
