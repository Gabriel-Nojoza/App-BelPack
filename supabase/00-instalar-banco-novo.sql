-- =====================================================================
-- BelPack (BIGO): INSTALAÇÃO COMPLETA do banco
-- Rode UMA vez, num projeto Supabase novo e vazio (SQL Editor > New query > Run).
-- Junta, na ordem: banco.sql (sem dados de teste), 03, 04, 05, 07, 08, 09, 14 e as permissões (02).
-- Não precisa rodar os arquivos separados.
-- =====================================================================

-- =====================================================================
-- BelPack (BIGO): banco de dados (Supabase)
-- Todas as tabelas começam com "bigo_" para não misturar com outros sistemas.
-- =====================================================================


-- =====================================================================
-- PARTE 1: TABELAS
-- =====================================================================

-- Quem usa o app. Cada linha é ligada a um login do Supabase (auth.users).
create table public.bigo_perfis (
  id        uuid primary key references auth.users (id) on delete cascade,
  nome      text not null,
  papel     text not null default 'vendedor'
            check (papel in ('vendedor', 'aprovador')),
  codusur   integer,                         -- código do vendedor (RCA) no Winthor
  ativo     boolean not null default true,   -- desativar em vez de apagar
  criado_em timestamptz not null default now(),
  -- todo vendedor precisa ter o código do Winthor
  check (papel <> 'vendedor' or codusur is not null)
);

-- Clientes, com os saldos (copiados do Power BI / Winthor).
create table public.bigo_clientes (
  codcli        integer primary key,              -- código do cliente no Winthor
  nome          text not null,
  fantasia      text,
  codusur       integer not null,                 -- vendedor dono do cliente
  limite        numeric(14,2) not null default 0, -- limite de crédito
  em_aberto     numeric(14,2) not null default 0, -- títulos em aberto
  credito       numeric(14,2) not null default 0, -- crédito do cliente (devolução etc.)
  -- calculado sozinho pelo banco: limite - em_aberto
  disponivel    numeric(14,2) generated always as (limite - em_aberto) stored,
  atualizado_em timestamptz not null default now()
);

create index bigo_clientes_codusur on public.bigo_clientes (codusur);

-- Os pedidos de crédito / aumento de limite.
create table public.bigo_solicitacoes (
  id             bigint generated always as identity primary key,
  codcli         integer not null references public.bigo_clientes (codcli),
  vendedor_id    uuid not null default auth.uid() references public.bigo_perfis (id),
  tipo           text not null check (tipo in ('credito', 'limite')),
  valor          numeric(14,2) not null check (valor > 0),
  num_pedido     text,
  valor_pedido   numeric(14,2) check (valor_pedido >= 0),
  nf             text,
  observacao     text check (length(observacao) <= 500),
  status         text not null default 'pendente'
                 check (status in ('pendente', 'aprovado', 'recusado', 'lancado')),
  valor_aprovado numeric(14,2),
  motivo         text,
  aprovador_id   uuid references public.bigo_perfis (id),
  criado_em      timestamptz not null default now(),
  decidido_em    timestamptz,
  lancado_em     timestamptz,
  -- a aprovadora pode aprovar menos do que foi pedido, nunca mais
  check (valor_aprovado is null or (valor_aprovado > 0 and valor_aprovado <= valor)),
  -- aprovado ou lançado precisa ter o valor aprovado
  check (status not in ('aprovado', 'lancado') or valor_aprovado is not null),
  -- recusado precisa ter motivo
  check (status <> 'recusado' or coalesce(btrim(motivo), '') <> '')
);

create index bigo_solicitacoes_status   on public.bigo_solicitacoes (status, criado_em desc);
create index bigo_solicitacoes_vendedor on public.bigo_solicitacoes (vendedor_id, criado_em desc);


-- =====================================================================
-- PARTE 2: SEGURANÇA
-- =====================================================================

-- Funções que respondem "qual o meu papel?" e "qual o meu código de vendedor?".
-- "security definer" deixa a função ler bigo_perfis mesmo com a segurança ligada.
create function public.bigo_meu_papel() returns text
language sql stable security definer set search_path = ''
as $$
  select papel from public.bigo_perfis where id = auth.uid() and ativo
$$;

create function public.bigo_meu_codusur() returns integer
language sql stable security definer set search_path = ''
as $$
  select codusur from public.bigo_perfis where id = auth.uid() and ativo
$$;

-- Liga a segurança por linha: sem uma regra (policy) que permita, ninguém vê nada.
alter table public.bigo_perfis       enable row level security;
alter table public.bigo_clientes     enable row level security;
alter table public.bigo_solicitacoes enable row level security;

