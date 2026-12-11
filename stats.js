/* Statistik: Aggregation aus den Live-Logs (Saison oder einzelnes Spiel) */
App.views.stats = {
  COLS: [
    ['gp', 'Sp'], ['g', 'T'], ['a', 'A'], ['pts', 'P'], ['sh', 'Sch'], ['shp', 'Sch%'],
    ['pm', '+/-'], ['fop', 'Bully%'], ['to', 'BV'], ['tk', 'BG'], ['pen', 'Str']
  ],
  GCOLS: [['gp', 'Sp'], ['sv', 'Par'], ['ga', 'GT'], ['svp', 'Fang%']],

  /* Liefert {players: {id: zeile}, team: {...}} für eine Spiel-ID oder 'all' */
  aggregate(which) {
    const db = DB(), P = {}, T = { games: 0, g: 0, ga: 0, sh: 0, sog: 0, fow: 0, fol: 0, to: 0, tk: 0, pen: 0, sv: 0, sha: 0 };
    const row = id => P[id] = P[id] || { gp: new Set(), g: 0, a: 0, sh: 0, sog: 0, pm: 0, fow: 0, fol: 0, to: 0, tk: 0, pen: 0, sv: 0, ga: 0 };
    Object.entries(db.games).forEach(([gid, gs]) => {
      if (!gs.log.length || (which !== 'all' && which !== gid)) return;
      T.games++;
      gs.log.filter(l => App.srcOk(l, App.state.statSrc)).forEach(l => {
        [...l.on, ...l.p, l.g].filter(Boolean).forEach(id => row(id).gp.add(gid));
        const p0 = l.p[0] && row(l.p[0]);
        switch (l.type) {
          case 'goal':
            T.g++; T.sh++; T.sog++;
            if (p0) { p0.g++; p0.sh++; p0.sog++; }
            l.p.slice(1).forEach(id => row(id).a++);
            l.on.forEach(id => row(id).pm++); break;
          case 'ga': T.ga++; l.on.forEach(id => row(id).pm--); if (l.g) row(l.g).ga++; break;
          case 'sot': if (l.team === 'away') { T.sha++; break; } T.sh++; T.sog++; if (p0) { p0.sh++; p0.sog++; } break;
          case 'soff': if (l.team === 'away') { T.sha++; break; } T.sh++; if (p0) p0.sh++; break;
          case 'save': T.sv++; if (l.g) row(l.g).sv++; break;
          default: if (T[l.type] !== undefined) { T[l.type]++; if (p0) p0[l.type]++; }
        }
      });
    });
    return { P, T };
  },

  /* Anzeigewerte pro Spieler berechnen */
  calc(r) {
    const gp = r.gp.size;
    return { gp, g: r.g, a: r.a, pts: r.g + r.a, sh: r.sh, shp: r.sh ? r.g / r.sh : -1, pm: r.pm,
      fop: r.fow + r.fol ? r.fow / (r.fow + r.fol) : -1, to: r.to, tk: r.tk, pen: r.pen,
      sv: r.sv, ga: r.ga, svp: r.sv + r.ga ? r.sv / (r.sv + r.ga) : -1 };
  },
  fmt(k, v) { return ['shp', 'fop', 'svp'].includes(k) ? (v < 0 ? '–' : Math.round(v * 100) + '%') : k === 'pm' && v > 0 ? '+' + v : v; },

  /* Offizielle Verbandsstatistik 2026 (player.official), sortierbar wie die übrigen Tabellen */
  verband() {
    const sort = App.state.sort && ['name', 'gp', 'g', 'a', 'pts'].includes(App.state.sort.k) ? App.state.sort : { k: 'pts', d: -1 };
    const cols = this.COLS.slice(0, 4), rows = DB().players.filter(p => p.official && p.official['2026']).map(p => ({ p, v: p.official['2026'] }));
    rows.sort((a, b) => sort.k === 'name' ? a.p.name.localeCompare(b.p.name) * sort.d : (a.v[sort.k] - b.v[sort.k]) * sort.d || a.p.name.localeCompare(b.p.name));
    const th = (k, l, c) => `<th class="${c || ''} ${sort.k === k ? 'sorted' : ''}" data-act="sort" data-k="${k}" role="button">${l}${sort.k === k ? (sort.d < 0 ? ' ▼' : ' ▲') : ''}</th>`;
    return `<div class="tablewrap"><table class="stats"><thead><tr>${th('name', 'Name', 'nm')}${cols.map(([k, l]) => th(k, l)).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr><td class="nm">${h(r.p.name)}</td>${cols.map(([k]) => `<td class="${sort.k === k ? 'sorted' : ''}">${r.v[k]}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${rows.length ? '' : '<p class="empty">Keine Verbandsdaten. Einstellungen: «Vereinsdaten laden».</p>'}
      <p class="hint">Offizielle Statistik 2026 laut Verband (inline-hockey.ch). Sp = Spiele, T = Tore, A = Assists, P = Punkte.</p>`;
  },
  render() {
    const mode = App.state.statMode === 'verband' ? 'verband' : 'app';
    const seg = `<div class="toolbar"><div class="seg"><button class="${mode === 'app' ? 'on' : ''}" data-act="smode" data-v="app">App-Stats</button><button class="${mode === 'verband' ? 'on' : ''}" data-act="smode" data-v="verband">Verband 2026</button></div></div>`;
    return seg + (mode === 'verband' ? this.verband() : this.renderApp());
  },
  renderApp() {
    const st = App.state, which = st.statGame || 'all', sort = st.sort || { k: 'pts', d: -1 }, { P, T } = this.aggregate(which);
    const games = DB().events.filter(e => DB().games[e.id]?.log.length).sort((a, b) => b.date.localeCompare(a.date));
    const rowsOf = pos => DB().players.filter(p => pos === 'G' ? p.pos === 'G' : p.pos !== 'G')
      .map(p => ({ p, v: this.calc(P[p.id] || { gp: new Set(), g: 0, a: 0, sh: 0, sog: 0, pm: 0, fow: 0, fol: 0, to: 0, tk: 0, pen: 0, sv: 0, ga: 0 }) }));
    const cmp = (a, b) => sort.k === 'name' ? a.p.name.localeCompare(b.p.name) * sort.d : sort.k === 'nr' ? (a.p.number - b.p.number) * sort.d : (a.v[sort.k] - b.v[sort.k]) * sort.d || a.p.number - b.p.number;
    const th = (k, l, sticky) => `<th class="${sticky || ''} ${sort.k === k ? 'sorted' : ''}" data-act="sort" data-k="${k}" role="button">${l}${sort.k === k ? (sort.d < 0 ? ' ▼' : ' ▲') : ''}</th>`;
    const tr = (r, cols) => `<tr class="${r.p.id === App.meId() ? 'me' : ''}"><td class="nr">${r.p.number}</td><td class="nm">${h(r.p.name)}</td>${cols.map(([k]) => `<td class="${sort.k === k ? 'sorted' : ''}">${this.fmt(k, r.v[k])}</td>`).join('')}</tr>`;
    const f = rowsOf('F').sort(cmp), g = rowsOf('G').sort((a, b) => b.v.gp - a.v.gp || a.p.number - b.p.number);
    const shp = T.sh ? Math.round(100 * T.g / T.sh) + '%' : '–', fop = T.fow + T.fol ? Math.round(100 * T.fow / (T.fow + T.fol)) + '%' : '–';
    const tile = (l, v) => `<div class="tile"><b>${v}</b><span>${l}</span></div>`;
    return `<div class="toolbar"><select data-chg="game" aria-label="Zeitraum">
      <option value="all">Saison (${games.length} Spiele)</option>${games.map(e => `<option value="${e.id}" ${which === e.id ? 'selected' : ''}>${App.fmtDate(e.date)} ${h(e.title)}</option>`).join('')}</select>
      <select data-chg="src" aria-label="Quelle" style="flex:0 0 auto;width:auto">${App.opts([['all', 'Quelle: alle'], ['manual', 'manuell'], ['ki', 'KI']], App.state.statSrc || 'all')}</select></div>
      <div class="tiles">${tile('Spiele', T.games)}${tile('Tore', T.g)}${tile('Gegentore', T.ga)}${tile('Schüsse', T.sh)}${tile('Gegn. Sch.', T.sha)}${tile('Sch%', shp)}${tile('Bully%', fop)}${tile('Ballverl.', T.to)}${tile('Ballgew.', T.tk)}${tile('Strafen', T.pen)}${tile('Paraden', T.sv)}</div>
      ${which !== 'all' && App.isCoach() ? `<div class="row gap"><button class="btn grow" data-act="xport">Ereignisse exportieren</button></div>` : ''}
      ${App.shotmap.render(which, App.state.statSrc)}
      <h3 class="grp">Feldspieler</h3><div class="tablewrap"><table class="stats"><thead><tr>${th('nr', 'Nr', 'nr')}${th('name', 'Name', 'nm')}${this.COLS.map(([k, l]) => th(k, l)).join('')}</tr></thead>
      <tbody>${f.map(r => tr(r, this.COLS)).join('')}</tbody></table></div>
      <h3 class="grp">Goalies</h3><div class="tablewrap"><table class="stats"><thead><tr><th class="nr">Nr</th><th class="nm">Name</th>${this.GCOLS.map(([k, l]) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${g.map(r => tr(r, this.GCOLS)).join('')}</tbody></table></div>
      ${this.log(which)}
      <p class="hint">Sch = Tore + Schüsse aufs Tor + daneben/geblockt. Sch% = Tore/Schüsse. Fang% = Paraden/(Paraden + Gegentore). Sp = Spiele mit Einsatz (laut Live-Daten). Tippe auf eine Spaltenüberschrift zum Sortieren.</p>`;
  },
  /* Ereignisliste des gewählten Spiels (mit ▶ zum Video) */
  log(which) {
    const ev = DB().events.find(e => e.id === which), gs = DB().games[which];
    if (!ev || !gs || !ev.videos?.some(v => !App.isHl(v))) return '';
    return `<h3 class="grp">Ereignisse mit Video</h3><div class="log">${[...gs.log].map(l => App.views.live.logRow.call({ game: () => ev }, l, false)).join('')}</div>`;
  },
  click(act, ds) {
    if (act === 'smode') { App.state.statMode = ds.v; return App.render(); }
    if (act === 'play') { const ev = DB().events.find(e => e.id === App.state.statGame); return App.playLog(ev, DB().games[ev.id].log.find(l => l.id === ds.id)); }
    if (act === 'xport') return KI.exportStart(DB().events.find(e => e.id === App.state.statGame));
    if (act === 'steam') { App.state.shotTeam = ds.v; return App.render(); }
    if (act !== 'sort') return;
    const s = App.state.sort || { k: 'pts', d: -1 };
    App.state.sort = { k: ds.k, d: s.k === ds.k ? -s.d : (ds.k === 'name' || ds.k === 'nr' ? 1 : -1) };
    App.render();
  },
  change(name, ds, el) {
    if (name === 'game') App.state.statGame = el.value;
    else if (name === 'src') App.state.statSrc = el.value;
    else if (name === 'splayer') App.state.shotPlayer = el.value;
    App.render();
  }
};
