-- Blood Lense AI - Supabase Schema

create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  email text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  role text not null default 'researcher' check (role in ('admin', 'researcher')),
  title text not null default 'Clinical Researcher' check (char_length(btrim(title)) between 2 and 80),
  created_at timestamptz not null default now()
);

create table if not exists public.analysis_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  task text not null,
  prompt text not null default '',
  answer text not null,
  result_image text,
  created_at timestamptz not null default now()
);

create index if not exists analysis_history_user_created_idx
  on public.analysis_history (user_id, created_at desc);

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function private.current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.profiles
  where id = (select auth.uid());
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, name, email, role, title)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)),
    new.email,
    case
      when new.raw_app_meta_data->>'role' = 'admin' then 'admin'
      else 'researcher'
    end,
    coalesce(nullif(new.raw_user_meta_data->>'title', ''), 'Clinical Researcher')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;
alter table public.analysis_history enable row level security;

grant usage on schema private to authenticated;
grant execute on function private.is_admin(), private.current_role() to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.analysis_history to authenticated;

create policy "Users view own profile or admin views all"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()));

create policy "Users insert own researcher profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id and role = 'researcher');

create policy "Users update own profile or admin updates all"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()))
  with check (
    (select private.is_admin())
    or ((select auth.uid()) = id and role = (select private.current_role()))
  );

create policy "Admins delete other profiles"
  on public.profiles for delete
  to authenticated
  using ((select auth.uid()) <> id and (select private.is_admin()));

create policy "Users manage own analysis history"
  on public.analysis_history for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
