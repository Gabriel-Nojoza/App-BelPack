-- =====================================================================
-- BelPack (BIGO): DUAS EMPRESAS no mesmo app — BelPack e Nortão
--
-- Cada EQUIPE pertence a uma empresa (bigo_equipes.empresa), e o vendedor é da empresa da equipe dele:
--   belpack = equipes 1, 2, 3 e 4        nortao = equipes 5, 6, 7 e 8 (Pará)
-- Com isso:
--   * vendedor e supervisor do Pará passam a ler o Power BI da Nortão; os outros continuam na BelPack;
--   * o código do cliente passa a valer POR EMPRESA (existem códigos iguais para clientes diferentes);
--   * cada pedido de crédito guarda de qual empresa ele é. A aprovação continua uma só.
--
-- ORDEM: rode este arquivo e, LOGO DEPOIS, cole os 3 robôs (sincronizar-clientes, ritmo-bi, gerenciar-vendedores).
-- Entre uma coisa e outra a cópia automática pode dar erro uma vez: é esperado e ela se acerta sozinha.
--
-- Não apaga nenhum dado. Pode rodar mais de uma vez (SQL Editor > New query > Run).
--
-- Para mudar uma equipe de empresa no futuro (o robô não mexe nisso):
--   update public.bigo_equipes set empresa = 'nortao' where codsupervisor = 9;
-- =====================================================================

begin;

-- 1) A coluna "empresa" --------------------------------------------------
alter table public.bigo_equipes          add column if not exists empresa text not null default 'belpack';
alter table public.bigo_rcas             add column if not exists empresa text not null default 'belpack';
alter table public.bigo_clientes         add column if not exists empresa text not null default 'belpack';
alter table public.bigo_produtos_parados add column if not exists empresa text not null default 'belpack';
alter table public.bigo_solicitacoes     add column if not exists empresa text not null default 'belpack';
alter table public.bigo_sincronizacoes   add column if not exists empresa text not null default 'belpack';

do $$
declare t text;
begin
  foreach t in array array['bigo_equipes', 'bigo_rcas', 'bigo_clientes', 'bigo_produtos_parados', 'bigo_solicitacoes', 'bigo_sincronizacoes'] loop
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_empresa_ok');
    execute format('alter table public.%I add constraint %I check (empresa in (''belpack'', ''nortao''))', t, t || '_empresa_ok');
  end loop;
end $$;


-- 2) O código do cliente passa a valer por empresa -----------------------
-- As visões do Power BI dependem da chave antiga: saem agora e voltam no passo 6 (se existirem).
do $$
begin
  if to_regnamespace('bi') is not null then
    drop view if exists bi.creditos;
    drop view if exists bi.limite_previsto;
  end if;
end $$;

alter table public.bigo_solicitacoes drop constraint if exists bigo_solicitacoes_codcli_fkey;
alter table public.bigo_solicitacoes drop constraint if exists bigo_solicitacoes_cliente_fkey;

alter table public.bigo_clientes drop constraint if exists bigo_clientes_pkey;
alter table public.bigo_clientes add constraint bigo_clientes_pkey primary key (empresa, codcli);

alter table public.bigo_produtos_parados drop constraint if exists bigo_produtos_parados_pkey;
alter table public.bigo_produtos_parados add constraint bigo_produtos_parados_pkey primary key (empresa, codcli, codprod);


-- 3) Quem é da Nortão ----------------------------------------------------
-- Só na primeira vez (nenhuma equipe marcada ainda); depois vale o que estiver na tabela.
update public.bigo_equipes set empresa = 'nortao'
where codsupervisor in (5, 6, 7, 8)
  and not exists (select 1 from public.bigo_equipes where empresa = 'nortao');

update public.bigo_rcas r set empresa = e.empresa
from public.bigo_equipes e
where e.codsupervisor = r.codsupervisor and r.empresa <> e.empresa;

update public.bigo_clientes c set empresa = r.empresa
from public.bigo_rcas r
where r.codusur = c.codusur and c.empresa <> r.empresa
  and not exists (select 1 from public.bigo_clientes x where x.empresa = r.empresa and x.codcli = c.codcli);

update public.bigo_produtos_parados p set empresa = r.empresa
from public.bigo_rcas r
where r.codusur = p.codusur and p.empresa <> r.empresa
  and not exists (select 1 from public.bigo_produtos_parados x where x.empresa = r.empresa and x.codcli = p.codcli and x.codprod = p.codprod);

-- Pedidos de crédito já feitos: a empresa do vendedor que pediu
-- (o gatilho "ao decidir" só age para quem está logado no app; aqui é o administrador)
update public.bigo_solicitacoes s set empresa = r.empresa
from public.bigo_perfis v
join public.bigo_rcas r on r.codusur = v.codusur
where v.id = s.vendedor_id and s.empresa <> r.empresa;

alter table public.bigo_solicitacoes
  add constraint bigo_solicitacoes_cliente_fkey foreign key (empresa, codcli) references public.bigo_clientes (empresa, codcli);

create index if not exists bigo_sincronizacoes_empresa on public.bigo_sincronizacoes (empresa, status, iniciado_em desc);


