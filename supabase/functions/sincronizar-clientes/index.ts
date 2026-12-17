// @ts-nocheck -- código para o Deno do Supabase (sem tipos); o app só o importa para rodar no computador
// =====================================================================
// BelPack (BIGO): robô "sincronizar-clientes" (Edge Function do Supabase)
//
// O agendador do Supabase chama este robô a cada 15 minutos. Ele:
//   0. são DUAS EMPRESAS (BelPack e Nortão), cada uma com o seu modelo no Power BI: cada equipe é de uma
//      empresa (bigo_equipes.empresa, supabase/17-nortao.sql) e o vendedor é da empresa da equipe dele;
//      o robô faz uma passada por empresa, só com os vendedores dela;
//   1. pergunta ao Power BI a hora da última atualização (tabela Atualizacao);
//   2. se a hora mudou (ou entrou vendedor/supervisor novo no app), copia a
//      carteira de TODOS os vendedores que têm login e de todos os vendedores
//      das equipes que têm supervisor com login, para a tabela bigo_clientes;
//      junto, copia as equipes (bigo_equipes) e os vendedores (bigo_rcas);
//   3. grava o resultado em bigo_sincronizacoes e avisa o n8n (Telegram).
//   Se o Power BI ficar mais de 6 horas sem atualizar no horário comercial,
//   manda um alerta (no máximo um a cada 6 horas).
//
// Sem bibliotecas: só fetch. Assim dá para colar no editor do Supabase e
// também testar no Node.
//
// Segredos (Supabase > Edge Functions > Secrets):
//   PBI_TENANT_ID, PBI_CLIENT_ID, PBI_CLIENT_SECRET   (obrigatórios)
//   N8N_WEBHOOK_URL                                   (opcional: avisos no Telegram)
//   PBI_COPIAR                                        (opcional: "acessos" = só quem tem login e
//                                                      as equipes com supervisor, o padrão aqui
//                                                      para copiar só o necessário; "todos")
// O Supabase já entrega sozinho: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.
//
// Chamar à mão (força a cópia mesmo sem mudança): POST .../sincronizar-clientes?forcar=1
// =====================================================================

// As duas empresas. Se o código do modelo sumir (publicar de novo pode criar outro), o robô acha pelo nome.
// ATENÇÃO: até 04/12/2026 os dois modelos têm os MESMOS pedidos (a Nortão nasceu de uma cópia da BelPack):
// de cada modelo, copiar só os vendedores daquela empresa.
const EMPRESAS = {
  belpack: { nome: "BelPack", dataset: "c015756e-5b30-47fc-bf23-17f68a139d19", modelo: "BELPACK_COMERCIAL_ROBO" },
  nortao: { nome: "Nortão", dataset: "09be64bd-f14b-4f9a-b1e4-aeb7d4a331f6", modelo: "NORTAO_NORTEPACK_ROBO" },
};
const empresaOk = (e) => (Object.hasOwn(EMPRESAS, e ?? "") ? e : "belpack");
const HORAS_ALERTA = 6; // Power BI parado há mais que isso (das 8h às 19h) -> alerta
const LOTE = 1000; // linhas gravadas por vez
const AO_MESMO_TEMPO = 4; // lotes enviados ao banco em paralelo (copiar tudo cabe no tempo do Supabase)

// ---------------------------------------------------------------- Power BI
async function tokenPowerBi(env, http) {
  const r = await http(`https://login.microsoftonline.com/${env.PBI_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env.PBI_CLIENT_ID,
      client_secret: env.PBI_CLIENT_SECRET,
      scope: "https://analysis.windows.net/powerbi/api/.default",
    }),
  });
  const json = await r.json();
  if (!r.ok) throw new Error(`Microsoft recusou a chave do Power BI: ${json.error_description ?? json.error}`);
  return json.access_token;
}

// O modelo pode ser publicado de novo com OUTRO código (apagar e publicar cria um id novo; aconteceu em 01/12/2026).
// Se o código da constante não existir mais, acha o modelo pelo NOME no workspace e passa a usar esse.
const WORKSPACE = "13575d47-0f53-4a68-a4c4-4382dca85ab0"; // Z_BIGO_BELPACK
const modeloPeloNome = {}; // empresa -> id achado pelo nome
async function consultarModelo(http, { token, empresa }, consulta) {
  const pedir = (id) =>
    http(`https://api.powerbi.com/v1.0/myorg/datasets/${id}/executeQueries`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ queries: [{ query: consulta }], serializerSettings: { includeNulls: true } }),
    });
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

// Roda uma consulta DAX e devolve as linhas com nomes limpos ("[codcli]" -> "codcli").
// "pbi" = { token, empresa }: a chave do Power BI e de qual empresa é o modelo.
async function dax(http, pbi, consulta) {
  const r = await consultarModelo(http, pbi, consulta);
  const texto = await r.text();
  if (!r.ok) throw new Error(`Power BI respondeu ${r.status}: ${texto.slice(0, 300)}`);
  const linhas = JSON.parse(texto).results[0].tables[0].rows ?? [];
  return linhas.map((l) =>
    Object.fromEntries(Object.entries(l).map(([k, v]) => [k.replace(/^.*\[(.*)\]$/, "$1"), v])),
  );
}

