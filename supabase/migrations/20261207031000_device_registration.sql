-- Review the deployed schema and check duplicate active experiences before applying.
-- No credentials are seeded. Staff provision registration-token hashes separately.
begin;

create table if not exists public.devices (
  id varchar(100) primary key,
  registration_token_hash char(64),
  session_token_hash char(64),
  session_expires_at timestamptz,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.devices
  add column if not exists registration_token_hash char(64),
  add column if not exists session_token_hash char(64),
  add column if not exists session_expires_at timestamptz,
  add column if not exists is_enabled boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists devices_registration_token_hash_uidx
  on public.devices (registration_token_hash) where registration_token_hash is not null;
create unique index if not exists devices_session_token_hash_uidx
  on public.devices (session_token_hash) where session_token_hash is not null;
create unique index if not exists experiences_one_active_per_device_uidx
  on public.experiences (device_id) where status = 'active';

alter table public.devices enable row level security;
revoke all on public.devices from public, anon, authenticated;
grant select, insert, update on public.devices to service_role;

commit;
