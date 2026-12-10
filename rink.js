/* Rink-Grafik (Inline-Feld 40 x 20 m), Assistent-Modus (Schusspositionen erfassen) und Schusskarte.
   Koordinaten: x,y normalisiert 0..1; x=1 ist immer das Tor, auf das geschossen wurde (Gekkos: Gegnertor,
   Gegner: unser Tor), unabhängig von der Spielrichtung. */
const SHOT = ['goal', 'ga', 'sot', 'soff'];
App.shotTeam = l => l.type === 'ga' ? 'away' : l.type === 'goal' ? 'home' : (l.team || 'home');

App.rink = {
  GX: 0.925,                       // Torlinie bei x = 37 m von 40 m
  /* dots: [{x, y, team, goal, title}] in Bildschirm-Koordinaten 0..1 */
  svg(dots, id) {
    const L = '#35546e';
    return `<svg ${id ? `id="${id}"` : ''} class="rink" viewBox="0 0 400 200" role="img" aria-label="Spielfeld">
      <rect x="1" y="1" width="398" height="198" rx="42" fill="#dbe6df" stroke="#456" stroke-width="3"/>
      <g fill="none" stroke="${L}" stroke-width="1.5"><line x1="200" y1="1" x2="200" y2="199" stroke="#b71c1c" stroke-width="2.5"/><circle cx="200" cy="100" r="30"/>
        <line x1="30" y1="20" x2="30" y2="180"/><line x1="370" y1="20" x2="370" y2="180"/>
        <path d="M30 75A25 25 0 0 1 30 125Z" fill="#9ec5e8"/><path d="M370 75A25 25 0 0 0 370 125Z" fill="#9ec5e8"/>
        <rect x="21" y="91" width="9" height="18" stroke-width="2.5"/><rect x="370" y="91" width="9" height="18" stroke-width="2.5"/></g>
      <g fill="#b71c1c"><circle cx="100" cy="50" r="3"/><circle cx="100" cy="150" r="3"/><circle cx="300" cy="50" r="3"/><circle cx="300" cy="150" r="3"/><circle cx="200" cy="100" r="3"/></g>
      ${dots.map(d => `<circle cx="${(d.x * 400).toFixed(1)}" cy="${(d.y * 200).toFixed(1)}" r="5.5" stroke-width="2.2" stroke="${d.team === 'away' ? '#c62828' : '#1b7a2a'}"
        fill="${d.team === 'away' ? '#e53935' : '#2e9d3e'}" fill-opacity="${d.goal ? 1 : .2}"><title>${h(d.title || '')}</title></circle>`).join('')}
    </svg>`;
  },
  /* Zonen: Slot = bis 8 m vor dem Tor und höchstens 4,5 m seitlich der Mitte */
  geo(x, y) { return { d: Math.hypot((this.GX - x) * 40, (y - .5) * 20), dx: (this.GX - x) * 40, dy: Math.abs(y - .5) * 20 }; },
  ZONES: [
    ['Slot (bis 8 m, mittig)', (x, g) => g.dx >= 0 && g.d <= 8 && g.dy <= 4.5],
    ['Offensive Halbfeld, ausserhalb Slot', (x, g) => x >= .5 && !(g.dx >= 0 && g.d <= 8 && g.dy <= 4.5)],
    ['Eigene Halbfeld', x => x < .5],
    ['Distanz unter 5 m', (x, g) => g.d < 5], ['Distanz 5 bis 10 m', (x, g) => g.d >= 5 && g.d < 10],
    ['Distanz 10 bis 15 m', (x, g) => g.d >= 10 && g.d < 15], ['Distanz ab 15 m', (x, g) => g.d >= 15]
  ],
  /* Alle Schüsse mit Position (which = Spiel-ID oder 'all', src = 'all' | 'manual' | 'ki') */
  shots(which, src) {
    const out = [];
    Object.entries(DB().games).forEach(([gid, gs]) => (which === 'all' || which === gid) && gs.log.forEach(l => {
      if (!SHOT.includes(l.type) || typeof l.x !== 'number' || !App.srcOk(l, src)) return;
      out.push({ l, gid, team: App.shotTeam(l) });
    }));
    return out;
  }
};
App.srcOk = (l, src) => !src || src === 'all' || (src === 'ki') === (l.source === 'ki');