// Cada Winthor tem pequenas diferenças de nome de coluna. O robô descobre sozinho:
//   código do cliente: PCCLIENTE[CODCLI] ou PCCLIENTE[Cod.]
//   vendedor ativo:    PCUSUARI[STATUS] = "ATIVO"  ou  sem DTTERMINO e BLOQUEIO <> "S"
//                      ou (PCUSUARI enxuta, ex.: BelPack) fez pedido nos últimos 90 dias
//   equipe do vendedor: PCUSUARI[CODSUPERVISOR]  ou  a equipe do pedido mais recente dele
//   equipe ativa:      Supervisor[POSICAO] = "A"   ou  todas
// (as fórmulas abaixo foram testadas no BELPACK_COMERCIAL em 01/12/2026: 60 ativos, todos com equipe, ~1 s)
const DAX_ULTIMO_PEDIDO = "CALCULATE(MAX(PEDIDOS[DATA]), REMOVEFILTERS(), PEDIDOS[CODUSUR] = u)";
export const DAX_STATUS_PELOS_PEDIDOS = `(VAR u = PCUSUARI[CODUSUR] RETURN IF(${DAX_ULTIMO_PEDIDO} >= TODAY() - 90, "ATIVO", "INATIVO"))`;
export const DAX_EQUIPE_PELOS_PEDIDOS = `(VAR u = PCUSUARI[CODUSUR] VAR d = ${DAX_ULTIMO_PEDIDO}
  RETURN CALCULATE(MAX(PEDIDOS[CODSUPERVISOR]), REMOVEFILTERS(), PEDIDOS[CODUSUR] = u, PEDIDOS[DATA] = d))`;

export async function descobrirColunas(http, pbi) {
  const linhas = await dax(
    http,
    pbi,
    `EVALUATE SELECTCOLUMNS(FILTER(INFO.VIEW.COLUMNS(), [Table] IN {"PCCLIENTE", "PCUSUARI", "Supervisor"}), "t", [Table], "c", [Name])`,
  );
  const tem = (tabela, coluna) => linhas.some((l) => l.t === tabela && String(l.c).toUpperCase() === coluna.toUpperCase());
  return {
    codcli: tem("PCCLIENTE", "CODCLI") ? "PCCLIENTE[CODCLI]" : "PCCLIENTE[Cod.]",
    statusVendedor: tem("PCUSUARI", "STATUS")
      ? "PCUSUARI[STATUS]"
      : tem("PCUSUARI", "DTTERMINO") && tem("PCUSUARI", "BLOQUEIO")
        ? 'IF(ISBLANK(PCUSUARI[DTTERMINO]) && PCUSUARI[BLOQUEIO] <> "S", "ATIVO", "INATIVO")'
        : DAX_STATUS_PELOS_PEDIDOS,
    equipeVendedor: tem("PCUSUARI", "CODSUPERVISOR") ? "PCUSUARI[CODSUPERVISOR]" : DAX_EQUIPE_PELOS_PEDIDOS,
    posicaoEquipe: tem("Supervisor", "POSICAO") ? "Supervisor[POSICAO]" : '"A"',
  };
}

// ---------------------------------------------------------------- Supabase (API REST com a chave service_role)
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
  if (!r.ok) throw new Error(`Banco respondeu ${r.status} em ${caminho.split("?")[0]}: ${texto.slice(0, 300)}`);
  return texto ? JSON.parse(texto) : null;
}

// Lê a tabela inteira (o Supabase devolve no máximo 1.000 linhas por vez). "ordem" = coluna sem repetição.
async function lerTudo(env, http, caminho, ordem) {
  const linhas = [];
  for (;;) {
    const parte = await banco(env, http, `${caminho}&order=${ordem}&limit=1000&offset=${linhas.length}`);
    linhas.push(...parte);
    if (parte.length < 1000) return linhas;
  }
}

function registrar(env, http, linha) {
  return banco(env, http, "bigo_sincronizacoes", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(linha),
  });
}

async function avisar(env, http, aviso) {
  if (!env.N8N_WEBHOOK_URL) return;
  try {
    await http(env.N8N_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(aviso),
    });
  } catch {
    // Aviso é extra: se o n8n estiver fora do ar, a cópia continua valendo.
  }
}

// ---------------------------------------------------------------- utilidades
const hora = (iso) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Fortaleza",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const mesmaLista = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// "EQUIPE CAP VAREJO/REDES" -> "Equipe Cap Varejo/Redes"; "MARIA DA SILVA" -> "Maria da Silva"
function nomeBonito(nome) {
  return String(nome ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/(^|[\s/])(\p{L})(\p{L}*)/gu, (tudo, antes, primeira, resto) =>
      ["de", "da", "do", "das", "dos", "e"].includes(primeira + resto) && antes === " "
        ? tudo
        : antes + primeira.toUpperCase() + resto,
    );
}
const fatias = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

// ---------------------------------------------------------------- dados da capa
// "2026-11-28T00:00:00" -> "2026-11-28"
const soDia = (v) => (v ? String(v).slice(0, 10) : null);

// Grava em lotes de 1.000, 4 lotes ao mesmo tempo. "conflito" = coluna para atualizar o que já existe.
async function gravarEmLotes(env, http, tabela, linhas, conflito = "") {
  const caminho = conflito ? `${tabela}?on_conflict=${conflito}` : tabela;
  const prefer = conflito ? "resolution=merge-duplicates,return=minimal" : "return=minimal";
  const lotes = fatias(linhas, LOTE);
  for (let i = 0; i < lotes.length; i += AO_MESMO_TEMPO) {
    await Promise.all(
      lotes.slice(i, i + AO_MESMO_TEMPO).map((lote) =>
        banco(env, http, caminho, { method: "POST", headers: { Prefer: prefer }, body: JSON.stringify(lote) }),
      ),
    );
  }
}

