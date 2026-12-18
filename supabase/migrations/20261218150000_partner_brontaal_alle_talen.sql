-- Brontaal per partner: alle 25 talen van de app, niet alleen nl, en en de.
create or replace function public.set_partner_source_language(p_org uuid, p_lang text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'alleen het platform kan partners wijzigen' using errcode = '42501';
  end if;
  if p_lang is null or p_lang not in (
    'nl', 'en', 'de', 'fr', 'es', 'it', 'pt', 'da', 'sv', 'no', 'fi', 'pl', 'cs',
    'sk', 'hu', 'ro', 'bg', 'el', 'hr', 'sl', 'et', 'lv', 'lt', 'ga', 'mt'
  ) then
    raise exception 'onbekende brontaal %', p_lang using errcode = '22023';
  end if;
  update public.organizations set source_language = p_lang where id = p_org and not is_platform;
  if not found then
    raise exception 'onbekende partner' using errcode = 'P0002';
  end if;
end;
$$;
