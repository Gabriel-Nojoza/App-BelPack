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
//
// Quem pode: vendedor (só ele) e supervisor (só a equipe dele). Confere o login a cada chamada.
// Publicar com "Verify JWT" DESLIGADO (o robô confere o login sozinho, como o gerenciar-vendedores).
// Segredos: os mesmos do sincronizar-clientes (PBI_TENANT_ID, PBI_CLIENT_ID, PBI_CLIENT_SECRET, PBI_DATASET_ID).
// Precisa do supabase/13-ritmo-bi.sql (tabela do cache).
// Sem bibliotecas (só fetch), para colar no editor do Supabase.
// =====================================================================

const DATASET = "72c9f3df-aae9-4773-a715-a021b0a2ab5f"; // modelo BELPACK_COMERCIAL (workspace BOT BELPACK MODELO, id 9be2e484-5b9b-4230-803b-4af37d70db9d); o segredo PBI_DATASET_ID tem prioridade
const CACHE_MINUTOS = 10;
const VERSAO = 2; // muda quando a conta muda (invalida o cache antigo)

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

// Quem está chamando e quais vendedores pode ver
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
  // Diretoria: a empresa toda (rcas = null = sem filtro de vendedor) e vê lucro e margem
  if (perfil.papel === "diretoria") return { papel: "diretoria", rcas: null, margem: true };
  if (perfil.papel === "vendedor" && Number.isInteger(perfil.codusur)) {
    const rcas = await banco(env, http, `bigo_rcas?select=codusur,nome&codusur=eq.${perfil.codusur}`);
    return { papel: "vendedor", rcas: rcas.length ? rcas : [{ codusur: perfil.codusur, nome: "" }] };
  }
  if (perfil.papel === "supervisor" && Number.isInteger(perfil.codsupervisor)) {
    const rcas = await banco(env, http, `bigo_rcas?select=codusur,nome&codsupervisor=eq.${perfil.codsupervisor}&ativo=eq.true&order=codusur`);
    return { papel: "supervisor", rcas };
  }
  throw new ErroDoUsuario("Esta tela é do vendedor e do supervisor.");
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

async function powerBi(env, http, consulta) {
  const token = await tokenPowerBi(env, http);
  const r = await http(`https://api.powerbi.com/v1.0/myorg/datasets/${env.PBI_DATASET_ID || DATASET}/executeQueries`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ queries: [{ query: consulta }], serializerSettings: { includeNulls: true } }),
  });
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
  return { tipos: tipos.length ? tipos.sort((a, b) => a - b) : [1, 5], periodo, de, ate, filial, fornecedor, vendedores, vencimento };
}

// Datas do período escolhido.
//   ini..fim   = o que conta como "realizado"
//   mesIni..mesFim = de onde vem a meta e os dias úteis (o mês inteiro, ou o intervalo personalizado)
export function montarPeriodo(f, hoje) {
  if (f.periodo === "anterior") {
    const ini = inicioMes(hoje, 1);
    const fim = somaDias(inicioMes(hoje), -1);
    return { ini, fim, mesIni: ini, mesFim: fim };
  }
  if (f.periodo === "personalizado") {
    if (!f.de || !f.ate || f.de > f.ate) throw new ErroDoUsuario("Escolha a data de início e de fim do período.");
    if (somaDias(f.de, 370) < f.ate) throw new ErroDoUsuario("O período personalizado pode ter até 1 ano.");
    return { ini: f.de, fim: f.ate, mesIni: f.de, mesFim: f.ate };
  }
  const mesIni = inicioMes(hoje);
  const fim = f.periodo === "hoje" ? hoje : somaDias(hoje, -1);
  return { ini: mesIni, fim, mesIni, mesFim: fimMes(hoje) };
}

// ---------------------------------------------------------------- consultas DAX
const P = "PEDIDOS";
const F = "VENDAS_RESUMO_FATURAMENTO";
const M = "'353_CADASTRAR_META_DIARIA'";
const T = "'1219_contas_areceber'";

