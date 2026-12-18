-- =============================================================================
-- Bestelshop en facturatie voor partners
--
-- Een partner betaalt niet direct. Eén keer per maand of kwartaal tellen wij
-- per partner de tickets en de bestelde spullen, en maken daar een factuur van.
--
-- - Prijslijst (shop_items): wat een partner kan bestellen, zoals een hele
--   nieuwe tas, een losse puzzel of spelboekjes, met prijs excl. btw. Alleen
--   het platform beheert hem; partners zien de actieve artikelen.
-- - Bestellingen (shop_orders + shop_order_lines): een partner bestelt via
--   place_shop_order, met per regel een aantal en een opmerking ("deze puzzels
--   in de tas"). Prijs en btw worden bij het bestellen vastgelegd, zodat een
--   latere prijswijziging oude bestellingen niet verandert. Wij zien nieuwe
--   bestellingen onder Bestellingen en zetten de status (in behandeling,
--   verstuurd, geannuleerd). Een partner kan een nieuwe bestelling zelf nog
--   annuleren.
-- - Ticketregistratie (ticket_ledger): elk ticket van een partner komt bij het
--   aanmaken in een eigen lijst die blijft staan als het ticket later wordt
--   verwijderd of geanonimiseerd. Testtickets tellen niet. Wij kunnen een
--   ticket los "niet factureren".
-- - Factuurgegevens (partner_billing): het factuuradres vult de partner zelf
--   in (of wij); de ticketprijs spreken wij af en zetten alleen wij.
-- - billing_overview en billing_detail geven per periode de aantallen en
--   regels voor het overzicht en de conceptfactuur.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Prijslijst
-- -----------------------------------------------------------------------------

create table public.shop_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 1000),
  -- tas, puzzel, spelboekje of iets anders
  kind text not null default 'other' check (kind in ('bag', 'puzzle', 'booklet', 'other')),
  price_cents integer not null default 0 check (price_cents between 0 and 100000000),
  vat_rate numeric(5, 2) not null default 21 check (vat_rate between 0 and 100),
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.shop_items enable row level security;
create policy shop_items_select on public.shop_items for select to authenticated
  using (active or public.is_platform_admin());
create policy shop_items_write on public.shop_items for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select, insert, update, delete on public.shop_items to authenticated;

-- -----------------------------------------------------------------------------
-- Bestellingen
-- -----------------------------------------------------------------------------

create type public.shop_order_status as enum ('new', 'in_progress', 'sent', 'cancelled');

create sequence public.shop_order_number start 1001;

create table public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique default nextval('public.shop_order_number'),
  org_id uuid not null references public.organizations (id) on delete cascade,
  status public.shop_order_status not null default 'new',
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_by_email text,
  status_changed_at timestamptz,
  status_changed_by uuid references auth.users (id) on delete set null
);
alter sequence public.shop_order_number owned by public.shop_orders.number;
create index shop_orders_org on public.shop_orders (org_id, created_at);
create index shop_orders_new on public.shop_orders (created_at) where status = 'new';

create table public.shop_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders (id) on delete cascade,
  item_id uuid references public.shop_items (id) on delete set null,
  -- Vastgelegd bij het bestellen.
  name text not null,
  kind text not null,
  quantity integer not null check (quantity between 1 and 1000),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  vat_rate numeric(5, 2) not null,
  note text check (note is null or length(note) <= 500),
  position integer not null default 0
);
create index shop_order_lines_order on public.shop_order_lines (order_id);

alter table public.shop_orders enable row level security;
alter table public.shop_order_lines enable row level security;
create policy shop_orders_select on public.shop_orders for select to authenticated
  using (public.is_member(org_id) or public.is_platform_admin());
create policy shop_order_lines_select on public.shop_order_lines for select to authenticated
  using (exists (
    select 1 from public.shop_orders o
    where o.id = order_id and (public.is_member(o.org_id) or public.is_platform_admin())
  ));
