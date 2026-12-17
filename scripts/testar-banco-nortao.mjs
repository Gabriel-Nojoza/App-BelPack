// Testa o supabase/17-nortao.sql (BelPack e Nortão no mesmo app) num Postgres de mentira, sem mexer no banco de verdade.
// Como rodar: numa pasta fora do projeto, "npm install @electric-sql/pglite@0.2.17"; depois, aqui:
//   set BIGO_PGLITE=C:\caminho\node_modules\@electric-sql\pglite\dist\index.js
//   node scripts/testar-banco-nortao.mjs
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const { PGlite } = await import(process.env.BIGO_PGLITE ? pathToFileURL(process.env.BIGO_PGLITE).href : "@electric-sql/pglite");
const db = new PGlite();
const arquivo = (nome) => readFileSync(new URL(`../supabase/${nome}`, import.meta.url), "utf8");
let falhas = 0;
const confere = (nome, veio, esperado) => {
  const certo = JSON.stringify(veio) === JSON.stringify(esperado);
  if (!certo) falhas++;
  console.log(`${certo ? "ok  " : "ERRO"} ${nome}${certo ? "" : `  veio ${JSON.stringify(veio)}, esperado ${JSON.stringify(esperado)}`}`);
};
const lista = async (sql) => (await db.query(sql)).rows.map((r) => Object.values(r)[0]);
async function como(id, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);`);
  try {
    return (await db.query(sql)).rows.map((r) => Object.values(r)[0]);
  } catch (e) {
    return `recusado: ${e.message.slice(0, 60)}`;
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

// O Supabase de mentira
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create publication supabase_realtime;`);
await db.exec(arquivo("00-instalar-banco-novo.sql"));
await db.exec(arquivo("11-power-bi.sql"));

const ID = { aprova: 1, vendBel: 2, vendNor: 3, supBel: 4, supNor: 5 };
for (const k in ID) ID[k] = `00000000-0000-0000-0000-00000000000${ID[k]}`;
await db.exec(`
  insert into auth.users (id) values ${Object.values(ID).map((i) => `('${i}')`).join(",")};
  insert into bigo_perfis (id, nome, papel, codusur, codsupervisor) values
    ('${ID.aprova}', 'Aprova', 'aprovador', null, null), ('${ID.vendBel}', 'Vend Bel', 'vendedor', 15, null),
    ('${ID.vendNor}', 'Vend Nor', 'vendedor', 13, null), ('${ID.supBel}', 'Sup Bel', 'supervisor', null, 2), ('${ID.supNor}', 'Sup Nor', 'supervisor', null, 5);
  insert into bigo_equipes (codsupervisor, nome) select n, 'Equipe ' || n from generate_series(1, 8) n;
  insert into bigo_rcas (codusur, nome, codsupervisor) values (15, 'Bel', 2), (13, 'Nor', 5), (5, 'Sem equipe', null);
  insert into bigo_clientes (codcli, nome, codusur, limite) values (100, 'Cliente Bel', 15, 1000), (200, 'Cliente Nor', 13, 500);
  insert into bigo_produtos_parados (codcli, codusur, codprod) values (100, 15, 1), (200, 13, 1);
  insert into bigo_solicitacoes (codcli, vendedor_id, tipo, valor) values (200, '${ID.vendNor}', 'credito', 50);`);

for (const vez of [1, 2]) {
  await db.exec(arquivo("17-nortao.sql"));
  confere(`${vez}ª vez: equipes da Nortão`, await lista("select codsupervisor from bigo_equipes where empresa = 'nortao' order by 1"), [5, 6, 7, 8]);
  confere(`${vez}ª vez: vendedores`, await lista("select codusur || ':' || empresa from bigo_rcas order by codusur"), ["5:belpack", "13:nortao", "15:belpack"]);
  confere(`${vez}ª vez: clientes`, await lista("select codcli || ':' || empresa from bigo_clientes order by codcli"), ["100:belpack", "200:nortao"]);
  confere(`${vez}ª vez: produtos parados`, await lista("select codcli || ':' || empresa from bigo_produtos_parados order by codcli"), ["100:belpack", "200:nortao"]);
  confere(`${vez}ª vez: pedido de crédito antigo`, await lista("select empresa from bigo_solicitacoes"), ["nortao"]);
}

// Mesmo código de cliente nas duas empresas (pessoas diferentes)
await db.exec("insert into bigo_clientes (empresa, codcli, nome, codusur, limite) values ('nortao', 100, 'Outra pessoa', 13, 10)");
confere("minha empresa: vendedor BelPack", await como(ID.vendBel, "select bigo_minha_empresa()"), ["belpack"]);
confere("minha empresa: supervisor Nortão", await como(ID.supNor, "select bigo_minha_empresa()"), ["nortao"]);
confere("minha empresa: aprovadora (as duas)", await como(ID.aprova, "select bigo_minha_empresa()"), [null]);
confere("vendedor BelPack só vê os clientes dele", await como(ID.vendBel, "select nome from bigo_clientes order by 1"), ["Cliente Bel"]);
confere("vendedor Nortão só vê os clientes dele", await como(ID.vendNor, "select nome from bigo_clientes order by 1"), ["Cliente Nor", "Outra pessoa"]);
confere("supervisor BelPack não vê a Nortão", await como(ID.supBel, "select distinct empresa from bigo_clientes"), ["belpack"]);
confere("supervisor Nortão não vê a BelPack", await como(ID.supNor, "select distinct empresa from bigo_clientes"), ["nortao"]);
confere("aprovadora vê as duas", await como(ID.aprova, "select distinct empresa from bigo_clientes order by 1"), ["belpack", "nortao"]);

// Pedidos de crédito: a empresa é a do vendedor, mesmo que o app mande outra
const pede = (codcli, extra = "") => `insert into bigo_solicitacoes (codcli, tipo, valor${extra ? ", empresa" : ""}) values (${codcli}, 'limite', 10${extra})`;
confere("vendedor Nortão pede (código repetido)", typeof (await como(ID.vendNor, pede(100))), "object");
confere("vendedor BelPack pede dizendo ser Nortão", typeof (await como(ID.vendBel, pede(100))), "object");
confere("cada pedido ligado ao cliente certo", await lista("select c.nome from bigo_solicitacoes s join bigo_clientes c using (empresa, codcli) where s.codcli = 100 order by s.id"), ["Outra pessoa", "Cliente Bel"]);
confere("BelPack não pede para cliente da Nortão", String(await como(ID.vendBel, pede(200))).startsWith("recusado"), true);
confere("Power BI: pedidos com a empresa", await lista("select empresa from bi.creditos order by id_pedido"), ["nortao", "nortao", "belpack"]);
confere("Power BI: funções continuam", (await lista("select json_array_length(bi_limite_previsto())"))[0], 3);
confere("capa do vendedor continua", await como(ID.vendNor, "select clientes from bigo_resumo_capa()"), [2]);
console.log(falhas ? `${falhas} ERRO(S)` : "Tudo certo.");
process.exit(falhas ? 1 : 0);
