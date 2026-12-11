/* Gegner-Ansicht und Import der Gegner-Datenbank (Format gekkos-gegner v1, siehe README).
   Daten: db.opponents (Teams, werden synchronisiert), db.opponentGames / db.opponentEvents (nur lokal). */
const Opp = {
  TEAM_KEYS: ['id', 'name', 'kurz', 'matchNames', 'liga', 'ort', 'halle', 'website', 'teamUrl', 'saison2026', 'notiz', 'bilanz', 'scouting', 'spieler', 'videos'],
  SHOT_TYPES: ['shot_on_goal', 'shot_missed', 'shot_blocked', 'goal'],
  TYPE_LABEL: { goal: 'Tore', shot_on_goal: 'Schüsse aufs Tor', shot_missed: 'Schüsse daneben', shot_blocked: 'Geblockte Schüsse', penalty: 'Strafen', turnover: 'Ballverluste', takeaway: 'Ballgewinne', faceoff_won: 'Bullys gewonnen', faceoff_lost: 'Bullys verloren', save: 'Paraden', zone_entry: 'Zonen-Eintritte', zone_exit: 'Zonen-Austritte', chance: 'Chancen' },

  parse(text) {
    const j = JSON.parse(text);
    if (j.format !== 'gekkos-gegner') throw new Error('Kein gekkos-gegner-Format');
    if (j.version !== 1) throw new Error('Version ' + j.version + ' wird nicht unterstützt');
    if (!Array.isArray(j.teams)) throw new Error('«teams» fehlt');
    return { teams: j.teams.filter(t => t && t.id), spiele: j.spiele || [], events: j.events || [] };
  },
  /* Termin-Zuordnung: appEventId der Spiele, sonst matchName als Teilstring des Titels. Nur ohne gültige bestehende Zuordnung. */
  match(db, teams, spiele) {
    let n = 0;
    db.events.filter(e => e.type === 'game').forEach(e => {
      if (e.opponentId && teams.some(t => t.id === e.opponentId)) return;
      const title = ((e.title || '') + ' ' + (e.opponent || '')).toLowerCase();
      const sp = spiele.find(s => s.appEventId && s.appEventId === e.id);
      const t = (sp && teams.find(t => t.id === sp.gegnerId)) || teams.find(t => (t.matchNames || []).some(m => m && title.includes(String(m).toLowerCase())));
      if (t) { e.opponentId = t.id; n++; } else delete e.opponentId;
    });
    return n;
  },
  start(text) {
    let d;
    try { d = this.parse(text); } catch (e) { return App.modal('Import fehlgeschlagen', `<p>${h(e.message)}</p><button class="btn primary wide" data-act="close">OK</button>`); }
    const sum = f => d.teams.reduce((a, t) => a + (t[f] || []).length, 0);
    const probe = { events: JSON.parse(JSON.stringify(DB().events)) };
    const linked = this.match(probe, d.teams, d.spiele);
    const row = (k, v) => `<div class="kirow"><span>${k}</span><b>${v}</b></div>`;
    App.modal('Gegner-Datenbank importieren', `${row('Gegner', d.teams.length)}${row('Spieler', sum('spieler'))}${row('Scouting-Einträge', sum('scouting'))}${row('Videos', sum('videos'))}
      ${row('Spiele', d.spiele.length)}${row('Ereignisse', d.events.length)}${row('Termine automatisch zugeordnet', linked)}
      <p class="hint">Ersetzt die bestehende Gegner-Liste, Spiele und Ereignisse. Termine und eigene Daten bleiben unverändert.</p>
      <button class="btn primary wide" data-act="go">Importieren</button>`, (a, ds, el, close) => {
      if (a !== 'go') return;
      const n = this.apply(d); close(); App.toast(`${n} Gegner importiert, ${DB().events.filter(e => e.opponentId).length} Termine zugeordnet`); App.render();
    });
  },
  /* Übernimmt geparste Gegner-Daten (ersetzt Gegner, Spiele, Ereignisse) und ordnet Termine zu. Liefert Anzahl Gegner. */
  apply(d) {
    const db = DB();
    db.opponents = d.teams.map(t => Object.fromEntries(Object.entries(t).filter(([k, v]) => this.TEAM_KEYS.includes(k) && v != null)));
    db.opponentGames = d.spiele; db.opponentEvents = d.events;
    this.match(db, db.opponents, d.spiele);
    Store.save();
    return db.opponents.length;
  },
  get: id => (DB().opponents || []).find(o => o.id === id),
  bilanz: o => { const b = o.bilanz || {}; return b.spiele ? `${b.siege || 0} S / ${b.niederlagen || 0} N · Tore ${b.toreGekkos ?? 0}:${b.toreGegner ?? 0}` : 'keine Bilanz'; },
  open(id) { App.state.opp = id; App.state.oppBack = App.tab === 'gegner' ? App.state.oppBack : App.tab; App.go('gegner'); }
};

