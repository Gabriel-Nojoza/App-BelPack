// @ts-nocheck -- código para o Deno do Supabase (sem tipos); o app só o importa para rodar no computador
// =====================================================================
// BelPack (BIGO): robô "gerenciar-vendedores" (Edge Function do Supabase)
//
// Usado pela tela "Vendedores" da aprovadora. Criar login precisa da chave
// mestra do Supabase, que NUNCA pode ficar no app; por isso fica aqui.
// Antes de qualquer coisa, confere se quem chamou é uma APROVADORA ativa.
//
// Ações (POST com JSON { acao, ... }):
//   listar                          -> diretoria, gerentes, supervisores e vendedores com e-mail e último acesso
//   buscar_rca  { codusur }         -> nome do vendedor e nº de clientes no Power BI
//   criar       { codusur, email, senha } -> cria o login + perfil e copia os clientes
//   listar_equipes                  -> equipes do Winthor (Power BI) com nº de vendedores
//   criar_supervisor { codsupervisor, nome, email, senha } -> login + perfil de supervisor
//   listar_gerentes                 -> gerências do Winthor (Power BI) que venderam nos últimos 180 dias
//   criar_gerente { codgerente, nome, email, senha } -> login + perfil de gerente (sem lucro e margem)
//   criar_diretoria { nome, email, senha }           -> login + perfil da diretoria (empresa toda, com margem)
//   ativar      { id, ativo }       -> desativa / reativa o acesso (vendedor, supervisor, gerente ou diretoria)
//   nova_senha  { id, senha }       -> troca a senha (vendedor, supervisor, gerente ou diretoria)
//
// DUAS EMPRESAS (BelPack e Nortão): a equipe diz a empresa (bigo_equipes.empresa, supabase/17-nortao.sql) e o
// robô consulta o modelo do Power BI daquela empresa. A tela de acessos é uma só.
//
// Sem bibliotecas (só fetch), para colar no editor do Supabase.
// Usa os mesmos segredos do robô sincronizar-clientes (PBI_*).
// =====================================================================

// As duas empresas. Se o código do modelo sumir (publicar de novo pode criar outro), o robô acha pelo nome.
const EMPRESAS = {
  belpack: { nome: "BelPack", dataset: "c015756e-5b30-47fc-bf23-17f68a139d19", modelo: "BELPACK_COMERCIAL_ROBO" },
  nortao: { nome: "Nortão", dataset: "09be64bd-f14b-4f9a-b1e4-aeb7d4a331f6", modelo: "NORTAO_NORTEPACK_ROBO" },
};
const empresaOk = (e) => (Object.hasOwn(EMPRESAS, e ?? "") ? e : "belpack");
const daEmpresa = (env, empresa) => ({ ...env, EMPRESA: empresaOk(empresa) }); // env das consultas ao modelo dela

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class ErroDoUsuario extends Error {} // erro que pode ser mostrado na tela como está

// ---------------------------------------------------------------- chaves
function prepararEnv(original) {
  const env = { ...original };
  // Projetos com as chaves novas do Supabase: a secreta vem em SUPABASE_SECRET_KEYS.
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
async function chamar(env, http, caminho, opcoes = {}) {
  const r = await http(`${env.SUPABASE_URL}${caminho}`, {
    ...opcoes,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(opcoes.headers ?? {}),
    },
  });
  const texto = await r.text();
  let json = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = texto;
  }
  return { ok: r.ok, status: r.status, json, headers: r.headers };
}

