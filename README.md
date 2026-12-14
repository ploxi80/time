# Visual Timer

Hochperformante, komplett statische **Visual Timer** Web-App speziell für Smartphones im Hochformat (OLED-optimiert) – ohne Build-Schritt, ohne externe Assets und direkt kompatibel mit **GitHub Pages**.

## Features
- **Erweiterbare Start-Auswahl:** Nach dem Entsperren wählst du deine Timer-Art auf einer zentralen Galerie-Ansicht (`js/timers-registry.js`). Während ein Timer läuft oder pausiert ist, ist kein Moduswechsel möglich – ein Wechsel erfordert das explizite Beenden des laufenden Timers.
- **Modus 1 – Sanduhr:** Exakte 3D-Volumenintegration, hochauflösende prozedurale Mineral-Sandtextur, 3D-Trichter-Perspektive, durchgehender seidiger Goldsand-Strahl bis `00:00`, Hang-Lawinen am Schüttwinkel-Kegel und doppelwandiges Kristallglas.
- **Modus 2 – Stumpenkerze:** Organisch ausgehöhlter, warm durchscheinender Wachsrand („Laternen-Effekt“ / SSS), 5-Knoten-Flamme mit dunkler Sauerstoff-Innenzone & blauem Saum, Silhouette-brechende Wachsnasen, wachsende Boden-Wachslache sowie Erlöschen mit seidigen Rauch-Filamenten bei `00:00`.
- **Mobile UX & PWA:** Installierbare Progressive Web App (`manifest.webmanifest`, Offline-Service-Worker `sw.js`, PNG-Icons), Screen Wake Lock API (inkl. automatischer Reaktivierung bei `visibilitychange`), Fullscreen-Toggle mit Safe-Area-Abstand zur Notch und ausblendbare digitale Restzeitanzeige.
- **Zugangsschutz & Datenschutz:** Passwort-Splashscreen mit lokaler PBKDF2-SHA-256-Hash-Prüfung (inkl. optionalem „Auf diesem Gerät merken“) sowie eigener [Datenschutzerklärung](./datenschutz.html).
- **Web Audio API:** Rein prozedurale Sounds (sanftes Rieseln/Knistern, tibetische Klangschale, Auspusten) inkl. Mute-Button.

## Lokal starten
```bash
python3 -m http.server 8080
```
Danach im Browser unter `http://localhost:8080` öffnen.

## Tests ausführen
```bash
node --test tests/sync.test.mjs
```

## GitHub Pages Deployment
In den Repository-Einstellungen unter **Settings → Pages → Build and deployment**:
- **Source:** `Deploy from a branch`
- **Branch:** `main` / **`/ (root)`** → **Save**
