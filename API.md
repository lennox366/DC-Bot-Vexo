# Lunex API (für Lunex Cloud)

Express-API in `Lunex-API/server.js`. Start: `node Lunex-API/server.js`
(Standard-Port 3100, Bind nur `127.0.0.1` – nicht öffentlich exponieren,
Cloud-Anbindung später über sicheres Gateway/Reverse-Proxy).

## Auth

Jeder Request braucht `X-Lunex-Api-Key: <key>`.
Gueltige Keys: SHA-256-Hashes in `Lunex-API/lunex-api-keys.json`
(`{"keys": ["<sha256>", ...]}`) oder Komma-Liste in `LUNEX_API_KEYS`.
**Bot-Tokens werden niemals an das Frontend gegeben.**

## Endpunkte

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/api/health` | Status |
| GET | `/api/modules` | Alle Module + Config |
| GET | `/api/guilds` | Alle bekannten Guild-IDs |
| GET | `/api/guilds/:guildId` | Guild-Config + Modul-Status |
| PUT | `/api/guilds/:guildId/settings` | `{ "key": value }` setzen |
| PUT | `/api/guilds/:guildId/modules/:moduleKey` | `{ "enabled": true/false }` |
| GET | `/api/stats` | Guild-Anzahl, Uptime |

## Beispiel

```bash
curl -H "X-Lunex-Api-Key: MEIN_KEY" http://127.0.0.1:3100/api/guilds/1510593847972073653
curl -X PUT -H "X-Lunex-Api-Key: MEIN_KEY" -H "Content-Type: application/json" \
     -d '{"enabled":true}' http://127.0.0.1:3100/api/guilds/1510593847972073653/modules/tickets
```

## Hinweis

Die API liest/schreibt dieselben `lunex-config.json` /
`lunex-guilds.json` wie der Bot – keine Parallel-Konfiguration.
