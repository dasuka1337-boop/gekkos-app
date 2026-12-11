/* Live-Tagging: Spieluhr, Ereignis-Buttons, Spielerwahl, Linie, Log, CSV-Export */
App.EVT = {
  goal: ['Tor', 'g'], ga: ['Gegentor', 'r'], sot: ['Schuss aufs Tor', 'b'], soff: ['Schuss daneben/geblockt', 'n'],
  fow: ['Bully gewonnen', 'g'], fol: ['Bully verloren', 'r'], to: ['Ballverlust', 'r'], tk: ['Ballgewinn', 'g'],
  pen: ['Strafe', 'y'], save: ['Parade', 'b']
};
// Ereignisse, die keine Spielerwahl brauchen (Goalie kommt aus der Linie)
const NO_PICK = ['ga', 'save'];

App.views.live = {
  game() { const id = DB().settings.liveGame; return DB().events.find(e => e.id === id && e.type === 'game'); },
  gs(id) {   // Spielzustand anlegen, falls neu
    const g = DB().games;
    return g[id] = g[id] || { half: 1, acc: 0, startedAt: null, line: [], goalie: null, log: [] };
  },
  elapsed(gs) { return (gs.acc + (gs.startedAt ? Date.now() - gs.startedAt : 0)) / 1000; },
  score(gs) { return [gs.log.filter(l => l.type === 'goal').length, gs.log.filter(l => l.type === 'ga').length]; },

  render() {
    const games = DB().events.filter(e => e.type === 'game').sort((a, b) => b.date.localeCompare(a.date));
    if (!games.length) return '<p class="empty">Noch keine Spiele. Der Coach kann unter «Termine» ein Spiel erfassen.</p>';
    if (!this.game()) {
      // Standard: nächstes Spiel ab heute, sonst das letzte
      const t = Store.addDays(0), next = [...games].reverse().find(g => g.date >= t) || games[0];
      DB().settings.liveGame = next.id;
    }
    const ev = this.game(), gs = this.gs(ev.id), coach = App.isCoach(), [sf, sa] = this.score(gs), s = DB().settings;
    const assist = App.state.liveMode === 'assist';
    const seg = `<div class="seg modeseg"><button class="${assist ? '' : 'on'}" data-act="mode" data-v="live">Live-Tagging</button><button class="${assist ? 'on' : ''}" data-act="mode" data-v="assist">Assistent</button></div>`;
    const goalie = gs.goalie ? App.pnum(gs.goalie) : '–';
    return `<div class="live-wrap">${seg}<div class="panel lhead">
      <select data-chg="game" aria-label="Spiel wählen">${games.map(g => `<option value="${g.id}" ${g.id === ev.id ? 'selected' : ''}>${App.fmtDate(g.date)} ${h(g.title)}</option>`).join('')}</select>
      <div class="score"><span>${h(s.team)}</span><b>${sf} : ${sa}</b><span>Gegner</span></div>
      <div class="clock-wrap"><div class="half" id="half"></div><div class="clock" id="clock">00:00</div></div>
      ${coach || assist ? `<div class="row gap"><button class="btn primary grow" id="runbtn" data-act="run"></button>
        <button class="btn" data-act="nexthalf">Nächster Teil</button><button class="btn" data-act="setclock" aria-label="Uhr stellen">⏱</button></div>` : ''}
    </div>
    ${assist ? `<div class="lm">${App.assist.body(gs)}</div>` : coach ? `<div class="panel line" data-act="line" role="button" tabindex="0"><div><small>Auf dem Feld</small>
      <div class="chips">${gs.line.length ? gs.line.map(id => `<span class="chip">${App.player(id)?.number ?? '?'}</span>`).join('') : '<span class="warn">Linie wählen</span>'}</div></div>
      <div><small>Goalie</small><div class="chips"><span class="chip g">${goalie.replace('#', '')}</span></div></div><span class="edit">✎</span></div>
    <div class="evgrid lm">${Object.entries(App.EVT).map(([k, [l, c]]) => `<button class="ev ${c}" data-act="evt" data-t="${k}">${l}</button>`).join('')}</div>
    <div class="row gap lrow"><button class="btn grow" data-act="undo">↶ Rückgängig</button><button class="btn grow" data-act="csv">CSV-Export</button></div>` : ''}
    <h3 class="grp">Ereignisse (${gs.log.length})</h3>
    <div class="log">${[...gs.log].reverse().map(l => this.logRow(l, coach)).join('') || '<p class="empty">Noch keine Ereignisse.</p>'}</div></div>`;
  },
  logRow(l, coach) {
    const [label, c] = App.EVT[l.type] || [l.type, 'n'];
    const pl = l.p.map(App.pnum).join(' ') + (App.shotTeam(l) === 'away' && l.type !== 'ga' ? ' (Gegner)' : '');
    return `<div class="logline"><${coach ? 'button' : 'div'} class="logrow" ${coach ? `data-act="editlog" data-id="${l.id}"` : ''}>
      <span class="t">${l.half}. ${App.mmss(l.t)}</span><span class="tag ${c}">${label}</span>${l.source === 'ki' ? '<span class="ki" title="KI-Analyse">KI</span>' : ''}${l.x != null ? '<span class="pin" title="mit Position">⌖</span>' : ''}<span class="grow">${pl}</span></${coach ? 'button' : 'div'}>${App.playBtn(this.game(), l)}</div>`;
  },

  /* Uhr: nur die Anzeige wird per Intervall aktualisiert */
  mount() {
    clearInterval(this._iv);
    this.tick();
    if (App.state.liveMode === 'assist') App.assist.mount();
    this._iv = setInterval(() => { if (App.tab !== 'live') return clearInterval(this._iv); this.tick(); }, 250);
  },
  tick() {
    const ev = this.game(); if (!ev) return;
    const gs = this.gs(ev.id), s = DB().settings, el = this.elapsed(gs), clock = $('#clock');
    if (!clock) return;
    clock.textContent = App.mmss(el);
    clock.classList.toggle('over', el > s.halfMin * 60);
    $('#half').textContent = `${gs.half}. von ${s.halves} Teilen · ${s.halfMin} Min`;
    const rb = $('#runbtn'); if (rb) rb.textContent = gs.startedAt ? '⏸ Pause' : '▶ Start';
  },

  click(act, ds) {
    const ev = this.game(), gs = ev && this.gs(ev.id); if (!gs) return;
    const save = () => { Store.save(); App.render(); };
    if (act === 'mode') { App.state.liveMode = ds.v; return App.render(); }
    if (App.assist.click(act, gs)) return;
    if (act === 'run') {
      if (gs.startedAt) { gs.acc += Date.now() - gs.startedAt; gs.startedAt = null; } else gs.startedAt = Date.now();
      Store.save(); this.tick();
    } else if (act === 'nexthalf') {
      if (gs.half >= DB().settings.halves) return App.toast('Letzter Teil erreicht');
      if (confirm('Nächsten Teil starten? Die Uhr wird auf 00:00 gesetzt.')) { gs.half++; gs.acc = 0; gs.startedAt = null; save(); }
    } else if (act === 'setclock') {
      const v = prompt('Spielzeit dieses Teils (mm:ss)', App.mmss(this.elapsed(gs)));
      const m = v && v.match(/^(\d+):(\d{1,2})$/);
      if (m) { gs.acc = (+m[1] * 60 + +m[2]) * 1000; if (gs.startedAt) gs.startedAt = Date.now(); save(); }
    } else if (act === 'line') this.lineDialog(gs);
    else if (act === 'evt') this.start(gs, ds.t);
    else if (act === 'undo') { if (gs.log.pop()) { App.toast('Letztes Ereignis entfernt'); save(); } }
    else if (act === 'csv') this.csv(ev, gs);
    else if (act === 'play') App.playLog(ev, gs.log.find(l => l.id === ds.id));
    else if (act === 'editlog') this.editLog(gs, gs.log.find(l => l.id === ds.id));
  },
  change(name, ds, el) { if (name === 'game') { DB().settings.liveGame = el.value; Store.save(); App.render(); } },

  /* Ereignis erfassen: ggf. erst Spieler wählen (bei Tor: Schütze + bis 2 Assists) */
  start(gs, type) {
    const steps = type === 'goal' ? ['Torschütze', 'Assist 1 (optional)', 'Assist 2 (optional)'] : NO_PICK.includes(type) ? [] : ['Spieler'];
    const picks = [];
    const next = () => {
      if (picks.length >= steps.length) return this.add(gs, type, picks);
      const i = picks.length, optional = i > 0 || type !== 'goal';
      const grid = App.sortedPlayers().filter(p => p.pos !== 'G' && !picks.includes(p.id)).sort((a, b) => gs.line.includes(b.id) - gs.line.includes(a.id) || a.number - b.number);
      App.modal(`${App.EVT[type][0]}: ${steps[i]}`, `<div class="numgrid">${grid.map(p =>
        `<button class="num-btn ${gs.line.includes(p.id) ? 'on' : ''}" data-act="pick" data-id="${p.id}"><b>${p.number}</b><small>${h(p.name.split(' ').pop())}</small></button>`).join('')}</div>
        ${optional ? `<button class="btn grow wide" data-act="skip">${i > 0 ? 'Fertig / kein Assist' : 'Ohne Spieler speichern'}</button>` : ''}`,
        (a, d, el, close) => {
          close();
          if (a === 'pick') { picks.push(d.id); next(); }
          else if (a === 'skip') this.add(gs, type, picks);
        });
    };
    next();
  },
  add(gs, type, picks) {
    gs.log.push({ id: Store.uid(), half: gs.half, t: Math.floor(this.elapsed(gs)), wall: new Date().toISOString(), type, p: picks, on: [...gs.line], g: gs.goalie });
    Store.save(); App.render(); App.toast(App.EVT[type][0] + ' erfasst');
    if (!gs.line.length) App.toast('Hinweis: keine Linie gewählt (für +/-)');
  },

  /* Linie: bis 4 Feldspieler + 1 Goalie */
  lineDialog(gs) {
    const body = () => `<p class="hint">Bis zu 4 Feldspieler (${gs.line.length}/4) und ein Goalie. Die Auswahl bleibt bis zum nächsten Wechsel erhalten.</p>
      <h3 class="grp">Goalie</h3><div class="numgrid">${DB().players.filter(p => p.pos === 'G').map(p => `<button class="num-btn ${gs.goalie === p.id ? 'on' : ''}" data-act="g" data-id="${p.id}"><b>${p.number}</b><small>${h(p.name.split(' ').pop())}</small></button>`).join('')}</div>
      <h3 class="grp">Feldspieler</h3><div class="numgrid">${App.sortedPlayers().filter(p => p.pos !== 'G').map(p => `<button class="num-btn ${gs.line.includes(p.id) ? 'on' : ''}" data-act="f" data-id="${p.id}"><b>${p.number}</b><small>${h(p.name.split(' ').pop())}</small></button>`).join('')}</div>
      <button class="btn primary wide" data-act="close">Fertig</button>`;
    const m = App.modal('Linie auf dem Feld', body(), (a, d) => {
      if (a === 'g') gs.goalie = gs.goalie === d.id ? null : d.id;
      else if (a === 'f') {
        if (gs.line.includes(d.id)) gs.line = gs.line.filter(x => x !== d.id);
        else if (gs.line.length < 4) gs.line.push(d.id); else App.toast('Maximal 4 Feldspieler');
      } else return;
      Store.save(); const sb = $('.sheet-body', m.root); sb.innerHTML = body(); App.render();
    });
  },

  editLog(gs, l) {
    if (!l) return;
    const pl = [{ id: '', n: '–' }, ...App.sortedPlayers().map(p => ({ id: p.id, n: `#${p.number} ${p.name}` }))].map(p => [p.id, p.n]);
    App.form('Ereignis bearbeiten', `
      ${field('Typ', `<select name="type">${App.opts(Object.entries(App.EVT).map(([k, v]) => [k, v[0]]), l.type)}</select>`)}
      <div class="row gap">${field('Teil', `<input type="number" name="half" min="1" max="4" value="${l.half}">`)}${field('Zeit (mm:ss)', `<input name="t" pattern="\\d+:\\d{2}" value="${App.mmss(l.t)}">`)}</div>
      ${field('Spieler 1 (Schütze)', `<select name="p0">${App.opts(pl, l.p[0] || '')}</select>`)}
      ${field('Assist 1', `<select name="p1">${App.opts(pl, l.p[1] || '')}</select>`)}
      ${field('Assist 2', `<select name="p2">${App.opts(pl, l.p[2] || '')}</select>`)}`,
      v => {
        const [m, s] = v.t.split(':'); l.type = v.type; l.half = +v.half || 1; l.t = (+m || 0) * 60 + (+s || 0);
        l.p = [v.p0, v.p1, v.p2].filter(Boolean);
      },
      () => { gs.log = gs.log.filter(x => x.id !== l.id); Store.save(); });
  },

  /* CSV: game, half, game_clock, wall_time, type, player numbers (Semikolon-getrennte Nummern) */
  csv(ev, gs) {
    const rows = [['game', 'half', 'game_clock', 'wall_time', 'type', 'players']];
    gs.log.forEach(l => rows.push([`${ev.date} ${ev.title}`, l.half, App.mmss(l.t), l.wall, App.EVT[l.type]?.[0] || l.type, l.p.map(id => App.player(id)?.number ?? '?').join(' ')]));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    App.download(`gekkos-${ev.date}-log.csv`, '﻿' + csv, 'text/csv');
  }
};
