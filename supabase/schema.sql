create extension if not exists pgcrypto with schema extensions;

create table if not exists public.reading_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  invite_code text not null unique default upper(encode(extensions.gen_random_bytes(12), 'hex')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.reading_entries (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reader_name text not null check (char_length(trim(reader_name)) between 1 and 80),
  title text not null check (char_length(trim(title)) between 1 and 160),
  pages integer not null default 0 check (pages between 0 and 100000),
  minutes integer not null default 0 check (minutes between 0 and 1440),
  format text not null check (format in ('kindle', 'paper', 'audiobook')),
  chapter text,
  created_at timestamptz not null default now(),
  check (pages > 0 or minutes > 0)
);

alter table public.reading_entries
  add column if not exists chapter text;

create index if not exists reading_entries_group_created_idx
  on public.reading_entries (group_id, created_at desc);
create index if not exists group_members_user_idx
  on public.group_members (user_id);

create or replace function public.is_reading_group_member(target_group uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members
    where group_id = target_group and user_id = (select auth.uid())
  );
$$;

create or replace function public.create_reading_group(group_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_group_id uuid;
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Sign in before creating a circle';
  end if;
  if char_length(trim(group_name)) not between 1 and 80 then
    raise exception 'Circle name must be between 1 and 80 characters';
  end if;

  insert into public.reading_groups (name, created_by)
  values (trim(group_name), current_user_id)
  returning id into new_group_id;

  insert into public.group_members (group_id, user_id)
  values (new_group_id, current_user_id);

  return new_group_id;
end;
$$;

create or replace function public.join_reading_group(invite_code_input text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  matched_group_id uuid;
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Sign in before joining a circle';
  end if;

  select id into matched_group_id
  from public.reading_groups
  where invite_code = upper(trim(invite_code_input));

  if matched_group_id is null then
    raise exception 'That invite code was not found';
  end if;

  insert into public.group_members (group_id, user_id)
  values (matched_group_id, current_user_id)
  on conflict do nothing;

  return matched_group_id;
end;
$$;

alter table public.reading_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.reading_entries enable row level security;

drop policy if exists "Members can view their circles" on public.reading_groups;
create policy "Members can view their circles"
  on public.reading_groups for select to authenticated
  using ((select public.is_reading_group_member(id)));

drop policy if exists "Members can view circle membership" on public.group_members;
create policy "Members can view circle membership"
  on public.group_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_reading_group_member(group_id))
  );

drop policy if exists "Members can view circle reading" on public.reading_entries;
create policy "Members can view circle reading"
  on public.reading_entries for select to authenticated
  using ((select public.is_reading_group_member(group_id)));

drop policy if exists "Members can add their own reading" on public.reading_entries;
create policy "Members can add their own reading"
  on public.reading_entries for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.is_reading_group_member(group_id))
  );

drop policy if exists "Members can edit their own reading" on public.reading_entries;
create policy "Members can edit their own reading"
  on public.reading_entries for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (select public.is_reading_group_member(group_id))
  );

drop policy if exists "Members can remove their own reading" on public.reading_entries;
create policy "Members can remove their own reading"
  on public.reading_entries for delete to authenticated
  using (user_id = (select auth.uid()));

grant usage on schema public to authenticated;
grant select on public.reading_groups, public.group_members, public.reading_entries to authenticated;
grant insert, update, delete on public.reading_entries to authenticated;
grant execute on function public.is_reading_group_member(uuid) to authenticated;
grant execute on function public.create_reading_group(text) to authenticated;
grant execute on function public.join_reading_group(text) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'reading_entries'
  ) then
    alter publication supabase_realtime add table public.reading_entries;
  end if;
end;
$$;