-- 4) A empresa de quem está logado ----------------------------------------
-- Vendedor: a dele. Supervisor: a da equipe. Aprovadora, diretoria e gerente: vazio (as duas).
create or replace function public.bigo_minha_empresa() returns text
language sql stable security definer set search_path = ''
as $$
  select case p.papel
    when 'vendedor'   then coalesce((select r.empresa from public.bigo_rcas r where r.codusur = p.codusur), 'belpack')
    when 'supervisor' then coalesce((select e.empresa from public.bigo_equipes e where e.codsupervisor = p.codsupervisor), 'belpack')
  end
  from public.bigo_perfis p
  where p.id = auth.uid() and p.ativo
$$;
revoke all on function public.bigo_minha_empresa() from public, anon;
grant execute on function public.bigo_minha_empresa() to authenticated, service_role;


-- 5) Pedido de crédito: o banco preenche a empresa sozinho ------------------
create or replace function public.bigo_ao_criar_solicitacao() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is null then  -- feito pelo administrador no painel do Supabase
    return new;
  end if;
  new.vendedor_id    := auth.uid();
  new.empresa        := coalesce(public.bigo_minha_empresa(), 'belpack');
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

drop policy if exists "vendedor pede" on public.bigo_solicitacoes;
create policy "vendedor pede" on public.bigo_solicitacoes
  for insert to authenticated
  with check (
    public.bigo_meu_papel() = 'vendedor'
    and exists (
      select 1 from public.bigo_clientes c
      where c.empresa = bigo_solicitacoes.empresa
        and c.codcli = bigo_solicitacoes.codcli
        and c.codusur = public.bigo_meu_codusur()
    )
  );


-- 6) Visões do Power BI (só se o 11-power-bi.sql já foi rodado): ganham a coluna "empresa" ----
do $$
begin
  if to_regnamespace('bi') is null then return; end if;

  execute $v$
    create view bi.creditos as
    select
      s.id                                                         as id_pedido,
      (s.criado_em at time zone 'America/Sao_Paulo')               as pedido_em,
      (s.criado_em at time zone 'America/Sao_Paulo')::date         as data_pedido,
      case s.tipo when 'credito' then 'Crédito' else 'Aumento de limite' end as tipo,
      case s.status
        when 'pendente' then 'Aguardando'
        when 'aprovado' then 'Aprovado (falta lançar)'
        when 'lancado'  then 'Lançado no Winthor'
        when 'recusado' then 'Recusado'
      end                                                          as situacao,
      s.valor                                                      as valor_pedido,
      s.valor_aprovado,
      c.codcli,
      c.nome                                                       as cliente,
      coalesce(v.codusur, c.codusur)                               as codusur,
      v.nome                                                       as vendedor,
      r.codsupervisor,
      e.nome                                                       as supervisor,
      a.nome                                                       as aprovador,
      (s.decidido_em at time zone 'America/Sao_Paulo')             as decidido_em,
      (s.lancado_em  at time zone 'America/Sao_Paulo')             as lancado_em,
      round((extract(epoch from (s.decidido_em - s.criado_em)) / 3600)::numeric, 1) as horas_ate_decidir,
      s.num_pedido,
      s.valor_pedido                                               as valor_do_pedido_de_venda,
      s.nf,
      s.motivo                                                     as motivo_recusa,
      s.observacao,
      s.empresa
    from public.bigo_solicitacoes s
    join public.bigo_clientes c       on c.empresa = s.empresa and c.codcli = s.codcli
    left join public.bigo_perfis v    on v.id = s.vendedor_id
    left join public.bigo_perfis a    on a.id = s.aprovador_id
    left join public.bigo_rcas r      on r.codusur = coalesce(v.codusur, c.codusur)
    left join public.bigo_equipes e   on e.codsupervisor = r.codsupervisor
  $v$;

  execute $v$
    create view bi.limite_previsto as
    select
      c.codcli,
      c.nome                                                       as cliente,
      c.codusur,
      c.limite                                                     as limite_winthor,
      c.em_aberto,
      c.disponivel                                                 as disponivel_winthor,
      coalesce(sum(s.valor_aprovado) filter (where s.status = 'aprovado' and s.tipo = 'limite'), 0)  as limite_a_lancar,
      coalesce(sum(s.valor_aprovado) filter (where s.status = 'aprovado' and s.tipo = 'credito'), 0) as credito_a_lancar,
      c.limite + coalesce(sum(s.valor_aprovado) filter (where s.status = 'aprovado' and s.tipo = 'limite'), 0) as limite_previsto,
      count(*) filter (where s.status = 'pendente')                as pedidos_aguardando,
      (c.atualizado_em at time zone 'America/Sao_Paulo')           as winthor_copiado_em,
      c.empresa
    from public.bigo_clientes c
    join public.bigo_solicitacoes s on s.empresa = c.empresa and s.codcli = c.codcli
    group by c.empresa, c.codcli
  $v$;
end $$;

commit;

-- A API do Supabase relê as tabelas (para enxergar a coluna e a ligação nova)
notify pgrst, 'reload schema';

-- Conferência: equipes 1 a 4 = belpack; 5 a 8 = nortao
select e.codsupervisor, e.nome as equipe, e.empresa,
       (select count(*) from public.bigo_rcas r where r.codsupervisor = e.codsupervisor and r.ativo) as vendedores_ativos,
       (select count(*) from public.bigo_clientes c join public.bigo_rcas r on r.codusur = c.codusur
         where r.codsupervisor = e.codsupervisor and c.empresa = e.empresa) as clientes_no_app
from public.bigo_equipes e
order by e.codsupervisor;