-- Schrijven alleen via de functies hieronder.
revoke all on public.shop_orders, public.shop_order_lines from anon, authenticated;
grant select on public.shop_orders, public.shop_order_lines to authenticated;

-- Bestelling plaatsen. p_lines: [{"item": "<uuid>", "quantity": 2, "note": "…"}].
create function public.place_shop_order(p_org uuid, p_lines jsonb, p_note text default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_order public.shop_orders;
  v_line jsonb;
  v_item public.shop_items;
  v_qty integer;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_pos integer := 0;
begin
  if not public.is_member(p_org, array['owner', 'admin', 'editor']::public.member_role[]) then
    raise exception 'alleen partners kunnen bestellen' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations where id = p_org and is_platform) then
    raise exception 'het platform bestelt niet bij zichzelf' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'kies minstens één artikel' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 50 then
    raise exception 'hooguit 50 regels per bestelling' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 1000 then
    raise exception 'opmerking mag hooguit 1000 tekens zijn' using errcode = '22023';
  end if;

  insert into public.shop_orders (org_id, note, created_by, created_by_email)
  values (p_org, v_note, auth.uid(), (select email from auth.users where id = auth.uid()))
  returning * into v_order;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_item from public.shop_items
    where id = case when (v_line ->> 'item') ~* '^[0-9a-f-]{36}$' then (v_line ->> 'item')::uuid end and active;
    if v_item.id is null then
      raise exception 'onbekend artikel' using errcode = 'P0002';
    end if;
    v_qty := case when jsonb_typeof(v_line -> 'quantity') = 'number' then (v_line ->> 'quantity')::numeric::integer end;
    if v_qty is null or v_qty < 1 or v_qty > 1000 then
      raise exception 'aantal moet tussen 1 en 1000 liggen' using errcode = '22023';
    end if;
    if length(coalesce(v_line ->> 'note', '')) > 500 then
      raise exception 'opmerking bij een artikel mag hooguit 500 tekens zijn' using errcode = '22023';
    end if;
    v_pos := v_pos + 1;
    insert into public.shop_order_lines (order_id, item_id, name, kind, quantity, unit_price_cents, vat_rate, note, position)
    values (v_order.id, v_item.id, v_item.name, v_item.kind, v_qty, v_item.price_cents, v_item.vat_rate,
            nullif(trim(coalesce(v_line ->> 'note', '')), ''), v_pos);
  end loop;

  return jsonb_build_object('id', v_order.id, 'number', v_order.number);
end;
$$;
revoke execute on function public.place_shop_order(uuid, jsonb, text) from public, anon;
grant execute on function public.place_shop_order(uuid, jsonb, text) to authenticated;

-- Status zetten. Het platform mag alles; de partner mag een nieuwe bestelling annuleren.
create function public.set_shop_order_status(p_order uuid, p_status public.shop_order_status)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_order public.shop_orders;
begin
  select * into v_order from public.shop_orders where id = p_order;
  if v_order.id is null then
    raise exception 'onbekende bestelling' using errcode = 'P0002';
  end if;
  if not public.is_platform_admin() then
    if not (public.is_member(v_order.org_id, array['owner', 'admin', 'editor']::public.member_role[])
            and v_order.status = 'new' and p_status = 'cancelled') then
      raise exception 'alleen een nieuwe bestelling kun je zelf nog annuleren' using errcode = '42501';
    end if;
  end if;
  update public.shop_orders
  set status = p_status, status_changed_at = now(), status_changed_by = auth.uid()
  where id = p_order;
end;
$$;
revoke execute on function public.set_shop_order_status(uuid, public.shop_order_status) from public, anon;
grant execute on function public.set_shop_order_status(uuid, public.shop_order_status) to authenticated;

-- -----------------------------------------------------------------------------
-- Ticketregistratie
-- -----------------------------------------------------------------------------