-- Quem não fez login (anon) não mexe em nada. Quem fez login só no que liberarmos.
revoke all on public.bigo_perfis, public.bigo_clientes, public.bigo_solicitacoes from anon, authenticated;
grant select on public.bigo_perfis, public.bigo_clientes, public.bigo_solicitacoes to authenticated;
grant insert on public.bigo_solicitacoes to authenticated;
-- a aprovadora só pode mudar estas 3 colunas
grant update (status, valor_aprovado, motivo) on public.bigo_solicitacoes to authenticated;

-- PERFIS: cada um vê o seu; a aprovadora vê todos.
create policy "ver perfis" on public.bigo_perfis
  for select to authenticated
  using (id = auth.uid() or public.bigo_meu_papel() = 'aprovador');

-- CLIENTES: o vendedor vê só a carteira dele; a aprovadora vê todos.
create policy "ver clientes" on public.bigo_clientes
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or codusur = public.bigo_meu_codusur());

-- SOLICITAÇÕES: o vendedor vê as dele; a aprovadora vê todas.
create policy "ver solicitacoes" on public.bigo_solicitacoes
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or vendedor_id = auth.uid());

-- Só vendedor cria pedido, e só para cliente da carteira dele.
create policy "vendedor pede" on public.bigo_solicitacoes
  for insert to authenticated
  with check (
    public.bigo_meu_papel() = 'vendedor'
    and exists (
      select 1 from public.bigo_clientes c
      where c.codcli = bigo_solicitacoes.codcli
        and c.codusur = public.bigo_meu_codusur()
    )
  );

-- Só a aprovadora decide.
create policy "aprovador decide" on public.bigo_solicitacoes
  for update to authenticated
  using (public.bigo_meu_papel() = 'aprovador')
  with check (public.bigo_meu_papel() = 'aprovador');

-- Ninguém apaga: não existe regra de "delete", então o banco recusa.

-- Ao CRIAR um pedido: o banco preenche sozinho quem pediu, a hora e o status.
-- Assim ninguém consegue criar um pedido "já aprovado" ou em nome de outro.
create function public.bigo_ao_criar_solicitacao() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is null then  -- feito pelo administrador no painel do Supabase
    return new;
  end if;
  new.vendedor_id    := auth.uid();
  new.status         := 'pendente';
  new.valor_aprovado := null;
  new.motivo         := null;
  new.aprovador_id   := null;
  new.criado_em      := now();
  new.decidido_em    := null;
  new.lancado_em     := null;
  return new;
end
$$;

create trigger bigo_ao_criar_solicitacao
  before insert on public.bigo_solicitacoes
  for each row execute function public.bigo_ao_criar_solicitacao();

-- Ao DECIDIR: só deixa os caminhos certos e grava quem decidiu e quando.
--   pendente -> aprovado   (se não disser o valor, aprova o valor pedido)
--   pendente -> recusado   (precisa de motivo)
--   aprovado -> lancado    (a aprovadora lançou no Winthor)
create function public.bigo_ao_decidir() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is null then  -- feito pelo administrador no painel do Supabase
    return new;
  end if;

  if old.status = 'pendente' and new.status = 'aprovado' then
    new.valor_aprovado := coalesce(new.valor_aprovado, old.valor);
    new.motivo         := null;
  elsif old.status = 'pendente' and new.status = 'recusado' then
    if coalesce(btrim(new.motivo), '') = '' then
      raise exception 'Informe o motivo da recusa.';
    end if;
    new.valor_aprovado := null;
  elsif old.status = 'aprovado' and new.status = 'lancado' then
    new.valor_aprovado := old.valor_aprovado;
    new.motivo         := old.motivo;
    new.lancado_em     := now();
    return new;
  else
    raise exception 'Mudança não permitida: de % para %.', old.status, new.status;
  end if;

  new.aprovador_id := auth.uid();
  new.decidido_em  := now();
  return new;
end
$$;

create trigger bigo_ao_decidir
  before update on public.bigo_solicitacoes
  for each row execute function public.bigo_ao_decidir();


-- ===================================================================== 03 tempo real
alter publication supabase_realtime add table public.bigo_solicitacoes;


-- ===================================================================== 04 última compra
alter table public.bigo_clientes
  add column if not exists ultima_compra date;


-- ===================================================================== 05 sincronização
-- =====================================================================
-- BelPack (BIGO): registro da cópia automática do Power BI
-- Cada vez que o robô "sincronizar-clientes" copia (ou dá erro, ou avisa
-- que o Power BI está parado), ele grava uma linha aqui.
-- Só o robô (chave service_role) lê e grava: o app não enxerga esta tabela.
-- =====================================================================

