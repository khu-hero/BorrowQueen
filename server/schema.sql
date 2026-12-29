-- The online side of BorrowQueen, for Supabase (Postgres 15 or newer).
--
-- A club is one row. Nobody can reach the table: the browser only gets the functions at
-- the end, and each of them asks for the club's id and a key. There are two keys. The
-- members' key can read and ask. The desk key can change everything. Only their hashes
-- are stored, so reading the table would not reveal a working link.

create schema if not exists bq;

create table bq.clubs (
  id          uuid primary key default gen_random_uuid(),
  member_hash bytea not null,
  desk_hash   bytea not null,
  rev         integer not null default 1,
  state       jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index clubs_created_at on bq.clubs (created_at);

alter table bq.clubs enable row level security;
revoke all on schema bq from public;
revoke all on all tables in schema bq from public;

create function bq.hash(p text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(coalesce(p, ''), 'UTF8'));
$$;

/** 'desk', 'member', or null when the key does not open this club. */
create function bq.role_of(c bq.clubs, p_key text) returns text
language sql immutable set search_path = '' as $$
  select case
    when bq.hash(p_key) = (c).desk_hash then 'desk'
    when bq.hash(p_key) = (c).member_hash then 'member'
  end;
$$;

/** The browser checks the details. This only keeps out what is no club at all, or far too big. */
create function bq.is_club(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(s) = 'object'
    and s->>'version' = '2'
    and jsonb_typeof(s->'items') = 'array' and jsonb_array_length(s->'items') <= 500
    and jsonb_typeof(s->'bookings') = 'array' and jsonb_array_length(s->'bookings') <= 1000
    and length(s::text) <= 200000, false);
$$;

/** Tell open pages that something changed. The message holds a number and no club data. */
create function bq.announce() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- After a delete there is no new row. Pages then ask, and learn that the club is gone.
  perform realtime.send(jsonb_build_object('rev', coalesce(new.rev, old.rev + 1)), 'changed',
    'club:' || replace(old.id::text, '-', ''), false);
  return null;
exception when others then
  return null; -- pages also ask again by themselves, so a lost message is no reason to fail
end;
$$;

create trigger clubs_announce after update or delete on bq.clubs
for each row execute function bq.announce();

create function public.bq_create(p_state jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  desk_key   text := replace(gen_random_uuid()::text, '-', '');
  -- The desk can always work out the members' key, and nobody can go the other way.
  member_key text := left(encode(bq.hash('members of ' || desk_key), 'hex'), 32);
  new_id     uuid;
begin
  if not bq.is_club(p_state) then raise exception 'not a club' using errcode = '22023'; end if;
  if (select count(*) from bq.clubs where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many new clubs, try again later' using errcode = '53400';
  end if;
  insert into bq.clubs (member_hash, desk_hash, state)
  values (bq.hash(member_key), bq.hash(desk_key), p_state)
  returning id into new_id;
  return jsonb_build_object('id', new_id, 'member_key', member_key, 'desk_key', desk_key, 'rev', 1);
end;
$$;

create function public.bq_open(p_id uuid, p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role', bq.role_of(c, p_key), 'rev', c.rev, 'state', c.state)
  from bq.clubs c
  where c.id = p_id and bq.role_of(c, p_key) is not null;
$$;

/** Desk only. Fails softly when someone saved first, and hands back what they saved. */
create function public.bq_save(p_id uuid, p_key text, p_rev integer, p_state jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c bq.clubs;
begin
  select * into c from bq.clubs where id = p_id for update;
  if not found or bq.role_of(c, p_key) is distinct from 'desk' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not bq.is_club(p_state) then raise exception 'not a club' using errcode = '22023'; end if;
  if c.rev <> p_rev then
    return jsonb_build_object('ok', false, 'rev', c.rev, 'state', c.state);
  end if;
  update bq.clubs set state = p_state, rev = rev + 1, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'rev', c.rev + 1, 'state', p_state);
end;
$$;

/** Anyone with a link can ask. The new booking is built here, so it can only ever be a request. */
create function public.bq_ask(p_id uuid, p_key text, p_rev integer, p_booking jsonb, p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c        bq.clubs;
  who      text := trim(coalesce(p_booking->>'who', ''));
  starts   text := p_booking->>'start';
  ends     text := p_booking->>'end';
  shape    constant text := '^\d{4}-\d\d-\d\dT\d\d:\d\d$';
  lines    jsonb;
  booking  jsonb;
  next     jsonb;
begin
  select * into c from bq.clubs where id = p_id for update;
  if not found or bq.role_of(c, p_key) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if c.rev <> p_rev then
    return jsonb_build_object('ok', false, 'rev', c.rev, 'state', c.state);
  end if;

  if who = '' or length(who) > 80 or length(coalesce(p_token, '')) < 20
     or coalesce(starts !~ shape, true) or coalesce(ends !~ shape, true)
     or jsonb_typeof(p_booking->'lines') is distinct from 'array' then
    raise exception 'not a request' using errcode = '22023';
  end if;
  if ends::timestamp <= starts::timestamp
     or ends::timestamp - starts::timestamp > make_interval(days => coalesce((c.state->>'maxDays')::integer, 14)) then
    raise exception 'not a valid time' using errcode = '22023';
  end if;
  -- Only kinds that the club has, and never more than it owns.
  select jsonb_agg(jsonb_build_object('kind', l.kind, 'count', l.count)) into lines
  from jsonb_to_recordset(p_booking->'lines') as l(kind text, count integer)
  where l.count between 1 and (
    select count(*) from jsonb_array_elements(c.state->'items') i where i->>'kind' = l.kind);
  if lines is null or jsonb_array_length(lines) <> jsonb_array_length(p_booking->'lines') then
    raise exception 'not a request' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(c.state->'bookings') b where b->>'status' = 'asked') >= 200 then
    raise exception 'too many requests are waiting' using errcode = '53400';
  end if;

  booking := jsonb_build_object(
    'id', 'b-' || replace(gen_random_uuid()::text, '-', ''),
    'who', who, 'purpose', left(trim(coalesce(p_booking->>'purpose', '')), 200),
    'start', starts, 'end', ends, 'lines', lines,
    'status', 'asked', 'given', '[]'::jsonb, 'back', '[]'::jsonb,
    'lock', encode(bq.hash(p_token), 'hex'));
  next := jsonb_set(c.state, '{bookings}', (c.state->'bookings') || jsonb_build_array(booking));
  if not bq.is_club(next) then raise exception 'the club is full' using errcode = '53400'; end if;
  update bq.clubs set state = next, rev = rev + 1, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'rev', c.rev + 1, 'state', next, 'booking', booking->>'id');
end;
$$;

/** Take back your own request. The token was made on the phone that asked. */
create function public.bq_cancel(p_id uuid, p_key text, p_booking text, p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  c    bq.clubs;
  next jsonb;
begin
  select * into c from bq.clubs where id = p_id for update;
  if not found or bq.role_of(c, p_key) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(b order by n), '[]'::jsonb) into next
  from jsonb_array_elements(c.state->'bookings') with ordinality as t(b, n)
  where not (b->>'id' = p_booking and b->>'status' in ('asked', 'approved')
             and b->>'lock' = encode(bq.hash(p_token), 'hex')) is true;
  if jsonb_array_length(next) = jsonb_array_length(c.state->'bookings') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  next := jsonb_set(c.state, '{bookings}', next);
  update bq.clubs set state = next, rev = rev + 1, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'rev', c.rev + 1, 'state', next);
end;
$$;

/** Desk only. Removes the club and every name in it from the server. */
create function public.bq_delete(p_id uuid, p_key text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  c bq.clubs;
begin
  select * into c from bq.clubs where id = p_id for update;
  if not found or bq.role_of(c, p_key) is distinct from 'desk' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from bq.clubs where id = p_id;
  return true;
end;
$$;

/** A tiny read that shows the database is awake. */
create function public.bq_ping() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from bq.clubs) or true;
$$;

revoke all on all functions in schema bq from public;
revoke all on function public.bq_create(jsonb), public.bq_open(uuid, text), public.bq_save(uuid, text, integer, jsonb),
  public.bq_ask(uuid, text, integer, jsonb, text), public.bq_cancel(uuid, text, text, text),
  public.bq_delete(uuid, text), public.bq_ping() from public, authenticated; -- nobody signs in here
grant execute on function public.bq_create(jsonb), public.bq_open(uuid, text), public.bq_save(uuid, text, integer, jsonb),
  public.bq_ask(uuid, text, integer, jsonb, text), public.bq_cancel(uuid, text, text, text),
  public.bq_delete(uuid, text), public.bq_ping() to anon;
