-- 내 달력 앱용 Supabase 설정. SQL Editor에 통째로 붙여넣고 Run 한 번.
-- 여러 번 실행해도 괜찮음.

-- 1) 글 데이터: 사용자마다 한 줄 (달력·메모·폴더·글 전체를 JSON으로)
create table if not exists public.app_data (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_data enable row level security;
-- 로그인한 사용자가 이 표를 쓸 수 있게 권한 부여 (실제로 어떤 줄을 볼지는 아래 정책이 막음)
grant select, insert, update, delete on public.app_data to authenticated;

drop policy if exists "본인 데이터만" on public.app_data;
create policy "본인 데이터만" on public.app_data
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2) 파일 저장소: 비공개 버킷, 파일 하나 최대 50MB
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

-- 본인 폴더(사용자 id로 시작하는 경로)의 파일만 읽기·올리기·지우기
drop policy if exists "본인 파일 읽기" on storage.objects;
drop policy if exists "본인 파일 올리기" on storage.objects;
drop policy if exists "본인 파일 수정" on storage.objects;
drop policy if exists "본인 파일 삭제" on storage.objects;
create policy "본인 파일 읽기" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "본인 파일 올리기" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "본인 파일 수정" on storage.objects for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "본인 파일 삭제" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3) 로그인 화면 비밀번호 힌트
--    로그인 전에 보여야 해서, 이메일을 정확히 아는 사람은 누구나 힌트를 볼 수 있음.
--    비밀번호를 짐작할 수 있는 힌트는 적지 말 것.
create table if not exists public.login_hint (
  user_id uuid primary key references auth.users on delete cascade,
  email text not null,
  hint text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.login_hint enable row level security;
grant select, insert, update, delete on public.login_hint to authenticated;
drop policy if exists "본인 힌트만" on public.login_hint;
create policy "본인 힌트만" on public.login_hint
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 로그인 전: 이메일을 넣으면 그 이메일의 힌트 한 줄만 돌려줌 (표 전체는 못 봄)
create or replace function public.get_login_hint(p_email text) returns text
language sql security definer set search_path = public as $$
  select hint from public.login_hint where lower(email) = lower(trim(p_email)) limit 1;
$$;
revoke all on function public.get_login_hint(text) from public;
grant execute on function public.get_login_hint(text) to anon, authenticated;
