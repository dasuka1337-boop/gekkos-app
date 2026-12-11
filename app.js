/* App-Kern: Router (Tabs), Modal/Formular-Helfer, Views Termine, Kader, Einstellungen.
   Weitere Views: live.js, stats.js, training.js (registrieren sich in App.views). */
const App = {
  tab: 'termine',
  views: {},
  state: {},        // flüchtiger UI-Zustand (aufgeklappte Karten etc.)
  POS: { S: 'Sturm', V: 'Verteidigung', G: 'Goalie', '?': 'Position offen' },
  DAYS: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
};

/* ---------- Helfer ---------- */
const $ = (s, r = document) => r.querySelector(s);
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DB = () => Store.db;
App.isCoach = () => DB().settings.role === 'coach';
App.meId = () => App.isCoach() ? null : DB().settings.role;
App.player = id => DB().players.find(p => p.id === id);
App.pnum = id => { const p = App.player(id); return p ? '#' + p.number : '?'; };
App.offi = p => { const o = p.official && p.official['2026']; return o ? `Sp ${o.gp} · T ${o.g} · A ${o.a} · P ${o.pts}` : ''; };
App.pname = id => { const p = App.player(id); return p ? `#${p.number} ${p.name}` : '(gelöscht)'; };
App.fmtDate = s => { const d = new Date(s + 'T00:00'); return `${App.DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`; };
App.sortedPlayers = () => [...DB().players].sort((a, b) => (a.number === '' ? 999 : a.number) - (b.number === '' ? 999 : b.number) || a.name.localeCompare(b.name));
App.pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
App.mmss = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
App.opts = (list, sel) => list.map(([v, l]) => `<option value="${h(v)}" ${v == sel ? 'selected' : ''}>${h(l)}</option>`).join('');

App.toast = msg => {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(App._tt); App._tt = setTimeout(() => t.classList.remove('show'), 2200);
};

