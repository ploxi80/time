# Visual Timer

Hochperformante, komplett statische **Visual Timer** Web-App speziell für Smartphones im Hochformat (OLED-optimiert) – ohne Build-Schritt, ohne externe Assets und direkt kompatibel mit **GitHub Pages**.

## Features
- **Modus 1 – Sanduhr:** Gedrechselter Walnussholz-/Messingrahmen, Glas-Reflexionen, 2D-Granulat-Physik (Trichter oben, Schüttwinkel-Kegel unten), mathematisch exakte Zeitsynchronisation bis `00:00` und 180°-Umdrehen-Animation mit automatischem Neustart.
- **Modus 2 – Stumpenkerze:** Prozedurale Wachstextur mit Echtzeit-Subsurface-Scattering, flüssiger Wachsmulde, mehrschichtiger organischer Flamme (inkl. optionaler Smartphone-Neigungsreaktion), abkühlenden Wachsnasen sowie Erlöschen mit Rauchfahne bei `00:00`.
- **Mobile UX & PWA:** Installierbare Progressive Web App (`manifest.webmanifest`, Offline-Service-Worker `sw.js`, PNG-Icons), Screen Wake Lock API (inkl. automatischer Reaktivierung bei `visibilitychange`), Fullscreen-Toggle mit Safe-Area-Abstand zur Notch, Swipe-Moduswechsel und ausblendbare digitale Restzeitanzeige.
- **Zugangsschutz & Datenschutz:** Passwort-Splashscreen mit lokaler PBKDF2-SHA-256-Hash-Prüfung (inkl. optionalem „Auf diesem Gerät merken“) sowie eigener [Datenschutzerklärung](./datenschutz.html).
- **Web Audio API:** Rein prozedurale Sounds (sanftes Rieseln/Knistern, Umdrehen-Kaskade, tibetische Klangschale, Auspusten) inkl. Mute-Button.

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
