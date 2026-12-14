# Visual Timer

Hochperformante, komplett statische **Visual Timer** Web-App speziell für Smartphones im Hochformat (OLED-optimiert) – ohne Build-Schritt, ohne externe Assets und direkt kompatibel mit **GitHub Pages**.

## Features
- **Erweiterbare Start-Auswahl (7 visuelle Timer):** Nach dem Entsperren wählst du deine Timer-Art auf einer zentralen Galerie-Ansicht (`js/timers-registry.js`). Während ein Timer läuft oder pausiert ist, ist kein Moduswechsel möglich – ein Wechsel erfordert das explizite Beenden des laufenden Timers.
- **Sanduhr:** Exakte 3D-Volumenintegration, prozedurale Mineral-Sandtextur, 3D-Trichter-Perspektive, durchgehender seidiger Goldsand-Strahl bis `00:00`, Hang-Lawinen & doppelwandiges Kristallglas.
- **Stumpenkerze:** Organisch ausgehöhlter, warm durchscheinender Wachsrand („Laternen-Effekt“ / SSS), 5-Knoten-Flamme mit dunkler Sauerstoff-Innenzone & blauem Saum, Wachsnasen, wachsende Boden-Wachslache & seidige Rauch-Filamente bei `00:00`.
- **Brennende Zündschnur:** Geflochtene S-Kurven-Lunte mit physikalischem Funkenflug auf eine Comic-Bombe zu; bei `00:00` Screen-Shake, Lichtblitz & Comic-Rauchwolke.
- **Schmelzender Eiswürfel:** Kristallklarer 3D-Eiswürfel mit Luftbläschen & Kristallrissen, der exakt bis `00:00` schmilzt, während sich darunter eine spiegelnde Wasserpfütze mit Tropfen-Wellenringen ausbreitet.
- **Musikkassette:** Retro-Kassette mit exakter Magnetband-Flächenerhaltung (`R²`), physikalisch unterschiedlichen Spulendrehzahlen (`ω = v / R`) und mechanischem Auto-Stopp bei `00:00`.
- **Wachsende Blume:** Keimling wächst aus dem Terrakotta-Topf, bildet geschwungenen Stängel & geäderte Blätter und öffnet exakt bei `00:00` seine mehrschichtige Blüte mit goldenen Pollenfunken.
- **Wassertank mit Papierboot:** Doppelwandiger Glasbehälter mit Messing-Bodenventil, animierten Wellen, Unterwasser-Kaustiken & schaukelndem Origami-Papierboot (inkl. optionaler Handy-Neigung), das exakt bei `00:00` am Boden aufsetzt.
- **Mobile UX & PWA:** Installierbare Progressive Web App (`manifest.webmanifest`, Offline-Service-Worker `sw.js`, PNG-Icons), Screen Wake Lock API, Fullscreen-Toggle mit Safe-Area-Abstand zur Notch und ausblendbare digitale Restzeitanzeige.
- **Zugangsschutz & Datenschutz:** Passwort-Splashscreen mit lokaler PBKDF2-SHA-256-Hash-Prüfung (inkl. optionalem „Auf diesem Gerät merken“) sowie eigener [Datenschutzerklärung](./datenschutz.html).
- **Web Audio API:** Rein prozedurale Hintergrund- & Abschluss-Sounds für alle 7 Timer-Modi inkl. Mute-Button.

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