create table if not exists public.bigo_sincronizacoes (
  id                bigint generated always as identity primary key,
  iniciado_em       timestamptz not null default now(),
  status            text not null check (status in ('ok', 'erro', 'alerta')),
  pbi_atualizado_em timestamptz,                    -- hora da última atualização do Power BI copiada
  rcas              integer[] not null default '{}', -- vendedores (com login) copiados nesta rodada
  clientes          integer not null default 0,     -- quantos clientes foram gravados
  duracao_ms        integer,
  mensagem          text
);

create index if not exists bigo_sincronizacoes_iniciado
  on public.bigo_sincronizacoes (status, iniciado_em desc);

-- Liga a segurança e não cria nenhuma regra: ninguém do app lê ou grava.
-- (A chave service_role, usada pelo robô, passa por cima do RLS.)
alter table public.bigo_sincronizacoes enable row level security;


-- ===================================================================== 07 supervisor
-- =====================================================================
-- BelPack (BIGO): perfil SUPERVISOR
--
-- O supervisor entra no app e vê os vendedores da equipe dele (a equipe
-- vem do Winthor: PCUSUARI.CODSUPERVISOR) e os clientes de cada vendedor.
-- Ele só olha: não pede crédito e não aprova.
--
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================


-- 1) Novo papel "supervisor" com o código da equipe dele -------------------
alter table public.bigo_perfis add column if not exists codsupervisor integer;

alter table public.bigo_perfis drop constraint if exists bigo_perfis_papel_check;
alter table public.bigo_perfis add constraint bigo_perfis_papel_check
  check (papel in ('vendedor', 'aprovador', 'supervisor'));

alter table public.bigo_perfis drop constraint if exists bigo_perfis_supervisor_tem_equipe;
alter table public.bigo_perfis add constraint bigo_perfis_supervisor_tem_equipe
  check (papel <> 'supervisor' or codsupervisor is not null);


-- 2) Cópia das equipes e dos vendedores do Winthor (o robô preenche) ---------
create table if not exists public.bigo_equipes (
  codsupervisor integer primary key,          -- código do supervisor no Winthor
  nome          text not null,                -- ex.: "Equipe Leste"
  ativa         boolean not null default true,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.bigo_rcas (
  codusur       integer primary key,          -- código do vendedor (RCA)
  nome          text not null,
  codsupervisor integer,                      -- equipe do vendedor
  ativo         boolean not null default true,
  atualizado_em timestamptz not null default now()
);

create index if not exists bigo_rcas_codsupervisor on public.bigo_rcas (codsupervisor);


-- 3) Segurança ------------------------------------------------------------
-- Equipe de quem está logado (só para supervisor ativo).
create or replace function public.bigo_meu_codsupervisor() returns integer
language sql stable security definer set search_path = ''
as $$
  select codsupervisor from public.bigo_perfis
  where id = auth.uid() and ativo and papel = 'supervisor'
$$;

-- Os RCAs da equipe de quem está logado.
create or replace function public.bigo_rcas_da_minha_equipe() returns setof integer
language sql stable security definer set search_path = ''
as $$
  select r.codusur from public.bigo_rcas r
  where r.codsupervisor = public.bigo_meu_codsupervisor()
$$;

alter table public.bigo_equipes enable row level security;
alter table public.bigo_rcas    enable row level security;

revoke all on public.bigo_equipes, public.bigo_rcas from anon, authenticated;
grant select on public.bigo_equipes, public.bigo_rcas to authenticated;

-- Nomes das equipes: qualquer usuário ativo pode ler.
drop policy if exists "ver equipes" on public.bigo_equipes;
create policy "ver equipes" on public.bigo_equipes
  for select to authenticated
  using (public.bigo_meu_papel() is not null);

-- Vendedores: a aprovadora vê todos; o supervisor, os da equipe; o vendedor, ele mesmo.
drop policy if exists "ver rcas" on public.bigo_rcas;
create policy "ver rcas" on public.bigo_rcas
  for select to authenticated
  using (
    public.bigo_meu_papel() = 'aprovador'
    or codsupervisor = public.bigo_meu_codsupervisor()
    or codusur = public.bigo_meu_codusur()
  );

-- Clientes: agora o supervisor também vê os clientes dos vendedores da equipe.
drop policy if exists "ver clientes" on public.bigo_clientes;
create policy "ver clientes" on public.bigo_clientes
  for select to authenticated
  using (
    public.bigo_meu_papel() = 'aprovador'
    or codusur = public.bigo_meu_codusur()
    or codusur in (select public.bigo_rcas_da_minha_equipe())
  );