async function banco(env, http, caminho, opcoes = {}) {
  const r = await chamar(env, http, `/rest/v1/${caminho}`, opcoes);
  if (!r.ok) throw new Error(`Banco respondeu ${r.status}: ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json;
}

// Quem está chamando? (o token do login vem no cabeçalho Authorization)
async function quemChamou(env, http, authorization) {
  const token = (authorization ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new ErroDoUsuario("Faça login de novo.");
  const r = await http(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new ErroDoUsuario("Sua sessão expirou. Saia e entre de novo.");
  const usuario = await r.json();
  const [perfil] = await banco(env, http, `bigo_perfis?select=id,papel,ativo&id=eq.${usuario.id}`);
  if (!perfil || !perfil.ativo || perfil.papel !== "aprovador") {
    throw new ErroDoUsuario("Só a aprovação pode gerenciar os vendedores.");
  }
  return usuario.id;
}

// ---------------------------------------------------------------- Power BI
// O modelo pode ser publicado de novo com OUTRO código (apagar e publicar cria um id novo; aconteceu em 01/12/2026).
// env.EMPRESA diz de qual empresa é a pergunta. Se o código da constante não existir mais, acha o modelo pelo NOME no workspace e passa a usar esse.
const WORKSPACE = "13575d47-0f53-4a68-a4c4-4382dca85ab0"; // Z_BIGO_BELPACK
const modeloPeloNome = {}; // empresa -> id achado pelo nome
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
  const r = await consultarModelo(env, http, tj.access_token, consulta);
  const texto = await r.text();
  if (!r.ok) throw new Error(`Power BI respondeu ${r.status}: ${texto.slice(0, 200)}`);
  const linhas = JSON.parse(texto).results[0].tables[0].rows ?? [];
  return linhas.map((l) =>
    Object.fromEntries(Object.entries(l).map(([k, v]) => [k.replace(/^.*\[(.*)\]$/, "$1"), v])),
  );
}

// Cada Winthor tem pequenas diferenças de nome de coluna. Descobre sozinho:
//   vendedor ativo: PCUSUARI[STATUS] = "ATIVO"  ou  sem DTTERMINO e BLOQUEIO <> "S"
//                   ou (PCUSUARI enxuta, ex.: BelPack) fez pedido nos últimos 90 dias
//   equipe do vendedor: PCUSUARI[CODSUPERVISOR]  ou  a equipe do pedido mais recente dele
//   equipe ativa:   Supervisor[POSICAO] = "A"   ou  todas
// (mesmas fórmulas do robô sincronizar-clientes; testadas no BELPACK_COMERCIAL em 01/12/2026)
const DAX_ULTIMO_PEDIDO = "CALCULATE(MAX(PEDIDOS[DATA]), REMOVEFILTERS(), PEDIDOS[CODUSUR] = u)";
const DAX_STATUS_PELOS_PEDIDOS = `(VAR u = PCUSUARI[CODUSUR] RETURN IF(${DAX_ULTIMO_PEDIDO} >= TODAY() - 90, "ATIVO", "INATIVO"))`;
const DAX_EQUIPE_PELOS_PEDIDOS = `(VAR u = PCUSUARI[CODUSUR] VAR d = ${DAX_ULTIMO_PEDIDO}
  RETURN CALCULATE(MAX(PEDIDOS[CODSUPERVISOR]), REMOVEFILTERS(), PEDIDOS[CODUSUR] = u, PEDIDOS[DATA] = d))`;

async function descobrirColunas(env, http) {
  const linhas = await powerBi(
    env,
    http,
    `EVALUATE SELECTCOLUMNS(FILTER(INFO.VIEW.COLUMNS(), [Table] IN {"PCUSUARI", "Supervisor"}), "t", [Table], "c", [Name])`,
  );
  const tem = (tabela, coluna) => linhas.some((l) => l.t === tabela && String(l.c).toUpperCase() === coluna.toUpperCase());
  return {
    statusVendedor: tem("PCUSUARI", "STATUS")
      ? "PCUSUARI[STATUS]"
      : tem("PCUSUARI", "DTTERMINO") && tem("PCUSUARI", "BLOQUEIO")
        ? 'IF(ISBLANK(PCUSUARI[DTTERMINO]) && PCUSUARI[BLOQUEIO] <> "S", "ATIVO", "INATIVO")'
        : DAX_STATUS_PELOS_PEDIDOS,
    equipeVendedor: tem("PCUSUARI", "CODSUPERVISOR") ? "PCUSUARI[CODSUPERVISOR]" : DAX_EQUIPE_PELOS_PEDIDOS,
    filtroEquipe: tem("Supervisor", "POSICAO") ? 'Supervisor[POSICAO] = "A"' : "TRUE()",
  };
}

// "CARLOS BASTOS GARCIA" -> "Carlos Bastos Garcia"
// "EQUIPE CAP VAREJO/REDES" -> "Equipe Cap Varejo/Redes" (igual ao robô de cópia)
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

// Dados do vendedor no modelo da empresa dele. Código que o app ainda não copiou: procura nas duas.
async function dadosDoRca(env, http, codusur) {
  const [rca] = await banco(env, http, `bigo_rcas?select=*&codusur=eq.${codusur}`);
  if (rca) return lerRca(daEmpresa(env, rca.empresa), http, codusur);
  for (const empresa of Object.keys(EMPRESAS)) {
    const dados = await lerRca(daEmpresa(env, empresa), http, codusur).catch((e) => {
      if (e instanceof ErroDoUsuario) return null;
      throw e;
    });
    if (dados) return dados;
  }
  throw new ErroDoUsuario(`O RCA ${codusur} não existe no Winthor (Power BI).`);
}

async function lerRca(env, http, codusur) {
  const col = await descobrirColunas(env, http);
  const [linha] = await powerBi(
    env,
    http,
    `EVALUATE ROW(
      "nome", LOOKUPVALUE(PCUSUARI[NOME], PCUSUARI[CODUSUR], ${codusur}),
      "status", MAXX(FILTER(PCUSUARI, PCUSUARI[CODUSUR] = ${codusur}), ${col.statusVendedor}),
      "clientes", COUNTROWS(FILTER(PCCLIENTE, PCCLIENTE[CODUSUR1] = ${codusur})),
      "ativos", COUNTROWS(FILTER(PCCLIENTE, PCCLIENTE[CODUSUR1] = ${codusur} && PCCLIENTE[Status] = "Ativo")))`,
  );
  if (!linha?.nome) throw new ErroDoUsuario(`O RCA ${codusur} não existe no Winthor (Power BI).`);
  return {
    codusur,
    nome: nomeBonito(linha.nome),
    status: String(linha.status ?? "").toUpperCase(),
    clientes: linha.clientes ?? 0,
    ativos: linha.ativos ?? 0,
    empresa: EMPRESAS[empresaOk(env.EMPRESA)].nome,
  };
}

// ---------------------------------------------------------------- validações
function validarRca(valor) {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0 || n > 99999) throw new ErroDoUsuario("Digite um código RCA válido.");
  return n;
}
function validarEmail(valor) {
  const email = String(valor ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroDoUsuario("E-mail inválido.");
  return email;
}
function validarSenha(valor) {
  const senha = String(valor ?? "");
  if (senha.length < 8) throw new ErroDoUsuario("A senha precisa ter pelo menos 8 caracteres.");
  return senha;
}
function validarId(valor) {
  const id = String(valor ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ErroDoUsuario("Acesso inválido.");
  return id;
}
function validarEquipe(valor) {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0 || n >= 9999) throw new ErroDoUsuario("Escolha a equipe.");
  return n;
}
function validarNome(valor, quem = "supervisor") {
  const nome = String(valor ?? "").trim().replace(/\s+/g, " ");
  if (nome.length < 3) throw new ErroDoUsuario(`Digite o nome do ${quem}.`);
  if (nome.length > 80) throw new ErroDoUsuario("Nome comprido demais.");
  return nome;
}

// ---------------------------------------------------------------- ações
// Conta linhas sem baixar a lista (só o total que vem no cabeçalho)
async function contar(env, http, caminho) {
  const r = await chamar(env, http, `/rest/v1/${caminho}`, {
    method: "HEAD",
    headers: { Prefer: "count=exact", Range: "0-0" },
  });
  return Number((r.headers.get("content-range") ?? "").split("/")[1] ?? 0) || 0;
}

async function listar(env, http) {
  const perfis = await banco(
    env,
    http,
    "bigo_perfis?select=*&papel=in.(vendedor,supervisor,gerente,diretoria)&order=nome",
  );
  const usuarios = await chamar(env, http, "/auth/v1/admin/users?page=1&per_page=1000");
  if (!usuarios.ok) throw new Error(`Não consegui ler os logins (${usuarios.status}).`);
  const porId = new Map((usuarios.json.users ?? []).map((u) => [u.id, u]));

  const vendedores = [];
  const supervisores = [];
  const gerentes = [];
  const diretoria = [];
  const [equipes, rcas] = await Promise.all([banco(env, http, "bigo_equipes?select=*"), banco(env, http, "bigo_rcas?select=*")]);
  const nomeDaEmpresa = (linha) => EMPRESAS[empresaOk(linha?.empresa)].nome;
  const nomeDaEquipe = new Map(equipes.map((e) => [e.codsupervisor, e.nome]));

  for (const p of perfis) {
    const u = porId.get(p.id);
    const comum = {
      id: p.id,
      nome: p.nome,
      ativo: p.ativo,
      email: u?.email ?? null,
      ultimo_acesso: u?.last_sign_in_at ?? null,
      criado_em: p.criado_em,
    };
    if (p.papel === "diretoria") {
      diretoria.push(comum);
    } else if (p.papel === "gerente") {
      gerentes.push({ ...comum, codgerente: p.codgerente });
    } else if (p.papel === "vendedor") {
      vendedores.push({ ...comum, codusur: p.codusur, empresa: nomeDaEmpresa(rcas.find((r) => r.codusur === p.codusur)), clientes: await contar(env, http, `bigo_clientes?select=codcli&codusur=eq.${p.codusur}`) });
    } else {
      supervisores.push({
        ...comum,
        codsupervisor: p.codsupervisor,
        equipe: nomeDaEquipe.get(p.codsupervisor) ?? `Equipe ${p.codsupervisor}`,
        empresa: nomeDaEmpresa(equipes.find((e) => e.codsupervisor === p.codsupervisor)),
        vendedores: await contar(env, http, `bigo_rcas?select=codusur&codsupervisor=eq.${p.codsupervisor}&ativo=eq.true`),
      });
    }
  }
  return { vendedores, supervisores, gerentes, diretoria };
}

// Equipes do Winthor, com quantos vendedores ativos e clientes cada uma tem (cada equipe no modelo da empresa dela)
async function listarEquipes(env, http) {
  const noBanco = await banco(env, http, "bigo_equipes?select=*");
  const empresaDa = new Map(noBanco.map((e) => [e.codsupervisor, empresaOk(e.empresa)])); // equipe ainda não copiada: BelPack
  const partes = await Promise.all(
    Object.keys(EMPRESAS).map(async (empresa) => {
      const envE = daEmpresa(env, empresa);
      const col = await descobrirColunas(envE, http);
      const [equipes, vendedores, clientes] = await Promise.all([
        powerBi(
          envE,
          http,
          `EVALUATE SELECTCOLUMNS(FILTER(Supervisor, Supervisor[CODSUPERVISOR] <> 9999 && ${col.filtroEquipe}),
      "codsupervisor", Supervisor[CODSUPERVISOR], "nome", Supervisor[NOME])`,
        ),
        powerBi(
          envE,
          http,
          `EVALUATE SELECTCOLUMNS(FILTER(PCUSUARI, ${col.statusVendedor} = "ATIVO"), "codusur", PCUSUARI[CODUSUR], "codsupervisor", ${col.equipeVendedor})`,
        ),
        powerBi(envE, http, `EVALUATE SUMMARIZECOLUMNS(PCCLIENTE[CODUSUR1], "n", COUNTROWS(PCCLIENTE))`),
      ]);
      const clientesDoRca = new Map(clientes.map((c) => [c.CODUSUR1, c.n]));
      return equipes.filter((e) => (empresaDa.get(e.codsupervisor) ?? "belpack") === empresa).map((e) => ({ ...e, empresa, vendedores, clientesDoRca }));
    }),
  );
  const jaTem = await banco(env, http, "bigo_perfis?select=codsupervisor,nome,ativo&papel=eq.supervisor");
  const acessoDaEquipe = new Map(jaTem.map((p) => [p.codsupervisor, { nome: p.nome, ativo: p.ativo }]));

  const lista = partes.flat().map((e) => {
    const daEquipe = e.vendedores.filter((v) => v.codsupervisor === e.codsupervisor);
    const comClientes = daEquipe.filter((v) => (e.clientesDoRca.get(v.codusur) ?? 0) > 0);
    return {
      codsupervisor: e.codsupervisor,
      nome: nomeBonito(e.nome),
      empresa: EMPRESAS[e.empresa].nome,
      vendedores: comClientes.length,
      clientes: comClientes.reduce((soma, v) => soma + e.clientesDoRca.get(v.codusur), 0),
      ja_tem_acesso: acessoDaEquipe.get(e.codsupervisor) ?? null,
    };
  });
  // Em ordem de nome (assim as "Equipe ..." ficam juntas; "Livre" não fica no topo só por ser grande)
  lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { equipes: lista };
}

async function buscarRca(env, http, corpo) {
  const codusur = validarRca(corpo.codusur);
  const dados = await dadosDoRca(env, http, codusur);
  const [jaTem] = await banco(env, http, `bigo_perfis?select=nome,ativo&codusur=eq.${codusur}&papel=eq.vendedor`);
  return { ...dados, ja_tem_acesso: jaTem ? { nome: jaTem.nome, ativo: jaTem.ativo } : null };
}

async function criar(env, http, corpo) {
  const codusur = validarRca(corpo.codusur);
  const email = validarEmail(corpo.email);
  const senha = validarSenha(corpo.senha);

  const [jaTem] = await banco(env, http, `bigo_perfis?select=id,ativo&codusur=eq.${codusur}&papel=eq.vendedor`);
  if (jaTem) {
    throw new ErroDoUsuario(
      jaTem.ativo
        ? `O RCA ${codusur} já tem acesso. Use "Nova senha" na lista.`
        : `O RCA ${codusur} já teve acesso e está desativado. Use "Reativar" na lista.`,
    );
  }
  const dados = await dadosDoRca(env, http, codusur);
  const { id, copia } = await criarLogin(env, http, {
    email,
    senha,
    perfil: { nome: dados.nome, papel: "vendedor", codusur, ativo: true },
  });
  return { id, nome: dados.nome, codusur, email, clientes_no_power_bi: dados.clientes, copia };
}

async function criarSupervisor(env, http, corpo) {
  const codsupervisor = validarEquipe(corpo.codsupervisor);
  const nome = nomeBonito(validarNome(corpo.nome));
  const email = validarEmail(corpo.email);
  const senha = validarSenha(corpo.senha);

  const [jaTem] = await banco(env, http, `bigo_perfis?select=id,nome,ativo&codsupervisor=eq.${codsupervisor}&papel=eq.supervisor`);
  if (jaTem) {
    throw new ErroDoUsuario(
      jaTem.ativo
        ? `Esta equipe já tem supervisor com acesso (${jaTem.nome}). Use "Nova senha" na lista.`
        : `Esta equipe já teve supervisor (${jaTem.nome}) e o acesso está desativado. Use "Reativar" na lista.`,
    );
  }
  const [daEquipe] = await banco(env, http, `bigo_equipes?select=*&codsupervisor=eq.${codsupervisor}`);
  const [equipe] = await powerBi(
    daEmpresa(env, daEquipe?.empresa),
    http,
    `EVALUATE SELECTCOLUMNS(FILTER(Supervisor, Supervisor[CODSUPERVISOR] = ${codsupervisor}), "nome", Supervisor[NOME])`,
  );
  if (!equipe?.nome) throw new ErroDoUsuario(`A equipe ${codsupervisor} não existe no Winthor (Power BI).`);

  const { id, copia } = await criarLogin(env, http, {
    email,
    senha,
    perfil: { nome, papel: "supervisor", codusur: null, codsupervisor, ativo: true },
  });
  return { id, nome, codsupervisor, equipe: nomeBonito(equipe.nome), email, copia };
}

// Gerências do Winthor que venderam nos últimos 180 dias (PEDIDOS[CODGERENTE]), com o nome do gerente,
// quantas equipes e vendedores cada uma tem, e se já tem acesso no app
async function listarGerentes(env, http) {
  // De cada modelo, só as equipes daquela empresa (os dois guardam pedidos repetidos de antes da separação)
  const equipes = await banco(env, http, "bigo_equipes?select=*");
  const porEmpresa = await Promise.all(
    Object.keys(EMPRESAS).map((empresa) => {
      const codigos = equipes.filter((e) => empresaOk(e.empresa) === empresa).map((e) => e.codsupervisor);
      if (!codigos.length) return [];
      return powerBi(
        daEmpresa(env, empresa),
        http,
        `EVALUATE SUMMARIZECOLUMNS(PEDIDOS[CODGERENTE],
      FILTER(ALL(PEDIDOS[DATA]), PEDIDOS[DATA] >= TODAY() - 180),
      FILTER(ALL(PEDIDOS[CODSUPERVISOR]), PEDIDOS[CODSUPERVISOR] IN {${codigos.join(", ")}}),
      "supervisores", DISTINCTCOUNT(PEDIDOS[CODSUPERVISOR]),
      "vendedores", DISTINCTCOUNT(PEDIDOS[CODUSUR]),
      "nome", VAR g = SELECTEDVALUE(PEDIDOS[CODGERENTE]) RETURN CALCULATE(MAX(Gerente[NOMEGERENTE]), REMOVEFILTERS(), Gerente[CODGERENTE] = g))`,
      );
    }),
  );
  const juntas = new Map();
  for (const l of porEmpresa.flat()) {
    const x = juntas.get(l.CODGERENTE);
    if (!x) juntas.set(l.CODGERENTE, { ...l });
    else {
      x.supervisores += Number(l.supervisores ?? 0);
      x.vendedores += Number(l.vendedores ?? 0);
    }
  }
  const linhas = [...juntas.values()];
  const jaTem = await banco(env, http, "bigo_perfis?select=codgerente,nome,ativo&papel=eq.gerente");
  const acessoDa = new Map(jaTem.map((p) => [p.codgerente, { nome: p.nome, ativo: p.ativo }]));
  const gerencias = linhas
    .map((l) => ({
      codgerente: Number(l.CODGERENTE),
      nome: nomeBonito(l.nome ?? "") || `Gerência ${l.CODGERENTE}`,
      supervisores: Number(l.supervisores ?? 0),
      vendedores: Number(l.vendedores ?? 0),
    }))
    .filter((g) => Number.isInteger(g.codgerente) && g.codgerente > 0)
    .map((g) => ({ ...g, ja_tem_acesso: acessoDa.get(g.codgerente) ?? null }))
    .sort((a, b) => b.vendedores - a.vendedores);
  return { gerencias };
}

async function criarGerente(env, http, corpo) {
  const codgerente = Number(corpo.codgerente);
  if (!Number.isInteger(codgerente) || codgerente <= 0 || codgerente >= 100000) throw new ErroDoUsuario("Escolha a gerência.");
  const nome = nomeBonito(validarNome(corpo.nome, "gerente"));
  const email = validarEmail(corpo.email);
  const senha = validarSenha(corpo.senha);
  const [jaTem] = await banco(env, http, `bigo_perfis?select=id,nome,ativo&codgerente=eq.${codgerente}&papel=eq.gerente`);
  if (jaTem) {
    throw new ErroDoUsuario(
      jaTem.ativo
        ? `Esta gerência já tem acesso (${jaTem.nome}). Use "Nova senha" na lista.`
        : `Esta gerência já teve acesso (${jaTem.nome}) e está desativado. Use "Reativar" na lista.`,
    );
  }
  const { id } = await criarLogin(env, http, {
    email,
    senha,
    perfil: { nome, papel: "gerente", codusur: null, codgerente, ativo: true },
    copiar: false, // o gerente não tem carteira: as telas dele vêm do Power BI na hora
  });
  return { id, nome, codgerente, email };
}

async function criarDiretoria(env, http, corpo) {
  const nome = nomeBonito(validarNome(corpo.nome, "diretor(a)"));
  const email = validarEmail(corpo.email);
  const senha = validarSenha(corpo.senha);
  const { id } = await criarLogin(env, http, {
    email,
    senha,
    perfil: { nome, papel: "diretoria", codusur: null, ativo: true },
    copiar: false, // a diretoria vê a empresa toda direto do Power BI
  });
  return { id, nome, email };
}

// Cria o login + o perfil e (vendedor e supervisor) chama o robô de cópia dos clientes.
async function criarLogin(env, http, { email, senha, perfil, copiar = true }) {
  // 1) Cria o login (já confirmado: não precisa clicar em e-mail nenhum)
  const novo = await chamar(env, http, "/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ email, password: senha, email_confirm: true, user_metadata: { nome: perfil.nome } }),
  });
  if (!novo.ok) {
    const msg = JSON.stringify(novo.json ?? "");
    if (/already|exists|registered/i.test(msg)) throw new ErroDoUsuario("Já existe um login com esse e-mail.");
    if (/password/i.test(msg)) throw new ErroDoUsuario("Senha fraca demais. Use letras, números e símbolo.");
    throw new Error(`Não consegui criar o login (${novo.status}): ${msg.slice(0, 200)}`);
  }
  const id = novo.json.id ?? novo.json.user?.id;

  // 2) Liga o login ao perfil. Se falhar, desfaz o login para não sobrar "login sem perfil".
  try {
    await banco(env, http, "bigo_perfis", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ id, ...perfil }),
    });
  } catch (erro) {
    await chamar(env, http, `/auth/v1/admin/users/${id}`, { method: "DELETE" });
    throw erro;
  }

  // 3) Chama o robô de cópia na hora, para os clientes aparecerem já
  let copia = null;
  if (!copiar) return { id, copia };
  const chave = env.SUPABASE_ANON_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    const r = await http(`${env.SUPABASE_URL}/functions/v1/sincronizar-clientes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, apikey: chave, "Content-Type": "application/json" },
      body: "{}",
    });
    copia = await r.json();
  } catch {
    copia = null; // se falhar, o agendamento de 15 em 15 minutos copia depois
  }
  return { id, copia };
}