/* Datei-Download (JSON/CSV) über Blob */
App.download = (name, text, mime) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ---------- Modal ---------- */
/* onClick(act, dataset, el, close) wird für Klicks auf [data-act] im Modal aufgerufen */
App.modal = (title, body, onClick) => {
  const root = $('#modal');
  root.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${h(title)}">
    <div class="sheet-head"><h2>${h(title)}</h2><button class="icon-btn" data-act="close" aria-label="Schliessen">✕</button></div>
    <div class="sheet-body">${body}</div></div>`;
  root.hidden = false;
  const close = () => { root.hidden = true; root.innerHTML = ''; root.onclick = null; root.onchange = null; };
  root.onclick = e => {
    if (e.target === root) return close();
    const el = e.target.closest('[data-act]'); if (!el) return;
    if (el.dataset.act === 'close') return close();
    if (onClick) onClick(el.dataset.act, el.dataset, el, close);
  };
  return { close, root };
};

/* ---------- Videos (NAS-Links) ---------- */
App.parseMmss = v => { const m = String(v).trim().match(/^(\d+):(\d{1,2})$/); return m ? +m[1] * 60 + +m[2] : (/^\d+$/.test(String(v).trim()) ? +v : 0); };
// Video für einen Teil: exakter Treffer, sonst Video ohne Teil-Angabe (ganzes Spiel)
App.isHl = v => v.kind === 'highlights';
App.videoFor = (ev, half) => { const vs = (ev?.videos || []).filter(v => !App.isHl(v)); return vs.find(v => v.half == half) || vs.find(v => !v.half); };
App.playBtn = (ev, l) => App.videoFor(ev, l.half) ? `<button class="play" data-act="play" data-id="${l.id}" aria-label="Video ab Ereignis abspielen">▶</button>` : '';
/* Video-Modal; sec = Startzeit im Video. Coach kann den Spielbeginn (offsetSec) setzen. */
App.playVideo = (ev, v, sec = 0) => {
  sec = Math.max(0, Math.floor(sec));
  const m = App.modal(v.label || 'Video', `<video controls playsinline preload="metadata" src="${h(v.url)}" style="width:100%;max-height:60vh;background:#000"></video>
    <p class="hint">Falls das Video hier nicht startet: <a href="${h(v.url)}#t=${sec}" target="_blank" rel="noopener">Im Browser öffnen / Herunterladen</a></p>
    ${App.isCoach() && !App.isHl(v) ? '<button class="btn wide" data-act="setstart">Spielbeginn hier setzen</button>' : ''}`,
    act => {
      if (act !== 'setstart') return;
      v.offsetSec = Math.round($('video', m.root).currentTime); Store.save(); App.toast('Spielbeginn gesetzt: ' + App.mmss(v.offsetSec));
    });
  const vid = $('video', m.root), close = m.close;
  m.close = () => { vid.pause(); close(); };
  vid.addEventListener('loadedmetadata', () => { if (sec) vid.currentTime = sec; }, { once: true });
  vid.addEventListener('error', () => App.toast('Video konnte nicht geladen werden'));
  return m;
};
App.playLog = (ev, l) => { const v = App.videoFor(ev, l.half); if (v) App.playVideo(ev, v, Math.max(0, (v.offsetSec || 0) + l.t - 5)); };

/* Formular-Dialog: fields = HTML; onSave(values) darf false liefern, um offen zu bleiben */
App.form = (title, fields, onSave, onDelete) => {
  const m = App.modal(title, `<form id="f" autocomplete="off">${fields}
    <div class="row gap"><button class="btn primary grow" type="submit">Speichern</button>
    ${onDelete ? '<button class="btn danger" type="button" data-act="del">Löschen</button>' : ''}</div></form>`,
    (act, ds, el, close) => { if (act === 'del' && confirm('Wirklich löschen?')) { onDelete(); close(); App.render(); } });
  $('#f', m.root).onsubmit = e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    if (onSave(v) !== false) { Store.save(); m.close(); App.render(); }
  };
  return m;
};
const field = (label, input) => `<label class="field"><span>${h(label)}</span>${input}</label>`;
App.field = field;

/* ---------- Router / Rendering ---------- */
App.render = () => {
  const view = App.views[App.tab];
  $('#main').innerHTML = view.render();
  if (view.mount) view.mount($('#main'));
  document.querySelectorAll('.tabbar button').forEach(b => {
    const on = b.dataset.tab === App.tab; b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'page' : 'false');
  });
  const me = App.isCoach() ? 'Coach' : (App.player(DB().settings.role)?.name || '?');
  $('#whoami').textContent = me;
};
App.go = tab => { App.tab = tab; App.render(); $('#main').scrollTop = 0; };

function boot() {
  Store.load();
  document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => App.go(b.dataset.tab));
  $('#settings-btn').onclick = () => App.go('settings');
  const main = $('#main');
  // Event-Delegation: Klicks/Änderungen werden an die aktive View weitergereicht
  main.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const v = App.views[App.tab]; if (v.click) v.click(el.dataset.act, el.dataset, el);
  });
  main.addEventListener('change', e => {
    const el = e.target.closest('[data-chg]'); if (!el) return;
    const v = App.views[App.tab]; if (v.change) v.change(el.dataset.chg, el.dataset, el);
  });
  if (!DB().settings.role || (DB().settings.role !== 'coach' && !App.player(DB().settings.role))) DB().settings.role = 'coach';
  App.render();
  Sync.init();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') { navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(console.warn);
    let reloaded = !navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } }); }
}

/* =====================================================================
   TERMINE
   ===================================================================== */
App.views.termine = {
  render() {
    const db = DB(), st = App.state, today = Store.addDays(0);
    const evs = db.events.filter(e => st.past ? e.date < today : e.date >= today)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) * (st.past ? -1 : 1));
    return `<div class="toolbar">
      <div class="seg"><button class="${st.past ? '' : 'on'}" data-act="past" data-v="0">Kommende</button><button class="${st.past ? 'on' : ''}" data-act="past" data-v="1">Vergangene</button></div>
      <button class="btn" data-act="gegner">Gegner</button>${App.isCoach() ? '<button class="btn primary" data-act="new">+ Termin</button>' : ''}</div>
      ${evs.length ? `<div class="cols">${evs.map(e => this.card(e)).join('')}</div>` : '<p class="empty">Keine Termine.</p>'}`;
  },
  counts(e) {
    const ps = DB().players; let y = 0, n = 0;
    ps.forEach(p => { const r = e.rsvp[p.id]; if (r?.s === 'yes') y++; else if (r?.s === 'no') n++; });
    return { y, n, o: ps.length - y - n };
  },
  card(e) {
    const c = this.counts(e), open = App.state.open === e.id, game = e.type === 'game';
    const mine = App.meId() && (e.rsvp[App.meId()] || {});
    return `<article class="card ${game ? 'game' : ''}">
      <div class="card-top" data-act="toggle" data-id="${e.id}" role="button" tabindex="0">
        <div class="date"><b>${App.fmtDate(e.date)}</b><span>${h(e.time)}</span></div>
        <div class="grow"><span class="badge ${game ? 'g' : 't'}">${game ? 'Spiel' : 'Training'}</span>
          <div class="title">${h(e.title || (game ? 'Spiel' : 'Training'))}${game && e.date < Store.addDays(0) ? Club.badge(e) : ''}</div><div class="sub">${h([e.note, e.place].filter(Boolean).join(' · '))}</div></div>
        <div class="counts"><span class="yes">✓ ${c.y}</span><span class="no">✗ ${c.n}</span><span class="open">? ${c.o}</span></div>
      </div>
      ${mine !== null && mine !== false && App.meId() ? `<div class="mine">
        <button class="btn ${mine.s === 'yes' ? 'yes-on' : ''}" data-act="rsvp" data-id="${e.id}" data-s="yes">Zusagen</button>
        <button class="btn ${mine.s === 'no' ? 'no-on' : ''}" data-act="rsvp" data-id="${e.id}" data-s="no">Absagen</button>
        <button class="btn ${!mine.s ? 'on' : ''}" data-act="rsvp" data-id="${e.id}" data-s="">Offen</button>
        <input class="reason" placeholder="Grund (optional)" value="${h(mine.reason || '')}" data-chg="reason" data-id="${e.id}"></div>` : ''}
      ${open ? this.detail(e) : ''}</article>`;
  },
  detail(e) {
    const rows = App.sortedPlayers().map(p => {
      const r = e.rsvp[p.id] || {}, s = r.s || 'open';
      const lab = { yes: 'zugesagt', no: 'abgesagt', open: 'offen' }[s];
      const tag = App.isCoach() ? 'button' : 'div';
      return `<${tag} class="att ${s} ${p.id === App.meId() ? 'me' : ''}" ${App.isCoach() ? `data-act="cycle" data-id="${e.id}" data-p="${p.id}"` : ''}>
        <span>#${p.number} ${h(p.name)}</span><span>${lab}${r.reason ? ' · ' + h(r.reason) : ''}</span></${tag}>`;
    }).join('');
    return `<div class="detail">
      ${e.type === 'training' ? `<div class="plan-hint">Übungen: ${e.plan.length ? e.plan.length + ' geplant' : 'noch kein Plan'} · <a href="#" data-act="toplan" data-id="${e.id}">zum Trainingsplan</a></div>` : `<div class="plan-hint"><a href="#" data-act="tolive" data-id="${e.id}">Zum Live-Tagging</a>${Opp.get(e.opponentId) ? ` · <a href="#" data-act="gopp" data-id="${e.id}">Gegner-Info</a>` : ''}</div>`}
      ${this.videos(e)}
      ${App.isCoach() ? `<div class="hint">Tippe auf einen Spieler, um den Status zu ändern.</div>` : ''}
      <div class="atts">${rows}</div>
      ${App.isCoach() ? `<div class="row gap"><button class="btn grow" data-act="edit" data-id="${e.id}">Bearbeiten</button>${e.type === 'game' ? `<button class="btn grow" data-act="xport" data-id="${e.id}">Ereignisse exportieren</button>` : ''}</div>` : ''}</div>`;
  },
  videos(e) {
    const vs = e.videos || [], coach = App.isCoach();
    if (!vs.length && !coach) return '';
    const row = v => `<div class="row gap vid"><span class="grow">${h(v.label || 'Video')}${v.half ? ` <small class="hint">(${v.half}. Teil)</small>` : ''}</span>
      <button class="btn" data-act="vplay" data-id="${e.id}" data-v="${v.id}">Ansehen</button>
      ${coach ? `<button class="btn" data-act="vedit" data-id="${e.id}" data-v="${v.id}" aria-label="Video bearbeiten">✎</button>` : ''}</div>`;
    const game = vs.filter(v => !App.isHl(v)), hl = vs.filter(App.isHl);
    return `<h3 class="grp">Videos</h3>${game.map(row).join('') || (hl.length ? '' : '<p class="hint">Noch keine Videos.</p>')}
      ${hl.length ? `<h3 class="grp">Highlights</h3>${hl.map(row).join('')}` : ''}
      ${coach ? `<button class="btn" data-act="vnew" data-id="${e.id}">+ Video</button>` : ''}`;
  },
  videoEdit(e, v) {
    const isNew = !v; v = v || { label: '', url: '', half: '', offsetSec: 0, kind: 'spiel' };
    const m = App.modal(isNew ? 'Video hinzufügen' : 'Video bearbeiten', `<form id="f" autocomplete="off">
      ${field('Bezeichnung', `<input name="label" required value="${h(v.label)}" placeholder="z.B. 1. Drittel oder Ganzes Spiel">`)}
      ${field('Link (NAS-Freigabe, https)', `<input type="url" name="url" required value="${h(v.url)}" placeholder="https://...">`)}
      ${field('Art', `<select name="kind">${App.opts([['spiel', 'Spiel'], ['highlights', 'Highlights']], App.isHl(v) ? 'highlights' : 'spiel')}</select>`)}
      <div class="row gap">${field('Teil (leer = ganzes Spiel)', `<input type="number" name="half" min="1" max="4" value="${v.half || ''}">`)}<span id="offw" class="grow" ${App.isHl(v) ? 'hidden' : ''}>${field('Spielbeginn im Video (mm:ss)', `<input name="off" pattern="\\d+:\\d{1,2}|\\d+" value="${App.mmss(v.offsetSec || 0)}">`)}</span></div>
      <div class="row gap"><button class="btn primary grow" type="submit">Speichern</button>
      ${isNew ? '' : '<button class="btn danger" type="button" data-act="vdel">Löschen</button>'}</div></form>`,
      (act, ds, el, close) => {
        if (act !== 'vdel') return;
        if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Wirklich löschen?'; return; }
        e.videos = e.videos.filter(x => x.id !== v.id); Store.save(); close(); App.render();
      });
    $('[name=kind]', m.root).onchange = ev => { $('#offw', m.root).hidden = ev.target.value === 'highlights'; };
    $('#f', m.root).onsubmit = ev => {
      ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target)), hl = f.kind === 'highlights';
      if (isNew) { v = { id: Store.uid() }; (e.videos = e.videos || []).push(v); }
      Object.assign(v, { label: f.label.trim(), url: f.url.trim(), half: f.half ? +f.half : undefined, offsetSec: hl ? 0 : App.parseMmss(f.off), kind: hl ? 'highlights' : 'spiel' });
      Store.save(); m.close(); App.render();
    };
  },
  ev: id => DB().events.find(e => e.id === id),
  click(act, ds, el) {
    const e = ds.id && this.ev(ds.id);
    if (act === 'past') { App.state.past = ds.v === '1'; App.render(); }
    else if (act === 'toggle') { App.state.open = App.state.open === ds.id ? null : ds.id; App.render(); }
    else if (act === 'new') this.edit(null);
    else if (act === 'gegner') { App.state.opp = null; App.go('gegner'); }
    else if (act === 'gopp') Opp.open(e.opponentId);
    else if (act === 'edit') this.edit(e);
    else if (act === 'vplay') App.playVideo(e, e.videos.find(x => x.id === ds.v), e.videos.find(x => x.id === ds.v).offsetSec || 0);
    else if (act === 'xport') KI.exportStart(e);
    else if (act === 'vnew') this.videoEdit(e, null);
    else if (act === 'vedit') this.videoEdit(e, e.videos.find(x => x.id === ds.v));
    else if (act === 'rsvp') {
      const r = e.rsvp[App.meId()] = e.rsvp[App.meId()] || { s: '', reason: '' };
      r.s = ds.s; Store.save(); App.render();
    } else if (act === 'cycle') {
      const order = ['', 'yes', 'no'], r = e.rsvp[ds.p] = e.rsvp[ds.p] || { s: '', reason: '' };
      r.s = order[(order.indexOf(r.s || '') + 1) % 3]; Store.save(); App.render();
    } else if (act === 'toplan') { App.state.planEvent = ds.id; App.state.sub = 'plan'; App.go('training'); }
    else if (act === 'tolive') { DB().settings.liveGame = ds.id; Store.save(); App.go('live'); }
  },
  change(name, ds, el) {
    if (name !== 'reason') return;
    const e = this.ev(ds.id), r = e.rsvp[App.meId()] = e.rsvp[App.meId()] || { s: '', reason: '' };
    r.reason = el.value.trim(); Store.save(); App.toast('Gespeichert');
  },
  edit(e) {
    const isNew = !e; e = e || { type: 'training', date: Store.addDays(1), time: '20:00', place: 'Rollsporthalle Zürich', title: '' };
    App.form(isNew ? 'Neuer Termin' : 'Termin bearbeiten', `
      ${field('Art', `<select name="type">${App.opts([['training', 'Training'], ['game', 'Spiel']], e.type)}</select>`)}
      ${field('Titel / Gegner', `<input name="title" value="${h(e.title)}" placeholder="z.B. Heimspiel vs. Bern">`)}
      <div class="row gap">${field('Datum', `<input type="date" name="date" required value="${e.date}">`)}${field('Zeit', `<input type="time" name="time" value="${e.time}">`)}</div>
      ${field('Ort', `<input name="place" value="${h(e.place)}">`)}
      ${field('Notiz (z.B. Phase)', `<input name="note" value="${h(e.note || '')}">`)}
      <div class="row gap">${field('Resultat Gekkos (nur Spiel)', `<input type="number" min="0" name="rg" value="${e.result ? e.result.gekkos : ''}">`)}${field('Resultat Gegner', `<input type="number" min="0" name="rt" value="${e.result ? e.result.gegner : ''}">`)}</div>`,
      v => { const rg = v.rg, rt = v.rt; delete v.rg; delete v.rt; if (v.type === 'game' && rg !== '' && rt !== '') v.result = { gekkos: +rg, gegner: +rt };
        if (isNew) { e = { id: Store.uid(), rsvp: {}, plan: [], videos: [] }; DB().events.push(e); } Object.assign(e, v); if (!v.result) delete e.result; },
      isNew ? null : () => { const d = DB(); d.events = d.events.filter(x => x.id !== e.id); delete d.games[e.id]; Store.save(); });
  }
};

