import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TimerEngine } from '../js/timer-engine.js';
import { HourglassPhysics, coneProfileNorm } from '../js/hourglass.js';
import { CandlePhysics, computeBasePuddleMetrics, computeDripMeltFactor } from '../js/candle.js';
import { FusePhysics } from '../js/fuse.js';
import { IceCubePhysics } from '../js/icecube.js';
import { CassettePhysics } from '../js/cassette.js';
import { FlowerPhysics, LEAF_SPECS, computeSunflowerPetalFactor } from '../js/flower.js';
import { WaterTankPhysics } from '../js/watertank.js';
import { derivePinHash, pbkdf2Sha256Fallback, verifyPin } from '../js/auth.js';
import { TIMERS_REGISTRY, getTimerDefinition } from '../js/timers-registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('TimerEngine: exakte Zeitsynchronisation über 10s, 10min und 30min inkl. Pause & Tab-Sprung', () => {
  for (const durationSec of [10, 60, 600, 1800]) {
    let now = 1000;
    let finishedCount = 0;
    const engine = new TimerEngine({
      durationMs: durationSec * 1000,
      nowFn: () => now,
      onFinish: () => {
        finishedCount++;
      },
    });

    assert.equal(engine.formatRemaining(), TimerEngine.formatMs(durationSec * 1000));
    engine.start();

    // 25% vorspulen
    now += durationSec * 250;
    let snap = engine.tick();
    assert.ok(Math.abs(snap.progress - 0.25) < 1e-6);
    assert.equal(finishedCount, 0);

    // Pause für 45 Sekunden -> darf keine Timer-Zeit verbrauchen
    engine.pause();
    now += 45_000;
    snap = engine.tick();
    assert.ok(Math.abs(snap.progress - 0.25) < 1e-6);

    // Fortsetzen + direkt bis 1ms vor Ende springen
    engine.start();
    now += durationSec * 750 - 1;
    snap = engine.tick();
    assert.equal(engine.state, 'running');
    assert.equal(snap.remainingMs, 1);
    assert.equal(engine.formatRemaining(), '00:01');
    assert.equal(finishedCount, 0);

    // Exakt auf 00:00 springen
    now += 1;
    snap = engine.tick();
    assert.equal(engine.state, 'finished');
    assert.equal(snap.progress, 1);
    assert.equal(snap.remainingMs, 0);
    assert.equal(engine.formatRemaining(), '00:00');
    assert.equal(finishedCount, 1);

    // Weiterer Tick darf onFinish nicht doppelt auslösen
    now += 5000;
    engine.tick();
    assert.equal(finishedCount, 1);
  }
});