-- 4) Resumo da equipe, já somado por vendedor ------------------------------
-- (uma equipe tem ~2.000 clientes; o app não precisa baixar todos para contar)
-- "sem_compra" = clientes sem comprar com o vendedor há mais de p_dias dias
-- (ou sem compra no período do Power BI), a mesma regra da tela do vendedor.
create or replace function public.bigo_resumo_equipe(p_dias integer default 90)
returns table (
  codusur       integer,
  nome          text,
  clientes      integer,
  sem_compra    integer,
  disponivel    numeric,
  acima_limite  integer,
  atualizado_em timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select
    r.codusur,
    r.nome,
    count(c.codcli)::integer,
    count(c.codcli) filter (
      where c.ultima_compra is null
         or c.ultima_compra < (now() at time zone 'America/Fortaleza')::date - p_dias
    )::integer,
    coalesce(sum(greatest(c.disponivel, 0)), 0),
    count(c.codcli) filter (where c.disponivel < 0)::integer,
    max(c.atualizado_em)
  from public.bigo_rcas r
  left join public.bigo_clientes c on c.codusur = r.codusur
  where r.ativo and r.codsupervisor = public.bigo_meu_codsupervisor()
  group by r.codusur, r.nome
$$;

revoke all on function public.bigo_resumo_equipe(integer) from public, anon;
grant execute on function public.bigo_resumo_equipe(integer) to authenticated;


-- Conferência: deve mostrar as 2 tabelas novas e a coluna nova
select 'bigo_equipes' as tabela, count(*) as linhas from public.bigo_equipes
union all
select 'bigo_rcas', count(*) from public.bigo_rcas
union all
select 'perfis com a coluna codsupervisor', count(*) from public.bigo_perfis where codsupervisor is null or codsupervisor is not null;


-- ===================================================================== 08 capa
-- =====================================================================
-- BelPack (BIGO): dados da CAPA (tela inicial depois do login)
--
-- O robô de cópia passa a trazer do Power BI, para os mesmos vendedores
-- cujos clientes ele já copia:
--   bigo_vendas_dia       meta e realizado de cada dia do mês (353 e PEDIDOS)
--   bigo_pedidos_abertos  pedidos do mês que ainda não faturaram (POSICAO <> F)
--   bigo_titulos          títulos em aberto (1219_contas_areceber sem DTPAG)
-- e a função bigo_resumo_capa() já devolve tudo somado por vendedor.
--
-- Pode rodar mais de uma vez sem problema. Precisa do 07 antes.
-- =====================================================================


-- 1) Tabelas ---------------------------------------------------------------
create table if not exists public.bigo_vendas_dia (
  codusur       integer not null,
  data          date not null,
  meta          numeric(14,2) not null default 0,  -- 353_CADASTRAR_META_DIARIA[VLVENDAPREV]
  realizado     numeric(14,2) not null default 0,  -- pedidos enviados: PEDIDOS QT x PRUNIT
  pedidos       integer not null default 0,        -- nº de pedidos do dia
  atualizado_em timestamptz not null default now(),
  primary key (codusur, data)
);

create table if not exists public.bigo_pedidos_abertos (
  id            bigint generated always as identity primary key,
  numped        bigint not null,
  codusur       integer not null,
  codcli        integer,
  cliente       text,
  data          date,
  posicao       text not null,                     -- B bloqueado, L liberado, M montado, P pendente
  valor         numeric(14,2) not null default 0,
  atualizado_em timestamptz not null default now()
);
create index if not exists bigo_pedidos_abertos_codusur on public.bigo_pedidos_abertos (codusur);

create table if not exists public.bigo_titulos (
  id            bigint generated always as identity primary key,
  codusur       integer not null,
  codcli        integer not null,
  cliente       text,
  duplicata     text,
  prestacao     text,
  valor         numeric(14,2) not null default 0,
  vencimento    date not null,
  emissao       date,
  cobranca      text,
  atualizado_em timestamptz not null default now()
);
create index if not exists bigo_titulos_codusur on public.bigo_titulos (codusur, vencimento);


-- 2) Segurança: a mesma regra dos clientes ----------------------------------
--    aprovadora vê tudo; vendedor, o dele; supervisor, os da equipe.
alter table public.bigo_vendas_dia      enable row level security;
alter table public.bigo_pedidos_abertos enable row level security;
alter table public.bigo_titulos         enable row level security;

revoke all on public.bigo_vendas_dia, public.bigo_pedidos_abertos, public.bigo_titulos from anon, authenticated;
grant select on public.bigo_vendas_dia, public.bigo_pedidos_abertos, public.bigo_titulos to authenticated;

drop policy if exists "ver vendas do dia" on public.bigo_vendas_dia;
create policy "ver vendas do dia" on public.bigo_vendas_dia
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or codusur = public.bigo_meu_codusur()
         or codusur in (select public.bigo_rcas_da_minha_equipe()));