create table public.ticket_ledger (
  id uuid primary key default gen_random_uuid(),
  -- Het ticket zelf; leeg als het later is verwijderd.
  session_id uuid unique references public.sessions (id) on delete set null,
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  game_name text not null,
  created_at timestamptz not null,
  test_mode boolean not null default false,
  max_teams integer,
  teams integer not null default 0,
  deleted_at timestamptz,
  -- Door ons uitgezet: dit ticket niet factureren.
  excluded boolean not null default false
);
create index ticket_ledger_org on public.ticket_ledger (org_id, created_at);
alter table public.ticket_ledger enable row level security;
create policy ticket_ledger_select on public.ticket_ledger for select to authenticated
  using (public.is_member(org_id) or public.is_platform_admin());
revoke all on public.ticket_ledger from anon, authenticated;
grant select on public.ticket_ledger to authenticated;

-- Naam van het spel van een ticket, voor op de factuur.
create function public.session_game_name(p_version uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    nullif(case jsonb_typeof(g.settings -> 'name')
      when 'string' then g.settings ->> 'name'
      when 'object' then coalesce(g.settings -> 'name' ->> 'nl', g.settings -> 'name' ->> 'en',
                                  (select value from jsonb_each_text(g.settings -> 'name') limit 1))
    end, ''),
    g.slug)
  from public.game_versions v join public.games g on g.id = v.game_id
  where v.id = p_version
$$;

create function public.sessions_ledger()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.organizations where id = coalesce(new.org_id, old.org_id) and is_platform) then
    return case when tg_op = 'DELETE' then old end;
  end if;
  if tg_op = 'INSERT' then
    insert into public.ticket_ledger (session_id, org_id, name, game_name, created_at, test_mode, max_teams)
    values (new.id, new.org_id, new.name, coalesce(public.session_game_name(new.game_version_id), ''),
            new.created_at, new.test_mode, new.max_teams)
    on conflict (session_id) do nothing;
  elsif tg_op = 'UPDATE' then
    update public.ticket_ledger
    set name = new.name, test_mode = new.test_mode, max_teams = new.max_teams
    where session_id = new.id;
  else
    -- Vóór het verwijderen: daarna staat session_id al op leeg.
    update public.ticket_ledger set deleted_at = now() where session_id = old.id;
    return old;
  end if;
  return null;
end;
$$;
create trigger sessions_ledger after insert or update of name, test_mode, max_teams on public.sessions
  for each row execute function public.sessions_ledger();
create trigger sessions_ledger_delete before delete on public.sessions
  for each row execute function public.sessions_ledger();

-- Aantal teams dat meedeed (het hoogste aantal; verwijderde teams tellen mee).
create function public.teams_ledger()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.ticket_ledger
  set teams = greatest(teams, (select count(*) from public.teams where session_id = new.session_id))
  where session_id = new.session_id;
  return null;
end;
$$;
create trigger teams_ledger after insert on public.teams
  for each row execute function public.teams_ledger();

revoke execute on function public.sessions_ledger(), public.teams_ledger(), public.session_game_name(uuid)
  from public, anon, authenticated;

-- Bestaande tickets van partners alvast in de lijst.
insert into public.ticket_ledger (session_id, org_id, name, game_name, created_at, test_mode, max_teams, teams)
select s.id, s.org_id, s.name, coalesce(public.session_game_name(s.game_version_id), ''), s.created_at, s.test_mode,
       s.max_teams, (select count(*)::integer from public.teams t where t.session_id = s.id)
from public.sessions s join public.organizations o on o.id = s.org_id
where not o.is_platform
on conflict (session_id) do nothing;

-- Een ticket wel of niet factureren (alleen het platform).
create function public.set_ticket_excluded(p_ticket uuid, p_excluded boolean)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'alleen het platform' using errcode = '42501';
  end if;
  update public.ticket_ledger set excluded = coalesce(p_excluded, false) where id = p_ticket;
  if not found then
    raise exception 'onbekend ticket' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_ticket_excluded(uuid, boolean) from public, anon;
