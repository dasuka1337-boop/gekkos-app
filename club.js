/* Vereinsdaten (Gekkos Gerlafingen 2026) und Spielplan-Import (.ics). */
const Club = {
  /* Lädt data/*.json und ersetzt Demo-Daten (Übungen bleiben). Liefert Kurzinfo. */
  async load() {
    const get = async f => { const r = await fetch('data/' + f, { cache: 'no-cache' }); if (!r.ok) throw new Error(f + ': HTTP ' + r.status); return r.json(); };
    const [kader, gdb] = await Promise.all([get('kader-2026.json'), get('gegner-db.json')]);
    const d = Opp.parse(JSON.stringify(gdb)), db = DB(), team = kader.team || 'Gekkos Gerlafingen';
    const idx = Object.fromEntries(kader.spalten.map((k, i) => [k, i]));
    db.settings.team = team; db.settings.role = 'coach'; db.settings.liveGame = null;
    db.players = kader.spieler.map(r => ({ id: Store.uid(), name: r[idx.name], number: '', pos: '?', shoots: '',
      official: { '2026': { gp: r[idx.spiele], g: r[idx.tore], a: r[idx.assists], pts: r[idx.punkte] } } }));
    db.games = {};
    db.events = d.spiele.filter(s => s.saison === '2026' || String(s.date).startsWith('2026')).map(s => {
      const t = d.teams.find(t => t.id === s.gegnerId), name = t ? t.name : s.gegnerId;
      const e = { id: Store.uid(), type: 'game', date: s.date, time: '', place: '', title: `${s.heim ? 'Heimspiel' : 'Auswärts'} vs. ${name}`,
        note: [s.phase, s.entscheid].filter(Boolean).join(' · '), rsvp: {}, plan: [], videos: [], opponentId: s.gegnerId,
        result: { gekkos: +s.toreGekkos, gegner: +s.toreGegner } };
      s.appEventId = e.id; return e;
    });
    Opp.apply(d);
    return { players: db.players.length, games: db.events.length };
  },

  /* Resultat-Badge für vergangene Spiele, z.B. "3:4 N" */
  badge(e) {
    const r = e.result; if (!r) return '';
    const k = r.gekkos > r.gegner ? ['S', 'yes'] : r.gekkos < r.gegner ? ['N', 'no'] : ['U', 'open'];
    return `<b class="${k[1]}" style="margin-left:6px">${r.gekkos}:${r.gegner} ${k[0]}</b>`;
  },

  /* ---------- iCal ---------- */
  parseIcs(text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const unesc = s => s.replace(/\\([nN,;\\])/g, (m, c) => c === 'n' || c === 'N' ? ' ' : c).trim();
    const out = []; let cur = null;
    for (const ln of lines) {
      if (ln === 'BEGIN:VEVENT') { cur = {}; continue; }
      if (ln === 'END:VEVENT') { if (cur) out.push(cur); cur = null; continue; }
      if (!cur) continue;
      const i = ln.indexOf(':'); if (i < 0) continue;
      const [name, ...params] = ln.slice(0, i).split(';'), val = ln.slice(i + 1), N = name.toUpperCase();
      if (N === 'DTSTART') {
        const m = val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?(Z?)/); if (!m) continue;
        let date = `${m[1]}-${m[2]}-${m[3]}`, time = m[4] ? `${m[4]}:${m[5]}` : '';
        if (m[6] && m[4]) { const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); date = Store.isoDate(d); time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
        cur.date = date; cur.time = time;
      } else if (N === 'SUMMARY') cur.title = unesc(val);
      else if (N === 'LOCATION') cur.place = unesc(val);
      else if (N === 'UID') cur.uid = val.trim();
    }
    return out.filter(x => x.date && x.title);
  },
  /* Plan: Liste {ev (bestehend|null), data, st: 'neu'|'upd'|'same'} */
  plan(items) {
    const evs = DB().events.filter(e => e.type === 'game');
    return items.map(x => {
      const ev = evs.find(e => e.icalUid && e.icalUid === x.uid) || evs.find(e => !e.icalUid && e.date === x.date && e.title === x.title);
      const same = ev && ev.date === x.date && ev.title === x.title && (ev.place || '') === (x.place || '') && (!x.time || ev.time === x.time);
      return { ev, x, st: !ev ? 'neu' : same ? 'same' : 'upd' };
    });
  },
  start(text) {
    let items;
    try { items = this.parseIcs(text); } catch (e) { items = []; }
    if (!items.length) return App.modal('Import fehlgeschlagen', '<p>Keine Spiele (VEVENT) in der Datei gefunden.</p><button class="btn primary wide" data-act="close">OK</button>');
    const pl = this.plan(items), n = k => pl.filter(p => p.st === k).length;
    const row = (k, v) => `<div class="kirow"><span>${k}</span><b>${v}</b></div>`;
    App.modal('Spielplan importieren', `${row('Neu', n('neu'))}${row('Aktualisiert', n('upd'))}${row('Unverändert', n('same'))}
      ${pl.slice(0, 8).map(p => `<div class="kirow"><span>${App.fmtDate(p.x.date)} ${h(p.x.time)}</span><span class="grow" style="text-align:right">${h(p.x.title)}</span></div>`).join('')}
      <button class="btn primary wide" data-act="go" ${n('neu') + n('upd') ? '' : 'disabled'}>Übernehmen</button>`, (a, ds, el, close) => {
      if (a !== 'go') return;
      const db = DB();
      pl.forEach(({ ev, x, st }) => {
        let e = ev;
        if (!e) { e = { id: Store.uid(), type: 'game', time: '', place: '', rsvp: {}, plan: [], videos: [] }; db.events.push(e); }
        if (x.uid) e.icalUid = x.uid;
        if (st === 'same') return;
        Object.assign(e, { date: x.date, title: x.title, place: x.place || e.place || '' });
        if (x.time) e.time = x.time;
        Opp.match({ events: [e] }, db.opponents || [], db.opponentGames || []);
      });
      Store.save(); close(); App.toast(`${n('neu')} neu, ${n('upd')} aktualisiert`); App.render();
    });
  }
};