test('HourglassPhysics: 10-Sekunden-Lauf synchronisiert exakt bei 00:00 mit voller Kornerhaltung', () => {
  const hg = new HourglassPhysics(42);
  const initialTotal = hg.totalGrains;
  assert.ok(initialTotal > 3000, `Erwarte tausende Sandkörner, erhalten: ${initialTotal}`);
  assert.equal(hg.upperCount, initialTotal);
  assert.equal(hg.lowerCount, 0);

  const durationMs = 10_000;
  const dtSec = 1 / 60;
  let elapsedMs = 0;
  let midUpperRatio = null;
  let prevApexS = 0;
  let prevEdgeS = 0;

  while (elapsedMs < durationMs) {
    elapsedMs = Math.min(durationMs, elapsedMs + dtSec * 1000);
    hg.step(dtSec, elapsedMs, durationMs, elapsedMs < durationMs);

    // Strikte Monotonie: Der untere Kegel darf niemals kurz absacken!
    assert.ok(hg.lowerApexS >= prevApexS - 1e-12, `Kegelspitze ist abgesackt: ${prevApexS} -> ${hg.lowerApexS}`);
    assert.ok(hg.lowerEdgeS >= prevEdgeS - 1e-12, `Kegelrand ist abgesackt: ${prevEdgeS} -> ${hg.lowerEdgeS}`);
    prevApexS = hg.lowerApexS;
    prevEdgeS = hg.lowerEdgeS;

    if (midUpperRatio === null && elapsedMs >= durationMs * 0.5) {
      midUpperRatio = hg.upperCount / initialTotal;
      // In der Laufmitte muss der Strahl exakt bis zur Kegelspitze reichen (kein Abbrechen in der Luft!)
      const expectedApexY = Math.max(0.06, 1 - hg.lowerApexS);
      assert.equal(hg.streamActive, true, 'Sandstrahl muss in der Laufmitte aktiv sein');
      assert.ok(Math.abs(hg.streamHeadY - expectedApexY) < 1e-6, 'Strahlende muss exakt an der Kegelspitze anliegen');
    }
  }

  // Normiertes Kegelprofil: 0 an der Spitze (kein unsichtbarer Versatz), 1 am Rand
  assert.equal(coneProfileNorm(0), 0);
  assert.equal(coneProfileNorm(1), 1);

  // Bei 50% Zeit muss ungefähr die Hälfte des Sandes noch oben sein (leichte Vorlauf-Korrektur durch Fallzeit)
  assert.ok(
    midUpperRatio > 0.42 && midUpperRatio < 0.54,
    `Bei 50% Zeit unerwarteter oberer Füllstand: ${(midUpperRatio * 100).toFixed(1)}%`
  );

  // Bei exakt 00:00: 0 Körner oben, 0 in der Luft, 100% unten
  assert.equal(hg.upperCount, 0, 'Bei 00:00 dürfen keine Körner mehr oben sein');
  assert.equal(hg.falling.length, 0, 'Bei 00:00 dürfen keine Körner mehr schweben');
  assert.equal(hg.lowerCount, initialTotal, 'Kornerhaltung: Alle Körner müssen unten angekommen sein');

  // Neustart-Reset testen: Sanduhr ist sofort wieder voll gefüllt wie am Anfang
  hg.resetFull();
  assert.equal(hg.upperCount, initialTotal, 'Nach Neustart müssen alle Körner wieder oben sein');
  assert.equal(hg.lowerCount, 0, 'Nach Neustart muss die untere Kammer leer sein');
});

test('HourglassPhysics: 10-Minuten-Lauf (600s) endet genauso präzise bei 00:00 inkl. Tab-Wechsel-Sprung', () => {
  const hg = new HourglassPhysics(99);
  const initialTotal = hg.totalGrains;
  const durationMs = 600_000;

  // Simuliere 600s in 50ms-Schritten plus einem 90-Sekunden-Tab-Wechsel-Sprung
  let elapsedMs = 0;
  while (elapsedMs < durationMs) {
    if (elapsedMs >= 180_000 && elapsedMs < 270_000) {
      elapsedMs = 270_000; // 90s Hintergrund-Sprung
    } else {
      elapsedMs = Math.min(durationMs, elapsedMs + 50);
    }
    hg.step(0.05, elapsedMs, durationMs, elapsedMs < durationMs);
  }

  assert.equal(hg.upperCount, 0);
  assert.equal(hg.falling.length, 0);
  assert.equal(hg.lowerCount, initialTotal);
});