App.views.gegner = {
  render() {
    const o = Opp.get(App.state.opp);
    return o ? this.detail(o) : this.list();
  },
  list() {
    const os = [...(DB().opponents || [])].sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="toolbar"><button class="btn" data-act="back">← Zurück</button><h2>Gegner (${os.length})</h2></div>
      ${os.map(o => `<button class="player" data-act="open" data-id="${h(o.id)}"><span class="grow"><b>${h(o.name)}</b><br><span class="sub">${h(o.liga || '')}</span></span><span class="sub">${h(Opp.bilanz(o))}</span></button>`).join('')
      || '<p class="empty">Noch keine Gegner. Import unter ⚙ Einstellungen, «Gegner-Datenbank importieren».</p>'}`;
  },
  detail(o) {
    const db = DB(), games = (db.opponentGames || []).filter(g => g.gegnerId === o.id).sort((a, b) => b.date.localeCompare(a.date));
    const row = (k, v) => v ? `<div class="kirow"><span>${k}</span><span>${h(v)}</span></div>` : '';
    const link = (u, t) => `<a href="${h(u)}" target="_blank" rel="noopener">${h(t || u)}</a>`;
    const sc = [...(o.scouting || [])].sort((a, b) => String(a['Stand (Datum)'] || '').localeCompare(String(b['Stand (Datum)'] || ''))).pop();
    const scHtml = !sc ? '<p class="hint">Noch kein Scouting.</p>' : Object.entries(sc).filter(([k, v]) => k !== 'Stand (Datum)' && v !== '' && v != null).map(([k, v]) => {
      if (/1-5$/.test(k) && !isNaN(+v)) return `<div class="kirow"><span>${h(k.replace(/\s*1-5$/, ''))}</span><span class="bar" role="img" aria-label="${+v} von 5"><i style="width:${Math.max(0, Math.min(5, +v)) * 20}%"></i></span></div>`;
      return `<div class="kirow"><span>${h(k)}</span><span class="grow" style="text-align:right">${h(v)}</span></div>`;
    }).join('');
    const sp = [...(o.spieler || [])].sort((a, b) => (+a.nr || 999) - (+b.nr || 999));
    const vids = (o.videos || []).filter(v => v.url);
    const evs = (db.opponentEvents || []).filter(e => games.some(g => g.id === e.spielId) && e.team === 'away');
    const shots = evs.filter(e => Opp.SHOT_TYPES.includes(e.type) && typeof e.x === 'number' && typeof e.y === 'number');
    const dots = shots.map(e => ({ x: 1 - e.x, y: 1 - e.y, team: 'away', goal: e.type === 'goal', title: `${e.player != null && e.player !== '' ? '#' + e.player + ' ' : ''}${Opp.TYPE_LABEL[e.type] || e.type}` }));
    const cnt = {}; evs.forEach(e => { cnt[e.type] = (cnt[e.type] || 0) + 1; });
    return `<div class="toolbar"><button class="btn" data-act="list">← Gegner</button><h2>${h(o.name)}</h2></div>
      <div class="gd"><div class="gd-a"><div class="panel">${row('Bilanz', Opp.bilanz(o))}${row('Liga', o.liga)}${row('Saison 2026', o.saison2026)}${row('Ort', o.ort)}${row('Halle', o.halle)}${row('Kürzel', o.kurz)}
        ${o.website ? `<div class="kirow"><span>Website</span>${link(o.website)}</div>` : ''}${o.teamUrl ? `<div class="kirow"><span>Teamseite</span>${link(o.teamUrl, 'inline-hockey.ch')}</div>` : ''}
        ${o.notiz ? `<p class="hint">${h(o.notiz)}</p>` : ''}</div>
      <h3 class="grp">Scouting${sc && sc['Stand (Datum)'] ? ' (Stand ' + h(sc['Stand (Datum)']) + ')' : ''}</h3><div class="panel">${scHtml}</div>
      <h3 class="grp">Spieler (${sp.length})</h3>
      ${sp.map(p => `<div class="player"><span class="num">${h(p.nr ?? '')}</span><span class="grow">${h(p.name)}${p.notiz ? `<br><span class="sub">${h(p.notiz)}</span>` : ''}</span><span class="sub">${h(p.pos || '')} ${p.hand ? '· ' + h(p.hand) : ''}</span></div>`).join('') || '<p class="hint">Keine Spieler erfasst.</p>'}
      <h3 class="grp">Spiele (${games.length})</h3>
      ${games.map(g => `<div class="kirow"><span>${App.fmtDate(g.date)}${g.date.slice(0, 4) !== String(new Date().getFullYear()) ? ' ' + h(g.date.slice(0, 4)) : ''} · ${h(g.phase || '')} · ${g.heim ? 'heim' : 'auswärts'}</span><b>${g.toreGekkos ?? '?'}:${g.toreGegner ?? '?'}${g.videoUrl ? ' ' + link(g.videoUrl, '▶') : ''}</b></div>`).join('') || '<p class="hint">Keine Spiele.</p>'}
      <h3 class="grp">Videos (${vids.length})</h3>
      ${vids.map(v => `<div class="kirow"><span>${h([v.datum, v.typ, v.inhalt].filter(Boolean).join(' · '))}</span>${link(v.url, 'Öffnen')}</div>`).join('') || '<p class="hint">Keine Videos.</p>'}
      </div><div class="gd-b"><h3 class="grp">Schusskarte Gegner (${shots.length})</h3>
      ${shots.length ? `${App.rink.svg(dots)}<p class="hint">Schüsse des Gegners aufs linke Tor (unser Tor). Gefüllt = Tor.</p>` : '<p class="hint">Keine Schüsse mit Position erfasst.</p>'}
      ${Object.keys(cnt).length ? `<div class="panel">${Object.entries(cnt).map(([k, n]) => `<div class="kirow"><span>${h(Opp.TYPE_LABEL[k] || k)}</span><b>${n}</b></div>`).join('')}</div>` : ''}</div></div>`;
  },
  click(act, ds) {
    if (act === 'back') App.go(App.state.oppBack || 'termine');
    else if (act === 'list') { App.state.opp = null; App.render(); }
    else if (act === 'open') { App.state.opp = ds.id; App.render(); $('#main').scrollTop = 0; }
  }
};
