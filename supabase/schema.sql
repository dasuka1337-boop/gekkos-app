-- =====================================================================
-- Gekkos Team: Supabase-Schema (Postgres)
-- Ausführen: Supabase Dashboard > SQL Editor > New query > einfügen > Run.
-- Mehrfaches Ausführen ist unproblematisch (idempotent), ausser "drop"-Befehle gibt es keine.
--
-- Konzept
--  * Jede Zeile gehört zu einem Team (team_id). Lokale App-IDs sind Text (z.B. 'k3j2h1ab9x'),
--    darum Primärschlüssel (team_id, id).
--  * updated_at wird IMMER vom Server gesetzt (Trigger) und dient als Sync-Cursor.
--  * client_updated_at ist der Zeitpunkt der Änderung auf dem Gerät. Ein Schreibzugriff mit
--    älterem client_updated_at als die gespeicherte Zeile wird ignoriert (Last-write-wins).
--  * deleted = true ist ein "Soft Delete" (damit andere Geräte das Löschen mitbekommen).
--  * RLS: Mitglieder lesen alles ihres Teams, Coach schreibt alles, Spieler nur die eigenen rsvps.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Teams und Mitglieder ----------
create table if not exists public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false
);

create table if not exists public.members (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  team_id     uuid not null references public.teams(id) on delete cascade,
  role        text not null check (role in ('coach', 'spieler')),
  player_id   text,                       -- lokale Spieler-ID (nur bei role = 'spieler')
  email       text,
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  primary key (user_id, team_id)
);

-- Einladungen: Coach erzeugt Code, Spieler löst ihn mit join_team(code) ein.
create table if not exists public.invites (
  code        text primary key,
  team_id     uuid not null references public.teams(id) on delete cascade,
  role        text not null check (role in ('coach', 'spieler')),
  player_id   text,
  expires     timestamptz not null default now() + interval '14 days',
  used_by     uuid,
  used_at     timestamptz,
  created_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false
);

