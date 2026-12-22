-- Finanças pessoais: tabelas no Supabase.
-- Cole tudo no SQL Editor do projeto (Supabase → SQL Editor → New query) e clique em Run.
-- Pode rodar de novo sem perder dados.

create extension if not exists pgcrypto;

-- Lançamentos (valor negativo = saída, positivo = entrada)
create table if not exists public.transacoes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data        date not null,
  descricao   text not null default '',
  valor       numeric(14, 2) not null,
  categoria   text not null default 'Outros',
  conta       text not null default '',
  origem      text not null default 'manual' check (origem in ('manual', 'captura', 'importado')),
  captura_id  uuid,
  criado_em   timestamptz not null default now()
);
create index if not exists transacoes_user_data on public.transacoes (user_id, data desc);

-- Parcelas e repetições mensais (versão 1.3). Em bancos antigos, estas linhas acrescentam as colunas.
alter table public.transacoes add column if not exists serie_id    uuid;
alter table public.transacoes add column if not exists parcela     smallint;
alter table public.transacoes add column if not exists parcelas    smallint;
alter table public.transacoes add column if not exists recorrencia text check (recorrencia in ('parcelada', 'mensal'));
create index if not exists transacoes_serie on public.transacoes (user_id, serie_id) where serie_id is not null;
-- forma de pagamento das saídas (v1.6)
alter table public.transacoes add column if not exists pagamento text check (pagamento in ('credito', 'dinheiro'));

-- Textos recebidos pelo Atalho do iPhone (SMS, e-mail, Apple Pay), antes de virarem lançamento
create table if not exists public.capturas (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  texto         text not null check (length(texto) <= 4000),
  origem        text not null default 'atalho',
  remetente     text,
  recebido_em   timestamptz not null default now(),
  status        text not null default 'pendente' check (status in ('pendente', 'revisar', 'lancada', 'ignorada')),
  motivo        text,
  transacao_id  uuid
);
create index if not exists capturas_user_recebido on public.capturas (user_id, recebido_em desc);

-- Categorias e regras de categorização
create table if not exists public.preferencias (
  user_id  uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  dados    jsonb not null default '{}'::jsonb
);

-- Chave secreta que o Atalho usa para enviar capturas sem login
create table if not exists public.tokens_captura (
  user_id  uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token    text not null unique check (length(token) >= 32)
);

-- Faturas em PDF enviadas pelo Atalho "Importar fatura" (Compartilhar no iPhone). O app lê e importa quando abre,
-- e apaga o PDF daqui depois de ler.
create table if not exists public.faturas_recebidas (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nome         text not null default 'fatura.pdf',
  pdf          text not null default '' check (length(pdf) <= 12000000),
  hash         text not null,
  recebido_em  timestamptz not null default now(),
  status       text not null default 'pendente' check (status in ('pendente', 'aberta', 'importada', 'erro')),
  motivo       text
);
create unique index if not exists faturas_recebidas_hash on public.faturas_recebidas (user_id, hash);

-- Cada pessoa só vê e altera o que é seu
alter table public.transacoes     enable row level security;
alter table public.capturas       enable row level security;
alter table public.preferencias   enable row level security;
alter table public.tokens_captura enable row level security;
alter table public.faturas_recebidas enable row level security;

do $$
declare t text;
begin
  foreach t in array array['transacoes', 'capturas', 'preferencias', 'tokens_captura', 'faturas_recebidas'] loop
    execute format('drop policy if exists "dono" on public.%I', t);
    execute format(
      'create policy "dono" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Porta de entrada do Atalho: recebe o texto com o token, sem login.
-- O app interpreta e lança quando abre (ou a cada 30 s enquanto está aberto).
create or replace function public.capturar(
  p_token     text,
  p_texto     text,
  p_origem    text default 'atalho',
  p_remetente text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_id   uuid;
  v_txt  text := left(btrim(coalesce(p_texto, '')), 4000);
begin
  select user_id into v_user from public.tokens_captura where token = p_token;
  if v_user is null then
    raise exception 'token de captura inválido' using errcode = '28000';
  end if;
  if v_txt = '' then
    raise exception 'texto vazio' using errcode = '22023';
  end if;

  -- mesmo texto nos últimos 5 minutos (automação disparada duas vezes): não duplica
  select id into v_id from public.capturas
   where user_id = v_user and texto = v_txt and recebido_em > now() - interval '5 minutes'
   limit 1;
  if v_id is not null then
    return v_id;
  end if;

  -- limite simples contra abuso caso o token vaze
  if (select count(*) from public.capturas where user_id = v_user and recebido_em > now() - interval '1 hour') >= 200 then
    raise exception 'limite de capturas por hora atingido' using errcode = '54000';
  end if;

  insert into public.capturas (user_id, texto, origem, remetente)
  values (v_user, v_txt, left(coalesce(nullif(btrim(p_origem), ''), 'atalho'), 30), left(p_remetente, 120))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.capturar(text, text, text, text) from public;
grant execute on function public.capturar(text, text, text, text) to anon, authenticated;

-- Porta de entrada do Atalho "Importar fatura": recebe o PDF em base64 com a chave do Atalho, sem login.
-- O mesmo PDF mandado de novo não entra duas vezes.
create or replace function public.receber_fatura(
  p_token text,
  p_pdf   text,
  p_nome  text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_id   uuid;
  v_pdf  text := regexp_replace(regexp_replace(coalesce(p_pdf, ''), '^data:[^,]*,', ''), '\s+', '', 'g');
  v_hash text;
begin
  select user_id into v_user from public.tokens_captura where token = p_token;
  if v_user is null then
    raise exception 'chave do Atalho inválida' using errcode = '28000';
  end if;
  if left(v_pdf, 7) <> 'JVBERi0' then
    raise exception 'o arquivo não é um PDF' using errcode = '22023';
  end if;
  if length(v_pdf) > 12000000 then
    raise exception 'PDF grande demais (mais de 8 MB)' using errcode = '54000';
  end if;
  v_hash := md5(v_pdf);
  select id into v_id from public.faturas_recebidas where user_id = v_user and hash = v_hash;
  if v_id is not null then
    return v_id;
  end if;
  -- limite simples contra abuso caso a chave vaze
  if (select count(*) from public.faturas_recebidas where user_id = v_user and recebido_em > now() - interval '1 hour') >= 30 then
    raise exception 'limite de faturas por hora atingido' using errcode = '54000';
  end if;
  insert into public.faturas_recebidas (user_id, nome, pdf, hash)
  values (v_user, left(coalesce(nullif(btrim(p_nome), ''), 'fatura.pdf'), 120), v_pdf, v_hash)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.receber_fatura(text, text, text) from public;
grant execute on function public.receber_fatura(text, text, text) to anon, authenticated;

grant select, insert, update, delete on public.transacoes, public.capturas, public.preferencias, public.tokens_captura, public.faturas_recebidas to authenticated;

-- Faz o Supabase enxergar as tabelas novas na hora (sem isso, às vezes o app diz que elas não existem)
notify pgrst, 'reload schema';
