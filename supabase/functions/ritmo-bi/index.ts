// @ts-nocheck -- código para o Deno do Supabase (sem tipos); o app só o importa para rodar no computador
// =====================================================================
// BelPack (BIGO): robô "ritmo-bi" (Edge Function do Supabase)
//
// Os números da tela de Meta (vendedor) e da Meta por vendedor (supervisor), com os
// FILTROS do logo: tipo de venda, período, filial, fornecedor e vendedor.
// Como os filtros combinam de qualquer jeito, o robô pergunta ao Power BI na hora
// (mesmos dados do BI) e guarda a resposta por 10 minutos (tabela bigo_ritmo_cache).
//
// POST { acao: "ritmo", filtros, codusur? }   -> indicadores por vendedor + venda/meta por dia
// POST { acao: "opcoes", codusur? }           -> filiais, tipos de venda e fornecedores para o painel
// POST { acao: "clientes" | "pedidos" | "titulos", filtros } -> telas do supervisor com os mesmos filtros
// POST { acao: "fornecedores", filtros }       -> venda por fornecedor (com o mesmo período do ano anterior)
// POST { acao: "raiox", filtros: { fornecedor } } -> raio-x de um fornecedor (mês a mês, produtos, seções)
// Só a DIRETORIA (a empresa toda, com lucro e margem):
// POST { acao: "empresa" | "ano" | "gerentes" | "filiais" | "supervisores" | "vendedores", filtros }
//   codusur: o supervisor vendo as telas de um vendedor da equipe.
//   filtros.empresa: "belpack" | "nortao" | vazio (todas as que a pessoa pode ver).
//
// DUAS EMPRESAS (BelPack e Nortão), cada uma com o seu modelo no Power BI. A empresa do vendedor é a da equipe
// dele (bigo_equipes.empresa -> bigo_rcas.empresa, supabase/17-nortao.sql): vendedor e supervisor leem só o modelo
// da empresa deles; diretoria e gerente leem as duas e o robô soma.
//
// Quem pode: vendedor (só ele), supervisor (só a equipe dele), gerente (as equipes da gerência, sem margem)
// e diretoria (as duas empresas). Confere o login a cada chamada.
// Publicar com "Verify JWT" DESLIGADO (o robô confere o login sozinho, como o gerenciar-vendedores).
// Segredos: os mesmos do sincronizar-clientes (PBI_TENANT_ID, PBI_CLIENT_ID, PBI_CLIENT_SECRET).
// Precisa do supabase/13-ritmo-bi.sql (tabela do cache) e do 17-nortao.sql (empresa de cada vendedor).
// Sem bibliotecas (só fetch), para colar no editor do Supabase.
// =====================================================================

// As duas empresas do app, cada uma com o seu modelo no workspace Z_BIGO_BELPACK. Se o código do modelo sumir
// (publicar de novo pode criar outro), o robô acha pelo nome.
// ATENÇÃO: até 04/12/2026 os dois modelos têm os MESMOS pedidos (a Nortão nasceu de uma cópia da BelPack).
// Nunca somar os dois inteiros: cada vendedor conta só no modelo da empresa dele (bigo_rcas.empresa).
const EMPRESAS = {
  belpack: { nome: "BelPack", dataset: "c015756e-5b30-47fc-bf23-17f68a139d19", modelo: "BELPACK_COMERCIAL_ROBO" },
  nortao: { nome: "Nortão", dataset: "09be64bd-f14b-4f9a-b1e4-aeb7d4a331f6", modelo: "NORTAO_NORTEPACK_ROBO" },
};
const empresaOk = (e) => (Object.hasOwn(EMPRESAS, e ?? "") ? e : "belpack");
const CACHE_MINUTOS = 10;
const VERSAO = 7; // muda quando a conta muda (invalida o cache antigo). 3 = regras da Ritmo; 4 = "hoje" do BI; 5 = cadastros e "faltam" do BI; 6 = modelo BELPACK_COMERCIAL_ROBO; 7 = duas empresas e lucro oficial

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class ErroDoUsuario extends Error {} // erro que pode ser mostrado na tela como está

// ---------------------------------------------------------------- chaves
function prepararEnv(original) {
  const env = { ...original };
  if (!env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_SECRET_KEYS) {
    try {
      const chaves = JSON.parse(env.SUPABASE_SECRET_KEYS);
      env.SUPABASE_SERVICE_ROLE_KEY = chaves.default ?? Object.values(chaves)[0];
    } catch {
      // cai no erro de segredo faltando
    }
  }
  if (!env.SUPABASE_ANON_KEY && env.SUPABASE_PUBLISHABLE_KEYS) {
    try {
      const chaves = JSON.parse(env.SUPABASE_PUBLISHABLE_KEYS);
      env.SUPABASE_ANON_KEY = chaves.default ?? Object.values(chaves)[0];
    } catch {
      // opcional
    }
  }
  return env;
}

// ---------------------------------------------------------------- Supabase
async function banco(env, http, caminho, opcoes = {}) {
  const r = await http(`${env.SUPABASE_URL}/rest/v1/${caminho}`, {
    ...opcoes,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(opcoes.headers ?? {}),
    },
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`Banco respondeu ${r.status}: ${texto.slice(0, 200)}`);
  return texto ? JSON.parse(texto) : null;
}

// Quem está chamando e quais vendedores pode ver (cada vendedor com a empresa dele: bigo_rcas.empresa)
async function quemChamou(env, http, authorization) {
  const token = (authorization ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new ErroDoUsuario("Faça login de novo.");
  const r = await http(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new ErroDoUsuario("Sua sessão expirou. Saia e entre de novo.");
  const usuario = await r.json();
  const [perfil] = await banco(env, http, `bigo_perfis?select=*&id=eq.${encodeURIComponent(usuario.id)}`);
  if (!perfil || !perfil.ativo) throw new ErroDoUsuario("Acesso não encontrado.");
  // Diretoria: todos os vendedores das duas empresas; vê lucro e margem
  if (perfil.papel === "diretoria") return { papel: "diretoria", rcas: await banco(env, http, "bigo_rcas?select=*&order=codusur"), margem: true };
  // Gerente: as telas da diretoria, só com os vendedores das equipes da gerência dele e sem lucro e margem
  if (perfil.papel === "gerente" && Number.isInteger(perfil.codgerente)) {
    return { papel: "gerente", rcas: await vendedoresDaGerencia(env, http, perfil.codgerente), margem: false };
  }
  if (perfil.papel === "vendedor" && Number.isInteger(perfil.codusur)) {
    const rcas = await banco(env, http, `bigo_rcas?select=*&codusur=eq.${perfil.codusur}`);
    return { papel: "vendedor", rcas: rcas.length ? rcas : [{ codusur: perfil.codusur, nome: "" }] };
  }
  if (perfil.papel === "supervisor" && Number.isInteger(perfil.codsupervisor)) {
    const rcas = await banco(env, http, `bigo_rcas?select=*&codsupervisor=eq.${perfil.codsupervisor}&ativo=eq.true&order=codusur`);
    return { papel: "supervisor", rcas };
  }
  throw new ErroDoUsuario("Esta tela é do vendedor e do supervisor.");
}

// Vendedores da gerência = os das equipes (supervisores) que venderam pela gerência nos últimos 120 dias
// (PEDIDOS[CODGERENTE] do Winthor), com a equipe de cada vendedor como está no app (bigo_rcas).
async function vendedoresDaGerencia(env, http, codgerente) {
  const consulta = `EVALUATE CALCULATETABLE(VALUES(PEDIDOS[CODSUPERVISOR]), PEDIDOS[CODGERENTE] = ${codgerente}, PEDIDOS[DATA] >= TODAY() - 120)`;
  const linhas = (await Promise.all(Object.keys(EMPRESAS).map((e) => powerBi({ ...env, EMPRESA: e }, http, consulta)))).flat();
  const equipes = [...new Set(linhas.map((l) => Number(l.CODSUPERVISOR)).filter((n) => Number.isInteger(n) && n > 0))];
  if (!equipes.length) throw new ErroDoUsuario("Nenhuma equipe encontrada para a sua gerência no Power BI.");
  return banco(env, http, `bigo_rcas?select=*&codsupervisor=in.(${equipes.join(",")})&order=codusur`);
}

// ---------------------------------------------------------------- Power BI
let tokenGuardado = null; // { valor, ate } — vale ~50 min, reaproveita entre chamadas

async function tokenPowerBi(env, http) {
  if (tokenGuardado && tokenGuardado.ate > Date.now()) return tokenGuardado.valor;
  const t = await http(`https://login.microsoftonline.com/${env.PBI_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env.PBI_CLIENT_ID,
      client_secret: env.PBI_CLIENT_SECRET,
      scope: "https://analysis.windows.net/powerbi/api/.default",
    }),
  });
  const tj = await t.json();
  if (!t.ok) throw new Error(`Microsoft recusou a chave do Power BI: ${tj.error_description ?? tj.error}`);
  tokenGuardado = { valor: tj.access_token, ate: Date.now() + Math.max(60, (tj.expires_in ?? 3600) - 600) * 1000 };
  return tokenGuardado.valor;
}

// O modelo pode ser publicado de novo com OUTRO código (apagar e publicar cria um id novo; aconteceu em 01/12/2026).
// env.EMPRESA diz de qual empresa é a pergunta. Se o código da constante não existir mais, acha o modelo pelo NOME no workspace e passa a usar esse.
const WORKSPACE = "13575d47-0f53-4a68-a4c4-4382dca85ab0"; // Z_BIGO_BELPACK
const modeloPeloNome = {}; // empresa -> id achado pelo nome (vale enquanto o robô estiver aceso)
async function consultarModelo(env, http, token, consulta) {
  const pedir = (id) =>
    http(`https://api.powerbi.com/v1.0/myorg/datasets/${id}/executeQueries`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ queries: [{ query: consulta }], serializerSettings: { includeNulls: true } }),
    });
  const empresa = empresaOk(env.EMPRESA);
  const atual = modeloPeloNome[empresa] ?? EMPRESAS[empresa].dataset;
  let r = await pedir(atual);
  if (r.status === 404) {
    const l = await http(`https://api.powerbi.com/v1.0/myorg/groups/${WORKSPACE}/datasets`, { headers: { Authorization: `Bearer ${token}` } });
    if (l.ok) {
      const nome = EMPRESAS[empresa].modelo;
      const [achado] = ((await l.json()).value ?? [])
        .filter((d) => d.name === nome)
        .sort((a, b) => String(b.createdDate ?? "").localeCompare(String(a.createdDate ?? "")));
      if (achado && achado.id !== atual) {
        modeloPeloNome[empresa] = achado.id;
        r = await pedir(achado.id);
      }
    }
  }
  return r;
}

async function powerBi(env, http, consulta) {
  const token = await tokenPowerBi(env, http);
  const r = await consultarModelo(env, http, token, consulta);
  const texto = await r.text();
  if (!r.ok) throw new Error(`Power BI respondeu ${r.status}: ${texto.slice(0, 300)}`);
  const linhas = JSON.parse(texto).results[0].tables[0].rows ?? [];
  return linhas.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k.replace(/^.*\[(.*)\]$/, "$1"), v])));
}

// ---------------------------------------------------------------- datas
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const soDia = (v) => (v ? String(v).slice(0, 10) : null);
export const hojeFortaleza = (agora = new Date()) => agora.toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
function somaDias(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
function inicioMes(iso, mesesAntes = 0) {
  const [a, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 - mesesAntes, 1)).toISOString().slice(0, 10);
}
const fimMes = (iso) => somaDias(inicioMes(somaDias(inicioMes(iso), 32)), -1);
const dataDax = (iso) => `DATE(${Number(iso.slice(0, 4))}, ${Number(iso.slice(5, 7))}, ${Number(iso.slice(8, 10))})`;

