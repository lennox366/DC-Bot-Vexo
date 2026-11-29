# Lunex Cloud

Lunex Cloud ist ein eigenständiges Discord-Dashboard mit Discord-OAuth, Serverauswahl und serverbezogener Konfigurationsablage.

## Lokal starten

Voraussetzungen: Node.js 20 oder neuer.

1. `.env.example` als `.env` kopieren.
2. Für den echten Discord-Login `DISCORD_CLIENT_ID` und `DISCORD_CLIENT_SECRET` in `.env` eintragen.
3. Im Discord Developer Portal unter **OAuth2 → Redirects** exakt `http://127.0.0.1:3210/auth/callback` eintragen.
4. Im Projektordner `npm start` ausführen.
5. `http://127.0.0.1:3210` im Browser öffnen.
6. Ohne eingerichtete OAuth-Zugangsdaten kannst du über **Vorschau ohne Login** die Serverauswahl und das Dashboard mit Beispieldaten ansehen. Alternativ kannst du `vorschau-serverauswahl.html` oder `vorschau-dashboard.html` direkt im Browser öffnen; beide zeigen die echte Oberfläche mit Beispieldaten.

Der OAuth-Flow fragt `identify` und `guilds` ab. Zugriffstokens bleiben im Arbeitsspeicher des lokalen Node-Prozesses und werden nicht an den Browsercode gegeben. Konfigurationen werden unter `data/<Discord-Server-ID>.json` abgelegt.

## Design-Update

- Neue Serverauswahl mit großem Lunex-Header, Community-Suche, Serverzählern und neu gestalteten Serverkarten.
- Überarbeitetes Dashboard mit Server-Header, klarer Statistik-Hierarchie, Modulstatus und Schnellzugriff.
- LunexBot-Logo aus dem bereitgestellten Bild und Discord-Profilbild nach dem Login.
- Einheitliche Line-Icons, dunkle Oberflächen und Magenta-/Violett-Akzente.
- Responsive Layouts für Desktop und Smartphone.

## Funktionsumfang und Grenzen

Die Anwendung enthält Discord-Anmeldung, Serverauswahl für Server mit Verwaltungsrechten, Navigation, Übersicht und Einstellungsseiten für ausgewählte Bereiche. Formulare, Gewinnspiele und Partnerschaften besitzen lokale Vorschau-/Entwurfsabläufe. Weitere Modulbereiche sind derzeit vereinfachte Einstellungsoberflächen.

Discord-OAuth und serverbezogenes Speichern setzen eine eigene Discord-Application und die `.env`-Werte voraus. Ein eigener Lunex-Bot mit Gateway und Discord-API-Anbindung ist zusätzlich nötig, bevor Einstellungen Nachrichten, Rollen, Kanäle oder andere Serveraktionen live ändern. Ohne diese Bot-Instanz bleiben Vorschauen und Tests lokal.

## Sicherheit und Datenschutz

Der Webserver liefert nur ausdrücklich freigegebene öffentliche Dateien aus. OAuth-Sitzungen und ausstehende Login-Zustände werden begrenzt und abgelaufene Sitzungen entfernt. Schreibzugriffe verlangen eine Anmeldung, Serververwaltungsrecht und einen passenden Origin; Anfragen und Discord-Verbindungen sind größen- bzw. zeitbegrenzt. Sicherheitsheader, Content Security Policy, Ratenlimits und restriktive Dateirechte für `data/` sind ergänzt. Die Anwendung lauscht standardmäßig nur auf `127.0.0.1`.

Diese Maßnahmen sind keine Zertifizierung und keine Garantie gegen Angriffe. Produktionsserver, Betriebssystem, Reverse Proxy, Abhängigkeiten, Discord-App-Einstellungen, Backups und Zugangsdaten müssen separat geprüft werden. OAuth/Discord-Login wurde ohne konfigurierte echte Discord-App nicht Ende-zu-Ende getestet.

Die Rechtsseiten unter `/legal/` sind Vorlagen und müssen vor Veröffentlichung vervollständigt und rechtlich geprüft werden. Konfigurationen werden derzeit dauerhaft als JSON-Dateien gespeichert; eine automatische Aufbewahrungsfrist ist nicht implementiert.

## Produktionsbetrieb

