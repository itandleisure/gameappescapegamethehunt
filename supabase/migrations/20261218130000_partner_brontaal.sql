-- =============================================================================
-- Brontaal per partner
--
-- Een partner schrijft zijn eigen teksten in één taal (Nederlands, Engels of
-- Duits) en kopieert die met de vertaalknop naar de andere talen van het spel.
-- Die taal staat bij de partner (organizations.source_language) en zetten wij
-- in het beheer bij Partners. In het partnerspel staat de brontaal als eerste
-- taal in de opdrachteditor en vertaalt de knop vanuit die taal.
-- =============================================================================

alter table public.organizations
  add column source_language text not null default 'nl'
  constraint organizations_source_language check (source_language ~ '^[a-z]{2}$');
comment on column public.organizations.source_language is
  'Taal waarin een partner zijn teksten schrijft en van waaruit hij naar de andere talen vertaalt.';

-- Brontaal van een partner instellen (alleen het platform).
create function public.set_partner_source_language(p_org uuid, p_lang text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'alleen het platform kan partners wijzigen' using errcode = '42501';
  end if;
  if p_lang is null or p_lang not in ('nl', 'en', 'de') then
    raise exception 'brontaal moet nl, en of de zijn' using errcode = '22023';
  end if;
  update public.organizations set source_language = p_lang where id = p_org and not is_platform;
  if not found then
    raise exception 'onbekende partner' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_partner_source_language(uuid, text) from public, anon;
grant execute on function public.set_partner_source_language(uuid, text) to authenticated;

-- Brontaal van het partnerspel in de keten van dit spel (null: geen partnerspel).
-- Voor de partner zelf en voor ons, ook al zijn wij geen lid van de partner.
create function public.game_source_language(p_game uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select o.source_language
    from public.organizations o
   where public.can_view_game(p_game)
     and o.id = public.game_org(public.chain_game(p_game, 'partner'))
$$;
revoke execute on function public.game_source_language(uuid) from public, anon;
grant execute on function public.game_source_language(uuid) to authenticated;

-- Partners voor het overzicht, nu met brontaal.
drop function public.partner_orgs();
create function public.partner_orgs()
returns table (
  id uuid, name text, created_at timestamptz, owner_email text, accepted boolean,
  member_count integer, description text, source_language text
)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.name, o.created_at, i.email, i.accepted_at is not null,
    (select count(*)::integer from public.memberships m where m.org_id = o.id),
    n.note, o.source_language
  from public.organizations o
  left join lateral (
    select email, accepted_at from public.invitations where org_id = o.id order by created_at limit 1
  ) i on true
  left join public.partner_notes n on n.org_id = o.id
  where not o.is_platform and public.is_platform_admin()
  order by o.created_at desc
$$;
revoke execute on function public.partner_orgs() from public, anon;
grant execute on function public.partner_orgs() to authenticated;
