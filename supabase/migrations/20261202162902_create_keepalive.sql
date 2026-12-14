-- Al op 2 december rechtstreeks in productie gezet (buiten de repository om).
-- Hier vastgelegd zodat `supabase db push` de migratiegeschiedenis weer herkent.
create table if not exists public.keepalive (
  id int primary key default 1 check (id = 1),
  laatst_gepingd timestamptz not null default now(),
  aantal bigint not null default 0
);
alter table public.keepalive enable row level security;
comment on table public.keepalive is 'Alleen om het Supabase-project actief te houden. Geen speldata.';
