/* Import der KI-Analyse (JSON/CSV, siehe IMPORT-FORMAT.md): Parsen, Spiel zuordnen, Vorschau, Import */
const KI = {
  // Typ-Mapping: Import-Typ -> [Typ bei team=home, Typ bei team=away]; null = wird übersprungen; res = Detail bei soff
  MAP: {
    goal: ['goal', 'ga'], shot_on_goal: ['sot', 'sot'], shot_missed: ['soff', 'soff'], shot_blocked: ['soff', 'soff'],
    faceoff_won: ['fow', 'fol'], faceoff_lost: ['fol', 'fow'], turnover: ['to', null], takeaway: ['tk', null], penalty: ['pen', null], save: ['save', null]
  },
  CSV_COLS: ['half', 'clockSec', 'videoSec', 'type', 'team', 'player', 'assists', 'onIce', 'x', 'y', 'confidence', 'note'],

  csvRows(text) {   // RFC-4180-artig: Anführungszeichen, Komma oder Semikolon als Trenner
    text = text.replace(/^﻿/, '');
    const delim = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
      else cur += c;
    }
    row.push(cur); if (row.some(x => x.trim())) rows.push(row);
    return rows;
  },
  parse(text, name) {
    if (/\.csv$/i.test(name) || !/^\s*[{[]/.test(text)) {
      const [head, ...rows] = this.csvRows(text), cols = head.map(c => c.trim());
      if (!cols.includes('type')) throw new Error('CSV-Kopfzeile ohne Spalte «type»');
      const events = rows.map(r => Object.fromEntries(cols.map((c, i) => [c, (r[i] ?? '').trim()])));
      return { game: {}, video: {}, events };
    }
    const j = JSON.parse(text);
    if (j.format !== 'gekkos-events') throw new Error('Kein gekkos-events-Format');
    if (j.version !== 1) throw new Error('Version ' + j.version + ' wird nicht unterstützt');
    if (!Array.isArray(j.events)) throw new Error('«events» fehlt');
    return { game: j.game || {}, video: j.video || {}, events: j.events };
  },
  num: v => v === '' || v == null || isNaN(+v) ? undefined : +v,
  list: v => Array.isArray(v) ? v : String(v ?? '').split('|').map(s => s.trim()).filter(Boolean),

  findGame(g) {
    const games = DB().events.filter(e => e.type === 'game');
    if (g.eventId && games.find(e => e.id === g.eventId)) return g.eventId;
    const day = games.filter(e => e.date === g.date), opp = (g.opponent || '').toLowerCase();
    return (day.find(e => opp && e.title.toLowerCase().includes(opp)) || (day.length === 1 && day[0]) || {}).id || '';
  },

  /* Rohereignisse in App-Ereignisse umrechnen (ohne zu speichern). offset = Video-Sekunde bei Teilbeginn */
  convert(data, ev, offset) {
    const gs = App.views.live.gs(ev.id), byNr = n => DB().players.find(p => p.number === n), vh = data.video.half;
    const res = { items: [], skipped: 0, unknown: 0, invalid: 0, noPlayer: 0 };
    data.events.forEach(r => {
      const m = this.MAP[r.type]; if (!m) return res.unknown++;
      const team = r.team === 'away' ? 1 : 0, type = m[team]; if (!type) return res.skipped++;
      const half = this.num(r.half) || vh || 1, clock = this.num(r.clockSec), vs = this.num(r.videoSec);
      if (clock === undefined && (vs === undefined || (vh && half !== +vh))) return res.invalid++;
      const t = Math.max(0, Math.floor(clock !== undefined ? clock : vs - offset));
      const ids = n => this.list(n).map(x => byNr(+x)).filter(Boolean), asked = this.list(r.player).length + this.list(r.assists).length;
      const pl = team ? [] : ids([r.player, ...this.list(r.assists)].filter(x => x !== '' && x != null).join('|'));
      if (!team && pl.length < asked) res.noPlayer++;
      const on = ids(r.onIce), goalie = (on.find(p => p.pos === 'G') || {}).id || gs.goalie;
      const e = { id: Store.uid(), half, t, wall: new Date(new Date(`${ev.date}T${ev.time || '19:00'}`).getTime() + ((half - 1) * DB().settings.halfMin * 60 + t) * 1000).toISOString(),
        type, p: pl.map(p => p.id), on: on.filter(p => p.pos !== 'G').map(p => p.id), g: goalie || null, source: 'ki', conf: this.num(r.confidence) ?? 1 };
      const x = this.num(r.x), y = this.num(r.y);
      if (x !== undefined && y !== undefined && ['goal', 'ga', 'sot', 'soff'].includes(type)) { e.x = Math.min(1, Math.max(0, x)); e.y = Math.min(1, Math.max(0, y)); }
      if (type === 'sot' || type === 'soff') e.team = team ? 'away' : 'home';
      if (r.type === 'shot_blocked') e.res = 'blocked'; else if (r.type === 'shot_missed') e.res = 'miss';
      if (r.note) e.note = String(r.note);
      if (vs !== undefined) e.vs = vs;
      e.dup = gs.log.some(l => l.half === e.half && l.type === e.type && Math.abs(l.t - e.t) <= 3);
      res.items.push(e);
    });
    return res;
  },

  start(text, name) {
    let data;
    try { data = this.parse(text, name); } catch (e) { return App.modal('Import fehlgeschlagen', `<p>${h(e.message)}</p><button class="btn primary wide" data-act="close">OK</button>`); }
    const games = DB().events.filter(e => e.type === 'game').sort((a, b) => b.date.localeCompare(a.date));
    const st = { gid: this.findGame(data.game) || games[0]?.id, thr: 0.6, hi: false, dups: true, off: this.num(data.video.offsetSec) || 0 };
    if (!st.gid) return App.toast('Keine Spiele vorhanden');
    const body = () => {
      const ev = DB().events.find(e => e.id === st.gid), r = this.convert(data, ev, st.off), low = r.items.filter(e => e.conf < st.thr);
      const use = this.pick(r.items, st), cnt = {};
      use.forEach(e => { const k = App.EVT[e.type][0] + (e.team === 'away' ? ' (Gegner)' : ''); cnt[k] = (cnt[k] || 0) + 1; });
      st.use = use; st.ev = ev;
      return `<label class="field"><span>Spiel${data.game.date ? ` (Datei: ${h(data.game.date)} ${h(data.game.opponent || '')})` : ''}</span>
        <select data-k="gid">${games.map(g => `<option value="${g.id}" ${g.id === st.gid ? 'selected' : ''}>${App.fmtDate(g.date)} ${h(g.title)}</option>`).join('')}</select></label>
        <div class="row gap"><label class="field"><span>Konfidenz-Schwelle</span><input type="number" step="0.05" min="0" max="1" value="${st.thr}" data-k="thr"></label>
        <label class="field"><span>Video-Offset Teilbeginn (s)</span><input type="number" step="0.5" min="0" value="${st.off}" data-k="off"></label></div>
        <label class="row gap"><input type="checkbox" data-k="hi" ${st.hi ? 'checked' : ''} style="width:24px;min-height:24px"> nur hohe Konfidenz</label>
        <label class="row gap"><input type="checkbox" data-k="dups" ${st.dups ? 'checked' : ''} style="width:24px;min-height:24px"> Duplikate überspringen (±3 s, gleicher Typ)</label>
        <h3 class="grp">Vorschau</h3>
        ${Object.entries(cnt).map(([k, n]) => `<div class="kirow"><span>${k}</span><b>${n}</b></div>`).join('') || '<p class="empty">Nichts zu importieren.</p>'}
        <p class="hint">In Datei: ${data.events.length} · mit niedriger Konfidenz (&lt; ${st.thr}): ${low.length} · Duplikate: ${r.items.filter(e => e.dup).length} · übersprungen (Gegner-Ereignis ohne Entsprechung): ${r.skipped} · unbekannter Typ: ${r.unknown} · ohne Zeit: ${r.invalid} · unbekannte Spielernummer: ${r.noPlayer}</p>
        <button class="btn primary wide" data-act="go" ${use.length ? '' : 'disabled'}>${use.length} Ereignisse importieren</button>`;
    };
    const m = App.modal('KI-Analyse importieren', body(), (a, d, el, close) => {
      if (a !== 'go') return;
      close(); this.commit(st.ev, st.use, data.video); 
    });
    m.root.onchange = e => {
      const k = e.target.dataset.k; if (!k) return;
      st[k] = e.target.type === 'checkbox' ? e.target.checked : k === 'gid' ? e.target.value : +e.target.value || 0;
      $('.sheet-body', m.root).innerHTML = body();
    };
  },
  /* ---------- Export (Umkehrung von MAP, Format siehe IMPORT-FORMAT.md) ---------- */
  rawEvents(ev, o) {
    const gs = DB().games[ev.id], nr = id => App.player(id)?.number, nrs = ids => ids.map(nr).filter(n => n != null);
    return (gs?.log || []).filter(l => (o.src === 'all' || (o.src === 'ki') === (l.source === 'ki')) && !(l.source === 'ki' && (l.conf ?? 1) < o.thr))
      .map(l => {
        const away = l.type === 'ga' || l.team === 'away';
        const type = l.type === 'ga' ? 'goal' : l.type === 'soff' ? (l.res === 'blocked' ? 'shot_blocked' : 'shot_missed')
          : Object.keys(this.MAP).find(k => this.MAP[k][0] === l.type);
        const r = { half: l.half, clockSec: l.t, type, team: away ? 'away' : 'home' };
        if (!away && l.p?.length) { r.player = nr(l.p[0]); if (l.p.length > 1) r.assists = nrs(l.p.slice(1)); }
        const on = nrs([...(l.on || []), l.g].filter(Boolean)); if (on.length) r.onIce = on;
        if (l.x != null) { r.x = l.x; r.y = l.y; }
        if (l.source === 'ki') r.confidence = l.conf ?? 1;
        if (l.note) r.note = l.note;
        r.source = l.source || 'live';
        return r;
      }).filter(r => r.type);
  },
  exportText(ev, o) {
    const evs = this.rawEvents(ev, o);
    if (o.fmt === 'csv') {
      const q = v => /[",;\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      return [this.CSV_COLS.join(','), ...evs.map(r => this.CSV_COLS.map(c => q(Array.isArray(r[c]) ? r[c].join('|') : String(r[c] ?? ''))).join(','))].join('\n') + '\n';
    }
    const v = (ev.videos || []).find(x => !App.isHl(x)), out = { format: 'gekkos-events', version: 1,
      game: { date: ev.date, opponent: ev.title.replace(/^.*?\bvs\.?\s*/i, ''), eventId: ev.id } };
    if (v) out.video = Object.assign({ url: v.url }, v.half ? { half: +v.half } : {}, { offsetSec: v.offsetSec || 0 });
    out.events = evs;
    return JSON.stringify(out, null, 2);
  },
  exportStart(ev) {
    const o = { fmt: 'json', src: 'all', thr: 0 };
    const m = App.modal('Ereignisse exportieren', `<p class="hint">${h(ev.title)} · ${App.fmtDate(ev.date)}</p>
      ${App.field('Format', `<select data-k="fmt">${App.opts([['json', 'JSON'], ['csv', 'CSV']], 'json')}</select>`)}
      ${App.field('Quelle', `<select data-k="src">${App.opts([['all', 'alle'], ['manual', 'manuell'], ['ki', 'KI']], 'all')}</select>`)}
      ${App.field('KI nur ab Konfidenz', '<input type="number" data-k="thr" step="0.05" min="0" max="1" value="0">')}
      <div class="row gap"><button class="btn primary grow" data-act="dl">Herunterladen</button><button class="btn grow" data-act="cp">Kopieren</button></div>
      <div id="xfb"></div>`, (a, d, el) => {
      const text = this.exportText(ev, o);
      if (a === 'dl') {
        App.download(`gekkos-ereignisse-${ev.date}.${o.fmt}`, text, o.fmt === 'csv' ? 'text/csv' : 'application/json'); App.toast('Heruntergeladen');
      } else if (a === 'cp') {
        const fb = () => { $('#xfb', m.root).innerHTML = '<p class="hint">Kopieren nicht möglich, Text hier markieren und kopieren:</p><textarea id="xta" rows="8" readonly style="width:100%"></textarea>'; const t = $('#xta', m.root); t.value = text; t.select(); };
        try { navigator.clipboard.writeText(text).then(() => App.toast('Kopiert'), fb); } catch (e) { fb(); }
      }
    });
    m.root.onchange = e => { const k = e.target.dataset.k; if (k) o[k] = k === 'thr' ? +e.target.value || 0 : e.target.value; };
  },
  pick: (items, st) => items.filter(e => !(st.hi && e.conf < st.thr) && !(st.dups && e.dup)),

  commit(ev, items, video) {
    const gs = App.views.live.gs(ev.id);
    items.forEach(e => { delete e.dup; gs.log.push(e); });
    gs.log.sort((a, b) => a.half - b.half || a.t - b.t);
    if (video.url && !ev.videos.some(v => v.url === video.url)) {
      ev.videos.push({ id: Store.uid(), label: video.label || 'KI-Analyse' + (video.half ? ` ${video.half}. Teil` : ''), url: video.url, half: video.half || '', offsetSec: this.num(video.offsetSec) || 0 });
    }
    Store.save(); App.toast(items.length + ' Ereignisse importiert');
    App.state.liveMode = 'live'; DB().settings.liveGame = ev.id; App.go('live');
  }
};