test('CandlePhysics: 10-Sekunden- und 10-Minuten-Läufe brennen synchron ab, bilden Wachsnasen und erlöschen bei 00:00', () => {
  for (const durationMs of [10_000, 600_000]) {
    const candle = new CandlePhysics();
    assert.equal(candle.heightRatio, 1.0);
    assert.equal(candle.extinguished, false);

    const stepMs = durationMs === 10_000 ? 16.67 : 100;
    const dtSec = Math.min(0.05, stepMs / 1000);
    let elapsedMs = 0;
    let prevHeight = candle.heightRatio;
    let prevPuddle = candle.basePuddle;
    let maxDripsSeen = 0;
    let flameAtMid = 0;

    // Zu Beginn muss die Wachslache strikt unter dem Kerzenfuß (0 px Überstand) & unsichtbar sein
    const startPuddle = computeBasePuddleMetrics(0, 140, 21);
    assert.ok(startPuddle.rx < 140 * 0.5, 'Wachslache darf bei t=0 nicht über den Kerzenfuß hinausragen');
    assert.ok(startPuddle.ry < 21 * 0.85, 'Wachslache darf bei t=0 vertikal nicht über den Kerzenfuß hinausragen');
    assert.equal(startPuddle.lobeAmp, 0);
    assert.equal(startPuddle.alpha, 0);

    while (elapsedMs < durationMs) {
      elapsedMs = Math.min(durationMs, elapsedMs + stepMs);
      candle.step(dtSec, elapsedMs, durationMs, elapsedMs < durationMs);

      assert.ok(candle.heightRatio <= prevHeight + 1e-9, 'Kerze darf beim Abbrennen nicht wieder wachsen');
      prevHeight = candle.heightRatio;

      assert.ok(candle.basePuddle >= prevPuddle - 1e-9, 'Wachslache darf nicht schrumpfen');
      assert.ok(candle.basePuddle - prevPuddle < 0.025, `Wachslache darf nicht abrupt aufploppen (delta=${candle.basePuddle - prevPuddle})`);
      prevPuddle = candle.basePuddle;

      for (const d of candle.drips) {
        assert.ok(Math.abs(d.xNorm) <= 0.9001, `Wachsschliere muss sauber auf der Kerzenrundung bleiben (xNorm=${d.xNorm})`);
      }

      if (candle.drips.length > maxDripsSeen) maxDripsSeen = candle.drips.length;
      if (Math.abs(elapsedMs - durationMs * 0.5) < stepMs) {
        flameAtMid = candle.flameIntensity;
        assert.ok(candle.heightRatio > 0.52 && candle.heightRatio < 0.65);
      }
    }

    assert.ok(flameAtMid > 0.8, 'Flamme muss bei 50% stabil brennen');
    assert.ok(maxDripsSeen >= 2, `Erwarte realistische Wachsnasen, gesehen: ${maxDripsSeen}`);
    assert.equal(candle.extinguished, true, 'Kerze muss bei exakt 00:00 erlöschen');
    assert.equal(candle.flameIntensity, 0);
    assert.ok(Math.abs(candle.heightRatio - 0.17) < 1e-6, 'Endhöhe muss exakt Kerzenstumpf sein');

    // Nach 00:00 muss eine Rauchfahne aufsteigen
    for (let i = 0; i < 20; i++) {
      candle.step(0.05, durationMs, durationMs, false);
    }
    assert.ok(candle.smoke.some((s) => s.isExtinguish), 'Erwarte Erlösch-Rauchfahne nach 00:00');
    assert.ok(candle.smokeRibbons.some((r) => r.length >= 3), 'Erwarte seidige Rauch-Filamente nach 00:00');
    assert.ok(candle.basePuddle > 0.85, 'Erwarte gewachsene Boden-Wachslache am Ende');

    // Schmelz-Ausblendkurve für das letzte Stück jeder Schliere prüfen (0 bei remPx<=0, stetig bis 1)
    assert.equal(computeDripMeltFactor(0, 10), 0);
    assert.equal(computeDripMeltFactor(-3, 10), 0);
    assert.equal(computeDripMeltFactor(40, 10), 1);
    let prevMelt = 0;
    for (let px = 0; px <= 24; px += 0.5) {
      const m = computeDripMeltFactor(px, 10);
      assert.ok(m >= prevMelt - 1e-9, 'Schlieren-MeltOut muss monoton sein');
      assert.ok(m - prevMelt < 0.08, 'Schlieren-MeltOut muss stetig ohne Sprung abklingen');
      prevMelt = m;
    }
  }
});

test('Timer-Registry: Alle 7 visuellen Timer sauber registriert & erweiterbar', () => {
  assert.equal(TIMERS_REGISTRY.length, 7);
  const expectedIds = ['hourglass', 'candle', 'fuse', 'icecube', 'cassette', 'flower', 'watertank'];
  const ids = new Set();
  for (const def of TIMERS_REGISTRY) {
    assert.ok(def.id && !ids.has(def.id), `Doppelte oder leere Timer-ID: ${def.id}`);
    ids.add(def.id);
    assert.ok(def.name && def.subtitle && def.previewSvg);
    assert.equal(typeof def.createScene, 'function');
    const scene = def.createScene();
    assert.equal(typeof scene.resize, 'function');
    assert.equal(typeof scene.reset, 'function');
    assert.equal(typeof scene.update, 'function');
    assert.equal(typeof scene.render, 'function');
  }
  for (const id of expectedIds) {
    assert.equal(getTimerDefinition(id).id, id);
  }
});

