create table if not exists public.game_playtime_adjustments (
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  source_game_id text not null,
  adjustment_minutes integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, source, source_game_id)
);

comment on table public.game_playtime_adjustments is 'Per-game signed playtime minute offsets (e.g. -1200 for -20h) so users can correct AFK Steam/Xbox playtime while continuing automatic tracking.';

alter table public.game_playtime_adjustments enable row level security;

revoke all on table public.game_playtime_adjustments from anon;
grant select, insert, update, delete on table public.game_playtime_adjustments to authenticated;

create policy "Users can read their own game playtime adjustments"
  on public.game_playtime_adjustments
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own game playtime adjustments"
  on public.game_playtime_adjustments
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own game playtime adjustments"
  on public.game_playtime_adjustments
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own game playtime adjustments"
  on public.game_playtime_adjustments
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