// ---------------------------------------------------------------- filtros
// Só aceita o que a tela manda (números e datas); nada vira texto livre dentro da consulta.
export function limparFiltros(bruto) {
  const f = bruto && typeof bruto === "object" ? bruto : {};
  const inteiros = (v) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 100000))] : []);
  const tipos = inteiros(f.tipos).filter((n) => n < 100);
  const periodo = ["ontem", "hoje", "anterior", "personalizado"].includes(f.periodo) ? f.periodo : "ontem";
  const de = typeof f.de === "string" && ISO.test(f.de) ? f.de : null;
  const ate = typeof f.ate === "string" && ISO.test(f.ate) ? f.ate : null;
  const filial = f.filial !== null && f.filial !== undefined && /^\d{1,4}$/.test(String(f.filial)) ? String(Number(f.filial)) : null;
  const fornecedor = Number.isInteger(Number(f.fornecedor)) && Number(f.fornecedor) > 0 ? Number(f.fornecedor) : null;
  const vendedores = inteiros(f.vendedores);
  const vencimento = ["todos", "mes", "anterior"].includes(f.vencimento) ? f.vencimento : "todos";
  const empresa = Object.hasOwn(EMPRESAS, f.empresa ?? "") ? f.empresa : null; // null = todas as que a pessoa pode ver
  return { tipos: tipos.length ? tipos.sort((a, b) => a - b) : [1, 5], periodo, de, ate, filial, fornecedor, vendedores, vencimento, empresa };
}

// Datas do período escolhido.
//   ini..fim   = o que conta como "realizado"
//   mesIni..mesFim = de onde vem a meta e os dias úteis (o mês inteiro, ou o intervalo personalizado)
//   dadosAte = como o "Dados até" da página Ritmo: os dias úteis que FALTAM contam a partir dele (inclusive)
//              até o fim do mês. Mês fechado: o BI ainda conta o último dia ("Faltam 1 dias").
export function montarPeriodo(f, hoje) {
  if (f.periodo === "anterior") {
    const ini = inicioMes(hoje, 1);
    const fim = somaDias(inicioMes(hoje), -1);
    return { ini, fim, mesIni: ini, mesFim: fim, dadosAte: fim };
  }
  if (f.periodo === "personalizado") {
    if (!f.de || !f.ate || f.de > f.ate) throw new ErroDoUsuario("Escolha a data de início e de fim do período.");
    if (somaDias(f.de, 370) < f.ate) throw new ErroDoUsuario("O período personalizado pode ter até 1 ano.");
    return { ini: f.de, fim: f.ate, mesIni: f.de, mesFim: f.ate, dadosAte: somaDias(f.ate, 1) };
  }
  const mesIni = inicioMes(hoje);
  const fim = f.periodo === "hoje" ? hoje : somaDias(hoje, -1);
  const mesFim = fimMes(hoje);
  return { ini: mesIni, fim, mesIni, mesFim, dadosAte: hoje < mesFim ? hoje : mesFim };
}

// ---------------------------------------------------------------- consultas DAX
const P = "PEDIDOS";
const F = "VENDAS_RESUMO_FATURAMENTO";
const DIA = "'Conf Data'[Data]"; // calendário das medidas oficiais "APP ..."
const M = "'353_CADASTRAR_META_DIARIA'";
const T = "'1219_contas_areceber'";

// Uma linha por vendedor com todos os indicadores da tela de Ritmo do BI.
// rcas = null (diretoria): todos os vendedores que têm meta ou pedido no período (os que a Ritmo mostra).
// As regras foram conferidas, coluna por coluna, com a página Ritmo do BELPACK_COMERCIAL:
//   Faturado = medida [Vl Faturados _HTML] (venda faturada − devoluções − devoluções avulsas)
//   PMR      = medida [Prazo Medio Receb. _HTML BELPACK]
//   Cadast   = medida [Clientes Cadastro _HTML BELPACK] (o BI conta até o último dia às 00:00: quem foi
//              cadastrado durante o último dia do período fica de fora — igual ao BI de propósito)
//   Desc     = (valor do pedido ÷ valor de tabela − 1); PTABELA do pedido já é o valor de tabela da linha
//              inteira (não multiplicar pela quantidade)
export function consultaVendedores(rcas, f, p, detalhe = !rcas) {
  const quem = (coluna) => `${coluna} = c`;
  const doPedido = [
    `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
    `${P}[DATA] >= _ini && ${P}[DATA] <= _fim`,
  ].filter(Boolean);
  const ped = (extra = []) => [quem(`${P}[CODUSUR]`), ...doPedido, ...extra].join(", ");
  // Filtros pelas dimensões do modelo, do jeito que os segmentadores da página Ritmo filtram as medidas
  const dims = [
    `TREATAS({c}, PCUSUARI[CODUSUR])`,
    `FILTER(ALL(Calendario[Date]), Calendario[Date] >= _ini && Calendario[Date] <= _fim)`,
    `TREATAS({${f.tipos.join(", ")}}, CONDVENDA[Tipo Venda])`,
    f.filial ? `TREATAS({"${f.filial}"}, 'Nome Filial'[Cod])` : null,
    f.fornecedor ? `TREATAS({${f.fornecedor}}, PCFORNEC[CODFORNEC])` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const doMeta = [`${M}[DATA] >= _mi && ${M}[DATA] <= _mf`, f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null].filter(Boolean);
  const meta = [quem(`${M}[CODUSUR]`), ...doMeta].join(", ");
  // Quem entra: a lista de vendedores, ou (diretoria) todos com pedido ou meta no período
  const linhas = rcas
    ? `SELECTCOLUMNS({${rcas.join(", ")}}, "codusur", [Value])`
    : `DISTINCT(UNION(
      SELECTCOLUMNS(CALCULATETABLE(VALUES(${P}[CODUSUR]), ${doPedido.join(", ")}), "codusur", ${P}[CODUSUR]),
      SELECTCOLUMNS(CALCULATETABLE(VALUES(${M}[CODUSUR]), ${[...doMeta, `${M}[VLVENDAPREV] > 0`].join(", ")}), "codusur", ${M}[CODUSUR])))`;
  const col = (nome, expr) => `"${nome}", VAR c = [codusur] RETURN ${expr}`;
  return `DEFINE
  VAR _ini = ${dataDax(p.ini)}
  VAR _fim = ${dataDax(p.fim)}
  VAR _mi = ${dataDax(p.mesIni)}
  VAR _mf = ${dataDax(p.mesFim)}
EVALUATE
ADDCOLUMNS(
  ${linhas},
  ${col("meta", `CALCULATE(SUM(${M}[VLVENDAPREV]), ${meta})`)},
  ${col("ped", `CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped()})`)},
  ${col("tabela", `CALCULATE(SUM(${P}[PTABELA]), ${ped()})`)},
  ${col("aberto", `CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped([`${P}[POSICAO] <> "F"`])})`)},
  ${col("pedidos", `CALCULATE(DISTINCTCOUNT(${P}[NUMPED]), ${ped()})`)},
  ${col("clientes", `CALCULATE(DISTINCTCOUNT(${P}[CODCLI]), ${ped()})`)},
  ${col("mix", `CALCULATE(DISTINCTCOUNT(${P}[CODPROD]), ${ped()})`)},
  ${col("fat", `CALCULATE([Vl Faturados _HTML], ${dims})`)},
  ${col("pmr", `CALCULATE([Prazo Medio Receb. _HTML BELPACK], ${dims})`)},
  ${col("cadastros", `CALCULATE([Clientes Cadastro _HTML BELPACK], ${dims})`)},${
    !detalhe
      ? ""
      : `
  ${col("nome", `CALCULATE(MAX(PCUSUARI[NOME]), REMOVEFILTERS(), PCUSUARI[CODUSUR] = c)`)},
  ${col("sup", `CALCULATE(MAX(${P}[CODSUPERVISOR]), ${ped()})`)},
  ${col("ger", `CALCULATE(MAX(${P}[CODGERENTE]), ${ped()})`)},`
  }
  "atualizado", MAX(Atualizacao[Data e Hora Certa])
)`;
}

// Meta e venda de cada dia (somadas dos vendedores escolhidos): gráficos, dias úteis e último dia útil.
// rcas = null: a empresa toda.
export function consultaDias(rcas, f, p) {
  const lista = rcas ? `{${rcas.join(", ")}}` : null;
  const ped = [
    lista ? `${P}[CODUSUR] IN ${lista}` : null,
    `${P}[DATA] = d`,
    `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const meta = [lista ? `${M}[CODUSUR] IN ${lista}` : null, `${M}[DATA] = d`, f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null].filter(Boolean).join(", ");
  return `EVALUATE
ADDCOLUMNS(
  CALENDAR(${dataDax(p.mesIni)}, ${dataDax(p.mesFim)}),
  "meta", VAR d = [Date] RETURN CALCULATE(SUM(${M}[VLVENDAPREV]), ${meta}),
  "metaEmpresa", VAR d = [Date] RETURN CALCULATE(SUM(${M}[VLVENDAPREV]), ${M}[DATA] = d),
  "real", VAR d = [Date] RETURN CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped})
)`;
}

// ---- Telas do supervisor (Clientes, Pedidos e Títulos) com os mesmos filtros

// Clientes sem compra: última compra e total dos 6 meses cheios de cada cliente, COM o vendedor
export function consultaCompras(rcas, f, hoje) {
  const filtros = [
    `${P}[CODUSUR] IN {${rcas.join(", ")}}`,
    `${P}[DATA] >= ${dataDax(inicioMes(hoje, 6))}`,
    `${P}[POSICAO] <> "C"`,
    `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
  ].filter(Boolean);
  return `EVALUATE
SUMMARIZECOLUMNS(${P}[CODUSUR], ${P}[CODCLI],
  FILTER(${P}, ${filtros.join(" && ")}),
  "ultima", MAX(${P}[DATA]),
  "cheios", CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), KEEPFILTERS(${P}[DATA] < ${dataDax(inicioMes(hoje))})))`;
}

// Pedidos da equipe: pedidos ainda não faturados (posição diferente de F) no período
export function consultaAbertos(rcas, f, p) {
  const filtros = [
    `${P}[CODUSUR] IN {${rcas.join(", ")}}`,
    `${P}[DATA] >= ${dataDax(p.ini)} && ${P}[DATA] <= ${dataDax(p.fim)}`,
    `${P}[POSICAO] <> "F" && ${P}[POSICAO] <> "C"`,
    `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
  ].filter(Boolean);
  return `EVALUATE
SUMMARIZECOLUMNS(${P}[CODUSUR], ${P}[NUMPED], ${P}[CODCLI], ${P}[CLIENTE], ${P}[POSICAO],
  FILTER(${P}, ${filtros.join(" && ")}),
  "valor", SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), "data", MIN(${P}[DATA]), "itens", COUNTROWS(${P}),
  "hora", MIN(${P}[HORA]), "minuto", MIN(${P}[MINUTO]))`;
}

// Títulos vencidos (sem pagamento). "vencimento": todos / venceram neste mês / no mês passado
export function consultaVencidos(rcas, f, hoje) {
  const desde = f.vencimento === "mes" ? inicioMes(hoje) : f.vencimento === "anterior" ? inicioMes(hoje, 1) : null;
  const antes = f.vencimento === "anterior" ? inicioMes(hoje) : hoje;
  const filtros = [
    `${T}[CODUSUR] IN {${rcas.join(", ")}}`,
    `ISBLANK(${T}[DTPAG])`,
    `${T}[DTVENC] < ${dataDax(antes)}`,
    desde ? `${T}[DTVENC] >= ${dataDax(desde)}` : null,
    f.filial ? `${T}[CODFILIAL] = "${f.filial}"` : null,
  ].filter(Boolean);
  return `EVALUATE
SUMMARIZECOLUMNS(${T}[CODUSUR], ${T}[CODCLI], ${T}[CLIENTE], ${T}[MUNICENT], ${T}[DUPLIC], ${T}[PREST], ${T}[NUMNOTA], ${T}[COBRANCA], ${T}[DTVENC],
  FILTER(${T}, ${filtros.join(" && ")}),
  "valor", SUM(${T}[VALOR]), "titulos", COUNTROWS(${T}))`;
}

