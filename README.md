# BIGO — App de Vendas da BelPack Embalagens

App de vendas ligado ao Power BI do Winthor: o vendedor vê a meta, os clientes sem compra, os títulos,
os pedidos e a ficha de cada cliente, e pede crédito ou aumento de limite; o supervisor acompanha a equipe;
a aprovação decide os pedidos de crédito e cria os acessos.

Cópia do app de demonstração (`C:\Users\gabri\solucao-demo`, commit 440fc68), com o mesmo visual e as mesmas telas,
ligada ao Power BI da BelPack:

- Workspace **BOT BELPACK MODELO** (id `9be2e484-5b9b-4230-803b-4af37d70db9d`).
- Modelo semântico **BELPACK_COMERCIAL** — id **ainda não pego**. No código está `PREENCHER_ID_BELPACK_COMERCIAL`
  (em `supabase/functions/*/index.ts`); o segredo `PBI_DATASET_ID` do Supabase tem prioridade sobre ele.
- O robô do Power BI (SOLUCAO-N8N) precisa estar como **Contribuidor** nesse workspace.
- Banco: projeto Supabase **próprio da BelPack** (não usar o "Portifolio" da demonstração).
- Logo da barra do topo: `public/marca/belpack/logo.png` (recortado de `referencias/logo-belpack-original.png`).

## Telas
- **Vendedor:** Início (meta do mês, avisos do dia e atalhos), Meta (área azul da tela de Ritmo do BI, filtros no logo "BI ▾"), Clientes sem compra (20/30/60/90 dias),
  Títulos em aberto, Meus pedidos, Ficha do cliente e Pedir crédito/limite.
- **Supervisor:** Início, Meta por vendedor (área azul + tabela da tela de Ritmo, com filtros), Clientes sem compra,
  Pedidos da equipe, Títulos vencidos e Raio-x do vendedor (com "Ver telas dele").
- **Aprovação:** Fila, Para lançar, Histórico e Acessos (criar vendedores e supervisores).

## Como funciona
- **Next.js 16** (telas) + **Supabase** (login, banco e segurança por linha).
- Robôs (Edge Functions do Supabase, em `supabase/functions`):
  - `sincronizar-clientes`: a cada 15 minutos, se o Power BI atualizou, copia clientes, saldos, metas,
    pedidos, títulos e produtos parados;
  - `gerenciar-vendedores`: cria e gerencia os acessos (usado pela tela Acessos);
  - `ritmo-bi`: os números da tela de Meta (vendedor) e da Meta por vendedor (supervisor) com os filtros do logo
    (tipo de venda, período, filial, fornecedor, vendedor). Pergunta ao Power BI na hora e guarda 10 minutos;
  - `creditos-bi`: o link com chave que entrega os pedidos de crédito ao Power BI.

## Rodar no computador
1. `.env.local` com `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` do projeto Supabase.
2. `npm install` e `npm run dev` → http://localhost:3000

## Montar um banco novo (Supabase)
1. SQL Editor: `supabase/00-instalar-banco-novo.sql` (cria tudo, sem dados).
2. Edge Functions > Secrets: `PBI_TENANT_ID`, `PBI_CLIENT_ID`, `PBI_CLIENT_SECRET` e `PBI_DATASET_ID` (o modelo do Power BI).
3. Publicar os robôs: `sincronizar-clientes` (Verify JWT ligado), `gerenciar-vendedores` e `ritmo-bi` (Verify JWT desligado: eles conferem o login sozinhos).
4. Authentication > Add user (a aprovação) e `supabase/01-primeiro-acesso.sql`.
5. `supabase/06-agendar-sincronizacao.sql` (com a chave anon) para a cópia automática.

Banco que já existia antes do robô ritmo-bi: rodar `supabase/13-ritmo-bi.sql` (tabela do cache).

## Publicar no servidor
Ver `PUBLICAR-NA-VPS.md` (PM2 na porta 3030, nome `belpack`).
