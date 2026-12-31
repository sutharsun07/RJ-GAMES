-- Rocket Arena — Supabase Postgres Schema
-- Paste this into your Supabase Dashboard → SQL Editor → Run

-- Auto-incrementing player UID sequence: RJ1, RJ2, RJ3, ...
create sequence if not exists public.player_uid_seq start 1;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  player_uid text unique not null default ('RJ' || nextval('public.player_uid_seq')),
  email text unique not null,
  display_name text not null check (char_length(display_name) between 1 and 16),
  trophies integer not null default 0,
  wins integer not null default 0,
  matches integer not null default 0,
  created_at timestamptz not null default now()
);

-- Grant access for Supabase publishable/anon and signed-in authenticated roles
grant usage on schema public to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;

-- Enable Row Level Security
alter table public.profiles enable row level security;

-- Users can read all leaderboard profiles (name + stats)
create policy "Profiles are viewable by everyone"
  on public.profiles for select
  using (true);

-- Users can insert/update only their own profile
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- Automatically create a profile row whenever a new auth.users account signs up
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    left(coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1), 'Player'), 16)
  )
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