grant execute on function public.set_ticket_excluded(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- Factuurgegevens per partner
-- -----------------------------------------------------------------------------

create table public.partner_billing (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  -- Factuuradres (partner of platform)
  company text check (company is null or length(company) <= 120),
  attention text check (attention is null or length(attention) <= 120),
  address text check (address is null or length(address) <= 200),
  postcode text check (postcode is null or length(postcode) <= 20),
  city text check (city is null or length(city) <= 80),
  country text check (country is null or length(country) <= 80),
  vat_number text check (vat_number is null or length(vat_number) <= 40),
  email text check (email is null or length(email) <= 200),
  reference text check (reference is null or length(reference) <= 120),
  -- Afspraak (alleen platform): prijs per ticket excl. btw.
  ticket_price_cents integer check (ticket_price_cents is null or ticket_price_cents between 0 and 100000000),
  ticket_vat_rate numeric(5, 2) not null default 21 check (ticket_vat_rate between 0 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.partner_billing enable row level security;
create policy partner_billing_select on public.partner_billing for select to authenticated
  using (public.is_member(org_id) or public.is_platform_admin());
revoke all on public.partner_billing from anon, authenticated;
grant select on public.partner_billing to authenticated;

-- Factuuradres opslaan: beheerders van de partner of het platform.
create function public.save_billing_address(p_org uuid, p_address jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  f text;
  v jsonb := coalesce(p_address, '{}'::jsonb);
  limits constant jsonb := '{"company":120,"attention":120,"address":200,"postcode":20,"city":80,"country":80,"vat_number":40,"email":200,"reference":120}';
begin
  if not (public.is_platform_admin()
          or public.is_member(p_org, array['owner', 'admin', 'editor']::public.member_role[])) then
    raise exception 'geen toegang tot deze factuurgegevens' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations where id = p_org and is_platform) then
    raise exception 'alleen voor partners' using errcode = '22023';
  end if;
  for f in select jsonb_object_keys(limits) loop
    if length(trim(coalesce(v ->> f, ''))) > (limits ->> f)::integer then
      raise exception '% is te lang', f using errcode = '22023';
    end if;
  end loop;
  insert into public.partner_billing (org_id, company, attention, address, postcode, city, country, vat_number, email, reference, updated_by)
  values (p_org,
    nullif(trim(v ->> 'company'), ''), nullif(trim(v ->> 'attention'), ''), nullif(trim(v ->> 'address'), ''),
    nullif(trim(v ->> 'postcode'), ''), nullif(trim(v ->> 'city'), ''), nullif(trim(v ->> 'country'), ''),
    nullif(trim(v ->> 'vat_number'), ''), nullif(trim(v ->> 'email'), ''), nullif(trim(v ->> 'reference'), ''),
    auth.uid())
  on conflict (org_id) do update set
    company = excluded.company, attention = excluded.attention, address = excluded.address,
    postcode = excluded.postcode, city = excluded.city, country = excluded.country,
    vat_number = excluded.vat_number, email = excluded.email, reference = excluded.reference,
    updated_at = now(), updated_by = excluded.updated_by;
end;
$$;
revoke execute on function public.save_billing_address(uuid, jsonb) from public, anon;
grant execute on function public.save_billing_address(uuid, jsonb) to authenticated;

-- Ticketprijs van een partner (alleen het platform). Leeg = nog niet afgesproken.
create function public.set_ticket_price(p_org uuid, p_price_cents integer, p_vat_rate numeric default 21)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'alleen het platform zet de ticketprijs' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations where id = p_org and is_platform) then
    raise exception 'alleen voor partners' using errcode = '22023';
  end if;
  if p_price_cents is not null and (p_price_cents < 0 or p_price_cents > 100000000) then
    raise exception 'ongeldige prijs' using errcode = '22023';
  end if;
  if p_vat_rate is null or p_vat_rate < 0 or p_vat_rate > 100 then
    raise exception 'ongeldig btw-percentage' using errcode = '22023';
  end if;
  insert into public.partner_billing (org_id, ticket_price_cents, ticket_vat_rate, updated_by)
  values (p_org, p_price_cents, p_vat_rate, auth.uid())
  on conflict (org_id) do update set
    ticket_price_cents = excluded.ticket_price_cents, ticket_vat_rate = excluded.ticket_vat_rate,
    updated_at = now(), updated_by = excluded.updated_by;
end;
$$;
revoke execute on function public.set_ticket_price(uuid, integer, numeric) from public, anon;
grant execute on function public.set_ticket_price(uuid, integer, numeric) to authenticated;

-- -----------------------------------------------------------------------------
-- Overzicht per periode [p_from, p_to)
-- -----------------------------------------------------------------------------

-- Per partner: tickets, teams, bestelde artikelen en bedragen excl. btw.
create function public.billing_overview(p_from timestamptz, p_to timestamptz)
returns table (
  org_id uuid, name text, tickets integer, teams integer, ticket_price_cents integer,
  orders integer, items integer, items_cents bigint, address_complete boolean
)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.name,
    coalesce(t.tickets, 0), coalesce(t.teams, 0), b.ticket_price_cents,
    coalesce(s.orders, 0), coalesce(s.items, 0), coalesce(s.cents, 0),
    (b.company is not null and b.address is not null and b.city is not null)
  from public.organizations o
  left join public.partner_billing b on b.org_id = o.id
  left join lateral (
    select count(*)::integer as tickets, sum(l.teams)::integer as teams
    from public.ticket_ledger l
    where l.org_id = o.id and not l.test_mode and not l.excluded
      and l.created_at >= p_from and l.created_at < p_to
  ) t on true
  left join lateral (
    select count(distinct so.id)::integer as orders, sum(sl.quantity)::integer as items,
           sum(sl.quantity::bigint * sl.unit_price_cents) as cents
    from public.shop_orders so join public.shop_order_lines sl on sl.order_id = so.id
    where so.org_id = o.id and so.status <> 'cancelled'
      and so.created_at >= p_from and so.created_at < p_to
  ) s on true
  where not o.is_platform and public.is_platform_admin()
  order by o.name
$$;
revoke execute on function public.billing_overview(timestamptz, timestamptz) from public, anon;
grant execute on function public.billing_overview(timestamptz, timestamptz) to authenticated;

-- Alles voor de conceptfactuur van één partner: adres, ticketprijs, tickets en bestelregels.
create function public.billing_detail(p_org uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_platform_admin() or public.is_member(p_org, array['owner', 'admin', 'editor']::public.member_role[])) then
    raise exception 'geen toegang' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'partner', (select name from public.organizations where id = p_org),
    'billing', (select to_jsonb(b) - 'updated_by' from public.partner_billing b where b.org_id = p_org),
    'tickets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'name', l.name, 'game', l.game_name, 'created_at', l.created_at,
        'teams', l.teams, 'max_teams', l.max_teams, 'deleted', l.deleted_at is not null, 'excluded', l.excluded)
        order by l.created_at)
      from public.ticket_ledger l
      where l.org_id = p_org and not l.test_mode and l.created_at >= p_from and l.created_at < p_to
    ), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'order', so.number, 'date', so.created_at, 'status', so.status, 'name', sl.name, 'kind', sl.kind,
        'quantity', sl.quantity, 'unit_price_cents', sl.unit_price_cents, 'vat_rate', sl.vat_rate, 'note', sl.note)
        order by so.created_at, sl.position)
      from public.shop_orders so join public.shop_order_lines sl on sl.order_id = so.id
      where so.org_id = p_org and so.status <> 'cancelled' and so.created_at >= p_from and so.created_at < p_to
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.billing_detail(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.billing_detail(uuid, timestamptz, timestamptz) to authenticated;