test('FusePhysics: Lunte brennt exakt bis 00:00 mit Funkenflug, Screen-Shake & Comic-Rauchwolke', () => {
  for (const durationMs of [10_000, 600_000]) {
    const fuse = new FusePhysics(7);
    const stepMs = durationMs === 10_000 ? 20 : 120;
    let elapsed = 0;
    let sawSparks = false;

    while (elapsed < durationMs) {
      elapsed = Math.min(durationMs, elapsed + stepMs);
      fuse.step(Math.min(0.05, stepMs / 1000), elapsed, durationMs, elapsed < durationMs);
      if (elapsed < durationMs) {
        assert.equal(fuse.exploded, false, 'Bombe darf nicht vor 00:00 explodieren');
        if (fuse.sparks.length > 0) sawSparks = true;
      }
    }

    assert.equal(sawSparks, true, 'Erwarte animierten Funkenflug während des Brennens');
    assert.equal(fuse.exploded, true, 'Explosion muss exakt bei 00:00 auslösen');
    assert.ok(fuse.shakeTime > 0.4, 'Screen-Shake muss bei 00:00 starten');
    assert.ok(fuse.cloudPuffs.length >= 15, 'Comic-Rauchwolke muss bei 00:00 entstehen');
  }
});

test('IceCubePhysics: Eiswürfel schmilzt monoton bis 00:00 während Pfütze & Ripples wachsen', () => {
  for (const durationMs of [10_000, 600_000]) {
    const ice = new IceCubePhysics(11);
    const stepMs = durationMs === 10_000 ? 20 : 120;
    let elapsed = 0;
    let prevScale = ice.cubeScale;
    let prevPuddle = ice.puddleFraction;
    let sawRipples = false;
    let midAspect = 1;

    while (elapsed < durationMs) {
      elapsed = Math.min(durationMs, elapsed + stepMs);
      ice.step(Math.min(0.05, stepMs / 1000), elapsed, durationMs, elapsed < durationMs);
      assert.ok(ice.cubeScale <= prevScale + 1e-9, 'Eiswürfel darf nicht wieder wachsen');
      assert.ok(ice.puddleFraction >= prevPuddle - 1e-9, 'Pfütze darf nicht wieder schrumpfen');
      prevScale = ice.cubeScale;
      prevPuddle = ice.puddleFraction;
      if (Math.abs(elapsed - durationMs * 0.65) < stepMs) {
        midAspect = ice.aspectRatio;
      }
      if (ice.ripples.length > 0) sawRipples = true;
    }

    assert.ok(midAspect < 0.85, `Eiswürfel muss beim Schmelzen sichtbar abflachen/Form ändern, aspectRatio=${midAspect}`);
    assert.equal(ice.frostCoreOpacity, 0, 'Frostkern muss am Ende komplett aufgelöst sein');
    assert.equal(ice.melted, true);
    assert.equal(ice.cubeScale, 0);
    assert.equal(ice.puddleFraction, 1.0);
    assert.equal(sawRipples, true, 'Erwarte Wasser-Wellenringe auf der Pfütze');
  }
});

test('CassettePhysics: Magnetband-Flächenerhaltung (R²) & realistische Spulendrehzahlen', () => {
  const cas = new CassettePhysics();
  const initAreaSum = cas.leftRadius * cas.leftRadius + cas.rightRadius * cas.rightRadius;
  const durationMs = 10_000;
  let elapsed = 0;

  while (elapsed < durationMs) {
    elapsed = Math.min(durationMs, elapsed + 20);
    cas.step(0.02, elapsed, durationMs, elapsed < durationMs);
    const areaSum = cas.leftRadius * cas.leftRadius + cas.rightRadius * cas.rightRadius;
    assert.ok(Math.abs(areaSum - initAreaSum) < 1e-6, 'Bandfläche muss konstant bleiben');
  }

  assert.equal(cas.finished, true);
  assert.ok(Math.abs(cas.leftRadius - 0.36) < 1e-6, 'Linke Spule muss bei 00:00 leer sein');
  assert.ok(Math.abs(cas.rightRadius - 1.0) < 1e-6, 'Rechte Spule muss bei 00:00 voll sein');
  assert.ok(cas.leftAngle < -5 && cas.rightAngle < -5, 'Beide Räder müssen sich gedreht haben');
});