// Filtros "destes vendedores" (lista = "345, 815"). Sempre com a lista: os dois modelos têm pedidos repetidos e
// "todos" aqui traria vendedores da outra empresa.
// filtro.dax("PEDIDOS[CODUSUR]") -> "PEDIDOS[CODUSUR] IN {345, 815}"
// filtro.rest -> "codusur=in.(345,815)"
function montarFiltro(lista) {
  return { dax: (coluna) => `${coluna} IN {${lista}}`, rest: `codusur=in.(${lista.replace(/\s/g, "")})` };
}

// "2026-11-28" -> primeiro dia do mês "n" meses antes: ("2026-11-28", 5) -> "2026-06-01"
function inicioDoMes(hoje, mesesAntes = 0) {
  const [a, m] = hoje.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 - mesesAntes, 1));
  return d.toISOString().slice(0, 10);
}
const dataDax = (iso) => `DATE(${Number(iso.slice(0, 4))}, ${Number(iso.slice(5, 7))}, ${Number(iso.slice(8, 10))})`;

// Ordem de "gravidade" da posição: se as linhas de um pedido tiverem posições
// diferentes, vale a mais grave (bloqueado aparece primeiro na tela).
const GRAVIDADE = { B: 5, P: 4, L: 3, M: 2, F: 1 };

// Um registro por pedido (o PEDIDOS do Power BI tem uma linha por produto)
export async function buscarPedidos(http, pbi, { lista, hoje, filtro = montarFiltro(lista) }) {
  const linhas = await dax(
    http,
    pbi,
    `EVALUATE SUMMARIZECOLUMNS(PEDIDOS[NUMPED], PEDIDOS[CODUSUR], PEDIDOS[CODCLI], PEDIDOS[CLIENTE], PEDIDOS[DATA], PEDIDOS[POSICAO],
      FILTER(PEDIDOS, ${filtro.dax("PEDIDOS[CODUSUR]")} && PEDIDOS[DATA] >= ${dataDax(inicioDoMes(hoje, 5))} && PEDIDOS[POSICAO] <> "C"),
      "valor", SUMX(PEDIDOS, PEDIDOS[QT] * PEDIDOS[PRUNIT]), "itens", COUNTROWS(PEDIDOS),
      "hora", MIN(PEDIDOS[HORA]), "minuto", MIN(PEDIDOS[MINUTO]))`,
  );
  const porPedido = new Map();
  for (const l of linhas) {
    if (l.NUMPED === null || !Number.isInteger(l.CODUSUR) || !l.DATA) continue;
    const chave = `${l.NUMPED}|${l.CODUSUR}`;
    const posicao = String(l.POSICAO ?? "").trim().toUpperCase() || "?";
    const p = porPedido.get(chave);
    if (!p) {
      porPedido.set(chave, {
        numped: l.NUMPED,
        codusur: l.CODUSUR,
        codcli: l.CODCLI ?? null,
        cliente: l.CLIENTE ? String(l.CLIENTE).trim() : null,
        data: soDia(l.DATA),
        hora: l.hora === null || l.hora === undefined ? null : `${String(l.hora).padStart(2, "0")}:${String(l.minuto ?? 0).padStart(2, "0")}`,
        posicao,
        valor: Number(l.valor ?? 0),
        itens: Number(l.itens ?? 0),
      });
    } else {
      p.valor += Number(l.valor ?? 0);
      p.itens += Number(l.itens ?? 0);
      if ((GRAVIDADE[posicao] ?? 0) > (GRAVIDADE[p.posicao] ?? 0)) p.posicao = posicao;
    }
  }
  return [...porPedido.values()].map((p) => ({ ...p, valor: Number(p.valor.toFixed(2)) }));
}

// Média de compra por mês de cada cliente: só meses COMPLETOS (do 1º ao último dia)
// que o Power BI guarda, até 6. Ex.: se guarda desde 31/08 -> média de setembro e outubro.
export function mediaMensal(pedidos, { hoje, inicioPedidos }) {
  const mesAtual = inicioDoMes(hoje, 0);
  const meses = [];
  for (let n = 1; n <= 6; n++) {
    const m = inicioDoMes(hoje, n);
    if (!inicioPedidos || m >= inicioPedidos) meses.push(m.slice(0, 7));
  }
  const soma = new Map();
  for (const p of pedidos) {
    if (p.codcli === null) continue;
    const mes = p.data.slice(0, 7);
    if (meses.length > 0 ? meses.includes(mes) : p.data >= mesAtual) {
      soma.set(p.codcli, (soma.get(p.codcli) ?? 0) + p.valor);
    }
  }
  const divisor = Math.max(1, meses.length);
  return new Map([...soma].map(([codcli, v]) => [codcli, Number((v / divisor).toFixed(2))]));
}

