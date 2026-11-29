# Lunex Cloud — Release Review v6

## Ergebnis

**Nicht für einen öffentlichen Produktivstart freigegeben.** Das Dashboard ist eine überarbeitete Verwaltungsoberfläche mit Discord-OAuth-Grundlage und serverbezogener Konfigurationsablage. Es ist noch kein vollständiger Discord-Bot und führt keine Live-Aktionen auf Discord aus.

## In v6 umgesetzt

- Einheitliche Typografie und deutlichere Schrift-Hierarchie.
- Überarbeitete Dashboard-Toolbar, linke Modulnavigation, Statistik- und Inhaltskarten.
- Neu abgestimmte Einstellungsoberflächen: größere Eingabefelder, klarere Abschnittstrennung, besser erkennbare Schalter, verbesserte Aktionsleiste.
- Responsive Layouts für schmale Bildschirme und reduzierte Bewegung bei `prefers-reduced-motion`.
- Lokales Icon-Skript statt externem Lucide-CDN; Google-Fonts-Aufruf entfernt. Discord-CDN bleibt für Server- und Profilbilder aktiv.
- OAuth-Konfiguration lehnt Platzhalter-Client-IDs/Secrets ab und begrenzt die Redirect-URL auf `/auth/callback`.
- Zeitkonstanter OAuth-State-Vergleich, Produktionscookies mit `__Host-`-Präfix, `Secure`, `HttpOnly`, `SameSite=Lax` und `Path=/`.
- Begrenzung aktiver Sitzungen und Rate-Limit-Buckets; zusätzliche Sicherheitsheader.
- `.env`, Serverquellcode und `data/` werden nicht über statische Routen ausgeliefert.

## Durchgeführte technische Prüfungen

- `node --check app.js`, `node --check server.mjs`, `node --check icons.js`: bestanden.
- CSS-Parsing mit `tinycss2`: 0 Parsefehler.
- `node --test`: 4/4 Smoke-Tests bestanden.
- HTTP-Smoke-Tests: Startseite und lokale Icons erreichbar; `/api/guilds` ohne Sitzung gibt 401 zurück; Logout ohne erlaubten Origin gibt 403 zurück; `.env`, `server.mjs` und `data/` sind nicht öffentlich erreichbar; Platzhalter-OAuth wird abgelehnt.

Diese Prüfungen sind keine vollständige Browser-/End-to-End-Prüfung, kein Penetrationstest und keine Sicherheitszertifizierung. Die echte Discord-OAuth-Anmeldung konnte ohne gültige Discord-Anwendung nicht getestet werden.

## Blocker vor öffentlichem Start

1. **Bot-Backend fehlt:** Gateway-Verbindung, Bot-Token-Verwaltung, Discord-REST-Aktionen, Event-Handler, Rechteprüfung pro Aktion, Retry-/Rate-Limit-Verhalten und Fehlerprotokollierung implementieren.
2. **Modul-Funktionen sind überwiegend Entwürfe:** Viele Einstellungsseiten speichern nur Konfigurationswerte. Sie erstellen keine Rollen, Kanäle, Nachrichten, Tickets oder Moderationsaktionen auf Discord.
3. **Rechtstexte sind Entwürfe:** Impressum und Datenschutzerklärung enthalten Platzhalter und müssen mit echten Betreiber-, Hosting-, Datenfluss-, Rechtsgrundlagen-, Kontakt- und Löschangaben vervollständigt sowie rechtlich geprüft werden.
4. **Datenbetrieb:** JSON-Konfigurationen haben noch keine automatische Aufbewahrungsfrist; ein sichtbarer Export-/Löschprozess und geprüfte Backups/Wiederherstellung fehlen. Dateien sind mit restriktiven Dateirechten geschützt, aber nicht anwendungseitig verschlüsselt.
5. **Produktionsinfrastruktur:** HTTPS-Reverse-Proxy, Firewall, Prozessmanager, Updates, Monitoring, Backup-Verschlüsselung und Incident-Prozess einrichten. `TRUST_PROXY=true` nur bei ausschließlich lokal erreichbarem vertrauenswürdigem Proxy setzen.
6. **Produktionsprüfung:** Gültige Discord-Test-App und Testserver verwenden; OAuth, Berechtigungsentzug, Serverwechsel, Sitzungsablauf, parallele Saves, Datenlöschung und Wiederherstellung Ende-zu-Ende testen.
7. **Drittanbieterbilder:** Discord-CDN-Aufrufe für Avatare und Serverbilder in den Datenschutzinformationen und Datenflussunterlagen berücksichtigen.

## Bekannte Betriebsgrenzen

- Sitzungen und OAuth-Tokens liegen im Arbeitsspeicher; ein Prozessneustart beendet aktive Sitzungen. Für mehrere Instanzen wäre ein gemeinsamer, sicherer Session-Store nötig.
- Konfigurationen werden lokal als JSON-Dateien geschrieben; es gibt keine Datenbank, keine automatische Migration und keine automatische Aufbewahrungs-/Löschroutine.
- Die Demo nutzt Beispieldaten und speichert keine Änderungen dauerhaft.

## Produktionskonfiguration

- `NODE_ENV=production`
- `PUBLIC_ORIGIN=https://deine-domain.example` ohne Pfad oder abschließenden Slash
- `DISCORD_REDIRECT_URI=https://deine-domain.example/auth/callback`
- echte Discord-Client-ID und echtes Client-Secret ausschließlich als Server-Secrets, nie im Frontend oder Repository
- HTTPS-Reverse-Proxy auf `127.0.0.1:3210`; `TRUST_PROXY=true` nur bei vertrauenswürdigem lokalem Proxy

**Freigabeempfehlung:** v6 kann als überarbeitete Test-/Staging-Oberfläche eingesetzt werden. Erst nach Umsetzung der Blocker und erfolgreicher unabhängiger Sicherheits- und Datenschutzprüfung öffentlich freischalten.