drop policy if exists "ver pedidos abertos" on public.bigo_pedidos_abertos;
create policy "ver pedidos abertos" on public.bigo_pedidos_abertos
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or codusur = public.bigo_meu_codusur()
         or codusur in (select public.bigo_rcas_da_minha_equipe()));

drop policy if exists "ver titulos" on public.bigo_titulos;
create policy "ver titulos" on public.bigo_titulos
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or codusur = public.bigo_meu_codusur()
         or codusur in (select public.bigo_rcas_da_minha_equipe()));


-- 3) Resumo da capa: uma linha por vendedor ---------------------------------
--    Vendedor: a linha dele. Supervisor: uma linha por vendedor ativo da equipe.
--    "Hoje" é o dia de Fortaleza. Dias úteis = dias com meta cadastrada no mês.
--    Dias decorridos = dias úteis antes de hoje (hoje ainda está acontecendo).
create or replace function public.bigo_resumo_capa()
returns table (
  codusur               integer,
  nome                  text,
  clientes              integer,
  sem_compra_30         integer,
  sem_compra_90         integer,
  meta_mes              numeric,
  realizado_mes         numeric,
  realizado_ate_ontem   numeric,
  pedidos_mes           integer,
  dias_uteis            integer,
  dias_decorridos       integer,
  ultimo_dia            date,
  meta_ultimo_dia       numeric,
  realizado_ultimo_dia  numeric,
  bloqueados            integer,
  valor_bloqueado       numeric,
  abertos               integer,
  valor_aberto          numeric,
  titulos_vencidos      integer,
  clientes_vencidos     integer,
  valor_vencido         numeric,
  titulos_7d            integer,
  valor_7d              numeric,
  atualizado_em         timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  with hoje as (
    select (now() at time zone 'America/Fortaleza')::date as d
  ),
  rcas as (
    select r.codusur, r.nome from public.bigo_rcas r
    where r.codusur = public.bigo_meu_codusur()
       or (r.ativo and r.codsupervisor = public.bigo_meu_codsupervisor())
  ),
  mes as (
    select v.codusur,
      sum(v.meta) as meta_mes,
      sum(v.realizado) as realizado_mes,
      coalesce(sum(v.realizado) filter (where v.data < h.d), 0) as realizado_ate_ontem,
      sum(v.pedidos)::integer as pedidos_mes,
      (count(*) filter (where v.meta > 0))::integer as dias_uteis,
      (count(*) filter (where v.meta > 0 and v.data < h.d))::integer as dias_decorridos,
      max(v.data) filter (where v.meta > 0 and v.data < h.d) as ultimo_dia,
      max(v.atualizado_em) as atualizado_em
    from public.bigo_vendas_dia v cross join hoje h
    where v.data >= date_trunc('month', h.d)::date
      and v.data < (date_trunc('month', h.d) + interval '1 month')::date
    group by v.codusur
  ),
  ult as (
    select v.codusur, v.meta, v.realizado
    from public.bigo_vendas_dia v join mes m on m.codusur = v.codusur and v.data = m.ultimo_dia
  ),
  ped as (
    select p.codusur,
      (count(distinct p.numped) filter (where p.posicao = 'B'))::integer as bloqueados,
      coalesce(sum(p.valor) filter (where p.posicao = 'B'), 0) as valor_bloqueado,
      (count(distinct p.numped))::integer as abertos,
      coalesce(sum(p.valor), 0) as valor_aberto
    from public.bigo_pedidos_abertos p
    group by p.codusur
  ),
  tit as (
    select t.codusur,
      (count(*) filter (where t.vencimento < h.d))::integer as titulos_vencidos,
      (count(distinct t.codcli) filter (where t.vencimento < h.d))::integer as clientes_vencidos,
      coalesce(sum(t.valor) filter (where t.vencimento < h.d), 0) as valor_vencido,
      (count(*) filter (where t.vencimento >= h.d and t.vencimento <= h.d + 7))::integer as titulos_7d,
      coalesce(sum(t.valor) filter (where t.vencimento >= h.d and t.vencimento <= h.d + 7), 0) as valor_7d
    from public.bigo_titulos t cross join hoje h
    group by t.codusur
  ),
  cli as (
    select c.codusur,
      count(*)::integer as clientes,
      (count(*) filter (where c.ultima_compra is null or c.ultima_compra < h.d - 30))::integer as sem_compra_30,
      (count(*) filter (where c.ultima_compra is null or c.ultima_compra < h.d - 90))::integer as sem_compra_90,
      max(c.atualizado_em) as atualizado_em
    from public.bigo_clientes c cross join hoje h
    group by c.codusur
  )
  select
    r.codusur, r.nome,
    coalesce(cli.clientes, 0), coalesce(cli.sem_compra_30, 0), coalesce(cli.sem_compra_90, 0),
    coalesce(mes.meta_mes, 0), coalesce(mes.realizado_mes, 0), coalesce(mes.realizado_ate_ontem, 0),
    coalesce(mes.pedidos_mes, 0), coalesce(mes.dias_uteis, 0), coalesce(mes.dias_decorridos, 0),
    mes.ultimo_dia, ult.meta, ult.realizado,
    coalesce(ped.bloqueados, 0), coalesce(ped.valor_bloqueado, 0), coalesce(ped.abertos, 0), coalesce(ped.valor_aberto, 0),
    coalesce(tit.titulos_vencidos, 0), coalesce(tit.clientes_vencidos, 0), coalesce(tit.valor_vencido, 0),
    coalesce(tit.titulos_7d, 0), coalesce(tit.valor_7d, 0),
    greatest(mes.atualizado_em, cli.atualizado_em)
  from rcas r
  left join cli on cli.codusur = r.codusur
  left join mes on mes.codusur = r.codusur
  left join ult on ult.codusur = r.codusur
  left join ped on ped.codusur = r.codusur
  left join tit on tit.codusur = r.codusur
$$;

revoke all on function public.bigo_resumo_capa() from public, anon;
grant execute on function public.bigo_resumo_capa() to authenticated;


-- Conferência: as 3 tabelas novas (ficam vazias até o robô novo rodar)
select 'bigo_vendas_dia' as tabela, count(*) as linhas from public.bigo_vendas_dia
union all select 'bigo_pedidos_abertos', count(*) from public.bigo_pedidos_abertos
union all select 'bigo_titulos', count(*) from public.bigo_titulos;


-- ===================================================================== 09 telas do vendedor
-- =====================================================================
-- BelPack (BIGO): dados das telas do vendedor (desenho "App BI Push")
--
--   bigo_clientes      + telefone, cidade, bloqueado, média de compra por mês
--   bigo_pedidos       todos os pedidos dos últimos meses (com hora, posição e
--                     nº de itens): telas Meta, Meus pedidos e Ficha do cliente
--   bigo_produtos_parados  produtos que o cliente comprava e parou (Ficha)
--   bigo_titulos       + nº da nota e telefone de cobrança
--
-- Pode rodar mais de uma vez. Precisa do 07 e do 08 antes.
-- =====================================================================


-- 1) Clientes: telefone, cidade, bloqueio e média mensal --------------------
alter table public.bigo_clientes add column if not exists telefone     text;
alter table public.bigo_clientes add column if not exists cidade       text;
alter table public.bigo_clientes add column if not exists bloqueado    boolean not null default false;
alter table public.bigo_clientes add column if not exists media_mensal numeric(14,2) not null default 0;


