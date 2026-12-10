/* Training: Übungsbibliothek und Trainingsplan pro Termin */
App.CATS = ['Technik', 'Taktik', 'Powerplay/Boxplay', 'Kondition', 'Goalie', 'Spielform'];

App.views.training = {
  ex: id => DB().exercises.find(e => e.id === id),
  render() {
    const sub = App.state.sub || 'plan';
    return `<div class="toolbar"><div class="seg"><button class="${sub === 'plan' ? 'on' : ''}" data-act="sub" data-v="plan">Plan</button><button class="${sub === 'lib' ? 'on' : ''}" data-act="sub" data-v="lib">Übungen</button></div></div>`
      + (sub === 'plan' ? this.plan() : this.lib());
  },
  plan() {
    const today = Store.addDays(0);
    const evs = DB().events.filter(e => e.type === 'training').sort((a, b) => a.date.localeCompare(b.date));
    const up = evs.filter(e => e.date >= today), past = evs.filter(e => e.date < today).reverse();
    if (!evs.length) return '<p class="empty">Keine Trainings vorhanden.</p>';
    const sel = evs.find(e => e.id === App.state.planEvent) || up[0] || past[0];
    App.state.planEvent = sel.id;
    const total = sel.plan.reduce((s, id) => s + (this.ex(id)?.min || 0), 0);
    const [hh, mm] = sel.time.split(':').map(Number); let t = hh * 60 + mm;
    const hm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const items = sel.plan.map((id, i) => {
      const x = this.ex(id); if (!x) return ''; const st = t; t += x.min;
      return `<div class="ex"><span class="idx">${i + 1}</span><div class="grow"><b>${h(x.name)}</b><div class="sub">${hm(st)} · ${x.min} Min · ${h(x.cat)}</div><div class="desc">${h(x.desc)}</div></div>
        ${App.isCoach() ? `<div class="mv"><button class="icon-btn" data-act="up" data-i="${i}" aria-label="Nach oben">▲</button><button class="icon-btn" data-act="down" data-i="${i}" aria-label="Nach unten">▼</button><button class="icon-btn" data-act="rm" data-i="${i}" aria-label="Entfernen">✕</button></div>` : ''}</div>`;
    }).join('');
    return `<select data-chg="event" aria-label="Training wählen">${[...up, ...past].map(e => `<option value="${e.id}" ${e.id === sel.id ? 'selected' : ''}>${App.fmtDate(e.date)} ${h(e.time)} ${h(e.title)}</option>`).join('')}</select>
      <div class="panel"><b>Total ${total} Min</b> · ${sel.plan.length} Übungen · Ende ca. ${hm(hh * 60 + mm + total)}</div>
      ${items || '<p class="empty">Noch kein Plan für dieses Training.</p>'}
      ${App.isCoach() ? '<button class="btn primary wide" data-act="add">+ Übung hinzufügen</button>' : ''}`;
  },
  lib() {
    const f = App.state.cat || '';
    const list = DB().exercises.filter(e => !f || e.cat === f);
    return `<div class="toolbar"><select data-chg="cat" aria-label="Kategorie"><option value="">Alle Kategorien</option>${App.CATS.map(c => `<option ${c === f ? 'selected' : ''}>${c}</option>`).join('')}</select>
      ${App.isCoach() ? '<button class="btn primary" data-act="newex">+ Übung</button>' : ''}</div>
      ${list.map(x => `<${App.isCoach() ? 'button' : 'div'} class="ex" ${App.isCoach() ? `data-act="editex" data-id="${x.id}"` : ''}><div class="grow"><b>${h(x.name)}</b><div class="sub">${h(x.cat)} · ${x.min} Min</div><div class="desc">${h(x.desc)}</div></div></${App.isCoach() ? 'button' : 'div'}>`).join('') || '<p class="empty">Keine Übungen.</p>'}`;
  },
  click(act, ds) {
    const st = App.state, ev = DB().events.find(e => e.id === st.planEvent), save = () => { Store.save(); App.render(); };
    if (act === 'sub') { st.sub = ds.v; App.render(); }
    else if (act === 'up' || act === 'down') {
      const i = +ds.i, j = act === 'up' ? i - 1 : i + 1;
      if (j >= 0 && j < ev.plan.length) { [ev.plan[i], ev.plan[j]] = [ev.plan[j], ev.plan[i]]; save(); }
    } else if (act === 'rm') { ev.plan.splice(+ds.i, 1); save(); }
    else if (act === 'add') {
      App.modal('Übung hinzufügen', DB().exercises.map(x => `<button class="ex" data-act="pickex" data-id="${x.id}"><div class="grow"><b>${h(x.name)}</b><div class="sub">${h(x.cat)} · ${x.min} Min</div></div></button>`).join(''),
        (a, d, el, close) => { if (a === 'pickex') { ev.plan.push(d.id); Store.save(); close(); App.render(); } });
    } else if (act === 'newex') this.editEx(null);
    else if (act === 'editex') this.editEx(this.ex(ds.id));
  },
  change(name, ds, el) {
    if (name === 'event') App.state.planEvent = el.value; else if (name === 'cat') App.state.cat = el.value;
    App.render();
  },
  editEx(x) {
    const isNew = !x; x = x || { name: '', cat: 'Technik', min: 10, desc: '' };
    App.form(isNew ? 'Neue Übung' : 'Übung bearbeiten', `
      ${App.field('Name', `<input name="name" required value="${h(x.name)}">`)}
      <div class="row gap">${App.field('Kategorie', `<select name="cat">${App.opts(App.CATS.map(c => [c, c]), x.cat)}</select>`)}${App.field('Minuten', `<input type="number" name="min" min="1" max="90" value="${x.min}">`)}</div>
      ${App.field('Beschreibung', `<textarea name="desc" rows="4">${h(x.desc)}</textarea>`)}`,
      v => { v.min = +v.min || 10; if (isNew) { x = { id: Store.uid() }; DB().exercises.push(x); } Object.assign(x, v); },
      isNew ? null : () => { DB().exercises = DB().exercises.filter(e => e.id !== x.id); DB().events.forEach(e => e.plan = e.plan.filter(id => id !== x.id)); Store.save(); });
  }
};