- Eigene HTTPS-Domain und Reverse Proxy mit TLS konfigurieren; `PUBLIC_ORIGIN` und `DISCORD_REDIRECT_URI` müssen exakt dieselbe HTTPS-Origin verwenden.
- `NODE_ENV=production` setzen und private Discord-Credentials eintragen. `.env` darf nie öffentlich bereitgestellt werden.
- `TRUST_PROXY=true` nur setzen, wenn der Node-Prozess ausschließlich über einen vertrauenswürdigen lokalen Proxy erreichbar ist.
- Firewall, Betriebssystemupdates, Prozessisolation, verschlüsselte Backups, Wiederherstellung und Löschfristen betreiben und regelmäßig prüfen.

## Navigation-Update

Nach der Serverauswahl öffnet Lunex direkt die Serverübersicht und zeigt die vollständige Modulnavigation links an. Die Navigation ist in Bereiche gegliedert, durchsuchbar und unabhängig vom Seiteninhalt scrollbar. Jedes Modul besitzt ein eigenes, einheitliches Outline-Symbol; Favoriten können über das Pin-Symbol markiert werden. Beim Wechsel zu einem anderen Server springt die Navigation wieder auf „Übersicht“ und an den Anfang.


## Demo ohne Discord

Zum direkten Start ohne Discord-Anmeldung `demo.html` im Browser öffnen. Die Demo zeigt Beispielserver und das Dashboard; Änderungen werden nicht an Discord übertragen oder dauerhaft gespeichert. Alternativ ist im Anmeldebildschirm immer die Schaltfläche **Vorschau ohne Login** verfügbar.


## Release-Status (vor öffentlichem Start beachten)

**Diese Projektkopie ist eine funktionsfähige Dashboard-/Konfigurationsoberfläche, aber noch kein vollständig betriebsbereiter Discord-Botdienst.** Die Einstellungen werden serverbezogen als JSON gespeichert; sie führen keine Live-Aktionen auf Discord aus. Dafür fehlen Gateway/Event-Handler, Bot-API-Aufrufe, Berechtigungsprüfungen für jede einzelne Aktion, Fehler-/Retry-Verarbeitung und ein produktiver Botbetrieb.

Vor Veröffentlichung sind mindestens folgende Arbeiten erforderlich:

1. Einen separaten Lunex-Botdienst mit minimalen Discord-Berechtigungen implementieren und jede Modulaktion serverseitig autorisieren.
2. Konfigurationsfelder fachlich validieren (z. B. Rollen-/Kanal-IDs aus Discord laden, erlaubte Werte und Grenzwerte erzwingen) statt die derzeitigen Beispielwerte zu übernehmen.
3. Impressum und Datenschutzerklärung mit echten Betreiber-, Hosting-, Datenfluss-, Lösch- und Kontaktangaben vervollständigen und rechtlich prüfen lassen. Die mitgelieferten Seiten sind ausdrücklich Entwürfe.
4. Discord-CDN-Einbindung für Server- und Profilbilder in der Datenschutzerklärung berücksichtigen; die Icon-Laufzeit ist lokal eingebunden, Google-Fonts-Abhängigkeit entfernt.
5. Produktionsbetrieb mit HTTPS-Reverse-Proxy, `NODE_ENV=production`, gültiger Discord-App, `PUBLIC_ORIGIN`, exakt passender HTTPS-Redirect-URI, Firewall, Prozessmanager, Backups, Monitoring und Updates einrichten.
6. Vor Freigabe End-to-End-Tests mit einer separaten Test-Discord-App und einem Testserver durchführen; insbesondere OAuth, Sitzungsablauf, Rechteentzug, Serverwechsel, Speichern/Löschen und Wiederherstellung testen.

### In dieser Version zusätzlich geprüft/gehärtet

- Platzhalter-Discord-Client-IDs und Beispiel-Secrets werden nicht mehr als gültige OAuth-Konfiguration akzeptiert.
- OAuth-Redirects werden auf `/auth/callback` begrenzt; Produktions-Redirects müssen zur HTTPS-Public-Origin passen.
- OAuth-State-Vergleich erfolgt zeitkonstant; Produktionscookies verwenden das `__Host-`-Präfix mit `Secure`, `HttpOnly`, `SameSite=Lax` und `Path=/`.
- Aktive Sitzungen und Rate-Limit-Buckets sind begrenzt; zusätzliche Browser-Sicherheitsheader sind gesetzt.
- Die UI wurde in Typografie, Toolbar, Navigation, Karten, Formularfeldern, Schaltern und responsiven Layouts vereinheitlicht.
- Die Icon-Laufzeit ist lokal eingebunden; die externe Lucide-CDN-Script-Abhängigkeit und der Google-Fonts-Aufruf wurden entfernt.

Diese Prüfung ist ein Code-Review und Basistest, kein Penetrationstest, keine Sicherheitszertifizierung und keine Rechtsberatung.