-- 2) Pedidos (todos, não só os em aberto) ------------------------------------
create table if not exists public.bigo_pedidos (
  numped        bigint not null,
  codusur       integer not null,
  codcli        integer,
  cliente       text,
  data          date not null,
  hora          text,                               -- "12:30"
  posicao       text not null,                      -- F faturado, L liberado, M montado, B bloqueado, P pendente
  valor         numeric(14,2) not null default 0,
  itens         integer not null default 0,
  atualizado_em timestamptz not null default now(),
  primary key (numped, codusur)
);
create index if not exists bigo_pedidos_codusur on public.bigo_pedidos (codusur, data desc);
create index if not exists bigo_pedidos_codcli  on public.bigo_pedidos (codcli, data desc);


-- 3) Produtos que o cliente parou de comprar (sugestão de pedido na Ficha) ---
create table if not exists public.bigo_produtos_parados (
  codcli        integer not null,
  codusur       integer not null,
  codprod       integer not null,
  descricao     text,
  valor         numeric(14,2) not null default 0,   -- quanto comprou desse produto no período
  ultima        date,                               -- última vez que comprou
  atualizado_em timestamptz not null default now(),
  primary key (codcli, codprod)
);
create index if not exists bigo_produtos_parados_codusur on public.bigo_produtos_parados (codusur);


-- 4) Títulos: nota e telefone ------------------------------------------------
alter table public.bigo_titulos add column if not exists numnota  text;
alter table public.bigo_titulos add column if not exists telefone text;


-- 5) Segurança: mesma regra dos clientes --------------------------------------
alter table public.bigo_pedidos          enable row level security;
alter table public.bigo_produtos_parados enable row level security;

revoke all on public.bigo_pedidos, public.bigo_produtos_parados from anon, authenticated;

