// =====================================================================
// BelPack (BIGO): robô "ritmo-bi" (Edge Function do Supabase)
//
// Os números da tela de Meta (vendedor) e da Meta por vendedor (supervisor), com os
// FILTROS do logo: tipo de venda, período, filial, fornecedor e vendedor.
// Como os filtros combinam de qualquer jeito, o robô pergunta ao Power BI na hora
// (mesmos dados do BI) e guarda a resposta por 10 minutos (tabela fca_ritmo_cache).
//
// POST { acao: "ritmo", filtros, codusur? }   -> indicadores por vendedor + venda/meta por dia
// POST { acao: "opcoes", codusur? }           -> filiais, tipos de venda e fornecedores para o painel
// POST { acao: "clientes" | "pedidos" | "titulos", filtros } -> telas do supervisor com os mesmos filtros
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
  const [perfil] = await banco(env, http, `fca_perfis?select=papel,ativo,codusur,codsupervisor&id=eq.${encodeURIComponent(usuario.id)}`);
  if (!perfil || !perfil.ativo) throw new ErroDoUsuario("Acesso não encontrado.");
  if (perfil.papel === "vendedor" && Number.isInteger(perfil.codusur)) {
    const rcas = await banco(env, http, `fca_rcas?select=codusur,nome&codusur=eq.${perfil.codusur}`);
    return { papel: "vendedor", rcas: rcas.length ? rcas : [{ codusur: perfil.codusur, nome: "" }] };
  }
  if (perfil.papel === "supervisor" && Number.isInteger(perfil.codsupervisor)) {
    const rcas = await banco(env, http, `fca_rcas?select=codusur,nome&codsupervisor=eq.${perfil.codsupervisor}&ativo=eq.true&order=codusur`);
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

function filtrosPedido(f, c) {
  return [
    `${P}[CODUSUR] = ${c}`,
    `${P}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    f.filial ? `${P}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${P}[CODFORNEC] = ${f.fornecedor}` : null,
  ].filter(Boolean);
}

// Uma linha por vendedor com todos os indicadores da tela de Ritmo
export function consultaVendedores(rcas, f, p) {
  const ped = (extra = []) => [...filtrosPedido(f, "c"), `${P}[DATA] >= _ini && ${P}[DATA] <= _fim`, ...extra].join(", ");
  const fat = [
    `${F}[CODUSUR] = c`,
    `${F}[DTSAIDA] >= _ini && ${F}[DTSAIDA] <= _fim`,
    `${F}[CONDVENDA] IN {${f.tipos.join(", ")}}`,
    `ISBLANK(${F}[DTCANCEL])`,
    f.filial ? `${F}[CODFILIAL] = "${f.filial}"` : null,
    f.fornecedor ? `${F}[CODFORNEC] = ${f.fornecedor}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const meta = [`${M}[CODUSUR] = c`, `${M}[DATA] >= _mi && ${M}[DATA] <= _mf`, f.filial ? `${M}[CODFILIAL] = "${f.filial}"` : null].filter(Boolean).join(", ");
  const tit = [`${T}[CODUSUR] = c`, `${T}[DTEMISSAO] >= _ini && ${T}[DTEMISSAO] <= _fim`, f.filial ? `${T}[CODFILIAL] = "${f.filial}"` : null]
    .filter(Boolean)
    .join(", ");
  const col = (nome, expr) => `"${nome}", VAR c = [codusur] RETURN ${expr}`;
  return `DEFINE
  VAR _ini = ${dataDax(p.ini)}
  VAR _fim = ${dataDax(p.fim)}
  VAR _mi = ${dataDax(p.mesIni)}
  VAR _mf = ${dataDax(p.mesFim)}
EVALUATE
ADDCOLUMNS(
  SELECTCOLUMNS({${rcas.join(", ")}}, "codusur", [Value]),
  ${col("meta", `CALCULATE(SUM(${M}[VLVENDAPREV]), ${meta})`)},
  ${col("ped", `CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped()})`)},
  ${col("aberto", `CALCULATE(SUMX(${P}, ${P}[QT] * ${P}[PRUNIT]), ${ped([`${P}[POSICAO] <> "F"`])})`)},
  ${col("pedidos", `CALCULATE(DISTINCTCOUNT(${P}[NUMPED]), ${ped()})`)},
  ${col("clientes", `CALCULATE(DISTINCTCOUNT(${P}[CODCLI]), ${ped()})`)},
  ${col("mix", `CALCULATE(DISTINCTCOUNT(${P}[CODPROD]), ${ped()})`)},
  ${col("fat", `CALCULATE(SUM(${F}[VLVENDA]), ${fat})`)},
  ${col("desconto", `CALCULATE(SUM(${F}[Desconto]), ${fat})`)},
  ${col("tabela", `CALCULATE(SUM(${F}[VLTABELA]), ${fat})`)},
  ${col("prazo", `CALCULATE(SUMX(${T}, (${T}[DTVENC] - ${T}[DTEMISSAO]) * 1.0), ${tit})`)},
  ${col("titulos", `CALCULATE(COUNTROWS(${T}), ${tit})`)},
  ${col("cadastros", `CALCULATE(COUNTROWS(PCCLIENTE), PCCLIENTE[CODUSUR1] = c, PCCLIENTE[DTCADASTRO] >= _ini && PCCLIENTE[DTCADASTRO] < _fim + 1)`)},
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
export function consultaFornecedores(rcas, hoje) {
  return `EVALUATE
TOPN(400,
  SUMMARIZECOLUMNS(${F}[CODFORNEC], ${F}[Fornecedor],
    FILTER(${F}, ${F}[CODUSUR] IN {${rcas.join(", ")}} && ${F}[DTSAIDA] >= ${dataDax(somaDias(hoje, -90))}),
    "valor", SUM(${F}[VLVENDA])),
  [valor], DESC)`;
}
export function consultaFiliaisTipos(rcas, hoje) {
  return `EVALUATE
SUMMARIZECOLUMNS(${P}[CODFILIAL], ${P}[CONDVENDA],
  FILTER(${P}, ${P}[CODUSUR] IN {${rcas.join(", ")}} && ${P}[DATA] >= ${dataDax(somaDias(hoje, -90))}),
  "pedidos", DISTINCTCOUNT(${P}[NUMPED]))`;
}

// ---------------------------------------------------------------- contas
const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;

export function montarRitmo({ linhasV, linhasD, nomes, carteiras = new Map(), f, p, hoje }) {
  const dias = linhasD
    .map((d) => ({ data: soDia(d.Date), meta: r2(num(d.meta)), realizado: r2(num(d.real)) }))
    .filter((d) => d.data)
    .sort((a, b) => (a.data < b.data ? -1 : 1));
  const uteis = dias.filter((d) => d.meta > 0);
  const passados = uteis.filter((d) => d.data <= p.fim);
  const restantes = uteis.filter((d) => d.data > p.fim).length;
  const ritmo = uteis.length ? passados.length / uteis.length : 0;
  const ultimo = passados.at(-1) ?? null;

  const vendedores = linhasV
    .map((l) => {
      const codusur = num(l.codusur);
      const meta = r2(num(l.meta));
      const ped = r2(num(l.ped));
      const fat = r2(num(l.fat));
      const aberto = r2(num(l.aberto));
      const pedidos = num(l.pedidos);
      const saldo = Math.max(0, meta - ped);
      return {
        codusur,
        nome: nomes.get(codusur) ?? `RCA ${codusur}`,
        meta,
        ped,
        fat,
        aberto,
        fatAberto: r2(fat + aberto),
        saldo: r2(saldo),
        diaria: restantes > 0 ? r2(saldo / restantes) : null,
        pct: meta > 0 ? (ped / meta) * 100 : null,
        desconto: num(l.tabela) > 0 ? -(num(l.desconto) / num(l.tabela)) * 100 : null,
        descontoValor: r2(num(l.desconto)),
        tabela: r2(num(l.tabela)),
        cadastros: num(l.cadastros),
        pmr: num(l.titulos) > 0 ? num(l.prazo) / num(l.titulos) : null,
        prazoSoma: num(l.prazo),
        titulos: num(l.titulos),
        clientes: num(l.clientes),
        carteira: carteiras.get(codusur) ?? 0,
        pedidos,
        mix: num(l.mix),
        vendaMedia: pedidos > 0 ? r2(ped / pedidos) : 0,
        tendencia: passados.length > 0 ? r2((ped / passados.length) * uteis.length) : ped,
      };
    })
    // Quem não tem carteira, meta nem venda no período não aparece
    .filter((x) => x.carteira > 0 || x.meta > 0 || x.ped > 0 || x.fat > 0)
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.ped - a.ped);

  const soma = (k) => vendedores.reduce((s, x) => s + num(x[k]), 0);
  const meta = r2(soma("meta"));
  const ped = r2(soma("ped"));
  const pedidos = soma("pedidos");
  const tabela = soma("tabela");
  const titulos = soma("titulos");
  const total = {
    meta,
    ped,
    fat: r2(soma("fat")),
    aberto: r2(soma("aberto")),
    fatAberto: r2(soma("fatAberto")),
    saldo: r2(Math.max(0, meta - ped)),
    // Diária da equipe = soma das diárias de quem ainda não bateu
    diaria: restantes > 0 ? r2(vendedores.reduce((s, x) => s + (x.diaria ?? 0), 0)) : null,
    pct: meta > 0 ? (ped / meta) * 100 : null,
    desconto: tabela > 0 ? -(soma("descontoValor") / tabela) * 100 : null,
    cadastros: soma("cadastros"),
    pmr: titulos > 0 ? soma("prazoSoma") / titulos : null,
    clientes: soma("clientes"),
    carteira: soma("carteira"),
    pedidos,
    mix: vendedores.length ? Math.round(soma("mix") / vendedores.length) : 0, // média do mix por vendedor
    vendaMedia: pedidos > 0 ? r2(ped / pedidos) : 0,
    tendencia: passados.length > 0 ? r2((ped / passados.length) * uteis.length) : ped,
  };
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

// Tamanho da carteira de cada vendedor = clientes que o app copiou (o mesmo número das outras telas)
async function contarCarteiras(env, http, rcas) {
  const pares = await Promise.all(
    rcas.map(async (c) => {
      const r = await http(`${env.SUPABASE_URL}/rest/v1/fca_clientes?select=codcli&codusur=eq.${c}`, {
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
  const [linha] = await banco(env, http, `fca_ritmo_cache?select=resposta&chave=eq.${chave}&criado_em=gte.${encodeURIComponent(desde)}`);
  return linha?.resposta ?? null;
}
async function gravarCache(env, http, chave, resposta, agora) {
  await banco(env, http, "fca_ritmo_cache?on_conflict=chave", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ chave, resposta, criado_em: agora.toISOString() }]),
  });
  // Limpa o que tem mais de 1 dia
  const ontem = new Date(agora.getTime() - 86400000).toISOString();
  await banco(env, http, `fca_ritmo_cache?criado_em=lt.${encodeURIComponent(ontem)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
}

// ---------------------------------------------------------------- o robô
export async function responder(envOriginal, http, { authorization, corpo, agora = new Date() }) {
  const env = prepararEnv(envOriginal);
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Faltam SUPABASE_URL e a chave secreta do Supabase.");
    if (!env.PBI_TENANT_ID || !env.PBI_CLIENT_ID || !env.PBI_CLIENT_SECRET) throw new Error("Faltam os segredos PBI_* do Power BI.");
    const acao = corpo?.acao;
    if (!["ritmo", "opcoes", "clientes", "pedidos", "titulos"].includes(acao)) throw new ErroDoUsuario("Ação desconhecida.");

    const quem = await quemChamou(env, http, authorization);
    let rcas = quem.rcas.map((r) => r.codusur).filter(Number.isInteger);
    const nomes = new Map(quem.rcas.map((r) => [r.codusur, r.nome]));
    // Supervisor olhando as telas de um vendedor: só se ele for da equipe
    if (corpo?.codusur !== undefined && corpo?.codusur !== null) {
      const c = Number(corpo.codusur);
      if (!rcas.includes(c)) throw new ErroDoUsuario("Esse vendedor não é da sua equipe.");
      rcas = [c];
    }
    if (!rcas.length) throw new ErroDoUsuario("Nenhum vendedor ativo na sua equipe.");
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
    if (f.vendedores.length) {
      const escolhidos = rcas.filter((c) => f.vendedores.includes(c));
      if (escolhidos.length) rcas = escolhidos;
    }
    const p = montarPeriodo(f, hoje);
    const chave = await chaveDoCache({ v: VERSAO, acao, rcas, f, hoje });
    const guardado = await lerCache(env, http, chave, agora);
    if (guardado) return { status: 200, json: guardado };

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