/* ---------- Assistent-Modus ---------- */
App.assist = {
  team: 'home',
  dir(gs, half) { return (gs.dir || {})[half] || (half % 2 ? 'r' : 'l'); },       // Richtung, in die die Gekkos angreifen
  norm(sx, sy, team, dir) { const right = team === 'home' ? dir === 'r' : dir === 'l'; return right ? [sx, sy] : [1 - sx, 1 - sy]; },
  body(gs) {
    const dots = gs.log.filter(l => SHOT.includes(l.type) && typeof l.x === 'number').map(l => {
      const team = App.shotTeam(l), [x, y] = this.norm(l.x, l.y, team, this.dir(gs, l.half));
      return { x, y, team, goal: l.type === 'goal' || l.type === 'ga', title: `${l.half}. ${App.mmss(l.t)} ${App.EVT[l.type][0]} ${l.p.map(App.pnum).join(' ')}` };
    });
    const dir = this.dir(gs, gs.half);
    return `<div class="panel"><div class="row gap"><div class="grow hint">Angriffsrichtung ${gs.half}. Teil: Gekkos greifen nach <b>${dir === 'r' ? 'rechts →' : '← links'}</b> an</div>
      <button class="btn" data-act="flipdir">⇄ Richtung</button></div>
      ${App.rink.svg(dots, 'arink')}
      <p class="hint">Antippen, wo der Schuss abgegeben wurde. Grün = Gekkos, Rot = Gegner, gefüllt = Tor.</p></div>
      <div class="row gap"><button class="btn grow" data-act="undo">↶ Rückgängig</button></div>`;
  },
  mount() {
    const svg = $('#arink'); if (!svg) return;
    svg.addEventListener('click', e => {
      const r = svg.getBoundingClientRect();
      this.tap(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
    });
  },
  click(act, gs) {
    if (act !== 'flipdir') return false;
    gs.dir = Object.assign({}, gs.dir, { [gs.half]: this.dir(gs, gs.half) === 'r' ? 'l' : 'r' });
    Store.save(); App.render(); return true;
  },
  tap(sx, sy) {
    const live = App.views.live, ev = live.game(), gs = ev && live.gs(ev.id); if (!gs) return;
    const body = () => `<div class="seg wide2"><button class="${this.team === 'home' ? 'on' : ''}" data-act="t" data-v="home">Gekkos</button><button class="${this.team === 'away' ? 'on' : ''}" data-act="t" data-v="away">Gegner</button></div>
      <div class="evgrid">${[['goal', 'Tor', 'g'], ['sot', 'Aufs Tor', 'b'], ['miss', 'Daneben', 'n'], ['blocked', 'Geblockt', 'n']].map(([k, l, c]) => `<button class="ev ${c}" data-act="res" data-v="${k}">${l}</button>`).join('')}</div>`;
    const m = App.modal('Schuss erfassen', body(), (a, d, el, close) => {
      if (a === 't') { this.team = d.v; $('.sheet-body', m.root).innerHTML = body(); }
      else if (a === 'res') { close(); this.who(gs, sx, sy, this.team, d.v); }
    });
  },
  who(gs, sx, sy, team, res) {
    if (team === 'away') return this.save(gs, sx, sy, team, res, null);
    const grid = App.sortedPlayers().filter(p => p.pos !== 'G').sort((a, b) => gs.line.includes(b.id) - gs.line.includes(a.id) || a.number - b.number);
    App.modal('Schütze (optional)', `<div class="numgrid">${grid.map(p => `<button class="num-btn ${gs.line.includes(p.id) ? 'on' : ''}" data-act="pick" data-id="${p.id}"><b>${p.number}</b><small>${h(p.name.split(' ').pop())}</small></button>`).join('')}</div>
      <button class="btn grow wide" data-act="skip">Ohne Schützen speichern</button>`,
      (a, d, el, close) => { if (a === 'pick' || a === 'skip') { close(); this.save(gs, sx, sy, team, res, a === 'pick' ? d.id : null); } });
  },
  save(gs, sx, sy, team, res, shooter) {
    const live = App.views.live, [x, y] = this.norm(sx, sy, team, this.dir(gs, gs.half));
    const type = res === 'goal' ? (team === 'home' ? 'goal' : 'ga') : res === 'sot' ? 'sot' : 'soff';
    const e = { id: Store.uid(), half: gs.half, t: Math.floor(live.elapsed(gs)), wall: new Date().toISOString(), type, p: shooter ? [shooter] : [],
      on: [...gs.line], g: gs.goalie, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, source: 'assistent' };
    if (type === 'sot' || type === 'soff') e.team = team;
    if (type === 'soff') e.res = res;
    gs.log.push(e); Store.save(); App.render(); App.toast(App.EVT[type][0] + (team === 'away' && type !== 'ga' ? ' (Gegner)' : '') + ' erfasst');
  }
};

/* ---------- Statistik: Schusskarte + Zonen ---------- */
App.shotmap = {
  render(which, src) {
    const st = App.state, team = st.shotTeam || 'all', pid = st.shotPlayer || '';
    let shots = App.rink.shots(which, src).filter(s => team === 'all' || s.team === team);
    if (pid) shots = shots.filter(s => s.team === 'home' && s.l.p[0] === pid);
    // Darstellung: Gekkos-Schüsse auf das rechte Tor, Gegner-Schüsse gedreht auf das linke Tor
    const dots = shots.map(s => ({ x: s.team === 'home' ? s.l.x : 1 - s.l.x, y: s.team === 'home' ? s.l.y : 1 - s.l.y, team: s.team, goal: s.l.type === 'goal' || s.l.type === 'ga',
      title: `${App.EVT[s.l.type][0]}${s.l.p[0] ? ' ' + App.pnum(s.l.p[0]) : ''}` }));
    const players = DB().players.filter(p => p.pos !== 'G').sort((a, b) => a.number - b.number);
    const rows = App.rink.ZONES.map(([name, fn]) => {
      const z = shots.filter(s => fn(s.l.x, App.rink.geo(s.l.x, s.l.y))), g = z.filter(s => s.l.type === 'goal' || s.l.type === 'ga').length;
      return `<tr><td class="zn">${name}</td><td>${z.length}</td><td>${g}</td><td>${App.pct(g, z.length)}</td></tr>`;
    }).join('');
    return `<h3 class="grp">Schusskarte (${shots.length})</h3>
      <div class="toolbar"><div class="seg">${[['all', 'Alle'], ['home', 'Gekkos'], ['away', 'Gegner']].map(([k, l]) => `<button class="${team === k ? 'on' : ''}" data-act="steam" data-v="${k}">${l}</button>`).join('')}</div>
      <select data-chg="splayer" aria-label="Spieler"><option value="">Alle Spieler</option>${players.map(p => `<option value="${p.id}" ${pid === p.id ? 'selected' : ''}>#${p.number} ${h(p.name)}</option>`).join('')}</select></div>
      ${App.rink.svg(dots)}
      <p class="hint">Gekkos-Schüsse aufs rechte Tor, Gegner-Schüsse aufs linke Tor (eigenes). Grün = Gekkos, Rot = Gegner, gefüllt = Tor. Nur Schüsse mit erfasster Position.</p>
      <div class="tablewrap"><table class="stats"><thead><tr><th class="zn">Zone</th><th>Sch</th><th>T</th><th>Quote</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
};