-- Robô "ritmo-bi": resposta do Power BI guardada por 10 minutos (só o robô lê e grava)
create table if not exists public.bigo_ritmo_cache (
  chave     text primary key,
  resposta  jsonb not null,
  criado_em timestamptz not null default now()
);
create index if not exists bigo_ritmo_cache_criado_em on public.bigo_ritmo_cache (criado_em);
alter table public.bigo_ritmo_cache enable row level security;
revoke all on public.bigo_ritmo_cache from anon, authenticated;
grant select on public.bigo_pedidos, public.bigo_produtos_parados to authenticated;

drop policy if exists "ver pedidos" on public.bigo_pedidos;
create policy "ver pedidos" on public.bigo_pedidos
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or codusur = public.bigo_meu_codusur()
         or codusur in (select public.bigo_rcas_da_minha_equipe()));

drop policy if exists "ver produtos parados" on public.bigo_produtos_parados;
create policy "ver produtos parados" on public.bigo_produtos_parados
  for select to authenticated
  using (public.bigo_meu_papel() = 'aprovador' or codusur = public.bigo_meu_codusur()
         or codusur in (select public.bigo_rcas_da_minha_equipe()));


-- 6) A capa passa a contar os pedidos em aberto pela tabela nova -------------
--    (a bigo_pedidos_abertos deixa de ser usada)
--    A função ganhou colunas novas: o Postgres exige apagar a antiga antes.
drop function if exists public.bigo_resumo_capa();
create function public.bigo_resumo_capa()
returns table (
  codusur               integer,
  nome                  text,
  clientes              integer,
  sem_compra_30         integer,
  sem_compra_90         integer,
  meta_mes              numeric,
  realizado_mes         numeric,
  realizado_ate_ontem   numeric,
  pedidos_mes           integer,
  dias_uteis            integer,
  dias_decorridos       integer,
  ultimo_dia            date,
  meta_ultimo_dia       numeric,
  realizado_ultimo_dia  numeric,
  bloqueados            integer,
  valor_bloqueado       numeric,
  abertos               integer,
  valor_aberto          numeric,
  titulos_vencidos      integer,
  clientes_vencidos     integer,
  valor_vencido         numeric,
  titulos_7d            integer,
  valor_7d              numeric,
  atualizado_em         timestamptz,
  clientes_bloqueados   integer,
  valor_titulos         numeric,
  titulos_abertos       integer
)
language sql stable security invoker set search_path = ''
as $$
  with hoje as (
    select (now() at time zone 'America/Fortaleza')::date as d
  ),
  rcas as (
    select r.codusur, r.nome from public.bigo_rcas r
    where r.codusur = public.bigo_meu_codusur()
       or (r.ativo and r.codsupervisor = public.bigo_meu_codsupervisor())
  ),
  mes as (
    select v.codusur,
      sum(v.meta) as meta_mes,
      sum(v.realizado) as realizado_mes,
      coalesce(sum(v.realizado) filter (where v.data < h.d), 0) as realizado_ate_ontem,
      sum(v.pedidos)::integer as pedidos_mes,
      (count(*) filter (where v.meta > 0))::integer as dias_uteis,
      (count(*) filter (where v.meta > 0 and v.data < h.d))::integer as dias_decorridos,
      max(v.data) filter (where v.meta > 0 and v.data < h.d) as ultimo_dia,
      max(v.atualizado_em) as atualizado_em
    from public.bigo_vendas_dia v cross join hoje h
    where v.data >= date_trunc('month', h.d)::date
      and v.data < (date_trunc('month', h.d) + interval '1 month')::date
    group by v.codusur
  ),
  ult as (
    select v.codusur, v.meta, v.realizado
    from public.bigo_vendas_dia v join mes m on m.codusur = v.codusur and v.data = m.ultimo_dia
  ),
  ped as (
    select p.codusur,
      (count(*) filter (where p.posicao = 'B'))::integer as bloqueados,
      coalesce(sum(p.valor) filter (where p.posicao = 'B'), 0) as valor_bloqueado,
      (count(*) filter (where p.posicao <> 'F'))::integer as abertos,
      coalesce(sum(p.valor) filter (where p.posicao <> 'F'), 0) as valor_aberto
    from public.bigo_pedidos p cross join hoje h
    where p.data >= date_trunc('month', h.d)::date
    group by p.codusur
  ),
  tit as (
    select t.codusur,
      (count(*) filter (where t.vencimento < h.d))::integer as titulos_vencidos,
      (count(distinct t.codcli) filter (where t.vencimento < h.d))::integer as clientes_vencidos,
      coalesce(sum(t.valor) filter (where t.vencimento < h.d), 0) as valor_vencido,
      (count(*) filter (where t.vencimento >= h.d and t.vencimento <= h.d + 7))::integer as titulos_7d,
      coalesce(sum(t.valor) filter (where t.vencimento >= h.d and t.vencimento <= h.d + 7), 0) as valor_7d,
      coalesce(sum(t.valor), 0) as valor_titulos,
      count(*)::integer as titulos_abertos
    from public.bigo_titulos t cross join hoje h
    group by t.codusur
  ),
  cli as (
    select c.codusur,
      count(*)::integer as clientes,
      (count(*) filter (where c.ultima_compra is null or c.ultima_compra < h.d - 30))::integer as sem_compra_30,
      (count(*) filter (where c.ultima_compra is null or c.ultima_compra < h.d - 90))::integer as sem_compra_90,
      (count(*) filter (where c.bloqueado))::integer as clientes_bloqueados,
      max(c.atualizado_em) as atualizado_em
    from public.bigo_clientes c cross join hoje h
    group by c.codusur
  )
  select
    r.codusur, r.nome,
    coalesce(cli.clientes, 0), coalesce(cli.sem_compra_30, 0), coalesce(cli.sem_compra_90, 0),
    coalesce(mes.meta_mes, 0), coalesce(mes.realizado_mes, 0), coalesce(mes.realizado_ate_ontem, 0),
    coalesce(mes.pedidos_mes, 0), coalesce(mes.dias_uteis, 0), coalesce(mes.dias_decorridos, 0),
    mes.ultimo_dia, ult.meta, ult.realizado,
    coalesce(ped.bloqueados, 0), coalesce(ped.valor_bloqueado, 0), coalesce(ped.abertos, 0), coalesce(ped.valor_aberto, 0),
    coalesce(tit.titulos_vencidos, 0), coalesce(tit.clientes_vencidos, 0), coalesce(tit.valor_vencido, 0),
    coalesce(tit.titulos_7d, 0), coalesce(tit.valor_7d, 0),
    greatest(mes.atualizado_em, cli.atualizado_em),
    coalesce(cli.clientes_bloqueados, 0), coalesce(tit.valor_titulos, 0), coalesce(tit.titulos_abertos, 0)
  from rcas r
  left join cli on cli.codusur = r.codusur
  left join mes on mes.codusur = r.codusur
  left join ult on ult.codusur = r.codusur
  left join ped on ped.codusur = r.codusur
  left join tit on tit.codusur = r.codusur