test('FlowerPhysics: Keimling -> stetige Blätter ohne Pop-In -> Sonnenblume öffnet sich exakt bei 00:00', () => {
  for (const durationMs of [10_000, 600_000]) {
    const fl = new FlowerPhysics(19);
    const stepMs = durationMs === 10_000 ? 20 : 120;
    let elapsed = 0;
    let bloomAtHalf = 0;
    const prevLeaves = new Float32Array(LEAF_SPECS.length);
    let prevBud = 0;
    let prevBackPetal = 0;
    let prevFrontPetal = 0;

    while (elapsed < durationMs) {
      elapsed = Math.min(durationMs, elapsed + stepMs);
      fl.step(Math.min(0.05, stepMs / 1000), elapsed, durationMs, elapsed < durationMs);

      // Jedes Blatt darf erst wachsen, nachdem der Stängel seinen Knoten passiert hat,
      // und muss absolut stetig ohne Sprung ab 0.000 wachsen.
      for (let i = 0; i < LEAF_SPECS.length; i++) {
        const g = fl.leafGrowth[i];
        if (fl.stemGrowth <= LEAF_SPECS[i].t) {
          assert.equal(g, 0, `Blatt ${i} darf vor Erreichen von t=${LEAF_SPECS[i].t} noch nicht wachsen`);
        }
        assert.ok(g >= prevLeaves[i] - 1e-9, `Blatt ${i} muss monoton wachsen`);
        assert.ok(g - prevLeaves[i] < 0.035, `Blatt ${i} darf nicht abrupt aufploppen (delta=${g - prevLeaves[i]})`);
        prevLeaves[i] = g;
      }

      assert.ok(fl.budGrowth >= prevBud - 1e-9, 'Knospe muss monoton wachsen');
      assert.ok(fl.budGrowth - prevBud < 0.035, 'Knospe darf nicht abrupt aufploppen');
      prevBud = fl.budGrowth;

      // Auch die gelben Zungenblüten (hinten & vorne) müssen ab 0.000 stetig ohne Aufploppen wachsen
      const backP = computeSunflowerPetalFactor(fl.budGrowth, fl.bloomOpen, 0.04, false);
      const frontP = computeSunflowerPetalFactor(fl.budGrowth, fl.bloomOpen, 0.12, true);
      assert.ok(backP >= prevBackPetal - 1e-9, 'Hintere Blütenblätter müssen monoton wachsen');
      assert.ok(frontP >= prevFrontPetal - 1e-9, 'Vordere Blütenblätter müssen monoton wachsen');
      assert.ok(backP - prevBackPetal < 0.035, `Hintere Blütenblätter dürfen nicht aufploppen (delta=${backP - prevBackPetal})`);
      assert.ok(frontP - prevFrontPetal < 0.035, `Vordere Blütenblätter dürfen nicht aufploppen (delta=${frontP - prevFrontPetal})`);
      prevBackPetal = backP;
      prevFrontPetal = frontP;

      if (Math.abs(elapsed - durationMs * 0.5) < stepMs) {
        bloomAtHalf = fl.bloomOpen;
        assert.ok(fl.stemGrowth > 0.45, 'Stängel muss bei 50% gewachsen sein');
        assert.ok(fl.leafGrowth[0] > 0.8, 'Erste Blätter müssen bei 50% entfaltet sein');
      }
    }

    assert.equal(bloomAtHalf, 0, 'Blüte darf erst gegen Ende aufgehen');
    for (let i = 0; i < LEAF_SPECS.length; i++) {
      assert.equal(fl.leafGrowth[i], 1.0, `Blatt ${i} muss bei 00:00 voll entfaltet sein`);
    }
    assert.equal(fl.fullyBloomed, true);
    assert.equal(fl.bloomOpen, 1.0, 'Sonnenblume muss bei 00:00 exakt voll geöffnet sein');
    assert.equal(prevBackPetal, 1.0, 'Hintere Blütenblätter müssen bei 00:00 exakt 1.0 erreichen');
    assert.equal(prevFrontPetal, 1.0, 'Vordere Blütenblätter müssen bei 00:00 exakt 1.0 erreichen');
  }
});