// Uma linha por vendedor com todos os indicadores da tela de Ritmo do BI, mais uma linha
// com codusur = 0 que é a equipe inteira (usada no total: mix distinto e PMR da equipe).
// As regras foram conferidas, coluna por coluna, com a página Ritmo do BELPACK_COMERCIAL:
//   Faturado = medida [Vl Faturados _HTML] (venda faturada − devoluções − devoluções avulsas)
//   PMR      = medida [Prazo Medio Receb. _HTML BELPACK]
//   Desc     = (valor do pedido ÷ valor de tabela − 1); PTABELA do pedido já é o valor de tabela da linha
//              inteira (não multiplicar pela quantidade)
export function consultaVendedores(rcas, f, p) {
  const lista = `{${rcas.join(", ")}}`;
  // c = 0 → todos os vendedores da lista; senão só o vendedor c
  const quem = (coluna) => `${coluna} IN ${lista} && (c = 0 || ${coluna} = c)`;
  const ped = (extra = []) =>
    [
      quem(`${P}[CODUSUR]`),
      `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
      f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
      f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
      `${P}[DATA] >= _ini && ${P}[DATA] <= _fim`,
      ...extra,
    ]
      .filter(Boolean)
      .join(", ");
  // Filtros pelas dimensões do modelo, do jeito que os segmentadores da página Ritmo filtram as medidas
  const dims = [
    `FILTER(ALL(PCUSUARI[CODUSUR]), ${quem("PCUSUARI[CODUSUR]")})`,
    `FILTER(ALL(Calendario[Date]), Calendario[Date] >= _ini && Calendario[Date] <= _fim)`,
    `TREATAS({${f.tipos.join(", ")}}, CONDVENDA[Tipo Venda])`,
    f.filial ? `TREATAS({"${f.filial}"}, 'Nome Filial'[Cod])` : null,
    f.fornecedor ? `TREATAS({${f.fornecedor}}, PCFORNEC[CODFORNEC])` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const meta = [quem(`${M}[CODUSUR]`), `${M}[DATA] >= _mi && ${M}[DATA] <= _mf`, f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null].filter(Boolean).join(", ");
  const col = (nome, expr) => `"${nome}", VAR c = [codusur] RETURN ${expr}`;
  return `DEFINE
  VAR _ini = ${dataDax(p.ini)}
  VAR _fim = ${dataDax(p.fim)}
  VAR _mi = ${dataDax(p.mesIni)}
  VAR _mf = ${dataDax(p.mesFim)}
EVALUATE
ADDCOLUMNS(
  SELECTCOLUMNS({${[...rcas, 0].join(", ")}}, "codusur", [Value]),
  ${col("meta", `CALCULATE(SUM(${M}[VLVENDAPREV]), ${meta})`)},
  ${col("ped", `CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped()})`)},
  ${col("tabela", `CALCULATE(SUM(${P}[PTABELA]), ${ped()})`)},
  ${col("aberto", `CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped([`${P}[POSICAO] <> "F"`])})`)},
  ${col("pedidos", `CALCULATE(DISTINCTCOUNT(${P}[NUMPED]), ${ped()})`)},
  ${col("clientes", `CALCULATE(DISTINCTCOUNT(${P}[CODCLI]), ${ped()})`)},
  ${col("mix", `CALCULATE(DISTINCTCOUNT(${P}[CODPROD]), ${ped()})`)},
  ${col("fat", `CALCULATE([Vl Faturados _HTML], ${dims})`)},
  ${col("pmr", `CALCULATE([Prazo Medio Receb. _HTML BELPACK], ${dims})`)},
  ${col("cadastros", `CALCULATE(COUNTROWS(PCCLIENTE), ${quem("PCCLIENTE[CODUSUR1]")}, PCCLIENTE[DTCADASTRO] >= _ini && PCCLIENTE[DTCADASTRO] < _fim + 1)`)},
  "atualizado", MAX(Atualizacao[Data e Hora Certa])
)`;
}

// Meta e venda de cada dia (somadas dos vendedores escolhidos): gráficos, dias úteis e último dia útil
export function consultaDias(rcas, f, p) {
  const lista = `{${rcas.join(", ")}}`;
  const ped = [
    `${P}[CODUSUR] IN ${lista}`,
    `${P}[DATA] = d`,
    `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const meta = [`${M}[CODUSUR] IN ${lista}`, `${M}[DATA] = d`, f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null].filter(Boolean).join(", ");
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

// Medidas comparadas (atual, ano anterior, acumulado do ano e do ano anterior).
// "extra" = filtros a mais dentro de cada CALCULATE (o resumo usa; a lista já filtra pelo SUMMARIZECOLUMNS).
// margem = true (só diretoria): traz também o custo, para lucro e margem.
const CUSTO = `SUM(${P}[VLCUSTOFIN])`;
function medidasComparadas(extra = [], margem = false) {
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
    margem ? `"custo", ${m(CUSTO, "_ini", "_fim")}` : null,
    margem ? `"custo1", ${m(CUSTO, "_ini1", "_fim1")}` : null,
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
  ${medidasComparadas([], margem)},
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
  ${medidasComparadas(filtros, margem)},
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
export function consultaProdutosFornecedor(rcas, f, p, fornecedor) {
  const c = periodosComparados(p);
  return `${datasDax(c, p)}
EVALUATE
TOPN(8,
  SUMMARIZECOLUMNS(${P}[CODPROD],
    ${filtrosTabela(rcas, f, fornecedor, dataDax(c.ini1 < c.ini ? c.ini1 : c.ini), "_fim").join(",\n    ")},
    "valor", CALCULATE(${VALOR}, ${entre("_ini", "_fim")}),
    "valor1", CALCULATE(${VALOR}, ${entre("_ini1", "_fim1")}),
    "clientes", CALCULATE(DISTINCTCOUNT(${P}[CODCLI]), ${entre("_ini", "_fim")}),
    "nome", CALCULATE(MAX(${P}[DESCRICAO]), ${entre("_ini", "_fim")})),
  [valor], DESC)`;
}

// Categorias (seção do produto) do fornecedor no período
export function consultaSecoesFornecedor(rcas, f, p, fornecedor) {
  const c = periodosComparados(p);
  return `${datasDax(c, p)}
EVALUATE
TOPN(6,
  SUMMARIZECOLUMNS(PCPRODUTOS[SECAO],
    ${filtrosTabela(rcas, f, fornecedor, dataDax(c.ini1 < c.ini ? c.ini1 : c.ini), "_fim").join(",\n    ")},
    "valor", CALCULATE(${VALOR}, ${entre("_ini", "_fim")}),
    "valor1", CALCULATE(${VALOR}, ${entre("_ini1", "_fim1")}),
    "produtos", CALCULATE(DISTINCTCOUNT(${P}[CODPROD]), ${entre("_ini", "_fim")})),
  [valor], DESC)`;
}

// ---- Diretoria: a empresa toda (rcas = null), com lucro e margem (custo = PEDIDOS[VLCUSTOFIN])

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
  ${medidasComparadas(base, margem)},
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
  "gerentes", ${em(`DISTINCTCOUNT(${P}[CODGERENTE])`, "_ini", "_fim")},
  "supervisores", ${em(`DISTINCTCOUNT(${P}[CODSUPERVISOR])`, "_ini", "_fim")},
  "vendedores", ${em(`DISTINCTCOUNT(${P}[CODUSUR])`, "_ini", "_fim")},
  "filiais", ${em(`DISTINCTCOUNT(${P}[CODFILIAL])`, "_ini", "_fim")},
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
    margem ? `,\n  "custo", VAR m = [Value] RETURN ${soma(CUSTO, ano, p.fim)}` : ""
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
    nome: `CALCULATE(MAX(Gerente[NOMEGERENTE]), REMOVEFILTERS(), Gerente[CODGERENTE] = g)`,
    // a meta do gerente = a meta dos vendedores que venderam por ele no período
    meta: (datas, filial) =>
      `VAR r = CALCULATETABLE(VALUES(${P}[CODUSUR]), ${entre("_ini", "_fim")}) RETURN CALCULATE(SUM(${M}[VLVENDAPREV]), ${["REMOVEFILTERS()", `TREATAS(r, ${M}[CODUSUR])`, datas, filial].filter(Boolean).join(", ")})`,
  },
  filiais: {
    col: `${P}[CODFILIAL]`,
    nome: `CALCULATE(MAX('Nome Filial'[Filial]), REMOVEFILTERS(), 'Nome Filial'[Cod] & "" = g & "")`,
    meta: (datas) => `CALCULATE(SUM(${M}[VLVENDAPREV]), REMOVEFILTERS(), ${M}[CODFILIAL] & "" = g & "", ${datas})`,
  },
  supervisores: {
    col: `${P}[CODSUPERVISOR]`,
    nome: `CALCULATE(MAX(Supervisor[NOME]), REMOVEFILTERS(), Supervisor[CODSUPERVISOR] = g)`,
    meta: (datas, filial) => `CALCULATE(SUM(${M}[VLVENDAPREV]), ${["REMOVEFILTERS()", `${M}[CODSUPERVISOR] = g`, datas, filial].filter(Boolean).join(", ")})`,
  },
  vendedores: {
    col: `${P}[CODUSUR]`,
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
  "ano1", ${m(VALOR, "_a1", "_fim1")},${margem ? `\n  "custo", ${m(CUSTO, "_ini", "_fim")},` : ""}
  "meta", VAR g = SELECTEDVALUE(${d.col}) RETURN ${d.meta(datasMeta, filialMeta)},
  "nome", VAR g = SELECTEDVALUE(${d.col}) RETURN ${d.nome})`;
}

// ---------------------------------------------------------------- contas
const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;

export function montarRitmo({ linhasV, linhasD, nomes, carteiras = new Map(), f, p, hoje }) {
  const dias = linhasD
    .map((d) => ({ data: soDia(d.Date), meta: r2(num(d.meta)), realizado: r2(num(d.real)), util: num(d.metaEmpresa) > 0 }))
    .filter((d) => d.data)
    .sort((a, b) => (a.data < b.data ? -1 : 1));
  // Dia útil = dia em que a empresa tem meta (como no BI: vale também para equipe sem meta)
  const uteis = dias.filter((d) => d.util);
  const passados = uteis.filter((d) => d.data <= p.fim);
  const restantes = uteis.filter((d) => d.data > p.fim).length;
  const ritmo = uteis.length ? passados.length / uteis.length : 0;
  const ultimo = passados.at(-1) ?? null;

  // Regras da página Ritmo do BI: a base do % é Faturado + Em aberto (não o pedido enviado);
  // o saldo pode ficar negativo (passou da meta) e a diária é o saldo ÷ dias úteis que faltam.
  const conta = ({ meta, ped, fat, aberto, pedidos, tabela }) => {
    const fatAberto = r2(fat + aberto);
    const saldo = r2(meta - fatAberto);
    return {
      fatAberto,
      saldo,
      diaria: restantes > 0 ? r2(saldo / restantes) : null,
      pct: meta > 0 ? (fatAberto / meta) * 100 : null,
      desconto: tabela > 0 ? (ped / tabela - 1) * 100 : null,
      vendaMedia: pedidos > 0 ? r2(fatAberto / pedidos) : 0,
      tendencia: passados.length > 0 ? r2((fatAberto / passados.length) * uteis.length) : fatAberto,
    };
  };
  const equipe = linhasV.find((l) => num(l.codusur) === 0) ?? {};
  const vendedores = linhasV
    .filter((l) => num(l.codusur) !== 0)
    .map((l) => {
      const codusur = num(l.codusur);
      const v = {
        meta: r2(num(l.meta)),
        ped: r2(num(l.ped)),
        fat: r2(num(l.fat)),
        aberto: r2(num(l.aberto)),
        pedidos: num(l.pedidos),
        tabela: r2(num(l.tabela)),
      };
      return {
        codusur,
        nome: nomes.get(codusur) ?? `RCA ${codusur}`,
        ...v,
        ...conta(v),
        cadastros: num(l.cadastros),
        pmr: l.pmr === null || l.pmr === undefined ? null : num(l.pmr),
        clientes: num(l.clientes),
        carteira: carteiras.get(codusur) ?? 0,
        mix: num(l.mix),
      };
    })
    // Quem não tem carteira, meta nem pedido no período não aparece
    // (como no BI: quem só teve devolução fica de fora da tabela e do total)
    .filter((x) => x.carteira > 0 || x.meta > 0 || x.ped > 0)
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.fatAberto - a.fatAberto);

  // O total soma só quem o BI mostra: quem tem meta ou pedido no período
  const doTotal = vendedores.filter((x) => x.meta > 0 || x.ped > 0);
  const soma = (k) => doTotal.reduce((s, x) => s + num(x[k]), 0);
  const comPmr = doTotal.filter((x) => x.pmr !== null);
  const base = {
    meta: r2(soma("meta")),
    ped: r2(soma("ped")),
    fat: r2(soma("fat")),
    aberto: r2(soma("aberto")),
    pedidos: soma("pedidos"),
    tabela: soma("tabela"),
  };
  const total = {
    ...base,
    ...conta(base),
    cadastros: soma("cadastros"),
    // Como no BI: PMR do total = média simples dos PMRs dos vendedores; mix do total = soma dos mix
    pmr: comPmr.length ? comPmr.reduce((s, x) => s + x.pmr, 0) / comPmr.length : null,
    clientes: soma("clientes"),
    carteira: vendedores.reduce((s, x) => s + num(x.carteira), 0),
    mix: soma("mix"),
    mixDistinto: num(equipe.mix), // produtos diferentes vendidos pela equipe (não aparece na Ritmo do BI)
  };
  const { meta } = base;
  const atualizado = linhasV.map((l) => l.atualizado).filter(Boolean).sort().at(-1) ?? null;

  return {
    filtros: f,
    periodo: {
      ...p,
      hoje,
      diasUteis: uteis.length,
      diasPassados: passados.length,
      diasRestantes: restantes,
      ritmo,
      metaDiaria: uteis.length ? r2(meta / uteis.length) : 0,
    },
    atualizado,
    total,
    vendedores,
    dias,
    ultimoDia: ultimo,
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
    // lucro e margem: só vêm quando quem pediu é a diretoria (a consulta traz o custo)
    margem: "custo" in l ? margemDe(valor, num(l.custo)) : null,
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
      margem: "custo" in l ? margemDe(num(l.valor), num(l.custo)) : null,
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
const margemDe = (valor, custo) => (valor > 0 && custo > 0 ? r2(((valor - custo) / valor) * 100) : null);
// Margem fora de 0–80% = custo inconsistente na fonte (não mostra)
const margemSensata = (m) => (m !== null && m >= 0 && m <= 80 ? m : null);

function periodoComUteis(p, l, hoje) {
  const uteis = num(l.uteis);
  const passados = Math.min(num(l.passados), uteis);
  return { ...p, hoje, diasUteis: uteis, diasPassados: passados, diasRestantes: Math.max(0, uteis - passados), ritmo: uteis ? passados / uteis : 0 };
}
const tendenciaDe = (valor, per) => (per.diasPassados > 0 && per.diasUteis > per.diasPassados ? r2((valor / per.diasPassados) * per.diasUteis) : valor);

export function montarEmpresa({ l, p, hoje, margem }) {
  const desde = soDia(l.desde);
  const comp = comparacoes(p, desde);
  const periodo = periodoComUteis(p, l, hoje);
  const valor = r2(num(l.valor));
  const meta = r2(num(l.meta));
  const pedidos = num(l.pedidos);
  const tabela = num(l.tabela);
  const custo = num(l.custo);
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
      lucro: margem ? r2(valor - custo) : null,
      margem: margem ? margemDe(valor, custo) : null,
      // Margem do mesmo período do ano anterior: só quando o custo daquela época é confiável
      // (na BelPack, antes de jun/2026 o custo sai maior que a venda: aí fica vazio)
      margem1: margem && comp.temMesmoPeriodo ? margemSensata(margemDe(num(l.valor1), num(l.custo1))) : null,
      gerentes: num(l.gerentes),
      supervisores: num(l.supervisores),
      vendedores: num(l.vendedores),
      filiais: num(l.filiais),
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
        margem: margem && valor ? margemSensata(margemDe(valor, num(l.custo))) : null,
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

export function montarRanking({ linhas, u, dim, p, hoje, margem }) {
  const desde = soDia(u.desde);
  const comp = comparacoes(p, desde);
  const periodo = periodoComUteis(p, u, hoje);
  const col = { gerentes: "CODGERENTE", filiais: "CODFILIAL", supervisores: "CODSUPERVISOR", vendedores: "CODUSUR" }[dim];
  const linhasOk = linhas
    .map((l) => {
      const valor = r2(num(l.valor));
      const meta = r2(num(l.meta));
      const custo = num(l.custo);
      const tendencia = tendenciaDe(valor, periodo);
      return {
        cod: String(l[col] ?? "").trim(),
        nome: String(l.nome ?? "").trim(),
        valor,
        meta,
        pct: meta > 0 ? (valor / meta) * 100 : null,
        tendencia,
        pctTendencia: meta > 0 ? (tendencia / meta) * 100 : null,
        valor1: comp.temMesmoPeriodo ? r2(num(l.valor1)) : null,
        clientes: num(l.clientes),
        pedidos: num(l.pedidos),
        vendedores: num(l.vendedores),
        lucro: margem ? r2(valor - custo) : null,
        margem: margem ? margemDe(valor, custo) : null,
        ano: r2(num(l.ano)),
        ano1: comp.temAno ? r2(num(l.ano1)) : null,
      };
    })
    .filter((x) => x.cod && (x.valor > 0 || x.meta > 0))
    .map((x) => ({ ...x, nome: x.nome || `${dim === "filiais" ? "Filial" : "Código"} ${x.cod}` }))
    // Como no desenho: supervisores pela % da meta (quem tem meta primeiro);
    // gerentes, filiais e vendedores pela maior venda
    .sort((a, b) =>
      dim === "supervisores" ? (b.pct === null ? -1 : b.pct) - (a.pct === null ? -1 : a.pct) || b.valor - a.valor : b.valor - a.valor,
    );
  const soma = (k) => linhasOk.reduce((s, x) => s + num(x[k]), 0);
  const valor = r2(soma("valor"));
  const meta = r2(soma("meta"));
  const custoTotal = margem ? linhasOk.reduce((s, x) => s + (x.valor - (x.lucro ?? 0)), 0) : 0;
  return {
    hoje,
    desde,
    dim,
    periodo,
    comparar: { mesmoPeriodo: comp.temMesmoPeriodo, ano: comp.temAno, ini1: comp.c.ini1, fim1: comp.c.fim1 },
    atualizado: u.atualizado ?? null,
    total: {
      valor,
      meta,
      pct: meta > 0 ? (valor / meta) * 100 : null,
      tendencia: tendenciaDe(valor, periodo),
      valor1: comp.temMesmoPeriodo ? r2(soma("valor1")) : null,
      margem: margem ? margemDe(valor, custoTotal) : null,
    },
    linhas: linhasOk,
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
export async function responder(envOriginal, http, { authorization, corpo, agora = new Date() }) {
  const env = prepararEnv(envOriginal);
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Faltam SUPABASE_URL e a chave secreta do Supabase.");
    if (!env.PBI_TENANT_ID || !env.PBI_CLIENT_ID || !env.PBI_CLIENT_SECRET) throw new Error("Faltam os segredos PBI_* do Power BI.");
    const acao = corpo?.acao;
    const DIRETORIA = ["empresa", "ano", "gerentes", "filiais", "supervisores", "vendedores"];
    if (!["ritmo", "opcoes", "clientes", "pedidos", "titulos", "fornecedores", "raiox", ...DIRETORIA].includes(acao)) throw new ErroDoUsuario("Ação desconhecida.");

    const quem = await quemChamou(env, http, authorization);
    const todos = quem.rcas === null; // diretoria: a empresa toda
    // Telas da diretoria só para a diretoria; telas que dependem da carteira, só para vendedor e supervisor
    if (DIRETORIA.includes(acao) && !todos) throw new ErroDoUsuario("Esta tela é da diretoria.");
    if (todos && !["opcoes", "fornecedores", "raiox", ...DIRETORIA].includes(acao)) throw new ErroDoUsuario("Esta tela é do vendedor e do supervisor.");
    let rcas = todos ? null : quem.rcas.map((r) => r.codusur).filter(Number.isInteger);
    const nomes = new Map((quem.rcas ?? []).map((r) => [r.codusur, r.nome]));
    // Supervisor olhando as telas de um vendedor: só se ele for da equipe (a diretoria pode ver qualquer um)
    if (corpo?.codusur !== undefined && corpo?.codusur !== null) {
      const c = Number(corpo.codusur);
      if (!Number.isInteger(c) || c <= 0 || (!todos && !rcas.includes(c))) throw new ErroDoUsuario("Esse vendedor não é da sua equipe.");
      rcas = [c];
    }
    if (rcas && !rcas.length) throw new ErroDoUsuario("Nenhum vendedor ativo na sua equipe.");
    const margem = quem.margem === true; // lucro e margem: só a diretoria recebe
    const hoje = hojeFortaleza(agora);

    if (acao === "opcoes") {
      const chave = await chaveDoCache({ v: VERSAO, acao, rcas, hoje });
      const guardado = await lerCache(env, http, chave, agora);
      if (guardado) return { status: 200, json: guardado };
      const [lf, lt] = await Promise.all([powerBi(env, http, consultaFornecedores(rcas, hoje)), powerBi(env, http, consultaFiliaisTipos(rcas, hoje))]);
      const resposta = montarOpcoes(lf, lt);
      await gravarCache(env, http, chave, resposta, agora);
      return { status: 200, json: resposta };
    }

    const f = limparFiltros(corpo?.filtros);
    if (acao === "raiox" && !f.fornecedor) throw new ErroDoUsuario("Escolha um fornecedor.");
    if (acao === "fornecedores") f.fornecedor = null; // a lista é de todos os fornecedores
    if (f.vendedores.length) {
      const escolhidos = rcas ? rcas.filter((c) => f.vendedores.includes(c)) : f.vendedores;
      if (escolhidos.length) rcas = escolhidos;
    }
    const p = montarPeriodo(f, hoje);
    const chave = await chaveDoCache({ v: VERSAO, acao, rcas, f, hoje, margem });
    const guardado = await lerCache(env, http, chave, agora);
    if (guardado) return { status: 200, json: guardado };

    if (DIRETORIA.includes(acao)) {
      let resposta;
      if (acao === "empresa") {
        const [l] = await powerBi(env, http, consultaEmpresa(rcas, f, p, margem));
        resposta = montarEmpresa({ l: l ?? {}, p, hoje, margem });
      } else if (acao === "ano") {
        const [linhas, [u]] = await Promise.all([powerBi(env, http, consultaAno(rcas, f, p, margem)), powerBi(env, http, consultaUteis(rcas, f, p))]);
        resposta = montarAno({ linhas, u: u ?? {}, p, hoje, margem });
      } else {
        const [linhas, [u]] = await Promise.all([powerBi(env, http, consultaRanking(acao, rcas, f, p, margem)), powerBi(env, http, consultaUteis(rcas, f, p))]);
        resposta = montarRanking({ linhas, u: u ?? {}, dim: acao, p, hoje, margem });
      }
      await gravarCache(env, http, chave, resposta, agora);
      return { status: 200, json: resposta };
    }

    if (acao === "fornecedores" || acao === "raiox") {
      const resposta =
        acao === "fornecedores"
          ? await (async () => {
              const [linhas, [resumo]] = await Promise.all([
                powerBi(env, http, consultaListaFornecedores(rcas, f, p, margem)),
                powerBi(env, http, consultaResumoFornecedor(rcas, f, p, null, margem)),
              ]);
              return montarFornecedores({ linhas, resumo: resumo ?? {}, p, hoje });
            })()
          : await (async () => {
              const [[resumo], meses, produtos, secoes] = await Promise.all([
                powerBi(env, http, consultaResumoFornecedor(rcas, f, p, f.fornecedor, margem)),
                powerBi(env, http, consultaMesesFornecedor(rcas, f, p, f.fornecedor)),
                powerBi(env, http, consultaProdutosFornecedor(rcas, f, p, f.fornecedor)),
                powerBi(env, http, consultaSecoesFornecedor(rcas, f, p, f.fornecedor)),
              ]);
              return montarRaioX({ fornecedor: f.fornecedor, resumo: resumo ?? {}, meses, produtos, secoes, p, hoje });
            })();
      await gravarCache(env, http, chave, resposta, agora);
      return { status: 200, json: resposta };
    }

    if (acao !== "ritmo") {
      const resposta =
        acao === "clientes"
          ? montarCompras(await powerBi(env, http, consultaCompras(rcas, f, hoje)), hoje)
          : acao === "pedidos"
            ? montarAbertos(await powerBi(env, http, consultaAbertos(rcas, f, p)), p, hoje)
            : montarVencidos(await powerBi(env, http, consultaVencidos(rcas, f, hoje)), hoje);
      await gravarCache(env, http, chave, resposta, agora);
      return { status: 200, json: resposta };
    }

    const [linhasV, linhasD, carteiras] = await Promise.all([
      powerBi(env, http, consultaVendedores(rcas, f, p)),
      powerBi(env, http, consultaDias(rcas, f, p)),
      contarCarteiras(env, http, rcas),
    ]);
    const resposta = montarRitmo({ linhasV, linhasD, nomes, carteiras, f, p, hoje });
    await gravarCache(env, http, chave, resposta, agora);
    return { status: 200, json: resposta };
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