const GRAVIDADE = { B: 5, P: 4, L: 3, M: 2 }; // pedido com linhas em posições diferentes: vale a mais grave

export function montarCompras(linhas, hoje) {
  return {
    hoje,
    meses: 6,
    compras: linhas
      .filter((l) => Number.isInteger(l.CODUSUR) && Number.isInteger(l.CODCLI))
      .map((l) => ({ codusur: l.CODUSUR, codcli: l.CODCLI, ultima: soDia(l.ultima), media: r2(num(l.cheios) / 6) })),
  };
}

export function montarAbertos(linhas, p, hoje) {
  const porPedido = new Map();
  for (const l of linhas) {
    if (!Number.isInteger(l.CODUSUR) || l.NUMPED === null || l.NUMPED === undefined) continue;
    const chave = `${l.NUMPED}|${l.CODUSUR}`;
    const posicao = String(l.POSICAO ?? "").trim().toUpperCase() || "?";
    const x = porPedido.get(chave);
    if (!x) {
      porPedido.set(chave, {
        codusur: l.CODUSUR,
        numped: l.NUMPED,
        codcli: l.CODCLI ?? null,
        cliente: l.CLIENTE ? String(l.CLIENTE).trim() : null,
        data: soDia(l.data),
        hora: l.hora === null || l.hora === undefined ? null : `${String(l.hora).padStart(2, "0")}:${String(l.minuto ?? 0).padStart(2, "0")}`,
        posicao,
        valor: num(l.valor),
        itens: num(l.itens),
      });
    } else {
      x.valor += num(l.valor);
      x.itens += num(l.itens);
      if ((GRAVIDADE[posicao] ?? 0) > (GRAVIDADE[x.posicao] ?? 0)) x.posicao = posicao;
    }
  }
  return { hoje, periodo: p, pedidos: [...porPedido.values()].map((x) => ({ ...x, valor: r2(x.valor) })) };
}

export function montarVencidos(linhas, hoje) {
  return {
    hoje,
    titulos: linhas
      .filter((l) => Number.isInteger(l.CODUSUR) && Number.isInteger(l.CODCLI) && l.DTVENC)
      .map((l) => ({
        codusur: l.CODUSUR,
        codcli: l.CODCLI,
        cliente: l.CLIENTE ? String(l.CLIENTE).trim() : null,
        cidade: l.MUNICENT ? String(l.MUNICENT).trim() : null,
        duplicata: l.DUPLIC === null || l.DUPLIC === undefined ? null : String(l.DUPLIC),
        prestacao: l.PREST === null || l.PREST === undefined ? null : String(l.PREST),
        numnota: l.NUMNOTA === null || l.NUMNOTA === undefined ? null : String(l.NUMNOTA),
        cobranca: l.COBRANCA ? String(l.COBRANCA).trim() : null,
        vencimento: soDia(l.DTVENC),
        valor: r2(num(l.valor)),
        quantidade: num(l.titulos),
      })),
  };
}

// Opções do painel de filtros (do que esses vendedores venderam nos últimos 90 dias)
// rcas = null (diretoria): sem filtro de vendedor
export function consultaFornecedores(rcas, hoje) {
  const dos = rcas ? `${F}[CODUSUR] IN {${rcas.join(", ")}} && ` : "";
  return `EVALUATE
TOPN(400,
  SUMMARIZECOLUMNS(${F}[CODFORNEC], ${F}[Fornecedor],
    FILTER(${F}, ${dos}${F}[DTSAIDA] >= ${dataDax(somaDias(hoje, -90))}),
    "valor", SUM(${F}[VLVENDA])),
  [valor], DESC)`;
}
export function consultaFiliaisTipos(rcas, hoje) {
  const dos = rcas ? `${P}[CODUSUR] IN {${rcas.join(", ")}} && ` : "";
  return `EVALUATE
SUMMARIZECOLUMNS(${P}[CODFILIAL], ${P}[CONDVENDA],
  FILTER(${P}, ${dos}${P}[DATA] >= ${dataDax(somaDias(hoje, -90))}),
  "pedidos", DISTINCTCOUNT(${P}[NUMPED]))`;
}

// ---- Fornecedores e Raio-x do fornecedor (desenho BI GO)
// Base: pedidos enviados (PEDIDOS: QT × PRUNIT), a mesma da Meta. Compara com o MESMO período do
// ano anterior e com o acumulado do ano; o robô só compara quando o Power BI guarda aquelas datas.

// "2026-11-29" -> "2025-11-29" (29/02 vira 28/02)
export function umAnoAntes(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a - 1, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

// Período escolhido, o mesmo do ano anterior e o acumulado do ano (1º/jan até o fim do período)
export function periodosComparados(p) {
  const ano = Number(p.fim.slice(0, 4));
  const c = { ini: p.ini, fim: p.fim, ini1: umAnoAntes(p.ini), fim1: umAnoAntes(p.fim), a0: `${ano}-01-01`, a1: `${ano - 1}-01-01` };
  return { ...c, desde: c.ini1 < c.a1 ? c.ini1 : c.a1 };
}

const VALOR = `SUMX(${P}, ${P}[QT] * ${P}[PRUNIT])`;
const entre = (de, ate) => `KEEPFILTERS(${P}[DATA] >= ${de} && ${P}[DATA] <= ${ate})`;

// Filtros em forma de tabela (rápidos no Power BI): vendedores, tipo de venda, filial, fornecedor e datas.
// rcas = null (diretoria): todos os vendedores. Sem "de": sem filtro de data (cada medida põe o dela).
function filtrosTabela(rcas, f, fornecedor, de, ate) {
  return [
    rcas ? `FILTER(ALL(${P}[CODUSUR]), ${P}[CODUSUR] IN {${rcas.join(", ")}})` : null,
    `FILTER(ALL(${P}[CONDVENDA]), ${P}[CONDVENDA] IN {${f.tipos.join(", ")}})`,
    f.filial ? `FILTER(ALL(${P}[CODFILIAL]), ${P}[CODFILIAL] = "${f.filial}")` : null,
    fornecedor ? `FILTER(ALL(${P}[CODFORNEC]), ${P}[CODFORNEC] = ${fornecedor})` : null,
    de ? `FILTER(ALL(${P}[DATA]), ${P}[DATA] >= ${de} && ${P}[DATA] <= ${ate})` : null,
  ].filter(Boolean);
}
// Os mesmos filtros para a meta (353): vendedores e filial
function filtrosMeta(rcas, f) {
  return [rcas ? `${M}[CODUSUR] IN {${rcas.join(", ")}}` : null, f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null].filter(Boolean);
}

function datasDax(c, p) {
  return `DEFINE
  VAR _ini = ${dataDax(c.ini)}
  VAR _fim = ${dataDax(c.fim)}
  VAR _ini1 = ${dataDax(c.ini1)}
  VAR _fim1 = ${dataDax(c.fim1)}
  VAR _a0 = ${dataDax(c.a0)}
  VAR _a1 = ${dataDax(c.a1)}
  VAR _mi = ${dataDax(p.mesIni)}
  VAR _mf = ${dataDax(p.mesFim)}`;
}

// Lucro e margem = medidas oficiais do BI ("APP ...", tabela Conf Indicadores; regra: todo número do app é igual ao do BI).
//   Lucro = [APP Lucro] (faturado − devoluções − custo)      Margem = lucro ÷ [APP Venda bruta]
// Elas só entendem os filtros das tabelas de cadastro, por isso não usam os filtros do PEDIDOS.
// "extra" = um filtro a mais, ex.: TREATAS({g}, Supervisor[CODSUPERVISOR])
function oficial(rcas, f, ...extra) {
  const filtros = [
    "REMOVEFILTERS()",
    rcas ? `TREATAS({${rcas.join(", ")}}, PCUSUARI[CODUSUR])` : null,
    `TREATAS({${f.tipos.join(", ")}}, CONDVENDA[Tipo Venda])`,
    f.filial ? `TREATAS({"${f.filial}"}, 'Nome Filial'[Cod])` : null,
    ...extra,
  ].filter(Boolean);
  return (medida, de, ate) => `CALCULATE(${medida}, ${filtros.join(", ")}, FILTER(ALL(${DIA}), ${DIA} >= ${de} && ${DIA} <= ${ate}))`;
}

// Medidas comparadas (atual, ano anterior, acumulado do ano e do ano anterior).
// "extra" = filtros a mais dentro de cada CALCULATE (o resumo usa; a lista já filtra pelo SUMMARIZECOLUMNS).
// margem (só diretoria) = função (medida, de, ate) -> conta oficial do BI (ver "oficial"): traz lucro e venda bruta.
// anterior = true (só a capa): também do ano anterior.
function medidasComparadas(extra = [], margem = null, anterior = false) {
  const m = (expr, de, ate) => `CALCULATE(${[expr, entre(de, ate), ...extra].join(", ")})`;
  const clientes = `DISTINCTCOUNT(${P}[CODCLI])`;
  const produtos = `DISTINCTCOUNT(${P}[CODPROD])`;
  return [
    `"valor", ${m(VALOR, "_ini", "_fim")}`,
    `"valor1", ${m(VALOR, "_ini1", "_fim1")}`,
    `"ano", ${m(VALOR, "_a0", "_fim")}`,
    `"ano1", ${m(VALOR, "_a1", "_fim1")}`,
    `"clientes", ${m(clientes, "_ini", "_fim")}`,
    `"clientes1", ${m(clientes, "_ini1", "_fim1")}`,
    `"produtos", ${m(produtos, "_ini", "_fim")}`,
    `"produtos1", ${m(produtos, "_ini1", "_fim1")}`,
    margem ? `"lucro", ${margem("[APP Lucro]", "_ini", "_fim")}` : null,
    margem ? `"bruta", ${margem("[APP Venda bruta]", "_ini", "_fim")}` : null,
    margem && anterior ? `"lucro1", ${margem("[APP Lucro]", "_ini1", "_fim1")}` : null,
    margem && anterior ? `"bruta1", ${margem("[APP Venda bruta]", "_ini1", "_fim1")}` : null,
  ]
    .filter(Boolean)
    .join(",\n  ");
}

// Uma linha por fornecedor que esses vendedores venderam no período (ou no mesmo período do ano anterior)
export function consultaListaFornecedores(rcas, f, p, margem = false) {
  const c = periodosComparados(p);
  return `${datasDax(c, p)}
EVALUATE
SUMMARIZECOLUMNS(${P}[CODFORNEC],
  ${filtrosTabela(rcas, f, null, dataDax(c.desde), "_fim").join(",\n  ")},
  ${medidasComparadas([], margem ? (m, de, ate) => `VAR g = SELECTEDVALUE(${P}[CODFORNEC]) RETURN ${oficial(rcas, f, "TREATAS({g}, PCFORNEC[CODFORNEC])")(m, de, ate)}` : null)},
  "nome", VAR cf = SELECTEDVALUE(${P}[CODFORNEC]) RETURN CALCULATE(MAX(PCFORNEC[Fornecedor]), REMOVEFILTERS(), PCFORNEC[CODFORNEC] = cf))`;
}

// Totais (todos os fornecedores ou um só), dias úteis, desde quando o Power BI guarda pedidos e a hora da atualização
export function consultaResumoFornecedor(rcas, f, p, fornecedor = null, margem = false) {
  const c = periodosComparados(p);
  const filtros = filtrosTabela(rcas, f, fornecedor, dataDax(c.desde), "_fim");
  const meta = [...filtrosMeta(rcas, f), `${M}[VLVENDAPREV] > 0`].join(", ");
  return `${datasDax(c, p)}
EVALUATE
ROW(
  ${medidasComparadas(filtros, margem ? oficial(rcas, f, fornecedor ? `TREATAS({${fornecedor}}, PCFORNEC[CODFORNEC])` : null) : null)},
  "uteis", CALCULATE(DISTINCTCOUNT(${M}[DATA]), ${meta}, ${M}[DATA] >= _mi && ${M}[DATA] <= _mf),
  "passados", CALCULATE(DISTINCTCOUNT(${M}[DATA]), ${meta}, ${M}[DATA] >= _mi && ${M}[DATA] <= _fim),
  "desde", CALCULATE(MIN(${P}[DATA]), REMOVEFILTERS()),
  "nome", ${fornecedor ? `CALCULATE(MAX(PCFORNEC[Fornecedor]), REMOVEFILTERS(), PCFORNEC[CODFORNEC] = ${fornecedor})` : `BLANK()`},
  "atualizado", MAX(Atualizacao[Data e Hora Certa])
)`;
}

// Mês a mês do ano do período: este ano e o anterior
export function consultaMesesFornecedor(rcas, f, p, fornecedor) {
  const ano = Number(p.fim.slice(0, 4));
  const base = filtrosTabela(rcas, f, fornecedor, `DATE(${ano - 1}, 1, 1)`, dataDax(p.fim)).slice(0, -1); // datas vão em cada mês
  const soma = (a) => `CALCULATE(${VALOR}, ${base.join(", ")}, ${P}[DATA] >= DATE(${a}, m, 1) && ${P}[DATA] <= MIN(EOMONTH(DATE(${a}, m, 1), 0), ${dataDax(p.fim)}))`;
  return `EVALUATE
ADDCOLUMNS(GENERATESERIES(1, 12, 1),
  "atual", VAR m = [Value] RETURN ${soma(ano)},
  "anterior", VAR m = [Value] RETURN ${soma(ano - 1)})`;
}

// Produtos mais vendidos do fornecedor no período (com o mesmo período do ano anterior)
export function consultaProdutosFornecedor(rcas, f, p, fornecedor, quantos = 8) {
  const c = periodosComparados(p);
  return `${datasDax(c, p)}
EVALUATE
TOPN(${quantos},
  SUMMARIZECOLUMNS(${P}[CODPROD],
    ${filtrosTabela(rcas, f, fornecedor, dataDax(c.ini1 < c.ini ? c.ini1 : c.ini), "_fim").join(",\n    ")},
    "valor", CALCULATE(${VALOR}, ${entre("_ini", "_fim")}),
    "valor1", CALCULATE(${VALOR}, ${entre("_ini1", "_fim1")}),
    "clientes", CALCULATE(DISTINCTCOUNT(${P}[CODCLI]), ${entre("_ini", "_fim")}),
    "nome", CALCULATE(MAX(${P}[DESCRICAO]), ${entre("_ini", "_fim")})),
  [valor], DESC)`;
}

// Categorias (seção do produto) do fornecedor no período
export function consultaSecoesFornecedor(rcas, f, p, fornecedor, quantos = 6) {
  const c = periodosComparados(p);
  return `${datasDax(c, p)}
EVALUATE
TOPN(${quantos},
  SUMMARIZECOLUMNS(PCPRODUTOS[SECAO],
    ${filtrosTabela(rcas, f, fornecedor, dataDax(c.ini1 < c.ini ? c.ini1 : c.ini), "_fim").join(",\n    ")},
    "valor", CALCULATE(${VALOR}, ${entre("_ini", "_fim")}),
    "valor1", CALCULATE(${VALOR}, ${entre("_ini1", "_fim1")}),
    "produtos", CALCULATE(DISTINCTCOUNT(${P}[CODPROD]), ${entre("_ini", "_fim")})),
  [valor], DESC)`;
}

// ---- Diretoria: a empresa toda (rcas = null), com lucro e margem

// "2026-11-29" -> "2026-10-29" (31/03 vira 28 ou 29/02)
export function umMesAntes(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 2, d));
  if (dt.getUTCMonth() !== (m + 10) % 12) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

