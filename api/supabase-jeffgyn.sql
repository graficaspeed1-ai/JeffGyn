-- JeffGyn: persistência externa (Supabase/Postgres, plano grátis)
-- Rode UMA vez no SQL Editor do projeto Supabase SEPARADO do JeffGyn
-- (não use o projeto do Cilda Biju nem o do Fiscal Control).
-- Depois configure no Render (Environment), ANTES do deploy:
--   SUPABASE_URL=https://<ref-do-projeto>.supabase.co
--   SUPABASE_SERVICE_ROLE_KEY=<service_role key, só no servidor>
--   SESSION_SECRET=<valor longo e aleatório, gerado uma vez>
-- A service_role key nunca vai para o frontend/APK.

create table if not exists public.jeffgyn_kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- RLS ligado e NENHUMA policy: anon/authenticated não leem nem escrevem.
-- Só a service_role (servidor JeffGyn) acessa, pois ela ignora RLS.
alter table public.jeffgyn_kv enable row level security;

-- OBRIGATÓRIO: sem este GRANT o PostgREST responde 403/42501
-- "permission denied for table jeffgyn_kv" mesmo com a service_role key,
-- e NADA é persistido (foi o que derrubou a conta do dono em 26/12/2026).
-- Conferir depois: a tabela precisa ganhar as linhas "db" e "vapid"
-- após o primeiro boot do servidor.
grant select, insert, update, delete on table public.jeffgyn_kv to service_role;