/* =====================================================================
   KADER
   ===================================================================== */
App.views.kader = {
  render() {
    const groups = ['S', 'V', 'G', '?'].map(pos => {
      const ps = App.sortedPlayers().filter(p => p.pos === pos);
      if (!ps.length && pos === '?') return '';
      return `<h3 class="grp">${App.POS[pos]} (${ps.length})</h3>` + ps.map(p => `
        <${App.isCoach() ? 'button' : 'div'} class="player ${p.id === App.meId() ? 'me' : ''}" ${App.isCoach() ? `data-act="edit" data-id="${p.id}"` : ''}>
          <span class="num">${p.number}</span><span class="grow">${h(p.name)}</span><span class="sub">${App.offi(p) || (p.shoots ? (p.pos === 'G' ? 'Fanghand ' : 'Schuss ') + p.shoots : '')}</span>
        </${App.isCoach() ? 'button' : 'div'}>`).join('');
    }).join('');
    return `<div class="toolbar"><h2>Kader (${DB().players.length})</h2>${App.isCoach() ? '<button class="btn primary" data-act="new">+ Spieler</button>' : ''}</div><div class="cols">${groups}</div>`;
  },
  click(act, ds) {
    if (act === 'new') this.edit(null); else if (act === 'edit') this.edit(App.player(ds.id));
  },
  edit(p) {
    const isNew = !p; p = p || { number: '', name: '', pos: 'S', shoots: 'L' };
    App.form(isNew ? 'Neuer Spieler' : 'Spieler bearbeiten', `
      <div class="row gap">${field('Nr.', `<input type="number" name="number" min="0" max="99" value="${p.number}">`)}${field('Name', `<input name="name" required value="${h(p.name)}">`)}</div>
      ${field('Position', `<select name="pos">${App.opts(Object.entries(App.POS), p.pos)}</select>`)}
      ${field('Schusshand', `<select name="shoots">${App.opts([['', '–'], ['L', 'Links'], ['R', 'Rechts']], p.shoots)}</select>`)}`,
      v => { v.number = v.number === '' ? '' : +v.number; if (isNew) { p = { id: Store.uid() }; DB().players.push(p); } Object.assign(p, v); },
      isNew ? null : () => { DB().players = DB().players.filter(x => x.id !== p.id); Store.save(); });
  }
};

