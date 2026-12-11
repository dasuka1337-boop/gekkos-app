/* Sync: optionale Team-Synchronisation mit Supabase (nur fetch, kein SDK).
   Ohne Konfiguration (URL + Key) macht dieses Modul nichts: die App bleibt rein lokal.

   Ablauf
   - Store.save() ruft Sync.scan(): vergleicht die lokalen Daten (als Zeilen, siehe MAP) mit dem letzten
     bekannten Stand (Hashes) und legt Änderungen in die Dirty-Queue (S.dirty).
   - sync(): erst PULL (pro Tabelle updated_at > letzter Cursor), dann PUSH der Dirty-Queue.
   - Konflikte: Last-write-wins. Lokale Änderung gewinnt, wenn sie jünger ist als client_updated_at der
     Server-Zeile; der Server verwirft veraltete Schreibzugriffe selbst (Trigger touch_row).
   - Zu-/Absagen sind eine Zeile pro Spieler und Termin (rsvps), Spieler schreiben nur die eigene.
   - Sitzung, Konfiguration und Sync-Zustand liegen in localStorage 'gekkos.sync' (NICHT im Daten-Export). */
const Sync = (() => {
  const KEY = 'gekkos.sync';
  const TABLES = ['players', 'opponents', 'events', 'drills', 'plans', 'rsvps', 'game_logs'];   // Reihenfolge: Termine vor Plänen/Zusagen/Log
  const DB = () => Store.db;
  const listeners = [];
  let S = loadState(), running = false, again = false, applying = false, timer = null, pushTimer = null, changed = false;

  function loadState() {
    const d = { url: '', key: '', email: '', session: null, team: null, hashes: {}, dirty: {}, last: {}, lastSync: 0, error: '', initial: false };
    try { return Object.assign(d, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return d; }
  }
  function saveState() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { console.warn('Sync-Zustand nicht gespeichert', e); } }
  function notify() { listeners.forEach(f => { try { f(); } catch (e) { console.warn(e); } }); }

  /* ======================================================================
     ZUORDNUNG lokale Daten <-> Tabellen (alles an EINER Stelle)
     collect(db)  -> { id: Zeile }   Zeile = Spalten der Tabelle ohne team_id/updated_at/client_updated_at/deleted
     apply(db,row)  übernimmt eine Server-Zeile lokal;  remove(db,row)  löscht lokal
     ====================================================================== */
  const byId = (list, id) => list.find(x => x.id === id);
  const MAP = {
    players: {
      collect: db => Object.fromEntries(db.players.map(p => [p.id, { id: p.id, name: p.name, number: (p.number === '' || p.number == null || isNaN(+p.number)) ? null : +p.number, pos: p.pos || null, shoots: p.shoots || null, extra: { official: p.official || null } }])),
      apply(db, r) { let p = byId(db.players, r.id); if (!p) db.players.push(p = { id: r.id }); Object.assign(p, { name: r.name, number: r.number ?? '', pos: r.pos || '?', shoots: r.shoots || '' }); if (r.extra && r.extra.official) p.official = r.extra.official; },
      remove(db, r) { db.players = db.players.filter(p => p.id !== r.id); }
    },
    opponents: {
      collect: db => Object.fromEntries((db.opponents || []).map(o => [o.id, { id: o.id, name: o.name, league: o.liga ?? o.league ?? null, notes: Object.fromEntries(Object.entries(o).filter(([k]) => !['id', 'name', 'liga', 'league'].includes(k))) }])),
      apply(db, r) { db.opponents = db.opponents || []; let o = byId(db.opponents, r.id); if (!o) db.opponents.push(o = { id: r.id }); Object.assign(o, r.notes || {}, { name: r.name, liga: r.league }); },
      remove(db, r) { db.opponents = (db.opponents || []).filter(o => o.id !== r.id); }
    },
    events: {
      collect: db => Object.fromEntries(db.events.map(e => [e.id, { id: e.id, type: e.type, date: e.date, time: e.time, place: e.place || '', title: e.title || '', videos: e.videos || [], opponent_id: e.opponentId ?? null, extra: { result: e.result || null, note: e.note || '', icalUid: e.icalUid || null } }])),
      apply(db, r) {
        let e = byId(db.events, r.id); if (!e) db.events.push(e = { id: r.id, rsvp: {}, plan: [], videos: [] });
        Object.assign(e, { type: r.type, date: r.date, time: r.time, place: r.place, title: r.title, videos: r.videos || [] });
        if (r.opponent_id) e.opponentId = r.opponent_id; else delete e.opponentId;
        const x = r.extra || {}; if (x.result) e.result = x.result; else delete e.result; e.note = x.note || ''; if (x.icalUid) e.icalUid = x.icalUid;
      },
      remove(db, r) { db.events = db.events.filter(e => e.id !== r.id); delete db.games[r.id]; }
    },
    drills: {
      collect: db => Object.fromEntries(db.exercises.map(x => [x.id, { id: x.id, name: x.name, cat: x.cat ?? null, minutes: x.min ?? null, descr: x.desc ?? null }])),
      apply(db, r) { let x = byId(db.exercises, r.id); if (!x) db.exercises.push(x = { id: r.id }); Object.assign(x, { name: r.name, cat: r.cat, min: r.minutes, desc: r.descr }); },
      remove(db, r) { db.exercises = db.exercises.filter(x => x.id !== r.id); db.events.forEach(e => { e.plan = (e.plan || []).filter(id => id !== r.id); }); }
    },
    plans: {   // eine Zeile pro Termin mit Plan (id = event_id)
      collect: db => Object.fromEntries(db.events.filter(e => (e.plan || []).length).map(e => [e.id, { id: e.id, event_id: e.id, items: e.plan }])),
      apply(db, r) { const e = byId(db.events, r.event_id); if (e) e.plan = Array.isArray(r.items) ? r.items : []; },
      remove(db, r) { const e = byId(db.events, r.event_id); if (e) e.plan = []; }
    },
    rsvps: {   // eine Zeile pro Spieler und Termin (id = eventId:playerId); leere Antworten ("offen") gibt es nicht als Zeile
      collect(db) {
        const out = {};
        db.events.forEach(e => Object.entries(e.rsvp || {}).forEach(([pid, r]) => {
          if (r && (r.s || r.reason)) out[e.id + ':' + pid] = { id: e.id + ':' + pid, event_id: e.id, player_id: pid, status: r.s || 'open', reason: r.reason || '' };
        }));
        return out;
      },
      apply(db, r) { const e = byId(db.events, r.event_id); if (e) { e.rsvp = e.rsvp || {}; e.rsvp[r.player_id] = { s: r.status === 'open' ? '' : r.status, reason: r.reason || '' }; } },
      remove(db, r) { const e = byId(db.events, r.event_id); if (e && e.rsvp) delete e.rsvp[r.player_id]; }
    },
    game_logs: {   // eine Zeile pro Log-Eintrag; data = kompletter Eintrag (inkl. source, x, y)
      collect(db) {
        const out = {};
        Object.entries(db.games || {}).forEach(([eid, gs]) => (gs.log || []).forEach(l => { out[l.id] = { id: l.id, event_id: eid, data: l }; }));
        return out;
      },
      apply(db, r) {
        if (!byId(db.events, r.event_id)) return;
        const gs = db.games[r.event_id] = db.games[r.event_id] || { half: 1, acc: 0, startedAt: null, line: [], goalie: null, log: [] };
        const l = Object.assign({}, r.data, { id: r.id }), i = gs.log.findIndex(x => x.id === r.id);
        if (i >= 0) gs.log[i] = l; else gs.log.push(l);
        gs.log.sort((a, b) => (a.half - b.half) || (a.t - b.t));
      },
      remove(db, r) { const gs = db.games[r.event_id]; if (gs) gs.log = gs.log.filter(l => l.id !== r.id); }
    }
  };
  const collectAll = () => Object.fromEntries(TABLES.map(t => [t, MAP[t].collect(DB())]));

  /* ---------- Hilfen ---------- */
  function hash(o) {   // cyrb53 über JSON
    const s = JSON.stringify(o); let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  const jwt = t => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } };
  const base = () => S.url.replace(/\/+$/, '');
  const configured = () => !!(S.url && S.key);
  const isCoach = () => S.team?.role === 'coach';
  const me = () => S.team?.player_id || null;
  const now = () => Date.now();

  /* ---------- HTTP ---------- */
  async function api(path, o = {}) {
    if (!configured()) throw new Error('Supabase-URL und Key fehlen');
    if (navigator.onLine === false) throw new Error('Offline');
    if (o.auth !== false) await ensureToken();
    const send = () => fetch(base() + path, {
      method: o.method || 'GET',
      headers: Object.assign({ apikey: S.key, 'Content-Type': 'application/json', Authorization: 'Bearer ' + (o.auth !== false && S.session ? S.session.access_token : S.key) }, o.headers),
      body: o.body === undefined ? undefined : JSON.stringify(o.body)
    });
    let res = await send();
    if (res.status === 401 && o.auth !== false && S.session && !o._retry) { await refresh(); o._retry = true; res = await send(); }
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
      const msg = (data && (data.message || data.msg || data.error_description || data.error || data.hint)) || res.statusText || ('HTTP ' + res.status);
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return data;
  }
  const q = s => encodeURIComponent(s);

  /* ---------- Login ---------- */
  function setSession(r) {
    const claims = jwt(r.access_token);
    S.session = {
      access_token: r.access_token, refresh_token: r.refresh_token,
      expires_at: r.expires_at ? +r.expires_at : Math.floor(now() / 1000) + (+r.expires_in || 3600),
      user_id: r.user?.id || claims.sub, email: r.user?.email || claims.email || S.email
    };
    if (S.session.email) S.email = S.session.email;
    S.error = ''; saveState();
  }
  async function refresh() {
    if (!S.session?.refresh_token) throw new Error('Nicht angemeldet');
    try {
      const r = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: S.session.refresh_token } });
      setSession(Object.assign({ user: { id: S.session.user_id, email: S.session.email } }, r));
    } catch (e) {
      if (e.status === 400 || e.status === 401 || e.status === 403) { S.session = null; S.team = null; saveState(); notify(); throw new Error('Anmeldung abgelaufen, bitte neu anmelden'); }
      throw e;
    }
  }
  async function ensureToken() {
    if (!S.session) throw new Error('Nicht angemeldet');
    if (S.session.expires_at - Math.floor(now() / 1000) < 90) await refresh();
  }
  // Redirect aus dem Magic Link: #access_token=...&refresh_token=...&expires_in=...
  function handleHash() {
    const hs = location.hash.replace(/^#/, '');
    if (!/(^|&)(access_token|error_description)=/.test(hs)) return false;
    const p = new URLSearchParams(hs);
    history.replaceState(null, '', location.pathname + location.search);
    if (p.get('error_description')) { S.error = 'Anmeldung fehlgeschlagen: ' + p.get('error_description').replace(/\+/g, ' '); saveState(); return false; }
    setSession({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_in: p.get('expires_in'), expires_at: p.get('expires_at') });
    return true;
  }
  async function afterLogin() {
    try { const u = await api('/auth/v1/user'); if (u?.email) { S.session.email = S.email = u.email; saveState(); } } catch (e) { /* E-Mail ist nur Anzeige */ }
    await resolveTeam();
  }
  async function resolveTeam() {
    const rows = await api(`/rest/v1/members?user_id=eq.${q(S.session.user_id)}&deleted=eq.false&select=team_id,role,player_id,teams(name)&order=updated_at.asc&limit=1`);
    const m = rows && rows[0];
    if (!m) { S.team = null; saveState(); return null; }
    const isNew = !S.team || S.team.id !== m.team_id;
    S.team = { id: m.team_id, role: m.role, player_id: m.player_id || null, name: m.teams?.name || '' };
    if (isNew) { S.hashes = {}; S.dirty = {}; S.last = {}; S.lastSync = 0; S.initial = true; }
    saveState(); return S.team;
  }

  /* ---------- Änderungserkennung (Dirty-Queue) ---------- */
  function scan() {
    if (applying || !S.team) return;
    const cur = collectAll(), t0 = now(); let n = 0;
    const mark = (t, id, del) => {
      // Spieler dürfen nur die eigenen Zusagen schreiben
      if (!isCoach() && !(t === 'rsvps' && id.endsWith(':' + me()))) return;
      S.dirty[t + '|' + id] = { t, id, del, at: t0 }; n++;
    };
    const seen = new Set();
    TABLES.forEach(t => Object.entries(cur[t]).forEach(([id, row]) => {
      const k = t + '|' + id, h = hash(row); seen.add(k);
      if (S.hashes[k] !== h) { S.hashes[k] = h; mark(t, id, false); }
    }));
    Object.keys(S.hashes).forEach(k => { if (!seen.has(k)) { delete S.hashes[k]; const i = k.indexOf('|'); mark(k.slice(0, i), k.slice(i + 1), true); } });
    if (n) { saveState(); schedulePush(); notify(); }
  }
  function schedulePush() { clearTimeout(pushTimer); if (S.session && S.team && navigator.onLine !== false) pushTimer = setTimeout(() => sync('änderung'), 3000); }

  /* ---------- Pull / Push ---------- */
  async function pull(t) {
    const rows = []; let off = 0;
    for (;;) {
      const cur = S.last[t] ? `&updated_at=gt.${q(S.last[t])}` : '';
      const part = await api(`/rest/v1/${t}?team_id=eq.${q(S.team.id)}${cur}&order=updated_at.asc,id.asc&limit=1000&offset=${off}`);
      rows.push(...part); if (part.length < 1000) break; off += 1000;
    }
    if (!rows.length) return;
    const m = MAP[t], touched = [];
    applying = true;
    try {
      rows.forEach(r => {
        const k = t + '|' + r.id, d = S.dirty[k];
        if (d && d.at > Date.parse(r.client_updated_at || 0)) return;   // lokale Änderung ist jünger: behalten, wird gepusht
        if (r.deleted) m.remove(DB(), r); else m.apply(DB(), r);
        delete S.dirty[k]; touched.push(r.id); changed = true;
      });
      const cur = m.collect(DB());
      touched.forEach(id => { const k = t + '|' + id; if (cur[id]) S.hashes[k] = hash(cur[id]); else delete S.hashes[k]; });
      S.last[t] = rows[rows.length - 1].updated_at;
      Store.save();
    } finally { applying = false; }
  }
  async function push() {
    const entries = Object.values(S.dirty); if (!entries.length) return;
    const cur = collectAll(), iso = ms => new Date(ms).toISOString();
    for (const t of TABLES) {
      const mine = entries.filter(e => e.t === t); if (!mine.length) continue;
      const ups = mine.filter(e => !e.del && cur[t][e.id]), dels = mine.filter(e => e.del || !cur[t][e.id]);
      for (let i = 0; i < ups.length; i += 200) {
        const part = ups.slice(i, i + 200);
        await api(`/rest/v1/${t}?on_conflict=team_id,id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: part.map(e => Object.assign({}, cur[t][e.id], { team_id: S.team.id, client_updated_at: iso(e.at), deleted: false })) });
        part.forEach(e => { if (S.dirty[t + '|' + e.id]?.at === e.at) delete S.dirty[t + '|' + e.id]; });
      }
      for (let i = 0; i < dels.length; i += 100) {
        const part = dels.slice(i, i + 100), at = Math.max(...part.map(e => e.at));
        await api(`/rest/v1/${t}?team_id=eq.${q(S.team.id)}&id=in.(${part.map(e => '"' + e.id.replace(/"/g, '') + '"').join(',')})`,
          { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { deleted: true, client_updated_at: iso(at) } });
        part.forEach(e => { if (S.dirty[t + '|' + e.id]?.at === e.at) delete S.dirty[t + '|' + e.id]; });
      }
      saveState();
    }
  }

  // Erste Synchronisation nach Beitritt: Spieler übernehmen die Team-Daten (lokale Demo-Daten werden ersetzt),
  // Coach: ist das Team schon befüllt (zweites Gerät), werden lokale Daten ersetzt, sonst hochgeladen.
  async function initialSetup() {
    let replace = !isCoach();
    if (isCoach()) {
      const r = await api(`/rest/v1/players?team_id=eq.${q(S.team.id)}&select=id&limit=1`);
      replace = !!(r && r.length);
    }
    if (replace) {
      try { localStorage.setItem('gekkos.backup', Store.exportJson()); } catch (e) { /* Backup ist Zugabe */ }
      const d = DB(); applying = true;
      Object.assign(d, { players: [], events: [], exercises: [], games: {}, opponents: [], opponentGames: [], opponentEvents: [] }); d.settings.liveGame = null;
      applying = false; Store.save(); changed = true;
      S.hashes = {}; S.dirty = {}; S.last = {};
    }
    S.initial = false; saveState();
  }
  function applyRole() {
    if (!S.team) return;
    const s = DB().settings, want = isCoach() ? 'coach' : (App.player(me()) ? me() : null);
    if (want && s.role !== want) { s.role = want; Store.save(); changed = true; }
  }

  async function sync(reason) {
    if (!configured() || !S.session || !S.team) return false;
    if (running) { again = true; return false; }
    if (navigator.onLine === false) { S.error = 'Offline, Änderungen werden später gesendet'; notify(); return false; }
    running = true; changed = false; notify();
    try {
      if (S.initial) await initialSetup();
      scan();
      for (const t of TABLES) await pull(t);
      applyRole(); scan();
      await push();
      S.lastSync = now(); S.error = '';
    } catch (e) { S.error = e.message || String(e); console.warn('Sync', e); }
    finally { running = false; saveState(); notify(); }
    if (changed) refreshUi();
    if (again) { again = false; setTimeout(() => sync('wiederholt'), 500); }
    return !S.error;
  }
  function refreshUi() {
    if (typeof App === 'undefined') return;
    const a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $('#main').contains(a);
    if (App.tab !== 'live' && !typing) App.render(); else App.toast('Neue Daten vom Team');
  }

  /* ---------- Öffentliche Aktionen ---------- */
  async function sendLink(email) {
    if (!configured()) throw new Error('Bitte zuerst URL und Key eintragen');
    if (!/^\S+@\S+\.\S+$/.test(email || '')) throw new Error('Bitte gültige E-Mail eintragen');
    S.email = email; saveState();
    await api('/auth/v1/otp?redirect_to=' + q(location.origin + location.pathname), { method: 'POST', auth: false, body: { email, create_user: true } });
  }
  async function verifyCode(email, token) {
    const r = await api('/auth/v1/verify', { method: 'POST', auth: false, body: { type: 'email', email, token: String(token).trim() } });
    setSession(r); await afterLogin(); return sync('login');
  }
  async function createTeam(name) {
    await api('/rest/v1/rpc/create_team', { method: 'POST', body: { team_name: name } });
    await resolveTeam(); applyRole(); return sync('team');
  }
  async function joinTeam(code) {
    await api('/rest/v1/rpc/join_team', { method: 'POST', body: { code } });
    await resolveTeam(); return sync('beitritt');
  }
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  async function createInvite(role, playerId) {
    const a = new Uint8Array(8); crypto.getRandomValues(a);
    const c = Array.from(a, x => CODE_CHARS[x % CODE_CHARS.length]).join(''), code = c.slice(0, 4) + '-' + c.slice(4);
    await api('/rest/v1/invites', { method: 'POST', headers: { Prefer: 'return=minimal' },
      body: { code, team_id: S.team.id, role, player_id: role === 'spieler' ? playerId || null : null } });
    return code;
  }
  function logout() { S.session = null; S.team = null; S.hashes = {}; S.dirty = {}; S.last = {}; S.lastSync = 0; S.error = ''; saveState(); notify(); }
  function setConfig(k, v) { S[k] = String(v).trim(); saveState(); }

  function statusText() {
    if (!configured()) return 'Nicht eingerichtet (die App läuft rein lokal).';
    if (!S.session) return 'Nicht angemeldet.';
    if (!S.team) return `Angemeldet als ${S.email || 'Benutzer'}, noch kein Team.`;
    const n = Object.keys(S.dirty).length;
    return `Angemeldet als ${S.email || 'Benutzer'} · Team ${S.team.name || ''} (${isCoach() ? 'Coach' : 'Spieler'})` + (n ? ` · ${n} Änderung(en) warten auf Versand` : '');
  }
  function syncLine() {
    if (running) return 'Synchronisiere ...';
    const last = S.lastSync ? 'Letzte Synchronisation: ' + new Date(S.lastSync).toLocaleString('de-CH') : 'Noch nicht synchronisiert';
    return last + (S.error ? ' · Fehler: ' + S.error : '');
  }


  /* ======================================================================
     Einstellungen: Abschnitt «Team-Synchronisation»
     ====================================================================== */
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fld = (label, input) => `<label class="field"><span>${label}</span>${input}</label>`;
  function panel() {
    let b = '';
    if (!configured() || !S.session) {
      b += `${fld('Supabase-URL', `<input data-chg="sync-url" inputmode="url" autocapitalize="off" placeholder="https://xxxx.supabase.co" value="${esc(S.url)}">`)}
        ${fld('Anon-Key (öffentlicher Schlüssel)', `<input data-chg="sync-key" autocapitalize="off" autocomplete="off" value="${esc(S.key)}">`)}
        ${fld('E-Mail', `<input type="email" id="sync-email" data-chg="sync-email" autocomplete="email" value="${esc(S.email)}">`)}
        <div class="row gap wrap"><button class="btn primary" data-act="sync-link">Anmeldelink per E-Mail senden</button></div>
        <p class="hint">Den Link in der E-Mail auf diesem Gerät öffnen. Auf dem iPhone (App vom Home-Bildschirm) stattdessen den 6-stelligen Code aus der E-Mail hier eintragen:</p>
        <div class="row gap">${`<input id="sync-token" inputmode="numeric" autocomplete="one-time-code" placeholder="Code aus der E-Mail" class="grow">`}<button class="btn" data-act="sync-verify">Mit Code anmelden</button></div>`;
    } else if (!S.team) {
      b += `<p>Angemeldet als <b>${esc(S.email)}</b>. Noch in keinem Team.</p>
        <h4>Ich habe einen Einladungscode</h4>
        <div class="row gap"><input id="sync-join" placeholder="ABCD-EFGH" autocapitalize="characters" class="grow"><button class="btn primary" data-act="sync-join">Team beitreten</button></div>
        <h4>Ich bin der Coach und lege das Team neu an</h4>
        <div class="row gap"><input id="sync-teamname" value="Gekkos" class="grow"><button class="btn" data-act="sync-create">Team erstellen</button></div>
        <p class="hint">Beim Erstellen werden die Daten dieses Geräts hochgeladen. Demo-Daten vorher unten bei «Daten» entfernen (Kader leeren).</p>`;
    } else {
      b += `<div class="row gap wrap"><button class="btn primary" data-act="sync-now">Jetzt synchronisieren</button></div>`;
      if (isCoach()) {
        const ps = [...DB().players].sort((a, c) => a.number - c.number);
        b += `<h4>Einladung erstellen</h4>
          <div class="row gap"><select id="sync-inv-role" data-chg="sync-inv-role"><option value="spieler">Spieler</option><option value="coach">Coach</option></select>
          <select id="sync-inv-player" class="grow">${ps.map(p => `<option value="${esc(p.id)}">#${p.number} ${esc(p.name)}</option>`).join('')}</select></div>
          <div class="row gap wrap"><button class="btn" data-act="sync-invite">Einladungscode erstellen</button><b id="sync-code" class="code"></b></div>
          <p class="hint">Der Code gilt 14 Tage und einmal. Dem Spieler schicken: Er trägt ihn unter ⚙ «Team beitreten» ein (nach der Anmeldung).</p>`;
      }
      b += `<div class="row gap wrap"><button class="btn danger" data-act="sync-logout">Abmelden</button></div>`;
    }
    return `<div class="panel" id="sync-panel"><h3>Team-Synchronisation</h3>
      <p class="hint">Optional: Termine, Zu-/Absagen und Spiel-Daten zwischen Geräten abgleichen (Supabase). Ohne Einrichtung bleibt alles lokal.</p>
      <p id="sync-status">${esc(statusText())}</p>
      ${S.team ? `<p class="hint" id="sync-line">${esc(syncLine())}</p>` : ''}
      ${b}
      <p class="hint" id="sync-msg" role="status">${esc(S.error && !S.team ? S.error : '')}</p></div>`;
  }
  const msg = t => { const el = document.getElementById('sync-msg'); if (el) el.textContent = t || ''; };
  const val = id => (document.getElementById(id)?.value || '').trim();
  function change(name, el) {
    if (name === 'sync-url') setConfig('url', el.value);
    else if (name === 'sync-key') setConfig('key', el.value);
    else if (name === 'sync-email') { S.email = el.value.trim(); saveState(); }
  }
  async function click(act, ds, el) {
    const run = async (fn, ok, keep) => {
      el.disabled = true; msg('Bitte warten ...');
      try { const r = await fn(); if (!keep) msg(ok || ''); return r; }
      catch (e) { msg('Fehler: ' + e.message); }
      finally { el.disabled = false; }
    };
    if (act === 'sync-link') {
      document.querySelectorAll('[data-chg^=sync-]').forEach(i => { if (i.tagName === 'INPUT') change(i.dataset.chg, i); });
      await run(() => sendLink(val('sync-email')), 'E-Mail gesendet. Link öffnen oder Code eintragen.');
    } else if (act === 'sync-verify') {
      document.querySelectorAll('[data-chg^=sync-]').forEach(i => { if (i.tagName === 'INPUT') change(i.dataset.chg, i); });
      const ok = await run(() => verifyCode(val('sync-email'), val('sync-token')), '', true);
      if (S.session) App.render();
      void ok;
    } else if (act === 'sync-join') {
      await run(() => joinTeam(val('sync-join')), '', true); if (S.team) App.render();
    } else if (act === 'sync-create') {
      await run(() => createTeam(val('sync-teamname')), '', true); if (S.team) App.render();
    } else if (act === 'sync-now') {
      await run(async () => { const ok = await sync('manuell'); msg(ok ? 'Synchronisiert.' : ''); }, '', true);
    } else if (act === 'sync-invite') {
      const code = await run(() => createInvite(val('sync-inv-role'), val('sync-inv-player')), 'Code erstellt:', false);
      if (code) document.getElementById('sync-code').textContent = code;
    } else if (act === 'sync-logout') {
      if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Wirklich abmelden? (Daten bleiben lokal)'; return; }
      logout(); App.render();
    }
  }
  // Statustexte live aktualisieren, ohne das Formular neu zu zeichnen
  listeners.push(() => {
    const a = document.getElementById('sync-status'), b = document.getElementById('sync-line');
    if (a) a.textContent = statusText(); if (b) b.textContent = syncLine();
  });

  /* ---------- Start ---------- */
  async function init() {
    Store.hooks.save = scan;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync('sichtbar'); });
    addEventListener('online', () => sync('online'));
    clearInterval(timer); timer = setInterval(() => { if (navigator.onLine !== false && document.visibilityState === 'visible') sync('timer'); }, 60000);
    const fromLink = handleHash();
    if (!configured()) return;
    if (fromLink) { try { await afterLogin(); } catch (e) { S.error = e.message; saveState(); } if (typeof App !== 'undefined') App.go('settings'); }
    if (S.session && !S.team) { try { await resolveTeam(); } catch (e) { S.error = e.message; } }
    notify();
    sync('start');
  }

  return {
    init, panel, click, change, sync, scan, sendLink, verifyCode, createTeam, joinTeam, createInvite, logout, setConfig, configured, statusText, syncLine,
    onChange: f => listeners.push(f),
    get state() { return S; },
    get busy() { return running; },
    team: () => S.team, isCoach, hasSession: () => !!S.session,
    MAP
  };
})();