function filtrosFaturado(rcas, f) {
  return [
    rcas ? `${F}[CODUSUR] IN {${rcas.join(", ")}}` : null,
    `${F}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    `ISBLANK(${F}[DTCANCEL])`,
    f.filial ? `${F}[CODFILIAL] = "${f.filial}"` : null,
    `${F}[DTSAIDA] >= _ini && ${F}[DTSAIDA] <= _fim`,
  ].filter(Boolean);
}

// Capa: todos os indicadores do Ritmo + lucro, margem, comparações, clientes sem venda e pedidos em aberto
export function consultaEmpresa(rcas, f, p, margem) {
  const c = periodosComparados(p);
  const base = filtrosTabela(rcas, f, null);
  const fat = filtrosFaturado(rcas, f).join(", ");
  const meta = filtrosMeta(rcas, f);
  const em = (expr, de, ate, ...mais) => `CALCULATE(${[expr, entre(de, ate), ...base, ...mais].join(", ")})`;
  const abertos = `KEEPFILTERS(${P}[POSICAO] <> "F" && ${P}[POSICAO] <> "C")`;
  return `${datasDax(c, p)}
  VAR _pi = ${dataDax(umMesAntes(p.ini))}
  VAR _pf = ${dataDax(umMesAntes(p.fim))}
  VAR _q0 = ${dataDax(inicioMes(p.ini, 3))}
EVALUATE
VAR antes = CALCULATETABLE(VALUES(${P}[CODCLI]), ${[...base, `FILTER(ALL(${P}[DATA]), ${P}[DATA] >= _q0 && ${P}[DATA] < _ini)`].join(", ")})
VAR agora = CALCULATETABLE(VALUES(${P}[CODCLI]), ${[...base, `FILTER(ALL(${P}[DATA]), ${P}[DATA] >= _ini && ${P}[DATA] <= _fim)`].join(", ")})
VAR parados = EXCEPT(antes, agora)
RETURN ROW(
  ${medidasComparadas(base, margem ? oficial(rcas, f) : null, true)},
  "mesAnt", ${em(VALOR, "_pi", "_pf")},
  "pedidos", ${em(`DISTINCTCOUNT(${P}[NUMPED])`, "_ini", "_fim")},
  "aberto", ${em(VALOR, "_ini", "_fim", abertos)},
  "abertos", ${em(`DISTINCTCOUNT(${P}[NUMPED])`, "_ini", "_fim", abertos)},
  "bloqueados", ${em(`DISTINCTCOUNT(${P}[NUMPED])`, "_ini", "_fim", `KEEPFILTERS(${P}[POSICAO] = "B")`)},
  "fat", CALCULATE(SUM(${F}[VLVENDA]), ${fat}),
  "desconto", CALCULATE(SUM(${F}[Desconto]), ${fat}),
  "tabela", CALCULATE(SUM(${F}[VLTABELA]), ${fat}),
  "meta", CALCULATE(SUM(${M}[VLVENDAPREV]), ${[...meta, `${M}[DATA] >= _mi && ${M}[DATA] <= _mf`].join(", ")}),
  "uteis", CALCULATE(DISTINCTCOUNT(${M}[DATA]), ${[...meta, `${M}[VLVENDAPREV] > 0`, `${M}[DATA] >= _mi && ${M}[DATA] <= _mf`].join(", ")}),
  "passados", CALCULATE(DISTINCTCOUNT(${M}[DATA]), ${[...meta, `${M}[VLVENDAPREV] > 0`, `${M}[DATA] >= _mi && ${M}[DATA] <= _fim`].join(", ")}),
  "ativos", COUNTROWS(antes),
  "parados", COUNTROWS(parados),
  "paradosValor", CALCULATE(${VALOR}, ${[...base, `FILTER(ALL(${P}[DATA]), ${P}[DATA] >= _q0 && ${P}[DATA] < _ini)`, `TREATAS(parados, ${P}[CODCLI])`].join(", ")}),
  "listaGerentes", ${em(`CONCATENATEX(VALUES(${P}[CODGERENTE]), ${P}[CODGERENTE], ",")`, "_ini", "_fim")},
  "supervisores", ${em(`DISTINCTCOUNT(${P}[CODSUPERVISOR])`, "_ini", "_fim")},
  "vendedores", ${em(`DISTINCTCOUNT(${P}[CODUSUR])`, "_ini", "_fim")},
  "listaFiliais", ${em(`CONCATENATEX(VALUES(${P}[CODFILIAL]), ${P}[CODFILIAL], ",")`, "_ini", "_fim")},
  "desde", CALCULATE(MIN(${P}[DATA]), REMOVEFILTERS()),
  "atualizado", MAX(Atualizacao[Data e Hora Certa])
)`;
}

// Curva do ano: cada mês do ano do período (realizado, meta, ano anterior e custo)
export function consultaAno(rcas, f, p, margem) {
  const ano = Number(p.fim.slice(0, 4));
  const base = filtrosTabela(rcas, f, null).join(", ");
  const meta = filtrosMeta(rcas, f);
  const fimMesAte = (a, teto) => `MIN(EOMONTH(DATE(${a}, m, 1), 0), ${dataDax(teto)})`;
  const soma = (expr, a, teto) => `CALCULATE(${expr}, ${base}, ${P}[DATA] >= DATE(${a}, m, 1) && ${P}[DATA] <= ${fimMesAte(a, teto)})`;
  return `EVALUATE
ADDCOLUMNS(GENERATESERIES(1, 12, 1),
  "valor", VAR m = [Value] RETURN ${soma(VALOR, ano, p.fim)},
  "valor1", VAR m = [Value] RETURN ${soma(VALOR, ano - 1, umAnoAntes(p.fim))},
  "meta", VAR m = [Value] RETURN CALCULATE(SUM(${M}[VLVENDAPREV]), ${[...meta, `${M}[DATA] >= DATE(${ano}, m, 1) && ${M}[DATA] <= EOMONTH(DATE(${ano}, m, 1), 0)`].join(", ")})${
    margem ? ["lucro:[APP Lucro]", "bruta:[APP Venda bruta]"].map((x) => `,\n  "${x.slice(0, 5)}", VAR m = [Value] RETURN ${oficial(rcas, f)(x.slice(6), `DATE(${ano}, m, 1)`, fimMesAte(ano, p.fim))}`).join("") : ""
  })`;
}

// Dias úteis do período (dias com meta), desde quando o Power BI guarda pedidos e a hora da atualização
export function consultaUteis(rcas, f, p) {
  const meta = [...filtrosMeta(rcas, f), `${M}[VLVENDAPREV] > 0`];
  return `EVALUATE
ROW(
  "uteis", CALCULATE(DISTINCTCOUNT(${M}[DATA]), ${[...meta, `${M}[DATA] >= ${dataDax(p.mesIni)} && ${M}[DATA] <= ${dataDax(p.mesFim)}`].join(", ")}),
  "passados", CALCULATE(DISTINCTCOUNT(${M}[DATA]), ${[...meta, `${M}[DATA] >= ${dataDax(p.mesIni)} && ${M}[DATA] <= ${dataDax(p.fim)}`].join(", ")}),
  "desde", CALCULATE(MIN(${P}[DATA]), REMOVEFILTERS()),
  "atualizado", MAX(Atualizacao[Data e Hora Certa])
)`;
}

// Rankings: uma linha por gerente, filial, supervisor ou vendedor
const DIMENSAO = {
  gerentes: {
    col: `${P}[CODGERENTE]`,
    cadastro: "Gerente[CODGERENTE]",
    nome: `CALCULATE(MAX(Gerente[NOMEGERENTE]), REMOVEFILTERS(), Gerente[CODGERENTE] = g)`,
    // a meta do gerente = a meta dos vendedores que venderam por ele no período
    meta: (datas, filial) =>
      `VAR r = CALCULATETABLE(VALUES(${P}[CODUSUR]), ${entre("_ini", "_fim")}) RETURN CALCULATE(SUM(${M}[VLVENDAPREV]), ${["REMOVEFILTERS()", `TREATAS(r, ${M}[CODUSUR])`, datas, filial].filter(Boolean).join(", ")})`,
  },
  filiais: {
    col: `${P}[CODFILIAL]`,
    cadastro: "'Nome Filial'[Cod]",
    nome: `CALCULATE(MAX('Nome Filial'[Filial]), REMOVEFILTERS(), 'Nome Filial'[Cod] & "" = g & "")`,
    meta: (datas) => `CALCULATE(SUM(${M}[VLVENDAPREV]), REMOVEFILTERS(), ${M}[CODFILIAL] & "" = g & "", ${datas})`,
  },
  supervisores: {
    col: `${P}[CODSUPERVISOR]`,
    cadastro: "Supervisor[CODSUPERVISOR]",
    nome: `CALCULATE(MAX(Supervisor[NOME]), REMOVEFILTERS(), Supervisor[CODSUPERVISOR] = g)`,
    meta: (datas, filial) => `CALCULATE(SUM(${M}[VLVENDAPREV]), ${["REMOVEFILTERS()", `${M}[CODSUPERVISOR] = g`, datas, filial].filter(Boolean).join(", ")})`,
  },
  vendedores: {
    col: `${P}[CODUSUR]`,
    cadastro: "PCUSUARI[CODUSUR]",
    nome: `CALCULATE(MAX(PCUSUARI[NOME]), REMOVEFILTERS(), PCUSUARI[CODUSUR] = g)`,
    meta: (datas, filial) => `CALCULATE(SUM(${M}[VLVENDAPREV]), ${["REMOVEFILTERS()", `${M}[CODUSUR] = g`, datas, filial].filter(Boolean).join(", ")})`,
  },
};

export function consultaRanking(dim, rcas, f, p, margem) {
  const d = DIMENSAO[dim];
  const c = periodosComparados(p);
  const datasMeta = `${M}[DATA] >= _mi && ${M}[DATA] <= _mf`;
  const filialMeta = f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null;
  const m = (expr, de, ate) => `CALCULATE(${expr}, ${entre(de, ate)})`;
  return `${datasDax(c, p)}
EVALUATE
SUMMARIZECOLUMNS(${d.col},
  ${filtrosTabela(rcas, f, null, dataDax(c.desde), "_fim").join(",\n  ")},
  "valor", ${m(VALOR, "_ini", "_fim")},
  "valor1", ${m(VALOR, "_ini1", "_fim1")},
  "clientes", ${m(`DISTINCTCOUNT(${P}[CODCLI])`, "_ini", "_fim")},
  "pedidos", ${m(`DISTINCTCOUNT(${P}[NUMPED])`, "_ini", "_fim")},
  "vendedores", ${m(`DISTINCTCOUNT(${P}[CODUSUR])`, "_ini", "_fim")},
  "ano", ${m(VALOR, "_a0", "_fim")},
  "ano1", ${m(VALOR, "_a1", "_fim1")},${margem ? ["lucro:[APP Lucro]", "bruta:[APP Venda bruta]"].map((x) => `\n  "${x.slice(0, 5)}", VAR g = SELECTEDVALUE(${d.col}) RETURN ${oficial(rcas, f, `TREATAS({g}, ${d.cadastro})`)(x.slice(6), "_ini", "_fim")},`).join("") : ""}
  "meta", VAR g = SELECTEDVALUE(${d.col}) RETURN ${d.meta(datasMeta, filialMeta)},
  "nome", VAR g = SELECTEDVALUE(${d.col}) RETURN ${d.nome})`;
}

// ---------------------------------------------------------------- contas
const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;

// ---- Juntar as empresas
// Faz a mesma pergunta a cada empresa (só com os vendedores dela) e soma as linhas de mesma "chave".
// Datas: "desde" = a mais nova e "atualizado" = a mais antiga (vale o que as duas têm). Dias úteis não se somam.
// Colunas "lista..." (ex.: "1,2") são emendadas; quem conta é o quantosNaLista, sem repetir.
const FICA_O_MAIOR = ["desde", "uteis", "passados"];
const quantosNaLista = (v) => new Set(String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean)).size;
export function somarLinhas(listas, chave = null) {
  if (listas.length === 1) return listas[0];
  const juntas = new Map();
  for (const l of listas.flat()) {
    const k = chave ? String(l[chave] ?? "").trim() : "";
    const x = juntas.get(k);
    if (!x) {
      juntas.set(k, { ...l });
      continue;
    }
    for (const [c, v] of Object.entries(l)) {
      if (c === chave || v === null || v === undefined || v === "") continue;
      const a = x[c];
      if (a === null || a === undefined || a === "") x[c] = v;
      else if (c.startsWith("lista")) x[c] = `${a},${v}`;
      else if (c === "atualizado") x[c] = v < a ? v : a;
      else if (FICA_O_MAIOR.includes(c)) x[c] = v > a ? v : a;
      else if (typeof v === "number" && typeof a === "number") x[c] = a + v;
    }
  }
  return [...juntas.values()];
}
const emTodas = async (http, partes, consulta, chave = null) => somarLinhas(await Promise.all(partes.map((x) => powerBi(x.env, http, consulta(x.rcas)))), chave);

// Produtos diferentes vendidos pelas DUAS empresas: o mesmo produto nas duas conta uma vez só
// (o resto das contas pode ser somado; contagem de produtos, não).
function consultaProdutosDiferentes(rcas, f, p, fornecedor = null) {
  const c = periodosComparados(p);
  return `${datasDax(c, p)}
EVALUATE
SUMMARIZECOLUMNS(${P}[CODFORNEC], ${P}[CODPROD],${fornecedor ? " PCPRODUTOS[SECAO]," : ""}
  ${filtrosTabela(rcas, f, fornecedor, dataDax(c.ini1 < c.ini ? c.ini1 : c.ini), "_fim").join(",\n  ")},
  "agora", CALCULATE(COUNTROWS(${P}), ${entre("_ini", "_fim")}),
  "antes", CALCULATE(COUNTROWS(${P}), ${entre("_ini1", "_fim1")}))`;
}
async function produtosDiferentes(http, partes, f, p, fornecedor = null) {
  if (partes.length < 2) return null; // uma empresa só: a contagem da consulta já está certa
  const linhas = (await Promise.all(partes.map((x) => powerBi(x.env, http, consultaProdutosDiferentes(x.rcas, f, p, fornecedor))))).flat();
  const conta = (quais) => new Set(quais.map((l) => l.CODPROD)).size;
  const agora = linhas.filter((l) => num(l.agora) > 0);
  return {
    total: { produtos: conta(agora), produtos1: conta(linhas.filter((l) => num(l.antes) > 0)) },
    de: (coluna, valor) => conta(agora.filter((l) => String(l[coluna] ?? "").trim() === String(valor ?? "").trim())),
  };
}

// ---- Regras da página Ritmo do BI (as mesmas para vendedor, equipe, gerente, filial e empresa)
// Calendário: dia útil = dia em que a EMPRESA tem meta (equipe sem meta também tem "faltam N dias").
export function calendarioRitmo(linhasD, p) {
  const dias = linhasD
    .map((d) => ({ data: soDia(d.Date), meta: r2(num(d.meta)), realizado: r2(num(d.real)), util: num(d.metaEmpresa) > 0 }))
    .filter((d) => d.data)
    .sort((a, b) => (a.data < b.data ? -1 : 1));
  const uteis = dias.filter((d) => d.util);
  const passados = uteis.filter((d) => d.data <= p.fim);
  // Faltam = dias úteis do "Dados até" (inclusive) ao fim do mês, como no cabeçalho da página Ritmo
  const desde = p.dadosAte ?? somaDias(p.fim, 1);
  const restantes = uteis.filter((d) => d.data >= desde).length;
  return { dias, uteis: uteis.length, passados: passados.length, restantes, ultimo: passados.at(-1) ?? null };
}

// A base do % é Faturado + Em aberto (não o pedido enviado); o saldo pode ficar negativo (passou da meta)
// e a diária é o saldo ÷ dias úteis que faltam. Venda média = Fat+Abe ÷ pedidos. Desc = pedido ÷ tabela − 1.
function contaRitmo({ meta, ped, fat, aberto, pedidos, tabela }, cal) {
  const fatAberto = r2(fat + aberto);
  const saldo = r2(meta - fatAberto);
  const tendencia = cal.passados > 0 ? r2((fatAberto / cal.passados) * cal.uteis) : fatAberto;
  return {
    fatAberto,
    saldo,
    diaria: cal.restantes > 0 ? r2(saldo / cal.restantes) : null,
    pct: meta > 0 ? (fatAberto / meta) * 100 : null,
    desconto: tabela > 0 ? (ped / tabela - 1) * 100 : null,
    vendaMedia: pedidos > 0 ? r2(fatAberto / pedidos) : 0,
    tendencia,
    pctTendencia: meta > 0 ? (tendencia / meta) * 100 : null,
  };
}

// Uma linha da consulta de vendedores -> números do vendedor
export function linhaRitmo(l, cal) {
  const v = { meta: r2(num(l.meta)), ped: r2(num(l.ped)), fat: r2(num(l.fat)), aberto: r2(num(l.aberto)), pedidos: num(l.pedidos), tabela: r2(num(l.tabela)) };
  return {
    codusur: num(l.codusur),
    ...v,
    ...contaRitmo(v, cal),
    cadastros: num(l.cadastros),
    pmr: l.pmr === null || l.pmr === undefined ? null : num(l.pmr),
    clientes: num(l.clientes),
    mix: num(l.mix),
  };
}

// O BI só mostra (e só soma no total) quem tem meta ou pedido no período: quem só teve devolução fica de fora
export const entraNoRitmo = (x) => x.meta > 0 || x.ped > 0;

// Total de um grupo, como a linha "Total" da Ritmo: soma; PMR = média simples dos vendedores; mix = soma
export function totalRitmo(lista, cal) {
  const doTotal = lista.filter(entraNoRitmo);
  const soma = (k) => doTotal.reduce((s, x) => s + num(x[k]), 0);
  const comPmr = doTotal.filter((x) => x.pmr !== null);
  const base = { meta: r2(soma("meta")), ped: r2(soma("ped")), fat: r2(soma("fat")), aberto: r2(soma("aberto")), pedidos: soma("pedidos"), tabela: soma("tabela") };
  return {
    ...base,
    ...contaRitmo(base, cal),
    cadastros: soma("cadastros"),
    pmr: comPmr.length ? comPmr.reduce((s, x) => s + x.pmr, 0) / comPmr.length : null,
    clientes: soma("clientes"),
    mix: soma("mix"),
    vendedores: doTotal.length,
  };
}

// Diretoria: a Ritmo da empresa (ou dos vendedores escolhidos), vendedor por vendedor, com equipe e gerente.
// linhasD: reaproveita o calendário já buscado (ex.: uma consulta por filial).
async function ritmoDaEmpresa(http, partes, f, p, linhasD = null) {
  const [linhasV, dias] = await Promise.all([
    Promise.all(partes.map((x) => powerBi(x.env, http, consultaVendedores(x.rcas, f, p, true)))).then((l) => l.flat()),
    linhasD ?? emTodas(http, partes, (rcas) => consultaDias(rcas, f, p), "Date"),
  ]);
  const cal = calendarioRitmo(dias, p);
  const vendedores = linhasV
    .map((l) => ({ ...linhaRitmo(l, cal), nome: String(l.nome ?? "").trim() || `RCA ${num(l.codusur)}`, sup: num(l.sup), ger: num(l.ger) }))
    .filter(entraNoRitmo);
  return { cal, linhasD: dias, vendedores, total: totalRitmo(vendedores, cal) };
}

// Junta os vendedores da Ritmo em grupos (equipe, gerente...): cada grupo com o total igual à linha "Total" do BI
function agruparRitmo(vendedores, cal, chaveDe, nomeDe = () => "") {
  const grupos = new Map();
  for (const v of vendedores) {
    const k = String(chaveDe(v) ?? "");
    if (!k || k === "0") continue;
    if (!grupos.has(k)) grupos.set(k, { nome: nomeDe(v, k), lista: [] });
    grupos.get(k).lista.push(v);
  }
  return new Map([...grupos].map(([k, g]) => [k, { nome: g.nome, total: totalRitmo(g.lista, cal) }]));
}

export function montarRitmo({ linhasV, linhasD, nomes, carteiras = new Map(), f, p, hoje }) {
  const cal = calendarioRitmo(linhasD, p);
  const vendedores = linhasV
    .map((l) => {
      const x = linhaRitmo(l, cal);
      return { ...x, nome: nomes.get(x.codusur) ?? (l.nome ? String(l.nome).trim() : `RCA ${x.codusur}`), carteira: carteiras.get(x.codusur) ?? 0 };
    })
    // Quem não tem carteira, meta nem pedido no período não aparece
    .filter((x) => x.carteira > 0 || entraNoRitmo(x))
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.fatAberto - a.fatAberto);
  const total = { ...totalRitmo(vendedores, cal), carteira: vendedores.reduce((s, x) => s + num(x.carteira), 0) };
  const atualizado = linhasV.map((l) => l.atualizado).filter(Boolean).sort().at(-1) ?? null;

  return {
    filtros: f,
    periodo: {
      ...p,
      hoje,
      diasUteis: cal.uteis,
      diasPassados: cal.passados,
      diasRestantes: cal.restantes,
      ritmo: cal.uteis ? cal.passados / cal.uteis : 0,
      metaDiaria: cal.uteis ? r2(total.meta / cal.uteis) : 0,
    },
    atualizado,
    total,
    vendedores,
    dias: cal.dias,
    ultimoDia: cal.ultimo,
  };
}

export function montarOpcoes(linhasF, linhasT) {
  const filiais = [...new Set(linhasT.map((l) => String(l.CODFILIAL ?? "").trim()).filter((x) => /^\d+$/.test(x)))].sort((a, b) => Number(a) - Number(b));
  const tipos = [...new Set(linhasT.map((l) => num(l.CONDVENDA)).filter((n) => n > 0))].sort((a, b) => a - b);
  const vistos = new Set();
  const fornecedores = [];
  for (const l of linhasF) {
    const cod = num(l.CODFORNEC);
    if (!cod || vistos.has(cod)) continue;
    vistos.add(cod);
    fornecedores.push({ cod, nome: String(l.Fornecedor ?? `Fornecedor ${cod}`).trim() });
  }
  return { filiais, tipos, fornecedores };
}

// ---- Fornecedores e Raio-x
// O Power BI guarda pedidos desde "desde": só compara com o ano anterior quando ele tem aquelas datas
function comparacoes(p, desde) {
  const c = periodosComparados(p);
  return { c, temMesmoPeriodo: !!desde && desde <= c.ini1, temAno: !!desde && desde <= c.a1 };
}

function montarResumo(l, p, comp) {
  const uteis = num(l.uteis);
  const passados = Math.min(num(l.passados), uteis);
  const valor = r2(num(l.valor));
  return {
    valor,
    valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
    ano: r2(num(l.ano)),
    ano1: comp.temAno ? r2(num(l.ano1)) : null,
    clientes: num(l.clientes),
    clientes1: comp.temMesmoPeriodo ? num(l.clientes1) : null,
    produtos: num(l.produtos),
    produtos1: comp.temMesmoPeriodo ? num(l.produtos1) : null,
    tendencia: passados > 0 && uteis > passados ? r2((valor / passados) * uteis) : valor,
    // lucro e margem: só vêm quando quem pediu é a diretoria (a consulta traz o lucro)
    margem: "lucro" in l ? margemDe(l.lucro, l.bruta) : null,
    periodo: { ...p, diasUteis: uteis, diasPassados: passados, diasRestantes: Math.max(0, uteis - passados), ritmo: uteis ? passados / uteis : 0 },
  };
}

export function montarFornecedores({ linhas, resumo, p, hoje }) {
  const desde = soDia(resumo.desde);
  const comp = comparacoes(p, desde);
  const total = montarResumo(resumo, p, comp);
  const fornecedores = linhas
    .filter((l) => Number.isInteger(l.CODFORNEC) && num(l.valor) > 0)
    .map((l) => ({
      cod: l.CODFORNEC,
      nome: String(l.nome ?? "").trim() || `Fornecedor ${l.CODFORNEC}`,
      meta: null, // meta por fornecedor: a BelPack não cadastra (tabela 399 vazia)
      valor: r2(num(l.valor)),
      valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
      ano: r2(num(l.ano)),
      ano1: comp.temAno ? r2(num(l.ano1)) : null,
      clientes: num(l.clientes),
      produtos: num(l.produtos),
      margem: "lucro" in l ? margemDe(l.lucro, l.bruta) : null,
    }))
    .sort((a, b) => b.valor - a.valor);
  const { periodo, ...resto } = total;
  return { hoje, desde, periodo: { ...periodo, hoje }, comparar: { mesmoPeriodo: comp.temMesmoPeriodo, ano: comp.temAno, ini1: comp.c.ini1, fim1: comp.c.fim1 }, atualizado: resumo.atualizado ?? null, total: { ...resto, fornecedores: fornecedores.length }, fornecedores };
}

export function montarRaioX({ fornecedor, resumo, meses, produtos, secoes, p, hoje }) {
  const desde = soDia(resumo.desde);
  const comp = comparacoes(p, desde);
  const { periodo, ...total } = montarResumo(resumo, p, comp);
  const ano = Number(p.fim.slice(0, 4));
  const mesFim = Number(p.fim.slice(5, 7));
  return {
    hoje,
    desde,
    periodo: { ...periodo, hoje },
    comparar: { mesmoPeriodo: comp.temMesmoPeriodo, ano: comp.temAno, ini1: comp.c.ini1, fim1: comp.c.fim1 },
    atualizado: resumo.atualizado ?? null,
    fornecedor: { cod: fornecedor, nome: String(resumo.nome ?? "").trim() || `Fornecedor ${fornecedor}` },
    total,
    // Mês do ano anterior só quando o Power BI tem o mês inteiro; meses depois do período ficam vazios
    meses: meses
      .map((l) => {
        const m = num(l.Value);
        const inicioAnt = `${ano - 1}-${String(m).padStart(2, "0")}-01`;
        return {
          mes: m,
          atual: m <= mesFim ? r2(num(l.atual)) : null,
          anterior: desde && desde <= inicioAnt ? r2(num(l.anterior)) : null,
        };
      })
      .sort((a, b) => a.mes - b.mes),
    produtos: produtos
      .filter((l) => num(l.valor) > 0)
      .map((l) => ({
        cod: num(l.CODPROD),
        nome: String(l.nome ?? "").trim() || `Produto ${l.CODPROD}`,
        valor: r2(num(l.valor)),
        valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
        clientes: num(l.clientes),
      }))
      .sort((a, b) => b.valor - a.valor),
    secoes: secoes
      .filter((l) => num(l.valor) > 0)
      .map((l) => ({
        nome: String(l.SECAO ?? "").trim() || "Sem seção",
        valor: r2(num(l.valor)),
        valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
        produtos: num(l.produtos),
      }))
      .sort((a, b) => b.valor - a.valor),
  };
}

// ---- Diretoria
const margemDe = (lucro, bruta) => (num(bruta) > 0 && lucro !== null && lucro !== undefined ? r2((num(lucro) / num(bruta)) * 100) : null);
// Margem fora de 0–80% = custo inconsistente na fonte (não mostra)
const margemSensata = (m) => (m !== null && m >= 0 && m <= 80 ? m : null);

function periodoComUteis(p, l, hoje) {
  const uteis = num(l.uteis);
  const passados = Math.min(num(l.passados), uteis);
  return { ...p, hoje, diasUteis: uteis, diasPassados: passados, diasRestantes: Math.max(0, uteis - passados), ritmo: uteis ? passados / uteis : 0 };
}
const tendenciaDe = (valor, per) => (per.diasPassados > 0 && per.diasUteis > per.diasPassados ? r2((valor / per.diasPassados) * per.diasUteis) : valor);

// Período com os dias úteis do calendário da Ritmo (dias com meta na empresa)
const periodoDoCalendario = (p, cal, hoje) => ({ ...p, hoje, diasUteis: cal.uteis, diasPassados: cal.passados, diasRestantes: cal.restantes, ritmo: cal.uteis ? cal.passados / cal.uteis : 0 });

// Números que a capa da diretoria mostra iguais à linha "TOTAL GERAL" da página Ritmo do BI
function numerosDaRitmo(t) {
  return {
    realizado: t.fatAberto, // base do %: faturado + em aberto
    ped: t.ped,
    meta: t.meta,
    pct: t.pct,
    tendencia: t.tendencia,
    pctTendencia: t.pctTendencia,
    saldo: t.saldo,
    diaria: t.diaria,
    fat: t.fat,
    aberto: t.aberto,
    fatAberto: t.fatAberto,
    desconto: t.desconto,
    pmr: t.pmr,
    cadastros: t.cadastros,
    clientes: t.clientes,
    pedidos: t.pedidos,
    mix: t.mix,
    vendaMedia: t.vendaMedia,
  };
}

export function montarEmpresa({ l, p, hoje, margem, rt = null }) {
  const montado = montarEmpresaPedidos({ l, p, hoje, margem });
  if (!rt) return montado;
  const r = numerosDaRitmo(rt.total);
  return {
    ...montado,
    periodo: periodoDoCalendario(p, rt.cal, hoje),
    total: { ...montado.total, ...r, produtos: r.mix, ticket: r.vendaMedia },
  };
}

// Capa pelos pedidos enviados: crescimento (ano anterior, mês anterior), lucro, margem, clientes parados, pedidos abertos
function montarEmpresaPedidos({ l, p, hoje, margem }) {
  const desde = soDia(l.desde);
  const comp = comparacoes(p, desde);
  const periodo = periodoComUteis(p, l, hoje);
  const valor = r2(num(l.valor));
  const meta = r2(num(l.meta));
  const pedidos = num(l.pedidos);
  const tabela = num(l.tabela);
  return {
    hoje,
    desde,
    periodo,
    comparar: { mesmoPeriodo: comp.temMesmoPeriodo, ano: comp.temAno, ini1: comp.c.ini1, fim1: comp.c.fim1, mesAnterior: !!desde && desde <= umMesAntes(p.ini) },
    atualizado: l.atualizado ?? null,
    total: {
      valor,
      meta,
      pct: meta > 0 ? (valor / meta) * 100 : null,
      tendencia: tendenciaDe(valor, periodo),
      saldo: r2(Math.max(0, meta - valor)),
      valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
      mesAnt: !!desde && desde <= umMesAntes(p.ini) ? r2(num(l.mesAnt)) : null,
      ano: r2(num(l.ano)),
      ano1: comp.temAno ? r2(num(l.ano1)) : null,
      fat: r2(num(l.fat)),
      aberto: r2(num(l.aberto)),
      fatAberto: r2(num(l.fat) + num(l.aberto)),
      abertos: num(l.abertos),
      bloqueados: num(l.bloqueados),
      desconto: tabela > 0 ? -(num(l.desconto) / tabela) * 100 : null,
      clientes: num(l.clientes),
      clientes1: comp.temMesmoPeriodo ? num(l.clientes1) : null,
      produtos: num(l.produtos),
      pedidos,
      ticket: pedidos > 0 ? r2(valor / pedidos) : 0,
      lucro: margem ? r2(num(l.lucro)) : null,
      margem: margem ? margemDe(l.lucro, l.bruta) : null,
      // Margem do mesmo período do ano anterior: só quando o custo daquela época é confiável
      // (na BelPack, antes de jun/2026 o custo sai maior que a venda: aí fica vazio)
      margem1: margem && comp.temMesmoPeriodo ? margemSensata(margemDe(l.lucro1, l.bruta1)) : null,
      gerentes: quantosNaLista(l.listaGerentes),
      supervisores: num(l.supervisores),
      vendedores: num(l.vendedores),
      filiais: quantosNaLista(l.listaFiliais),
      ativos: num(l.ativos), // compraram nos 3 meses antes do período
      parados: num(l.parados), // ...e ainda não compraram no período
      paradosMes: r2(num(l.paradosValor) / 3), // quanto eles compravam por mês
    },
  };
}

export function montarAno({ linhas, u, p, hoje, margem }) {
  const desde = soDia(u.desde);
  const ano = Number(p.fim.slice(0, 4));
  const mesFim = Number(p.fim.slice(5, 7));
  const meses = linhas
    .map((l) => {
      const m = num(l.Value);
      const inicioAnt = `${ano - 1}-${String(m).padStart(2, "0")}-01`;
      const valor = m <= mesFim ? r2(num(l.valor)) : null;
      return {
        mes: m,
        valor,
        meta: r2(num(l.meta)) || null,
        anterior: desde && desde <= inicioAnt ? r2(num(l.valor1)) : null,
        margem: margem && valor ? margemSensata(margemDe(l.lucro, l.bruta)) : null,
        aberto: m === mesFim, // o mês do período ainda pode estar em andamento
      };
    })
    .sort((a, b) => a.mes - b.mes);
  const acumulado = r2(meses.reduce((s, m) => s + (m.valor ?? 0), 0));
  const comAnterior = meses.filter((m) => m.valor !== null && m.anterior !== null);
  return {
    hoje,
    desde,
    ano,
    periodo: periodoComUteis(p, u, hoje),
    atualizado: u.atualizado ?? null,
    meses,
    acumulado,
    // Acumulado do ano anterior só se o Power BI tem todos os meses comparados
    acumulado1: comAnterior.length && comAnterior.length === meses.filter((m) => m.valor !== null).length ? r2(comAnterior.reduce((s, m) => s + (m.anterior ?? 0), 0)) : null,
  };
}

const COLUNA_DO_RANKING = { gerentes: "CODGERENTE", filiais: "CODFILIAL", supervisores: "CODSUPERVISOR", vendedores: "CODUSUR" };

// Rankings da diretoria.
//   Meta, % (faturado + aberto ÷ meta), tendência e os indicadores da Ritmo vêm de "rt" (as mesmas contas da
//   página Ritmo do BI, agrupadas em "grupos"); o crescimento vem dos pedidos enviados e o lucro e a margem, das medidas oficiais do BI ("linhas").
export function montarRanking({ linhas, u, dim, p, hoje, margem, rt = null, grupos = null }) {
  const desde = soDia(u.desde);
  const comp = comparacoes(p, desde);
  const periodo = rt ? periodoDoCalendario(p, rt.cal, hoje) : periodoComUteis(p, u, hoje);
  const col = COLUNA_DO_RANKING[dim];
  const doPedido = new Map(linhas.map((l) => [String(l[col] ?? "").trim(), l]));
  const codigos = grupos ? [...grupos.keys()] : [...doPedido.keys()];
  const linhasOk = codigos
    .map((cod) => {
      const l = doPedido.get(cod) ?? {};
      const g = grupos?.get(cod) ?? null;
      const valor = r2(num(l.valor)); // pedidos enviados: base do crescimento
      const meta = g ? g.total.meta : r2(num(l.meta));
      const tendencia = g ? g.total.tendencia : tendenciaDe(valor, periodo);
      return {
        cod,
        nome: String(l.nome ?? "").trim() || String(g?.nome ?? "").trim(),
        valor,
        valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
        lucro: margem ? r2(num(l.lucro)) : null,
        bruta: num(l.bruta), // só para a margem do total (sai da resposta no fim)
        margem: margem ? margemDe(l.lucro, l.bruta) : null,
        ano: r2(num(l.ano)),
        ano1: comp.temAno ? r2(num(l.ano1)) : null,
        ...(g
          ? { ...numerosDaRitmo(g.total), vendedores: g.total.vendedores }
          : {
              realizado: valor,
              meta,
              pct: meta > 0 ? (valor / meta) * 100 : null,
              tendencia,
              pctTendencia: meta > 0 ? (tendencia / meta) * 100 : null,
              clientes: num(l.clientes),
              pedidos: num(l.pedidos),
              vendedores: num(l.vendedores),
            }),
      };
    })
    .filter((x) => x.cod && x.cod !== "0" && (grupos ? entraNoRitmo(x) : x.valor > 0 || x.meta > 0))
    .map((x) => ({ ...x, nome: x.nome || `${dim === "filiais" ? "Filial" : "Código"} ${x.cod}` }))
    // Como no desenho: supervisores pela % da meta (quem tem meta primeiro);
    // gerentes, filiais e vendedores pela maior venda (faturado + aberto)
    .sort((a, b) =>
      dim === "supervisores" ? (b.pct === null ? -1 : b.pct) - (a.pct === null ? -1 : a.pct) || b.realizado - a.realizado : b.realizado - a.realizado,
    );
  const soma = (k) => linhasOk.reduce((s, x) => s + num(x[k]), 0);
  const valor = r2(soma("valor"));
  // Total = a empresa (TOTAL GERAL da Ritmo), não a soma das linhas (um vendedor pode aparecer em 2 filiais)
  const geral = rt ? numerosDaRitmo(rt.total) : { realizado: valor, meta: r2(soma("meta")) };
  const meta = geral.meta;
  return {
    hoje,
    desde,
    dim,
    periodo,
    comparar: { mesmoPeriodo: comp.temMesmoPeriodo, ano: comp.temAno, ini1: comp.c.ini1, fim1: comp.c.fim1 },
    atualizado: u.atualizado ?? null,
    total: {
      ...geral,
      valor,
      pct: rt ? geral.pct : meta > 0 ? (valor / meta) * 100 : null,
      tendencia: rt ? geral.tendencia : tendenciaDe(valor, periodo),
      valor1: comp.temMesmoPeriodo ? r2(soma("valor1")) : null,
      margem: margem ? margemDe(soma("lucro"), soma("bruta")) : null,
    },
    linhas: linhasOk.map(({ bruta: _, ...x }) => x),
  };
}

// Tamanho da carteira de cada vendedor = clientes que o app copiou (o mesmo número das outras telas)
async function contarCarteiras(env, http, rcas) {
  const pares = await Promise.all(
    rcas.map(async (c) => {
      const r = await http(`${env.SUPABASE_URL}/rest/v1/bigo_clientes?select=codcli&codusur=eq.${c}`, {
        method: "HEAD",
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, Prefer: "count=exact" },
      });
      const total = Number((r.headers.get("content-range") ?? "").split("/")[1]);
      return [c, Number.isFinite(total) ? total : 0];
    }),
  );
  return new Map(pares);
}

// ---------------------------------------------------------------- cache (10 minutos)
async function chaveDoCache(dados) {
  const bytes = new TextEncoder().encode(JSON.stringify(dados));
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function lerCache(env, http, chave, agora) {
  const desde = new Date(agora.getTime() - CACHE_MINUTOS * 60000).toISOString();
  const [linha] = await banco(env, http, `bigo_ritmo_cache?select=resposta&chave=eq.${chave}&criado_em=gte.${encodeURIComponent(desde)}`);
  return linha?.resposta ?? null;
}
async function gravarCache(env, http, chave, resposta, agora) {
  await banco(env, http, "bigo_ritmo_cache?on_conflict=chave", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ chave, resposta, criado_em: agora.toISOString() }]),
  });
  // Limpa o que tem mais de 1 dia
  const ontem = new Date(agora.getTime() - 86400000).toISOString();
  await banco(env, http, `bigo_ritmo_cache?criado_em=lt.${encodeURIComponent(ontem)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
}

// ---------------------------------------------------------------- o robô
// "Hoje" do Power BI. A página Ritmo calcula "Mês atual até ontem" (Calendario[Periodo Foto]) na hora em que o
// modelo é atualizado: se o modelo não foi atualizado hoje, o BI continua no dia da última atualização.
// hoje do BI = dia seguinte ao fim desse período (ou o dia da atualização, se o período estiver vazio); nunca depois de hoje.
// Junto, guarda os horários agendados da atualização, para a tela dizer a próxima.
async function situacaoDoBi(env, http, hojeReal, agora) {
  const chave = await chaveDoCache({ v: VERSAO, acao: "situacaoDoBi", empresa: empresaOk(env.EMPRESA), hojeReal });
  const guardado = await lerCache(env, http, chave, agora);
  if (guardado?.hoje) return guardado;
  const [l] = await powerBi(
    env,
    http,
    `EVALUATE ROW("ate", CALCULATE(MAX(Calendario[Date]), Calendario[Periodo Foto] = "Mês atual até ontem"), "atualizado", MAX(Atualizacao[Data e Hora Certa]))`,
  );
  const ate = soDia(l?.ate);
  const doBi = ate && ISO.test(ate) ? somaDias(ate, 1) : soDia(l?.atualizado);
  const hoje = doBi && ISO.test(doBi) && doBi <= hojeReal ? doBi : hojeReal;
  const situacao = { hoje, agenda: await agendaDoBi(env, http) };
  await gravarCache(env, http, chave, situacao, agora);
  return situacao;
}

// Horários agendados no Power BI (o fuso do agendamento, "E. South America", é o mesmo relógio de Fortaleza).
// É só um extra da tela: se não der para ler, a tela fica sem a "próxima".
async function agendaDoBi(env, http) {
  try {
    const empresa = empresaOk(env.EMPRESA);
    const id = modeloPeloNome[empresa] ?? EMPRESAS[empresa].dataset;
    const r = await http(`https://api.powerbi.com/v1.0/myorg/groups/${WORKSPACE}/datasets/${id}/refreshSchedule`, { headers: { Authorization: `Bearer ${await tokenPowerBi(env, http)}` } });
    if (!r.ok) return null;
    const a = await r.json();
    return a.enabled && a.times?.length ? { dias: a.days ?? [], horas: [...a.times].sort() } : null;
  } catch {
    return null;
  }
}
const DIAS_INGLES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Próximo horário agendado depois de agora: "2026-12-17T14:00:00" (hora de Fortaleza) ou null
export function proximaAtualizacao(agenda, agora) {
  if (!agenda?.horas?.length) return null;
  const hoje = hojeFortaleza(agora);
  const hora = agora.toLocaleTimeString("en-GB", { timeZone: "America/Fortaleza", hour: "2-digit", minute: "2-digit" });
  for (let n = 0; n <= 7; n++) {
    const dia = somaDias(hoje, n);
    if (agenda.dias.length && !agenda.dias.includes(DIAS_INGLES[new Date(`${dia}T12:00:00Z`).getUTCDay()])) continue;
    const h = agenda.horas.find((x) => n > 0 || x > hora);
    if (h) return `${dia}T${h}:00`;
  }
  return null;
}

export async function responder(envOriginal, http, { authorization, corpo, agora = new Date() }) {
  const env = prepararEnv(envOriginal);
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Faltam SUPABASE_URL e a chave secreta do Supabase.");
    if (!env.PBI_TENANT_ID || !env.PBI_CLIENT_ID || !env.PBI_CLIENT_SECRET) throw new Error("Faltam os segredos PBI_* do Power BI.");
    const acao = corpo?.acao;
    const DIRETORIA = ["empresa", "ano", "gerentes", "filiais", "supervisores", "vendedores"];
    if (!["ritmo", "opcoes", "clientes", "pedidos", "titulos", "fornecedores", "raiox", ...DIRETORIA].includes(acao)) throw new ErroDoUsuario("Ação desconhecida.");

    const quem = await quemChamou(env, http, authorization);
    const todos = quem.papel === "diretoria"; // todos os vendedores das duas empresas
    const executivo = todos || quem.papel === "gerente"; // diretoria e gerente usam as mesmas telas
    // Telas da diretoria só para diretoria e gerente; telas que dependem da carteira, só para vendedor e supervisor
    if (DIRETORIA.includes(acao) && !executivo) throw new ErroDoUsuario("Esta tela é da diretoria.");
    if (executivo && !["opcoes", "fornecedores", "raiox", ...DIRETORIA].includes(acao)) throw new ErroDoUsuario("Esta tela é do vendedor e do supervisor.");
    const f = limparFiltros(corpo?.filtros);
    let permitidos = quem.rcas.filter((r) => Number.isInteger(r.codusur)).map((r) => ({ ...r, empresa: empresaOk(r.empresa) }));
    const nomes = new Map(permitidos.map((r) => [r.codusur, r.nome]));
    // Supervisor olhando as telas de um vendedor: só se ele for da equipe
    if (corpo?.codusur !== undefined && corpo?.codusur !== null) {
      permitidos = permitidos.filter((r) => r.codusur === Number(corpo.codusur));
      if (!permitidos.length) throw new ErroDoUsuario("Esse vendedor não é da sua equipe.");
    }
    if (!permitidos.length) throw new ErroDoUsuario("Nenhum vendedor ativo na sua equipe.");
    // Empresas que a pessoa pode ver (a tela só mostra o botão BelPack / Nortão quando são duas)
    const empresas = Object.keys(EMPRESAS).filter((e) => permitidos.some((r) => r.empresa === e));
    if (f.empresa) {
      permitidos = permitidos.filter((r) => r.empresa === f.empresa);
      if (!permitidos.length) throw new ErroDoUsuario(`Você não tem vendedores da ${EMPRESAS[f.empresa].nome}.`);
    }
    if (acao !== "opcoes" && f.vendedores.length) {
      const escolhidos = permitidos.filter((r) => f.vendedores.includes(r.codusur));
      if (escolhidos.length) permitidos = escolhidos;
    }
    // Uma parte por empresa: o modelo dela e SÓ os vendedores dela (os dois modelos têm pedidos repetidos)
    const partes = Object.keys(EMPRESAS)
      .map((e) => ({ empresa: e, env: { ...env, EMPRESA: e }, rcas: permitidos.filter((r) => r.empresa === e).map((r) => r.codusur) }))
      .filter((x) => x.rcas.length);
    const juntas = async (consulta) => (await Promise.all(partes.map((x) => powerBi(x.env, http, consulta(x.rcas))))).flat();
    const margem = quem.margem === true; // lucro e margem: só a diretoria recebe
    const hojeReal = hojeFortaleza(agora);
    // Telas de período usam o "hoje" do Power BI (o mesmo da página Ritmo; com duas empresas, o dia que as duas já têm);
    // títulos, clientes e opções, o dia de verdade
    let hoje = hojeReal;
    let proxima = null;
    if (!["opcoes", "clientes", "titulos"].includes(acao)) {
      const situacoes = await Promise.all(partes.map((x) => situacaoDoBi(x.env, http, hojeReal, agora)));
      hoje = situacoes.map((x) => x.hoje).sort()[0];
      const proximas = situacoes.map((x) => proximaAtualizacao(x.agenda, agora));
      proxima = proximas.every(Boolean) ? proximas.sort().at(-1) : null;
    }
    const doCache = partes.map((x) => [x.empresa, x.rcas]);
    const responderCom = (resposta) => ({ status: 200, json: { ...resposta, empresas: empresas.map((e) => ({ cod: e, nome: EMPRESAS[e].nome })), proxima } });

    if (acao === "opcoes") {
      const chave = await chaveDoCache({ v: VERSAO, acao, doCache, hoje });
      const guardado = await lerCache(env, http, chave, agora);
      if (guardado) return responderCom(guardado);
      const [lf, lt] = await Promise.all([juntas((rcas) => consultaFornecedores(rcas, hoje)), juntas((rcas) => consultaFiliaisTipos(rcas, hoje))]);
      const resposta = montarOpcoes(lf.sort((a, b) => num(b.valor) - num(a.valor)), lt);
      await gravarCache(env, http, chave, resposta, agora);
      return responderCom(resposta);
    }

    if (acao === "raiox" && !f.fornecedor) throw new ErroDoUsuario("Escolha um fornecedor.");
    if (acao === "fornecedores") f.fornecedor = null; // a lista é de todos os fornecedores
    const p = montarPeriodo(f, hoje);
    const chave = await chaveDoCache({ v: VERSAO, acao, doCache, f, hoje, margem });
    const guardado = await lerCache(env, http, chave, agora);
    if (guardado) return responderCom(guardado);

    if (DIRETORIA.includes(acao)) {
      let resposta;
      if (acao === "empresa") {
        const [[l], rt] = await Promise.all([emTodas(http, partes, (rcas) => consultaEmpresa(rcas, f, p, margem)), ritmoDaEmpresa(http, partes, f, p)]);
        resposta = montarEmpresa({ l: l ?? {}, p, hoje, margem, rt });
      } else if (acao === "ano") {
        const [linhas, [u]] = await Promise.all([
          emTodas(http, partes, (rcas) => consultaAno(rcas, f, p, margem), "Value"),
          emTodas(http, partes, (rcas) => consultaUteis(rcas, f, p)),
        ]);
        resposta = montarAno({ linhas, u: u ?? {}, p, hoje, margem });
      } else {
        const [linhas, [u], rt] = await Promise.all([
          emTodas(http, partes, (rcas) => consultaRanking(acao, rcas, f, p, margem), COLUNA_DO_RANKING[acao]),
          emTodas(http, partes, (rcas) => consultaUteis(rcas, f, p)),
          ritmoDaEmpresa(http, partes, f, p),
        ]);
        let grupos;
        if (acao === "vendedores") {
          grupos = new Map(rt.vendedores.map((v) => [String(v.codusur), { nome: v.nome, total: { ...totalRitmo([v], rt.cal), pmr: v.pmr } }]));
        } else if (acao === "supervisores") {
          // Equipe do vendedor = a mesma do app (bigo_rcas), que é a da página Ritmo; senão a do pedido
          const ns = await banco(env, http, "bigo_equipes?select=codsupervisor,nome");
          const equipeDe = new Map(permitidos.map((r) => [r.codusur, num(r.codsupervisor)]));
          const nomeEquipe = new Map((ns ?? []).map((r) => [String(r.codsupervisor), r.nome]));
          grupos = agruparRitmo(rt.vendedores, rt.cal, (v) => equipeDe.get(v.codusur) || v.sup, (v, k) => nomeEquipe.get(k) ?? "");
        } else if (acao === "gerentes") {
          grupos = agruparRitmo(rt.vendedores, rt.cal, (v) => v.ger);
        } else {
          // Filiais: a Ritmo de novo com o filtro de cada filial (um vendedor pode vender em mais de uma)
          const filiais = [...new Set(linhas.map((l) => String(l.CODFILIAL ?? "").trim()).filter((x) => /^\d+$/.test(x)))];
          const porFilial = await Promise.all(filiais.map((cod) => ritmoDaEmpresa(http, partes, { ...f, filial: String(Number(cod)) }, p, rt.linhasD)));
          grupos = new Map(filiais.map((cod, i) => [cod, { nome: "", total: porFilial[i].total }]));
        }
        resposta = montarRanking({ linhas, u: u ?? {}, dim: acao, p, hoje, margem, rt, grupos });
        // Com as duas empresas na tela, diz de qual é cada equipe e cada vendedor
        if (partes.length > 1 && (acao === "vendedores" || acao === "supervisores")) {
          const empresaDe = new Map(permitidos.map((r) => [String(acao === "vendedores" ? r.codusur : r.codsupervisor), EMPRESAS[r.empresa].nome]));
          resposta.linhas = resposta.linhas.map((l) => ({ ...l, empresa: empresaDe.get(l.cod) ?? null }));
        }
      }
      await gravarCache(env, http, chave, resposta, agora);
      return responderCom(resposta);
    }

    if (acao === "fornecedores" || acao === "raiox") {
      const resposta =
        acao === "fornecedores"
          ? await (async () => {
              const [linhas, [resumo], diferentes] = await Promise.all([
                emTodas(http, partes, (rcas) => consultaListaFornecedores(rcas, f, p, margem), "CODFORNEC"),
                emTodas(http, partes, (rcas) => consultaResumoFornecedor(rcas, f, p, null, margem)),
                produtosDiferentes(http, partes, f, p),
              ]);
              if (diferentes) for (const l of linhas) l.produtos = diferentes.de("CODFORNEC", l.CODFORNEC);
              return montarFornecedores({ linhas, resumo: { ...(resumo ?? {}), ...(diferentes?.total ?? {}) }, p, hoje });
            })()
          : await (async () => {
              const varias = partes.length > 1;
              const [[resumo], meses, produtos, secoes, diferentes] = await Promise.all([
                emTodas(http, partes, (rcas) => consultaResumoFornecedor(rcas, f, p, f.fornecedor, margem)),
                emTodas(http, partes, (rcas) => consultaMesesFornecedor(rcas, f, p, f.fornecedor), "Value"),
                emTodas(http, partes, (rcas) => consultaProdutosFornecedor(rcas, f, p, f.fornecedor, varias ? 2000 : 8), "CODPROD"),
                emTodas(http, partes, (rcas) => consultaSecoesFornecedor(rcas, f, p, f.fornecedor, varias ? 200 : 6), "SECAO"),
                produtosDiferentes(http, partes, f, p, f.fornecedor),
              ]);
              if (diferentes) for (const l of secoes) l.produtos = diferentes.de("SECAO", l.SECAO);
              const maiores = (linhas, n) => linhas.sort((a, b) => num(b.valor) - num(a.valor)).slice(0, n);
              return montarRaioX({ fornecedor: f.fornecedor, resumo: { ...(resumo ?? {}), ...(diferentes?.total ?? {}) }, meses, produtos: maiores(produtos, 8), secoes: maiores(secoes, 6), p, hoje });
            })();
      await gravarCache(env, http, chave, resposta, agora);
      return responderCom(resposta);
    }

    if (acao !== "ritmo") {
      const resposta =
        acao === "clientes"
          ? montarCompras(await juntas((rcas) => consultaCompras(rcas, f, hoje)), hoje)
          : acao === "pedidos"
            ? montarAbertos(await juntas((rcas) => consultaAbertos(rcas, f, p)), p, hoje)
            : montarVencidos(await juntas((rcas) => consultaVencidos(rcas, f, hoje)), hoje);
      await gravarCache(env, http, chave, resposta, agora);
      return responderCom(resposta);
    }

    const [linhasV, linhasD, carteiras] = await Promise.all([
      juntas((rcas) => consultaVendedores(rcas, f, p)),
      emTodas(http, partes, (rcas) => consultaDias(rcas, f, p), "Date"),
      contarCarteiras(env, http, permitidos.map((r) => r.codusur)),
    ]);
    const resposta = montarRitmo({ linhasV, linhasD, nomes, carteiras, f, p, hoje });
    await gravarCache(env, http, chave, resposta, agora);
    return responderCom(resposta);
  } catch (erro) {
    if (erro instanceof ErroDoUsuario) return { status: 400, json: { erro: erro.message } };
    return { status: 500, json: { erro: "Não foi possível falar com o Power BI agora. Tente de novo.", detalhe: String(erro?.message ?? erro).slice(0, 300) } };
  }
}

// ---------------------------------------------------------------- porta de entrada (só no Supabase)
if (typeof Deno !== "undefined") {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    let corpo = null;
    try {
      corpo = await req.json();
    } catch {
      corpo = null;
    }
    const r = await responder(Deno.env.toObject(), fetch, { authorization: req.headers.get("Authorization"), corpo });
    return new Response(JSON.stringify(r.json), {
      status: r.status,
      headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  });
}