-- ---------- Datentabellen (alle mit team_id, id, updated_at, deleted) ----------
create table if not exists public.players (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  name text not null default '', number int, pos text, shoots text,
  extra jsonb not null default '{}'::jsonb,   -- z.B. offizielle Verbands-Stats
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

-- Gegner-Datenbank (Schnittstelle zum separaten Gegneranalyse-Projekt, siehe Kommentar unten)
create table if not exists public.opponents (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  name text not null default '', league text, notes jsonb not null default '{}'::jsonb,
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

-- Termine (Training/Spiel), inkl. Videos (NAS-Links) als jsonb-Liste
create table if not exists public.events (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  type text not null default 'training' check (type in ('training', 'game')),
  date text not null default '', time text not null default '',
  place text not null default '', title text not null default '',
  videos jsonb not null default '[]'::jsonb,
  opponent_id text,                       -- optional: Verweis auf opponents.id
  extra jsonb not null default '{}'::jsonb,   -- Resultat, Notiz, iCal-UID
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

-- Zu-/Absagen: EINE Zeile pro Spieler und Termin (id = event_id || ':' || player_id)
create table if not exists public.rsvps (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  event_id text not null, player_id text not null,
  status text not null default 'open' check (status in ('yes', 'no', 'open')),
  reason text not null default '',
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

-- Spiel-Ereignisse: eine Zeile pro Log-Eintrag (Live-Tagging, Assistent, KI-Import).
-- data = kompletter Eintrag wie in der App: {half,t,wall,type,p,on,g,source,x,y,conf,...}
create table if not exists public.game_logs (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  event_id text not null,
  data jsonb not null default '{}'::jsonb,
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

-- Übungsbibliothek
create table if not exists public.drills (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  name text not null default '', cat text, minutes int, descr text,
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

-- Trainingsplan: eine Zeile pro Termin (id = event_id), items = geordnete Liste von drills.id
create table if not exists public.plans (
  team_id uuid not null references public.teams(id) on delete cascade,
  id text not null,
  event_id text not null,
  items jsonb not null default '[]'::jsonb,
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (team_id, id)
);

create index if not exists players_upd on public.players (team_id, updated_at);
create index if not exists opponents_upd on public.opponents (team_id, updated_at);
create index if not exists events_upd on public.events (team_id, updated_at);
create index if not exists rsvps_upd on public.rsvps (team_id, updated_at);
create index if not exists game_logs_upd on public.game_logs (team_id, updated_at);
create index if not exists drills_upd on public.drills (team_id, updated_at);
create index if not exists plans_upd on public.plans (team_id, updated_at);

-- ---------- Trigger: updated_at (Server) + Last-write-wins ----------
create or replace function public.touch_row() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) ? 'client_updated_at' then
    -- veralteter Schreibzugriff (Gerät hat älteren Stand): ignorieren
    if new.client_updated_at < old.client_updated_at then
      return null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['teams','members','invites','players','opponents','events','rsvps','game_logs','drills','plans'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before insert or update on public.%1$s for each row execute function public.touch_row()', t);
  end loop;
end $$;

-- ---------- Hilfsfunktionen für RLS (security definer, vermeiden Rekursion) ----------
create or replace function public.is_member(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.team_id = tid and m.user_id = auth.uid() and not m.deleted);
$$;

create or replace function public.is_coach(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.team_id = tid and m.user_id = auth.uid() and m.role = 'coach' and not m.deleted);
$$;

create or replace function public.my_player_id(tid uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.player_id from public.members m where m.team_id = tid and m.user_id = auth.uid() and not m.deleted limit 1;
$$;

-- ---------- Row Level Security ----------
alter table public.teams     enable row level security;
alter table public.members   enable row level security;
alter table public.invites   enable row level security;
alter table public.players   enable row level security;
alter table public.opponents enable row level security;
alter table public.events    enable row level security;
alter table public.rsvps     enable row level security;
alter table public.game_logs enable row level security;
alter table public.drills    enable row level security;
alter table public.plans     enable row level security;

-- teams: Mitglieder lesen, Coach ändert. Anlegen nur über create_team().
drop policy if exists teams_read on public.teams;
create policy teams_read on public.teams for select using (public.is_member(id));
drop policy if exists teams_write on public.teams;
create policy teams_write on public.teams for update using (public.is_coach(id)) with check (public.is_coach(id));

-- members: Mitglieder sehen die Mitglieder ihres Teams, Coach verwaltet. Beitritt nur über join_team().
drop policy if exists members_read on public.members;
create policy members_read on public.members for select using (public.is_member(team_id) or user_id = auth.uid());
drop policy if exists members_write on public.members;
create policy members_write on public.members for update using (public.is_coach(team_id)) with check (public.is_coach(team_id));
drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete using (public.is_coach(team_id));

-- invites: nur Coach (lesen, anlegen, ändern)
drop policy if exists invites_coach on public.invites;
create policy invites_coach on public.invites for all using (public.is_coach(team_id)) with check (public.is_coach(team_id));

-- Datentabellen: Mitglieder lesen, Coach schreibt alles
do $$
declare t text;
begin
  foreach t in array array['players','opponents','events','game_logs','drills','plans'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select using (public.is_member(team_id))', t);
    execute format('drop policy if exists %1$s_coach on public.%1$s', t);
    execute format('create policy %1$s_coach on public.%1$s for all using (public.is_coach(team_id)) with check (public.is_coach(team_id))', t);
  end loop;
end $$;

-- rsvps: Mitglieder lesen, Coach schreibt alles, Spieler nur die eigenen Zeilen (player_id = eigene Spieler-ID)
drop policy if exists rsvps_read on public.rsvps;
create policy rsvps_read on public.rsvps for select using (public.is_member(team_id));
drop policy if exists rsvps_coach on public.rsvps;
create policy rsvps_coach on public.rsvps for all using (public.is_coach(team_id)) with check (public.is_coach(team_id));
drop policy if exists rsvps_own_insert on public.rsvps;
create policy rsvps_own_insert on public.rsvps for insert
  with check (public.is_member(team_id) and player_id = public.my_player_id(team_id));
drop policy if exists rsvps_own_update on public.rsvps;
create policy rsvps_own_update on public.rsvps for update
  using (public.is_member(team_id) and player_id = public.my_player_id(team_id))
  with check (public.is_member(team_id) and player_id = public.my_player_id(team_id));

-- ---------- Funktionen: Team anlegen und beitreten ----------
-- Der erste Coach legt sein Team an: select create_team('Gekkos');
create or replace function public.create_team(team_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid; uid uuid := auth.uid(); mail text;
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  select email into mail from auth.users where id = uid;
  insert into public.teams (name, created_by) values (coalesce(nullif(trim(team_name), ''), 'Gekkos'), uid) returning id into tid;
  insert into public.members (user_id, team_id, role, email) values (uid, tid, 'coach', mail);
  return jsonb_build_object('team_id', tid, 'role', 'coach', 'player_id', null);
end $$;

-- Einladungscode einlösen: select join_team('ABCD-EFGH');
create or replace function public.join_team(code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv public.invites; uid uuid := auth.uid(); mail text;
begin
  if uid is null then raise exception 'Nicht angemeldet'; end if;
  select * into inv from public.invites
   where invites.code = upper(trim(join_team.code)) and not deleted and used_at is null and expires > now() for update;
  if not found then raise exception 'Einladungscode ungültig oder abgelaufen'; end if;
  select email into mail from auth.users where id = uid;
  insert into public.members (user_id, team_id, role, player_id, email)
  values (uid, inv.team_id, inv.role, inv.player_id, mail)
  on conflict (user_id, team_id) do update set role = excluded.role, player_id = excluded.player_id, deleted = false;
  update public.invites set used_by = uid, used_at = now() where invites.code = inv.code;
  return jsonb_build_object('team_id', inv.team_id, 'role', inv.role, 'player_id', inv.player_id);
end $$;

revoke all on function public.create_team(text) from public, anon;
revoke all on function public.join_team(text) from public, anon;
grant execute on function public.create_team(text) to authenticated;
grant execute on function public.join_team(text) to authenticated;

-- ---------- Realtime (optional, für spätere Live-Updates) ----------
-- alter publication supabase_realtime add table public.events, public.rsvps, public.game_logs;

-- =====================================================================
-- SCHNITTSTELLE "opponents" (Gegneranalyse)
-- Die Tabelle opponents ist der Platzhalter für ein separates Projekt (lokale KI-Videoanalyse
-- auf dem PC des Coaches). Vereinbarung:
--   id     : stabile Text-ID des Gegners (z.B. 'bern-bears'), wird in events.opponent_id verwendet
--   name   : Anzeigename;  league: z.B. 'NLB'
--   notes  : freies jsonb, vorgeschlagene Struktur
--            { "stats": {"spiele":5,"tore":21,"gegentore":14,"sog":120},
--              "shots": [{"x":0.82,"y":0.4,"result":"goal","game":"2026-12-03"}],
--              "powerplay": 0.21, "boxplay": 0.78,
--              "players": [{"nr":17,"pos":"S","tore":4}],
--              "text": "Starke 1. Linie, schwach im Boxplay" }
-- Das Analyse-Tool schreibt mit dem service_role-Key (nur lokal auf dem PC, NIE in die App) oder
-- als Coach-Login in diese Tabelle (team_id des Gekkos-Teams setzen). Die App liest die Zeilen
-- per Sync und legt sie in db.opponents ab; Termine verweisen über events.opponent_id darauf.
-- =====================================================================