$$;

-- a função mudou de formato: recria a permissão
revoke all on function public.bigo_resumo_capa() from public, anon;
grant execute on function public.bigo_resumo_capa() to authenticated;


-- Conferência
select 'bigo_pedidos' as tabela, count(*) as linhas from public.bigo_pedidos
union all select 'bigo_produtos_parados', count(*) from public.bigo_produtos_parados
union all select 'clientes com a coluna telefone', count(*) from public.bigo_clientes where telefone is null or telefone is not null;

-- ===================================================================== 14 diretoria e gerente

alter table public.bigo_perfis add column if not exists codgerente integer;

alter table public.bigo_perfis drop constraint if exists bigo_perfis_papel_check;
alter table public.bigo_perfis add constraint bigo_perfis_papel_check
  check (papel in ('vendedor', 'aprovador', 'supervisor', 'diretoria', 'gerente'));

alter table public.bigo_perfis drop constraint if exists bigo_perfis_gerente_tem_codigo;
alter table public.bigo_perfis add constraint bigo_perfis_gerente_tem_codigo
  check (papel <> 'gerente' or codgerente is not null);

-- ===================================================================== 02 permissões (projetos novos sem "grant API access automatically")
-- =====================================================================
-- BelPack (BIGO): PERMISSÕES do banco
--
-- Projetos Supabase novos podem vir sem "Grant API access to new tables
-- automatically". Aí o robô (chave service_role) recebe "permission denied".
-- Este arquivo dá a cada um só o que precisa:
--   service_role (os robôs): tudo, porque é ele que copia do Power BI;
--   authenticated (quem fez login): só usar as funções de segurança/resumo
--     (o que cada um pode ver continua definido pelo RLS e pelos GRANTs do 00).
-- Pode rodar mais de uma vez.
-- =====================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Robôs
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Quem fez login: as funções usadas pela segurança (RLS) e pelas telas
grant execute on function public.bigo_meu_papel() to authenticated;
grant execute on function public.bigo_meu_codusur() to authenticated;
grant execute on function public.bigo_meu_codsupervisor() to authenticated;
grant execute on function public.bigo_rcas_da_minha_equipe() to authenticated;
grant execute on function public.bigo_resumo_equipe(integer) to authenticated;
grant execute on function public.bigo_resumo_capa() to authenticated;

-- Pedido de crédito (o id é gerado sozinho)
grant usage on all sequences in schema public to authenticated;

-- Conferência: o robô agora consegue ler a tabela de perfis
select count(*) as perfis from public.bigo_perfis;
