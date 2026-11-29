# Lunex – Environment-Variablen

Pflicht:

| Variable | Beschreibung |
|---|---|
| `BOT_TOKEN` | Discord-Bot-Token (.env) |

Optional (Bot):

| Variable | Beschreibung |
|---|---|
| `PORT` | Health-Check-Port (default 3000) |
| `DASHBOARD_PASSWORD` | Dashboard-Login (Dashboard/modul) |
| `DASHBOARD_CLIENT_ID` / `DASHBOARD_CLIENT_SECRET` / `DASHBOARD_REDIRECT_URI` / `DASHBOARD_SESSION_SECRET` | Dashboard-Auth |
| `BOT_OWNER_ID` | Bot-Status Shutdown-DM (Default: beide Owner-IDs) |
| `LUNEX_BUERO_EXTRA_OWNERS` | Zusatz-Owner für Büro-Warteraum (Legacy-Name) |
| `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `AI_MODEL` / `AI_PROVIDER` / `AI_MAX_TOKENS` | KI-Chat |
| `FFMPEG_PATH` | ffmpeg für Music-System |
| `MUSIC_IDLE_LEAVE_MS` / `MUSIC_EMPTY_COOLDOWN_SECONDS` | Music-System |
| `LOG_WEBHOOK_URL` | Optionaler Log-Webhook |
| `RP_LOGS_API_KEY` / `RP_LOGS_API_PORT` / `ROBLOX_RP_LOG_SECRET` | Legacy RP-Logs (inaktiv) |
| `APPLICATION_TEAM_ROLE_IDS` / `APPLICATION_REVIEW_ROLE_IDS` / `APPLICATION_ORAL_ROLE_IDS` | Bewerbungs-Rollen (Legacy) |
| `BACKUP_DIR` | Backup-Verzeichnis |

Lunex API:

| Variable | Beschreibung |
|---|---|
| `LUNEX_API_PORT` | API-Port (default 3100) |
| `LUNEX_API_KEYS` | Komma-getrennte API-Keys (Alternativ: `lunex-api-keys.json`) |
| `LUNEX_API_KEY` | Shared Secret für `/api/lunex/*` Endpunkte auf dem Health-Check-Server (Port `PORT`/3000) – wird von **Lunex Cloud** benötigt. In der Cloud-`.env` als `LUNEX_API_KEY` + `BOT_API_URL=http://127.0.0.1:3000` setzen. |

### `/api/lunex/*` Endpunkte (Health-Check-Server, Auth via `x-lunex-api-key`)

| Endpoint | Methode | Beschreibung |
|---|---|---|
| `/api/lunex/guilds` | GET | Alle Guilds, auf denen der Bot ist |
| `/api/lunex/guilds/:id/config` | GET | Guild-Settings + Modul-Status |
| `/api/lunex/guilds/:id/modules/:key` | PUT | Modul aktivieren/deaktivieren (`{"enabled":bool}`) |
| `/api/lunex/guilds/:id/settings` | PUT | Freie Guild-Settings speichern |

**Niemals** Bot-Tokens oder Secrets ins Frontend/Repo committen.
`.env` ist gitignored.