/* =====================================================================
   EINSTELLUNGEN
   ===================================================================== */
App.views.settings = {
  render() {
    const s = DB().settings;
    return `<div class="toolbar"><button class="btn" data-act="back">← Zurück</button><h2>Einstellungen</h2></div>
    <div class="panel">
      ${field('Ich bin' + (Sync.team() ? ' (durch Team festgelegt)' : ''), `<select data-chg="role" ${Sync.team() ? 'disabled' : ''}><option value="coach" ${s.role === 'coach' ? 'selected' : ''}>Coach</option>${App.sortedPlayers().map(p => `<option value="${p.id}" ${s.role === p.id ? 'selected' : ''}>#${p.number} ${h(p.name)}</option>`).join('')}</select>`)}
      <div class="row gap">${field('Anzahl Drittel/Hälften', `<input type="number" min="1" max="4" value="${s.halves}" data-chg="halves">`)}
      ${field('Minuten pro Teil', `<input type="number" min="1" max="60" value="${s.halfMin}" data-chg="halfMin">`)}</div>
    </div>
    ${Sync.panel()}
    <div class="panel"><h3>Daten</h3>
      <p class="hint">Alle Daten liegen nur auf diesem Gerät. Mit Export/Import kann der Coach sie als JSON-Datei teilen.</p>
      <div class="row gap wrap"><button class="btn" data-act="export">Export (JSON)</button>
      <label class="btn">Import (JSON)<input type="file" accept="application/json,.json" data-chg="import" hidden></label>
      <button class="btn danger" data-act="reset">Zurücksetzen (Demo-Daten)</button>
      <button class="btn danger" data-act="empty">Demo-Daten entfernen (leer starten)</button></div></div>
    <div class="panel"><h3>Vereinsdaten</h3>
      <p class="hint">Ersetzt Demo-Daten durch Kader 2026 (offizielle Verbandsstatistik), Gegner und die 25 Spiele 2026 mit Resultaten. Übungen bleiben.</p>
      <button class="btn danger" data-act="club">Vereinsdaten laden (Gekkos Gerlafingen 2026)</button></div>
    <div class="panel"><h3>Spielplan (iCal)</h3>
      <p class="hint">Teamkalender herunterladen: <a href="https://inline-hockey.ch/games/exportiCal/t/2169" target="_blank" rel="noopener">inline-hockey.ch/games/exportiCal/t/2169</a>, dann die Datei hier importieren. Der Spielplan 2027 ist noch nicht veröffentlicht.</p>
      <label class="btn">Spielplan importieren (.ics)<input type="file" accept=".ics,text/calendar" data-chg="icsimport" hidden></label></div>
    <div class="panel"><h3>KI-Analyse</h3>
      <p class="hint">Ereignisse aus der lokalen Video-Analyse (JSON oder CSV, Format siehe IMPORT-FORMAT.md) einem Spiel hinzufügen.</p>
      <label class="btn">KI-Analyse importieren<input type="file" accept=".json,.csv,application/json,text/csv" data-chg="kiimport" hidden></label></div>
    <div class="panel"><h3>Gegner-Datenbank</h3>
      <p class="hint">Datei gegner-db.json (Format gekkos-gegner) aus der Gegneranalyse. Ersetzt Gegner, Spiele und Ereignisse.</p>
      <label class="btn">Gegner-Datenbank importieren<input type="file" accept=".json,application/json" data-chg="oppimport" hidden></label></div>
    <p class="hint center">Gekkos Team · Version 1 · Schema ${DB().version}</p>`;
  },
  click(act, ds, el) {
    if (act === 'back') App.go('termine');
    else if (act === 'export') App.download(`gekkos-daten-${Store.addDays(0)}.json`, Store.exportJson(), 'application/json');
    else if (act === 'empty') {
      if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Wirklich alles leeren?'; return; }
      Store.empty(); App.toast('Daten geleert'); App.render();
    }
    else if (act === 'club') {
      if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Wirklich? Demo-Daten werden ersetzt'; return; }
      el.disabled = true;
      Club.load().then(r => { App.toast(`${r.players} Spieler, ${r.games} Spiele geladen`); App.render(); })
        .catch(e => { el.disabled = false; App.modal('Laden fehlgeschlagen', `<p>${h(e.message)}</p><button class="btn primary wide" data-act="close">OK</button>`); });
    }
    else if (act.startsWith('sync-')) Sync.click(act, ds, el);
    else if (act === 'reset' && confirm('Alle Daten löschen und Demo-Daten laden?')) { Store.reset(); App.toast('Zurückgesetzt'); App.render(); }
  },
  change(name, ds, el) {
    const s = DB().settings;
    if (name.startsWith('sync-')) Sync.change(name, el);
    else if (name === 'role') { s.role = el.value; Store.save(); App.render(); }
    else if (name === 'halves' || name === 'halfMin') { s[name] = Math.max(1, +el.value || 1); Store.save(); App.toast('Gespeichert'); }
    else if (name === 'oppimport') { const f = el.files[0]; if (f) f.text().then(t => Opp.start(t)); el.value = ''; }
    else if (name === 'icsimport') { const f = el.files[0]; if (f) f.text().then(t => Club.start(t)); el.value = ''; }
    else if (name === 'kiimport') { const f = el.files[0]; if (f) f.text().then(t => KI.start(t, f.name)); el.value = ''; }
    else if (name === 'import') {
      const f = el.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try { if (!confirm('Aktuelle Daten durch Import ersetzen?')) return; Store.importJson(rd.result); App.toast('Import erfolgreich'); App.render(); }
        catch (e) { alert('Import fehlgeschlagen: ' + e.message); }
      };
      rd.readAsText(f);
    }
  }
};

document.addEventListener('DOMContentLoaded', boot);
