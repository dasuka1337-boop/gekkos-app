/* Store: ein einziges JSON-Objekt in localStorage, versioniertes Schema.
   Alle Views lesen/schreiben über Store.db und rufen danach Store.save(). */
const Store = (() => {
  const KEY = 'gekkos.data';
  const VERSION = 7;
  let db = null;
  const hooks = {};   // hooks.save: wird von sync.js nach jedem save() aufgerufen (Änderungserkennung)

  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const pad = n => String(n).padStart(2, '0');
  const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };

  /* ---------- Demo-Daten ---------- */
  const NAMES = [
    ['Luca Brunner', 7, 'S', 'L'], ['Noah Keller', 9, 'S', 'R'], ['Elias Meier', 11, 'S', 'L'],
    ['Jan Fischer', 13, 'S', 'R'], ['Dario Rossi', 17, 'S', 'L'], ['Timo Baumann', 19, 'S', 'R'],
    ['Nico Steiner', 22, 'S', 'L'], ['Leon Graf', 27, 'S', 'R'],
    ['Reto Huber', 3, 'V', 'L'], ['Marco Frei', 4, 'V', 'R'], ['Sven Gerber', 5, 'V', 'L'],
    ['Pascal Roth', 6, 'V', 'R'], ['Fabio Moser', 8, 'V', 'L'], ['Kevin Wyss', 14, 'V', 'R'],
    ['Simon Berger', 15, 'V', 'L'], ['Yannick Suter', 21, 'V', 'R'],
    ['Andri Lüthi', 1, 'G', 'L'], ['Cédric Zimmermann', 30, 'G', 'R']
  ];

  const EXERCISES = [
    ['Einlaufen und Dehnen', 'Kondition', 10, 'Lockeres Einlaufen, dynamisches Dehnen, Stockhandling im Stand.'],
    ['Stickhandling-Parcours', 'Technik', 12, 'Pylonen-Slalom mit Ball: eng, weit, rückwärts, nur Rückhand. Kopf oben halten.'],
    ['Passen im Dreieck', 'Technik', 10, '3er-Gruppen, Direktpass und Annahme in der Bewegung, nach 5 Min Richtungswechsel.'],
    ['Schusstraining Handgelenk', 'Technik', 12, 'Aus dem Slot: Handgelenk- und Schlagschuss auf Zielfelder (Ecken), Goalie aktiv.'],
    ['2-gegen-1 Konter', 'Taktik', 15, 'Aus der Neutralzone: 2 Angreifer gegen 1 Verteidiger, Abschluss in 6 Sek.'],
    ['Forechecking 1-2-1', 'Taktik', 15, 'Aufbau des Forechecks: erster Spieler drückt, zweiter sichert, Verteidiger schliesst die Mitte.'],
    ['Powerplay 4-gegen-3', 'Powerplay/Boxplay', 15, 'Aufstellung "Box" oder "1-3": Ballzirkulation, Schuss aus der Distanz, Rebound.'],
    ['Boxplay 3-gegen-4', 'Powerplay/Boxplay', 12, 'Dreieck in Ballnähe, Passwege zustellen, Clearing über die Bande.'],
    ['Goalie: Reaktion und Lateralbewegung', 'Goalie', 15, 'Seitliche Schüsse aus 2 Positionen, schnelle Beinarbeit, Rebound-Kontrolle.'],
    ['Spielform 4-gegen-4 auf kleinem Feld', 'Spielform', 20, 'Halbes Feld, 2 Tore, Drei-Pass-Regel vor dem Abschluss. Wechsel alle 3 Min.'],
    ['Konditions-Intervalle', 'Kondition', 10, '6 x 40 Sek. Vollgas / 20 Sek. Pause auf Rollschuhen.']
  ];

  // Kleiner deterministischer Zufallsgenerator für reproduzierbare Demo-Spiele
  function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

  function demoLog(players, dateStr, goalies, seed) {
    const r = rng(seed), log = [];
    const fw = players.filter(p => p.pos === 'S').map(p => p.id);
    const df = players.filter(p => p.pos === 'V').map(p => p.id);
    const lines = [0, 1, 2, 3].map(i => [fw[i * 2], fw[i * 2 + 1], df[i * 2], df[i * 2 + 1]]);
    const types = ['goal', 'goal', 'ga', 'ga', 'sot', 'sot', 'sot', 'soff', 'soff', 'fow', 'fow', 'fol', 'fol', 'to', 'to', 'tk', 'tk', 'pen', 'save', 'save', 'save'];
    const start = new Date(dateStr + 'T19:00:00').getTime();
    const times = [];
    for (let i = 0; i < 46; i++) times.push(Math.floor(r() * 2400));
    times.sort((a, b) => a - b);
    const r2 = rng(seed * 3 + 1);   // eigener Generator, damit die Demo-Ereignisse stabil bleiben
    for (const T of times) {
      const half = T < 1200 ? 1 : 2, t = T % 1200;
      const on = lines[Math.floor(T / 240) % 4];
      const g = (seed % 2 && T > 1800) ? goalies[1] : goalies[0];
      const type = types[Math.floor(r() * types.length)];
      let p = [];
      const pick = () => on[Math.floor(r() * 4)];
      if (type === 'goal') {
        const s = pick(); p = [s];
        for (let k = 0; k < 2; k++) { const a = pick(); if (r() < .6 && !p.includes(a)) p.push(a); }
      } else if (!['ga', 'save'].includes(type)) p = [pick()];
      const e = { id: uid(), half, t, wall: new Date(start + (T + (half - 1) * 600) * 1000).toISOString(), type, p, on, g, source: 'live' };
      if (['goal', 'ga', 'sot', 'soff'].includes(type) && r2() < .7) {   // Schusspositionen (x=1: Tor, auf das geschossen wird)
        e.x = Math.round((.55 + r2() * .42) * 1000) / 1000; e.y = Math.round((.12 + r2() * .76) * 1000) / 1000; e.source = 'assistent';
      }
      log.push(e);
    }
    return log;
  }

  function seed() {
    const players = NAMES.map(([name, number, pos, shoots]) => ({ id: uid(), name, number, pos, shoots }));
    const goalies = players.filter(p => p.pos === 'G').map(p => p.id);
    const exercises = EXERCISES.map(([name, cat, min, desc]) => ({ id: uid(), name, cat, min, desc }));
    const mk = (type, off, time, place, title) => ({ id: uid(), type, date: addDays(off), time, place, title, rsvp: {}, plan: [], videos: [] });
    const events = [
      mk('game', -21, '19:00', 'Rollsporthalle Zürich', 'Heimspiel vs. Bern Bears'),
      mk('game', -14, '17:30', 'Inline-Arena Thun', 'Auswärts vs. Thun Tigers'),
      mk('game', -7, '19:00', 'Rollsporthalle Zürich', 'Heimspiel vs. Basel Bulldogs'),
      mk('training', -10, '20:00', 'Rollsporthalle Zürich', 'Training'),
      mk('training', 2, '20:00', 'Rollsporthalle Zürich', 'Training Technik'),
      mk('training', 4, '19:30', 'Sportanlage Hardau', 'Training Taktik'),
      mk('game', 6, '18:00', 'Inline-Arena Luzern', 'Auswärts vs. Luzern Lions'),
      mk('training', 9, '20:00', 'Rollsporthalle Zürich', 'Training'),
      mk('game', 13, '19:00', 'Rollsporthalle Zürich', 'Heimspiel vs. St. Gallen Spiders')
    ];
    // Plan für das nächste Training und zufällige Zu-/Absagen
    events[4].plan = [0, 1, 2, 3, 9].map(i => exercises[i].id);
    const r = rng(42);
    events.filter(e => e.date > addDays(0)).forEach(e => players.forEach(p => {
      const x = r();
      if (x < .55) e.rsvp[p.id] = { s: 'yes', reason: '' };
      else if (x < .7) e.rsvp[p.id] = { s: 'no', reason: x < .62 ? 'Arbeit' : 'Verletzt' };
    }));
    // Demo-Video (öffentliches Beispiel-MP4) beim letzten vergangenen Spiel
    events[2].videos.push({ id: uid(), label: '1. Drittel (Demo)', url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', half: 1, offsetSec: 3 });
    const games = {};
    events.filter(e => e.type === 'game' && e.date < addDays(0)).forEach((e, i) => {
      games[e.id] = { half: 2, acc: 0, startedAt: null, line: [], goalie: goalies[0], log: demoLog(players, e.date, goalies, 7 + i * 5) };
    });
    return { version: VERSION, settings: { role: 'coach', halves: 2, halfMin: 20, liveGame: null, team: 'Gekkos' }, players, events, exercises, games, opponents: [], opponentGames: [], opponentEvents: [] };
  }

  /* ---------- Schema-Migration (für spätere Versionen) ---------- */
  function migrate(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.players) || !Array.isArray(d.events)) throw new Error('Ungültiges Datenformat');
    if (d.version > VERSION) throw new Error('Daten stammen aus einer neueren App-Version');
    d.settings = Object.assign({ role: 'coach', halves: 2, halfMin: 20, liveGame: null, team: 'Gekkos' }, d.settings);
    d.exercises = d.exercises || [];
    d.games = d.games || {};
    d.events.forEach(e => { if (!Array.isArray(e.videos)) e.videos = []; });   // v2: Videos pro Termin
    // v3: Schussposition x,y (0..1, optional) und Quelle pro Ereignis ('live' | 'assistent' | 'ki')
    Object.values(d.games).forEach(gs => (gs.log || []).forEach(l => { if (!l.source) l.source = 'live'; }));
    // v4: Video-Art kind ('spiel' | 'highlights'), fehlend = 'spiel'
    d.events.forEach(e => e.videos.forEach(v => { if (!v.kind) v.kind = 'spiel'; }));
    // v5: Gegner-Liste (Schnittstelle zur Gegneranalyse, optional; events[].opponent_id verweist darauf)
    d.opponents = Array.isArray(d.opponents) ? d.opponents : [];
    // v6: Gegner-Datenbank (opponentGames/opponentEvents nur lokal), events[].opponentId statt opponent_id
    d.opponentGames = Array.isArray(d.opponentGames) ? d.opponentGames : [];
    d.opponentEvents = Array.isArray(d.opponentEvents) ? d.opponentEvents : [];
    d.events.forEach(e => { if (e.opponent_id) { if (!e.opponentId) e.opponentId = e.opponent_id; delete e.opponent_id; } });
    // v7: Vereinsdaten: player.official = {"2026": {gp,g,a,pts}}, event.result = {gekkos, gegner}, event.icalUid, event.note
    d.players.forEach(p => { if (p.official && typeof p.official !== 'object') delete p.official; });
    d.events.forEach(e => { if (e.result && (typeof e.result.gekkos !== 'number' || typeof e.result.gegner !== 'number')) delete e.result; });
    d.version = VERSION;
    return d;
  }

  function load() {
    try { const raw = localStorage.getItem(KEY); db = raw ? migrate(JSON.parse(raw)) : seed(); }
    catch (e) { console.warn('Daten defekt, starte neu', e); db = seed(); }
    save();
    return db;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { alert('Speichern fehlgeschlagen: ' + e.message); }
    if (hooks.save) { try { hooks.save(); } catch (e) { console.warn('Sync-Hook', e); } }
  }

  return {
    uid, isoDate, addDays, load, save, hooks,
    get db() { return db; },
    exportJson: () => JSON.stringify(db, null, 2),
    importJson(text) { db = migrate(JSON.parse(text)); save(); },
    reset() { db = seed(); save(); },
    // Leerer Datenstand (ohne Demo-Daten), Einstellungen bleiben
    empty() { db = { version: VERSION, settings: db.settings, players: [], events: [], exercises: [], games: {}, opponents: [], opponentGames: [], opponentEvents: [] }; db.settings.liveGame = null; save(); }
  };
})();
