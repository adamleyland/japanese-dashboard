create table if not exists public.kaiten_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  save_data jsonb not null default '{}'::jsonb,
  xp integer not null default 0 check (xp >= 0),
  yen integer not null default 0 check (yen >= 0),
  total_served integer not null default 0 check (total_served >= 0),
  updated_at timestamptz not null default now()
);

comment on table public.kaiten_saves is 'Cloud-synced KaitenKotoba progression, upgrades, friendship hearts, and mastered/missed vocabulary per user.';

alter table public.kaiten_saves enable row level security;

revoke all on table public.kaiten_saves from anon;
grant select, insert, update, delete on table public.kaiten_saves to authenticated;

drop policy if exists "Users can read their own kaiten save" on public.kaiten_saves;
create policy "Users can read their own kaiten save"
  on public.kaiten_saves
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own kaiten save" on public.kaiten_saves;
create policy "Users can insert their own kaiten save"
  on public.kaiten_saves
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own kaiten save" on public.kaiten_saves;
create policy "Users can update their own kaiten save"
  on public.kaiten_saves
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own kaiten save" on public.kaiten_saves;
create policy "Users can delete their own kaiten save"
  on public.kaiten_saves
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