export async function copiarCapa(env, http, pbi, { lista, pbiIso, agora, pedidos = [], donoDoCliente = new Map(), filtro = montarFiltro(lista) }) {
  // Mês de hoje em Fortaleza
  const hoje = agora.toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" }); // "2026-11-28"
  const [ano, mes] = hoje.split("-").map(Number);
  const primeiroDia = `${hoje.slice(0, 8)}01`;
  const ini = `DATE(${ano}, ${mes}, 1)`;
  const fim = `EOMONTH(DATE(${ano}, ${mes}, 1), 0)`;
  const META = "'353_CADASTRAR_META_DIARIA'";

  // Meta de cada dia (353) e pedidos enviados de cada dia (PEDIDOS: QT x PRUNIT)
  const metas = await dax(
    http,
    pbi,
    `EVALUATE SUMMARIZECOLUMNS(${META}[CODUSUR], ${META}[DATA],
      FILTER(${META}, ${filtro.dax(`${META}[CODUSUR]`)} && ${META}[DATA] >= ${ini} && ${META}[DATA] <= ${fim}),
      "meta", SUM(${META}[VLVENDAPREV]))`,
  );
  const vendas = await dax(
    http,
    pbi,
    `EVALUATE SUMMARIZECOLUMNS(PEDIDOS[CODUSUR], PEDIDOS[DATA],
      FILTER(PEDIDOS, ${filtro.dax("PEDIDOS[CODUSUR]")} && PEDIDOS[DATA] >= ${ini} && PEDIDOS[DATA] <= ${fim}),
      "realizado", SUMX(PEDIDOS, PEDIDOS[QT] * PEDIDOS[PRUNIT]), "pedidos", DISTINCTCOUNT(PEDIDOS[NUMPED]))`,
  );
  const dias = new Map();
  const dia = (codusur, data) => {
    const chave = `${codusur}|${data}`;
    if (!dias.has(chave)) dias.set(chave, { codusur, data, meta: 0, realizado: 0, pedidos: 0, atualizado_em: pbiIso });
    return dias.get(chave);
  };
  for (const m of metas) dia(m.CODUSUR, soDia(m.DATA)).meta = Number(Number(m.meta ?? 0).toFixed(2));
  for (const v of vendas) {
    const d = dia(v.CODUSUR, soDia(v.DATA));
    d.realizado = Number(Number(v.realizado ?? 0).toFixed(2));
    d.pedidos = v.pedidos ?? 0;
  }

  // Títulos em aberto (sem data de pagamento)
  const T = "'1219_contas_areceber'";
  const titulos = await dax(
    http,
    pbi,
    `EVALUATE SELECTCOLUMNS(FILTER(${T}, ${filtro.dax(`${T}[CODUSUR]`)} && ISBLANK(${T}[DTPAG])),
      "codusur", ${T}[CODUSUR], "codcli", ${T}[CODCLI], "cliente", ${T}[CLIENTE], "duplicata", ${T}[DUPLIC],
      "prestacao", ${T}[PREST], "valor", ${T}[VALOR], "vencimento", ${T}[DTVENC], "emissao", ${T}[DTEMISSAO],
      "cobranca", ${T}[COBRANCA], "numnota", ${T}[NUMNOTA])`,
  );

  // Produtos que o cliente comprou nos últimos 6 meses e não compra há mais de 30 dias
  // (sugestão de pedido na Ficha): os 5 de maior valor de cada cliente.
  const parados = await dax(
    http,
    pbi,
    `EVALUATE FILTER(
      SUMMARIZECOLUMNS(PEDIDOS[CODCLI], PEDIDOS[CODPROD], PEDIDOS[DESCRICAO],
        FILTER(PEDIDOS, ${filtro.dax("PEDIDOS[CODUSUR]")} && PEDIDOS[DATA] >= ${dataDax(inicioDoMes(hoje, 5))} && PEDIDOS[POSICAO] <> "C"),
        "valor", SUMX(PEDIDOS, PEDIDOS[QT] * PEDIDOS[PRUNIT]), "ultima", MAX(PEDIDOS[DATA])),
      [ultima] < ${dataDax(hoje)} - 30)`,
  );
  const paradosDoCliente = new Map();
  for (const p of parados) {
    if (!Number.isInteger(p.CODCLI) || !Number.isInteger(p.CODPROD) || !donoDoCliente.has(p.CODCLI)) continue;
    const lista5 = paradosDoCliente.get(p.CODCLI) ?? [];
    const ja = lista5.find((x) => x.codprod === p.CODPROD); // mesmo produto com descrições diferentes
    if (ja) {
      ja.valor += Number(p.valor ?? 0);
      if (soDia(p.ultima) > ja.ultima) ja.ultima = soDia(p.ultima);
      continue;
    }
    lista5.push({
      empresa: pbi.empresa,
      codcli: p.CODCLI,
      codusur: donoDoCliente.get(p.CODCLI),
      codprod: p.CODPROD,
      descricao: p.DESCRICAO ? String(p.DESCRICAO).trim() : null,
      valor: Number(p.valor ?? 0),
      ultima: soDia(p.ultima),
      atualizado_em: pbiIso,
    });
    paradosDoCliente.set(p.CODCLI, lista5);
  }
  const produtosParados = [...paradosDoCliente.values()].flatMap((l) =>
    l
      .sort((a, b) => b.valor - a.valor)
      .slice(0, 5)
      .map((x) => ({ ...x, valor: Number(x.valor.toFixed(2)) })),
  );

  // Troca o que havia destes vendedores pelo que veio agora
  await banco(env, http, `bigo_vendas_dia?${filtro.rest}&data=gte.${primeiroDia}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await gravarEmLotes(env, http, "bigo_vendas_dia", [...dias.values()].filter((d) => Number.isInteger(d.codusur) && d.data));

  await banco(env, http, `bigo_pedidos?${filtro.rest}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await gravarEmLotes(env, http, "bigo_pedidos", pedidos.map((p) => ({ ...p, atualizado_em: pbiIso })));

  await banco(env, http, `bigo_produtos_parados?${filtro.rest}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await gravarEmLotes(env, http, "bigo_produtos_parados", produtosParados);

  await banco(env, http, `bigo_titulos?${filtro.rest}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await gravarEmLotes(
    env,
    http,
    "bigo_titulos",
    titulos
      .filter((t) => Number.isInteger(t.codusur) && Number.isInteger(t.codcli) && t.vencimento)
      .map((t) => ({
        codusur: t.codusur,
        codcli: t.codcli,
        cliente: t.cliente ? String(t.cliente).trim() : null,
        duplicata: t.duplicata === null || t.duplicata === undefined ? null : String(t.duplicata),
        prestacao: t.prestacao === null || t.prestacao === undefined ? null : String(t.prestacao),
        valor: Number(Number(t.valor ?? 0).toFixed(2)),
        vencimento: soDia(t.vencimento),
        emissao: soDia(t.emissao),
        cobranca: t.cobranca ? String(t.cobranca).trim() : null,
        numnota: t.numnota === null || t.numnota === undefined ? null : String(t.numnota),
        atualizado_em: pbiIso,
      })),
  );

  return { dias: dias.size, pedidos: pedidos.length, titulos: titulos.length, produtos_parados: produtosParados.length };
}

// ---------------------------------------------------------------- o robô
export async function sincronizar(envOriginal, { http = fetch, forcar = false, agora = new Date() } = {}) {
  const inicio = Date.now();
  // Projetos com as chaves novas do Supabase entregam a chave secreta em
  // SUPABASE_SECRET_KEYS (um JSON tipo {"default": "sb_secret_..."}) em vez de
  // SUPABASE_SERVICE_ROLE_KEY. Aceita os dois jeitos.
  const env = { ...envOriginal };
  if (!env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_SECRET_KEYS) {
    try {
      const chaves = JSON.parse(env.SUPABASE_SECRET_KEYS);
      env.SUPABASE_SERVICE_ROLE_KEY = chaves.default ?? Object.values(chaves)[0];
    } catch {
      // formato inesperado: cai no erro "Falta o segredo" logo abaixo
    }
  }
  try {
    for (const nome of ["PBI_TENANT_ID", "PBI_CLIENT_ID", "PBI_CLIENT_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
      if (!env[nome]) throw new Error(`Falta o segredo ${nome}.`);
    }

    // 1) Quem tem login no app (vendedores pelo RCA, supervisores pela equipe) e a empresa de cada equipe
    const [perfis, equipesBanco, rcasBanco] = await Promise.all([
      banco(env, http, "bigo_perfis?select=papel,codusur,codsupervisor&ativo=eq.true&papel=in.(vendedor,supervisor)"),
      banco(env, http, "bigo_equipes?select=codsupervisor,empresa"),
      banco(env, http, "bigo_rcas?select=codusur,codsupervisor,ativo,empresa"),
    ]);
    const todos = (env.PBI_COPIAR ?? "acessos").trim().toLowerCase() === "todos";

    // 2) De cada empresa: a hora da última atualização do Power BI e a última cópia que fizemos
    const token = await tokenPowerBi(env, http);
    const empresas = await Promise.all(
      Object.keys(EMPRESAS).map(async (empresa) => {
        const pbi = { token, empresa };
        const x = { empresa, nome: EMPRESAS[empresa].nome, pbi, pbiIso: null, info: null, ultima: null, erro: null };
        try {
          const [linhas, [ultima]] = await Promise.all([
            dax(
              http,
              pbi,
              `EVALUATE ROW("atualizado", MAX(Atualizacao[Data e Hora Certa]), "inicio", MIN(VENDAS_RESUMO_FATURAMENTO[DTSAIDA]),
                "inicioPedidos", MIN(PEDIDOS[DATA]))`,
            ),
            banco(env, http, `bigo_sincronizacoes?select=pbi_atualizado_em,rcas&status=eq.ok&empresa=eq.${empresa}&order=iniciado_em.desc&limit=1`),
          ]);
          if (!linhas[0]?.atualizado) throw new Error("O Power BI não informou a hora da atualização (tabela Atualizacao).");
          x.info = linhas[0];
          x.pbiIso = `${linhas[0].atualizado.slice(0, 19)}-03:00`; // a hora do Power BI é a de Fortaleza
          x.ultima = ultima ?? null;
        } catch (erro) {
          x.erro = erro; // o problema de uma empresa não para a outra
        }
        return x;
      }),
    );
    const jaCopiado = (x, rcas) => !!x.ultima && new Date(x.ultima.pbi_atualizado_em).getTime() === new Date(x.pbiIso).getTime() && mesmaLista(x.ultima.rcas, rcas);

    // 3) Nada mudou? (mesma atualização e mesmos vendedores): termina com poucas consultas ao Power BI
    let rcasDe = separarVendedores(rcasBanco, perfis, todos);
    const resultados = [];
    if (forcar || empresas.some((x) => !x.erro && !jaCopiado(x, rcasDe[x.empresa]))) {
      // Equipes e vendedores mudam pouco, mas vêm dos dois modelos: confere antes de copiar
      const vendedores = await copiarEquipesEVendedores(env, http, empresas.filter((x) => !x.erro), equipesBanco, rcasBanco);
      rcasDe = separarVendedores(vendedores, perfis, todos);
    }

    // 4) Uma empresa de cada vez
    for (const x of empresas) {
      const rcas = rcasDe[x.empresa];
      const comeco = Date.now();
      try {
        if (x.erro) throw x.erro;
        resultados.push(
          jaCopiado(x, rcas) && !forcar
            ? await conferirParado(env, http, x, rcas, agora)
            : await copiarEmpresa(env, http, x, rcas, agora, comeco),
        );
      } catch (erro) {
        const texto = `❌ ${x.nome} (BIGO): a cópia do Power BI falhou. ${erro instanceof Error ? erro.message : String(erro)}`;
        await registrar(env, http, { empresa: x.empresa, iniciado_em: agora.toISOString(), status: "erro", pbi_atualizado_em: x.pbiIso, rcas, duracao_ms: Date.now() - comeco, mensagem: texto }).catch(() => null);
        await avisar(env, http, { evento: "erro", empresa: x.empresa, texto });
        resultados.push({ empresa: x.empresa, status: "erro", texto });
      }
    }

    // Um resumo só (a tela de Acessos usa "status" e "clientes")
    const tem = (status) => resultados.some((r) => r.status === status);
    return {
      status: tem("erro") ? "erro" : tem("ok") ? "ok" : tem("alerta") ? "alerta" : "sem_mudanca",
      clientes: resultados.reduce((n, r) => n + (r.clientes ?? 0), 0),
      vendedores: resultados.reduce((n, r) => n + (r.vendedores ?? 0), 0),
      duracao_ms: Date.now() - inicio,
      texto: resultados.map((r) => r.texto).filter(Boolean).join(" ") || null,
      empresas: resultados,
    };
  } catch (erro) {
    const texto = `❌ BelPack (BIGO): a cópia do Power BI falhou. ${erro instanceof Error ? erro.message : String(erro)}`;
    try {
      await registrar(env, http, { iniciado_em: agora.toISOString(), status: "erro", duracao_ms: Date.now() - inicio, mensagem: texto });
    } catch {
      // se nem o banco responde, o aviso abaixo ainda tenta chegar
    }
    await avisar(env, http, { evento: "erro", texto });
    return { status: "erro", texto };
  }
}

// Carteiras a copiar de cada empresa: { belpack: [1, 3], nortao: [13] }
// Modo "acessos" (padrão): a de cada vendedor com login + as dos vendedores ativos das equipes que têm supervisor
// com login. Modo "todos": todos os vendedores.
function separarVendedores(vendedores, perfis, todos) {
  const comLogin = new Set(perfis.filter((p) => p.papel === "vendedor").map((p) => p.codusur));
  const comSupervisor = new Set(perfis.filter((p) => p.papel === "supervisor").map((p) => p.codsupervisor));
  const de = Object.fromEntries(Object.keys(EMPRESAS).map((e) => [e, []]));
  const vistos = new Set();
  for (const v of vendedores) {
    if (!Number.isInteger(v.codusur)) continue;
    vistos.add(v.codusur);
    if (todos || comLogin.has(v.codusur) || (v.ativo && comSupervisor.has(v.codsupervisor))) de[empresaOk(v.empresa)].push(v.codusur);
  }
  // Login de um código que o Power BI ainda não tem
  for (const c of comLogin) if (Number.isInteger(c) && !vistos.has(c)) de.belpack.push(c);
  for (const lista of Object.values(de)) lista.sort((a, b) => a - b);
  return de;
}

// Copia as equipes e os vendedores dos dois modelos, com a empresa de cada um. Devolve os vendedores.
//   equipe: a empresa é a do banco (bigo_equipes.empresa); equipe nova = a empresa onde ela mais vendeu há pouco
//   vendedor: a equipe do pedido mais recente dele (nos dois modelos); a empresa é a dessa equipe
async function copiarEquipesEVendedores(env, http, empresas, equipesBanco, rcasBanco) {
  const lidas = await Promise.all(
    empresas.map(async (x) => {
      x.col = await descobrirColunas(http, x.pbi);
      const [vendedores, equipes] = await Promise.all([
        dax(
          http,
          x.pbi,
          `EVALUATE SELECTCOLUMNS(PCUSUARI, "codusur", PCUSUARI[CODUSUR], "nome", PCUSUARI[NOME],
            "codsupervisor", ${x.col.equipeVendedor}, "status", ${x.col.statusVendedor},
            "ultimo", (VAR u = PCUSUARI[CODUSUR] RETURN ${DAX_ULTIMO_PEDIDO}))`,
        ),
        dax(
          http,
          x.pbi,
          `EVALUATE SELECTCOLUMNS(FILTER(Supervisor, Supervisor[CODSUPERVISOR] <> 9999),
            "codsupervisor", Supervisor[CODSUPERVISOR], "nome", Supervisor[NOME], "posicao", ${x.col.posicaoEquipe})`,
        ),
      ]);
      return { x, vendedores: vendedores.filter((v) => Number.isInteger(v.codusur)), equipes };
    }),
  );

  // Se um dos modelos não respondeu, fica com o que o banco já tem (senão uma equipe trocaria de empresa por engano)
  if (lidas.length < Object.keys(EMPRESAS).length) return rcasBanco;

  const empresaDaEquipe = new Map(equipesBanco.map((e) => [e.codsupervisor, empresaOk(e.empresa)]));
  const codigos = [...new Set(lidas.flatMap((l) => l.equipes.map((e) => e.codsupervisor)))];
  const novas = codigos.filter((c) => !empresaDaEquipe.has(c));
  if (novas.length) {
    const vendas = await Promise.all(
      lidas.map(({ x }) =>
        dax(http, x.pbi, `EVALUATE SUMMARIZECOLUMNS(PEDIDOS[CODSUPERVISOR], FILTER(PEDIDOS, PEDIDOS[CODSUPERVISOR] IN {${novas.join(", ")}} && PEDIDOS[DATA] >= TODAY() - 15), "valor", SUMX(PEDIDOS, PEDIDOS[QT] * PEDIDOS[PRUNIT]))`),
      ),
    );
    for (const c of novas) {
      const valores = vendas.map((l) => Number(l.find((v) => v.CODSUPERVISOR === c)?.valor ?? 0));
      empresaDaEquipe.set(c, lidas[valores.indexOf(Math.max(...valores))].x.empresa);
    }
  }

  const atualizadoEm = (empresa) => lidas.find((l) => l.x.empresa === empresa).x.pbiIso;
  const daEmpresa = (campo, empresa) => [lidas.find((l) => l.x.empresa === empresa), ...lidas].map((l) => l[campo]);
  await gravarEmLotes(
    env,
    http,
    "bigo_equipes",
    codigos.map((c) => {
      const empresa = empresaDaEquipe.get(c);
      const e = daEmpresa("equipes", empresa).flat().find((q) => q.codsupervisor === c);
      return { codsupervisor: c, empresa, nome: nomeBonito(e.nome) || `Equipe ${c}`, ativa: String(e.posicao ?? "").toUpperCase() === "A", atualizado_em: atualizadoEm(empresa) };
    }),
    "codsupervisor",
  );

  const vendedores = [...new Set(lidas.flatMap((l) => l.vendedores.map((v) => v.codusur)))].map((codusur) => {
    const nos = lidas.flatMap((l) => l.vendedores.filter((v) => v.codusur === codusur));
    const recente = nos.reduce((a, b) => (String(b.ultimo ?? "") > String(a.ultimo ?? "") ? b : a));
    const codsupervisor = recente.codsupervisor ?? null;
    const empresa = empresaDaEquipe.get(codsupervisor) ?? "belpack";
    const v = daEmpresa("vendedores", empresa).flat().find((q) => q.codusur === codusur);
    return { codusur, empresa, nome: nomeBonito(v.nome) || `RCA ${codusur}`, codsupervisor, ativo: String(v.status ?? "").toUpperCase() === "ATIVO", atualizado_em: atualizadoEm(empresa) };
  });
  await gravarEmLotes(env, http, "bigo_rcas", vendedores, "codusur");
  return vendedores;
}

// Nada novo nesta empresa. Só confere se o Power BI está parado há tempo demais.
async function conferirParado(env, http, { empresa, nome, pbiIso }, rcas, agora) {
  const horasParado = (agora.getTime() - new Date(pbiIso).getTime()) / 3_600_000;
  const horaLocal = Number(agora.toLocaleString("en-US", { timeZone: "America/Fortaleza", hour: "numeric", hourCycle: "h23" }));
  if (horasParado > HORAS_ALERTA && horaLocal >= 8 && horaLocal < 19) {
    const desde = new Date(agora.getTime() - HORAS_ALERTA * 3_600_000).toISOString();
    const recentes = await banco(env, http, `bigo_sincronizacoes?select=id&status=eq.alerta&empresa=eq.${empresa}&iniciado_em=gte.${desde}&limit=1`);
    if (recentes.length === 0) {
      const texto = `⚠️ ${nome} (BIGO): o Power BI não atualiza desde ${hora(pbiIso)} (${Math.floor(horasParado)} h). Os vendedores estão vendo saldos dessa hora.`;
      await registrar(env, http, { empresa, iniciado_em: agora.toISOString(), status: "alerta", pbi_atualizado_em: pbiIso, rcas, mensagem: texto });
      await avisar(env, http, { evento: "power_bi_parado", empresa, texto, pbi_atualizado_em: pbiIso });
      return { empresa, status: "alerta", pbi_atualizado_em: pbiIso, texto };
    }
  }
  return { empresa, status: "sem_mudanca", pbi_atualizado_em: pbiIso, vendedores: rcas.length };
}

// A cópia de uma empresa: carteiras, pedidos, títulos e metas dos vendedores dela
async function copiarEmpresa(env, http, { empresa, nome, pbi, pbiIso, info, col }, rcas, agora, inicio) {
  let linhas = [];
  let transferidos = 0;
  let capa = null;
  if (rcas.length > 0) {
    col ??= await descobrirColunas(http, pbi);
    const inicioVendas = info.inicio.slice(0, 10);

    // Carteira de cada vendedor (mesma conta de saldo do Power BI:
    //    SALDODISPONIVEL = LIMITECREDITO - VALORARECEBER - PEDIDOAFATURAR - PEDIDOSPENDBLOQ)
    const lista = rcas.join(", ");
    const filtro = montarFiltro(lista);
    const clientes = await dax(
      http,
      pbi,
      `EVALUATE SELECTCOLUMNS(FILTER(PCCLIENTE, ${filtro.dax("PCCLIENTE[CODUSUR1]")}),
        "codcli", ${col.codcli}, "nome", PCCLIENTE[CLIENTE], "fantasia", PCCLIENTE[FANTASIA],
        "codusur", PCCLIENTE[CODUSUR1], "limite", PCCLIENTE[LIMITECREDITO], "receber", PCCLIENTE[VALORARECEBER],
        "afaturar", PCCLIENTE[PEDIDOAFATURAR], "pendbloq", PCCLIENTE[PEDIDOSPENDBLOQ], "dtultcomp", PCCLIENTE[DTULTCOMP],
        "telefone", PCCLIENTE[TELCOB], "cidade", PCCLIENTE[MUNICENT], "bloqueio", PCCLIENTE[BLOQUEIO])`,
    );

    // Pedidos dos últimos 6 meses destes vendedores (Meta, Meus pedidos, Ficha e a média de compra)
    const hojeLocal = agora.toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
    const pedidos = await buscarPedidos(http, pbi, { lista, hoje: hojeLocal, filtro });
    const mediaDoCliente = mediaMensal(pedidos, { hoje: hojeLocal, inicioPedidos: soDia(info.inicioPedidos) });

    // Última compra de cada cliente COM O VENDEDOR dele (vendas não canceladas)
    const vendas = await dax(
      http,
      pbi,
      `EVALUATE SUMMARIZECOLUMNS(VENDAS_RESUMO_FATURAMENTO[CODCLI], VENDAS_RESUMO_FATURAMENTO[CODUSUR],
        FILTER(VENDAS_RESUMO_FATURAMENTO, ${filtro.dax("VENDAS_RESUMO_FATURAMENTO[CODUSUR]")} && ISBLANK(VENDAS_RESUMO_FATURAMENTO[DTCANCEL])),
        "ult", MAX(VENDAS_RESUMO_FATURAMENTO[DTSAIDA]))`,
    );
    const compraComVendedor = new Map(vendas.map((v) => [`${v.CODCLI}-${v.CODUSUR}`, v.ult.slice(0, 10)]));

    // Sem compra com o vendedor no período do Power BI: usa a última compra geral só se ela
    // for mais antiga que esse período; senão fica vazio (app: "Sem compra com você há +90 dias").
    linhas = clientes.map((c) => {
      const geral = c.dtultcomp ? c.dtultcomp.slice(0, 10) : null;
      const ultima = compraComVendedor.get(`${c.codcli}-${c.codusur}`) ?? (geral && geral < inicioVendas ? geral : null);
      const emAberto = Number(c.receber ?? 0) + Number(c.afaturar ?? 0) + Number(c.pendbloq ?? 0);
      return {
        empresa,
        codcli: c.codcli,
        nome: String(c.nome ?? "").trim() || `Cliente ${c.codcli}`,
        fantasia: String(c.fantasia ?? "").trim() || null,
        codusur: c.codusur,
        limite: Number(Number(c.limite ?? 0).toFixed(2)),
        em_aberto: Number(emAberto.toFixed(2)),
        ultima_compra: ultima,
        telefone: c.telefone ? String(c.telefone).trim() || null : null,
        cidade: c.cidade ? nomeBonito(c.cidade) || null : null,
        bloqueado: String(c.bloqueio ?? "").trim().toUpperCase() === "S",
        media_mensal: mediaDoCliente.get(c.codcli) ?? 0,
        atualizado_em: pbiIso,
      };
    });

    // Grava (insere os novos e atualiza os que já existem, pela empresa + codcli)
    await gravarEmLotes(env, http, "bigo_clientes", linhas, "empresa,codcli");

    // Cliente que saiu da carteira de um vendedor com login: passa para o novo dono
    // (não dá para apagar: pode ter pedido de crédito ligado a ele).
    const noBanco = await lerTudo(env, http, `bigo_clientes?select=empresa,codcli&codusur=in.(${lista})`, "empresa,codcli");
    const doPowerBi = new Set(linhas.map((l) => l.codcli));
    const sairam = noBanco.filter((c) => c.empresa === empresa && !doPowerBi.has(c.codcli)).map((c) => c.codcli);
    // Vendedor que trocou de empresa: os clientes copiados da empresa antiga ficam sem dono (0), senão apareceriam em dobro
    if (noBanco.some((c) => c.empresa !== empresa)) {
      await banco(env, http, `bigo_clientes?empresa=neq.${empresa}&${filtro.rest}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ codusur: 0 }) });
    }
    if (sairam.length > 0) {
      const donos = await dax(
        http,
        pbi,
        `EVALUATE SELECTCOLUMNS(FILTER(PCCLIENTE, ${col.codcli} IN {${sairam.join(", ")}}), "codcli", ${col.codcli}, "codusur", PCCLIENTE[CODUSUR1])`,
      );
      for (const d of donos) {
        if (d.codusur === null || d.codusur === undefined) continue;
        await banco(env, http, `bigo_clientes?empresa=eq.${empresa}&codcli=eq.${d.codcli}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ codusur: d.codusur, atualizado_em: pbiIso }),
        });
        transferidos++;
      }
    }

    // Dados da capa (mesmos vendedores): meta e vendas de cada dia do mês,
    //    pedidos que ainda não faturaram e títulos em aberto.
    const donoDoCliente = new Map(linhas.map((l) => [l.codcli, l.codusur]));
    capa = await copiarCapa(env, http, pbi, { lista, pbiIso, agora, pedidos, donoDoCliente, filtro });
  }

  // Vendedores que têm cliente (no modo "todos" a lista tem também quem não tem carteira)
  const comCarteira = new Set(linhas.map((l) => l.codusur)).size;
  const texto =
    `✅ ${nome} (BIGO): saldos atualizados com o Power BI de ${hora(pbiIso)}. ` +
    `${linhas.length.toLocaleString("pt-BR")} clientes de ${comCarteira} ${comCarteira === 1 ? "vendedor" : "vendedores"}` +
    (transferidos ? `; ${transferidos} mudaram de vendedor.` : ".");
  const duracao_ms = Date.now() - inicio;
  await registrar(env, http, { empresa, iniciado_em: agora.toISOString(), status: "ok", pbi_atualizado_em: pbiIso, rcas, clientes: linhas.length, duracao_ms, mensagem: texto });
  await avisar(env, http, { evento: "atualizado", empresa, texto, pbi_atualizado_em: pbiIso, clientes: linhas.length, vendedores: comCarteira });
  return { empresa, status: "ok", pbi_atualizado_em: pbiIso, clientes: linhas.length, vendedores: comCarteira, transferidos, capa, duracao_ms, texto };
}

// ---------------------------------------------------------------- porta de entrada (só no Supabase)
if (typeof Deno !== "undefined") {
  Deno.serve(async (req) => {
    const forcar = new URL(req.url).searchParams.get("forcar") === "1";
    const resultado = await sincronizar(Deno.env.toObject(), { forcar });
    return new Response(JSON.stringify(resultado), {
      status: resultado.status === "erro" ? 500 : 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}