test('WaterTankPhysics: Tank leert sich monoton bis 00:00 und Papierboot setzt sanft am Boden auf', () => {
  for (const durationMs of [10_000, 600_000]) {
    const wt = new WaterTankPhysics(23);
    const stepMs = durationMs === 10_000 ? 20 : 120;
    let elapsed = 0;
    let prevWater = wt.waterLevel;
    let sawDrain = false;

    while (elapsed < durationMs) {
      elapsed = Math.min(durationMs, elapsed + stepMs);
      wt.step(Math.min(0.05, stepMs / 1000), elapsed, durationMs, elapsed < durationMs);
      assert.ok(wt.waterLevel <= prevWater + 1e-9, 'Wasserstand darf beim Ablaufen nicht steigen');
      prevWater = wt.waterLevel;
      if (wt.valveOpen && wt.drainDrops.length > 0) sawDrain = true;
    }

    assert.equal(wt.empty, true);
    assert.equal(wt.waterLevel, 0);
    assert.equal(wt.valveOpen, false);
    assert.equal(wt.boatGrounded, true, 'Papierboot muss bei 00:00 am Boden aufsitzen');
    assert.equal(sawDrain, true, 'Erwarte ablaufenden Wasserstrom am Ventil');
  }
});

test('GitHub Pages Kompatibilität: Keine absoluten Root-Pfade und .nojekyll vorhanden', () => {
  assert.equal(fs.existsSync(path.join(ROOT, '.nojekyll')), true, '.nojekyll fehlt');

  const filesToCheck = [
    'index.html',
    'datenschutz.html',
    'style.css',
    'sw.js',
    'js/app.js',
    'js/auth.js',
    'js/timer-engine.js',
    'js/timers-registry.js',
    'js/wake-fullscreen.js',
    'js/audio.js',
    'js/hourglass.js',
    'js/candle.js',
    'js/fuse.js',
    'js/icecube.js',
    'js/cassette.js',
    'js/flower.js',
    'js/watertank.js',
  ];

  for (const relPath of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /(?:href|src)=["']\/(?!\/)/,
      `Absoluter Pfad in ${relPath} gefunden`
    );
    assert.doesNotMatch(
      content,
      /url\(["']?\/(?!\/)/,
      `Absoluter CSS-url()-Pfad in ${relPath} gefunden`
    );
  }
});

test('PWA-Konfiguration: Manifest, Service Worker, Datenschutzerklärung & echte PNG-Icons', () => {
  const manifestPath = path.join(ROOT, 'manifest.webmanifest');
  assert.equal(fs.existsSync(manifestPath), true, 'manifest.webmanifest fehlt');
  assert.equal(fs.existsSync(path.join(ROOT, 'sw.js')), true, 'sw.js fehlt');
  assert.equal(fs.existsSync(path.join(ROOT, 'datenschutz.html')), true, 'datenschutz.html fehlt');

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const privacyMatches = indexHtml.match(/href="\.\/datenschutz\.html"/g) || [];
  assert.ok(privacyMatches.length >= 4, 'Datenschutzerklärung muss auf Splashscreen, Home-Screen, Timer-HUD und Einstellungs-Sheet verlinkt sein');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  const expectedPngs = [
    ['icons/icon-192.png', 192, 192],
    ['icons/icon-512.png', 512, 512],
    ['icons/icon-512-maskable.png', 512, 512],
    ['icons/apple-touch-icon.png', 180, 180],
  ];

  for (const [rel, expW, expH] of expectedPngs) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.equal(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true, `${rel} ist kein gültiges PNG`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, expW, `${rel} Breite falsch`);
    assert.equal(height, expH, `${rel} Höhe falsch`);
  }
});

test('Auth PBKDF2-SHA-256: Web Crypto & Fallback liefern identischen Hash und lehnen falsche PINs ab', async () => {
  const sampleSalt = '00112233445566778899aabbccddeeff';
  const webCryptoHex = await derivePinHash('0000', sampleSalt, 1000);
  const fallbackBytes = pbkdf2Sha256Fallback(
    new TextEncoder().encode('0000'),
    Buffer.from(sampleSalt, 'hex'),
    1000
  );
  const fallbackHex = Buffer.from(fallbackBytes).toString('hex');

  assert.equal(webCryptoHex.length, 64);
  assert.equal(webCryptoHex, fallbackHex, 'PBKDF2 Fallback weicht von Web Crypto ab');
  assert.equal(await verifyPin('0000'), false);
  assert.equal(await verifyPin('1234'), false);
  assert.equal(await verifyPin('99'), false);
});