// A aprovadora mexe em acessos de vendedor, supervisor, gerente e diretoria (nunca de outra aprovadora)
async function perfilGerenciavel(env, http, id) {
  const [perfil] = await banco(env, http, `bigo_perfis?select=papel&id=eq.${id}`);
  if (!perfil || !["vendedor", "supervisor", "gerente", "diretoria"].includes(perfil.papel)) throw new ErroDoUsuario("Acesso não encontrado.");
  return perfil;
}

async function ativar(env, http, corpo, quem) {
  const id = validarId(corpo.id);
  if (id === quem) throw new ErroDoUsuario("Você não pode desativar o seu próprio acesso.");
  await perfilGerenciavel(env, http, id);
  const ativo = corpo.ativo === true;
  await banco(env, http, `bigo_perfis?id=eq.${id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ ativo }),
  });
  return { id, ativo };
}

async function novaSenha(env, http, corpo) {
  const id = validarId(corpo.id);
  const senha = validarSenha(corpo.senha);
  await perfilGerenciavel(env, http, id);
  const r = await chamar(env, http, `/auth/v1/admin/users/${id}`, {
    method: "PUT",
    body: JSON.stringify({ password: senha }),
  });
  if (!r.ok) throw new Error(`Não consegui trocar a senha (${r.status}).`);
  return { id, ok: true };
}

// ---------------------------------------------------------------- o robô
export async function gerenciar(envOriginal, { http = fetch, authorization, corpo }) {
  const env = prepararEnv(envOriginal);
  try {
    for (const nome of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "PBI_TENANT_ID", "PBI_CLIENT_ID", "PBI_CLIENT_SECRET"]) {
      if (!env[nome]) throw new Error(`Falta o segredo ${nome}.`);
    }
    const quem = await quemChamou(env, http, authorization);
    const acao = corpo?.acao;
    let resultado;
    if (acao === "listar") resultado = await listar(env, http);
    else if (acao === "buscar_rca") resultado = await buscarRca(env, http, corpo);
    else if (acao === "criar") resultado = await criar(env, http, corpo);
    else if (acao === "listar_equipes") resultado = await listarEquipes(env, http);
    else if (acao === "criar_supervisor") resultado = await criarSupervisor(env, http, corpo);
    else if (acao === "listar_gerentes") resultado = await listarGerentes(env, http);
    else if (acao === "criar_gerente") resultado = await criarGerente(env, http, corpo);
    else if (acao === "criar_diretoria") resultado = await criarDiretoria(env, http, corpo);
    else if (acao === "ativar") resultado = await ativar(env, http, corpo, quem);
    else if (acao === "nova_senha") resultado = await novaSenha(env, http, corpo);
    else throw new ErroDoUsuario("Ação desconhecida.");
    return { status: 200, json: resultado };
  } catch (erro) {
    if (erro instanceof ErroDoUsuario) return { status: 400, json: { erro: erro.message } };
    return { status: 500, json: { erro: "Algo deu errado no servidor. Tente de novo.", detalhe: String(erro?.message ?? erro) } };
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
    const r = await gerenciar(Deno.env.toObject(), { authorization: req.headers.get("Authorization"), corpo });
    return new Response(JSON.stringify(r.json), {
      status: r.status,
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  });
}
