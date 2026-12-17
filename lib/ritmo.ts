// Indicadores da tela de Ritmo do BI (Meta do vendedor e Meta por vendedor do supervisor), com os
// filtros do logo. Quem calcula é o robô "ritmo-bi", que pergunta ao Power BI na hora.
import { nomeDaEmpresa, type CodEmpresa, type EmpresaDoApp } from "./empresa";
import { supabase } from "./supabase";

export type Periodo = "ontem" | "hoje" | "anterior" | "personalizado";
export type Situacao = "todos" | "abaixo" | "batendo";
export type Vencimento = "todos" | "mes" | "anterior"; // tela Títulos: todos os vencidos / venceram neste mês / no mês passado
export type Escolha = { cod: number; nome: string };

export type FiltrosRitmo = {
  tipos: number[]; // tipo de venda (CONDVENDA): 1 venda normal, 5 bonificação...
  periodo: Periodo;
  de: string | null; // período personalizado (AAAA-MM-DD)
  ate: string | null;
  empresa: CodEmpresa | null; // diretoria e gerente: null = BelPack + Nortão
  filial: string | null; // null = todas
  fornecedor: Escolha | null;
  vendedor: Escolha | null; // supervisor: um vendedor só
  situacao: Situacao; // supervisor: quem mostrar na tabela
  vencimento: Vencimento; // supervisor, tela Títulos
};

export const FILTROS_PADRAO: FiltrosRitmo = {
  tipos: [1, 5],
  periodo: "ontem",
  de: null,
  ate: null,
  empresa: null,
  filial: null,
  fornecedor: null,
  vendedor: null,
  situacao: "todos",
  vencimento: "todos",
};

export type LinhaRitmo = {
  codusur: number;
  nome: string;
  meta: number;
  ped: number; // pedidos enviados (R$)
  fat: number; // faturado (R$)
  aberto: number; // pedidos ainda não faturados (R$)
  fatAberto: number;
  saldo: number; // quanto falta para a meta
  diaria: number | null; // quanto vender por dia útil que falta
  pct: number | null; // % da meta (null = sem meta)
  desconto: number | null; // % (negativo)
  cadastros: number;
  pmr: number | null; // prazo médio de recebimento (dias)
  clientes: number; // clientes que compraram no período
  carteira: number;
  pedidos: number;
  mix: number; // produtos diferentes vendidos
  vendaMedia: number;
  tendencia: number;
};

export type Ritmo = ComEmpresas & {
  filtros: unknown;
  periodo: {
    ini: string;
    fim: string;
    mesIni: string;
    mesFim: string;
    hoje: string;
    diasUteis: number;
    diasPassados: number;
    diasRestantes: number;
    ritmo: number; // 0 a 1
    metaDiaria: number;
  };
  atualizado: string | null;
  total: Omit<LinhaRitmo, "codusur" | "nome">;
  vendedores: LinhaRitmo[];
  dias: { data: string; meta: number; realizado: number }[];
  ultimoDia: { data: string; meta: number; realizado: number } | null;
};

// O que o robô manda junto em toda resposta: as empresas que a pessoa pode ver e a próxima atualização
// agendada do Power BI (hora de Fortaleza, "2026-12-17T14:00:00"; null = não deu para saber)
export type ComEmpresas = { empresas?: EmpresaDoApp[]; proxima?: string | null };

export type Opcoes = { filiais: string[]; tipos: number[]; fornecedores: Escolha[] };

// ---------------------------------------------------------------- chamadas ao robô
async function chamar<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("ritmo-bi", { body: corpo });
  if (error) {
    // O robô manda { erro: "..." } com uma frase pronta para mostrar
    let msg = "Não foi possível falar com o Power BI agora. Tente de novo.";
    const resp = (error as { context?: Response }).context;
    if (resp && typeof resp.json === "function") {
      try {
        const j = await resp.json();
        if (j?.erro) msg = j.erro;
      } catch {
        // fica a frase padrão
      }
    }
    throw new Error(msg);
  }
  return data as T;
}

// Telas do supervisor: Clientes, Pedidos e Títulos com os mesmos filtros; Fornecedores e Raio-x (vendedor e supervisor)
export type Acao = "ritmo" | "clientes" | "pedidos" | "titulos" | "fornecedores" | "raiox" | AcaoDiretoria;
export type AcaoDiretoria = "empresa" | "ano" | "gerentes" | "filiais" | "supervisores" | "vendedores";

// ---- Fornecedores (base: pedidos enviados). "1" = mesmo período do ano anterior; null = o Power BI não guarda aquelas datas.
export type Comparar = { mesmoPeriodo: boolean; ano: boolean; ini1: string; fim1: string };
export type PeriodoForn = Ritmo["periodo"];
export type TotalForn = {
  valor: number;
  valor1: number | null;
  ano: number;
  ano1: number | null;
  clientes: number;
  clientes1: number | null;
  produtos: number;
  produtos1: number | null;
  tendencia: number;
  margem: number | null; // % (só a diretoria recebe)
};
export type LinhaFornecedor = {
  cod: number;
  nome: string;
  meta: number | null; // meta por fornecedor (null = a empresa não cadastra)
  valor: number;
  valor1: number | null;
  ano: number;
  ano1: number | null;
  clientes: number;
  produtos: number;
  margem: number | null; // % (só a diretoria recebe)
};
export type Fornecedores = ComEmpresas & {
  hoje: string;
  desde: string | null; // desde quando o Power BI guarda pedidos
  periodo: PeriodoForn;
  comparar: Comparar;
  atualizado: string | null;
  total: TotalForn & { fornecedores: number };
  fornecedores: LinhaFornecedor[];
};
export type RaioXFornecedor = ComEmpresas & {
  hoje: string;
  desde: string | null;
  periodo: PeriodoForn;
  comparar: Comparar;
  atualizado: string | null;
  fornecedor: Escolha;
  total: TotalForn;
  meses: { mes: number; atual: number | null; anterior: number | null }[];
  produtos: { cod: number; nome: string; valor: number; valor1: number | null; clientes: number }[];
  secoes: { nome: string; valor: number; valor1: number | null; produtos: number }[];
};

// ---- Diretoria (a empresa toda, com lucro e margem)
export type Empresa = ComEmpresas & {
  hoje: string;
  desde: string | null;
  periodo: PeriodoForn;
  comparar: Comparar & { mesAnterior: boolean };
  atualizado: string | null;
  total: {
    valor: number; // pedidos enviados (base do crescimento; lucro e margem são as medidas oficiais do BI)
    realizado: number; // faturado + em aberto: base do % da meta, como na página Ritmo do BI
    ped: number;
    meta: number;
    pct: number | null; // faturado + aberto ÷ meta
    tendencia: number;
    pctTendencia: number | null;
    saldo: number; // meta − (faturado + aberto); negativo = passou da meta
    diaria: number | null;
    pmr: number | null;
    cadastros: number;
    mix: number;
    vendaMedia: number;
    valor1: number | null; // mesmo período do ano anterior
    mesAnt: number | null; // mesmos dias do mês anterior
    ano: number;
    ano1: number | null;
    fat: number;
    aberto: number;
    fatAberto: number;
    abertos: number;
    bloqueados: number;
    desconto: number | null;
    clientes: number;
    clientes1: number | null;
    produtos: number;
    pedidos: number;
    ticket: number;
    lucro: number | null;
    margem: number | null;
    margem1: number | null; // margem do mesmo período do ano anterior (null = sem custo confiável)
    gerentes: number;
    supervisores: number;
    vendedores: number;
    filiais: number;
    ativos: number; // compraram nos 3 meses antes do período
    parados: number; // ...e ainda não compraram no período
    paradosMes: number; // quanto eles compravam por mês
  };
};
export type AnoDiretoria = ComEmpresas & {
  hoje: string;
  desde: string | null;
  ano: number;
  periodo: PeriodoForn;
  atualizado: string | null;
  meses: { mes: number; valor: number | null; meta: number | null; anterior: number | null; margem: number | null; aberto: boolean }[];
  acumulado: number;
  acumulado1: number | null;
};
export type LinhaRanking = {
  cod: string;
  nome: string;
  empresa?: string | null; // "BelPack" / "Nortão": só quando a tela mostra as duas
  valor: number; // pedidos enviados (base do crescimento; lucro e margem são as medidas oficiais do BI)
  realizado: number; // faturado + em aberto: base do % da meta (página Ritmo do BI)
  fat?: number;
  aberto?: number;
  desconto?: number | null;
  pmr?: number | null;
  mix?: number;
  meta: number;
  pct: number | null;
  tendencia: number;
  pctTendencia: number | null;
  valor1: number | null;
  clientes: number;
  pedidos: number;
  vendedores: number;
  lucro: number | null;
  margem: number | null;
  ano: number; // acumulado do ano
  ano1: number | null; // acumulado do ano anterior (null = o Power BI não guarda)
};
export type Ranking = ComEmpresas & {
  hoje: string;
  desde: string | null;
  dim: "gerentes" | "filiais" | "supervisores" | "vendedores";
  periodo: PeriodoForn;
  comparar: Comparar;
  atualizado: string | null;
  total: { valor: number; realizado: number; meta: number; pct: number | null; tendencia: number; valor1: number | null; margem: number | null; vendaMedia?: number };
  linhas: LinhaRanking[];
};

// Crescimento em % (null = sem base para comparar)
export function crescimento(atual: number, anterior: number | null): number | null {
  if (anterior === null || anterior <= 0) return null;
  return ((atual - anterior) / anterior) * 100;
}
export type Compras = { hoje: string; meses: number; compras: { codusur: number; codcli: number; ultima: string | null; media: number }[] };
export type Abertos = {
  hoje: string;
  periodo: Ritmo["periodo"];
  pedidos: { codusur: number; numped: number; codcli: number | null; cliente: string | null; data: string; hora: string | null; posicao: string; valor: number; itens: number }[];
};
export type TituloBI = {
  codusur: number;
  codcli: number;
  cliente: string | null;
  cidade: string | null;
  duplicata: string | null;
  prestacao: string | null;
  numnota: string | null;
  cobranca: string | null;
  vencimento: string;
  valor: number;
  quantidade: number;
};
export type Vencidos = { hoje: string; titulos: TituloBI[] };

export function buscarRitmo(f: FiltrosRitmo, codusur?: number): Promise<Ritmo> {
  return buscarBI<Ritmo>("ritmo", f, codusur);
}

export function buscarBI<T>(acao: Acao, f: FiltrosRitmo, codusur?: number): Promise<T> {
  return chamar<T>({
    acao,
    codusur,
    filtros: {
      vencimento: f.vencimento,
      tipos: f.tipos,
      periodo: f.periodo,
      de: f.de,
      ate: f.ate,
      empresa: f.empresa,
      filial: f.filial,
      fornecedor: f.fornecedor?.cod ?? null,
      vendedores: f.vendedor ? [f.vendedor.cod] : [],
    },
  });
}

export function buscarOpcoes(codusur?: number): Promise<Opcoes> {
  return chamar<Opcoes>({ acao: "opcoes", codusur });
}

// ---------------------------------------------------------------- filtros guardados na memória do app
// Trocar de tela (Equipe, Clientes, Pedidos, Títulos) mantém os filtros.
// Abrir ou recarregar o app, ou sair e entrar de novo, começa LIMPO (todos os vendedores).
const memoria = new Map<string, FiltrosRitmo>();

// Versões antigas guardavam no navegador (o filtro "grudava" ao reabrir): apaga o que sobrou
try {
  for (const k of Object.keys(sessionStorage)) if (k.startsWith("filtros:")) sessionStorage.removeItem(k);
} catch {
  // sem sessionStorage (ou rodando no servidor): nada a apagar
}

export function lerFiltros(tela: string): FiltrosRitmo {
  const f = memoria.get(tela);
  return f ? { ...f } : { ...FILTROS_PADRAO };
}
export function guardarFiltros(tela: string, f: FiltrosRitmo) {
  memoria.set(tela, { ...f });
}
// Ao sair do app
export function esquecerFiltros() {
  memoria.clear();
}

// ---------------------------------------------------------------- textos
export const NOME_TIPO: Record<number, string> = { 1: "Venda normal", 5: "Bonificação" };
export const nomeTipo = (t: number) => NOME_TIPO[t] ?? "Outro tipo";
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function nomePeriodo(f: Pick<FiltrosRitmo, "periodo" | "de" | "ate">): string {
  if (f.periodo === "hoje") return "Mês atual até hoje";
  if (f.periodo === "anterior") return "Mês anterior";
  if (f.periodo === "personalizado") return f.de && f.ate ? `${ddmm(f.de)} a ${ddmm(f.ate)}` : "Personalizado";
  return "Mês atual até ontem";
}

// O que aparece na faixa "Filtros:" abaixo do título
export const NOME_VENCIMENTO: Record<Vencimento, string> = { todos: "Todos os vencidos", mes: "Venceram neste mês", anterior: "Venceram no mês passado" };

// Quais filtros cada tela usa
export type Grupos = { tipo: boolean; periodo: boolean; filial: boolean; situacao: boolean; vendedor: boolean; fornecedor: boolean; base: boolean; vencimento: boolean };
export const GRUPOS_TELA: Record<"meta" | "equipe" | "clientes" | "pedidos" | "titulos" | "fornecedores" | "fornecedoresEquipe" | "diretoria", Grupos> = {
  fornecedores: { tipo: true, periodo: true, filial: true, situacao: false, vendedor: false, fornecedor: false, base: false, vencimento: false },
  diretoria: { tipo: true, periodo: true, filial: true, situacao: false, vendedor: false, fornecedor: false, base: false, vencimento: false },
  fornecedoresEquipe: { tipo: true, periodo: true, filial: true, situacao: false, vendedor: true, fornecedor: false, base: false, vencimento: false },
  meta: { tipo: true, periodo: true, filial: true, situacao: false, vendedor: false, fornecedor: true, base: true, vencimento: false },
  equipe: { tipo: true, periodo: true, filial: true, situacao: true, vendedor: true, fornecedor: true, base: true, vencimento: false },
  clientes: { tipo: true, periodo: false, filial: true, situacao: true, vendedor: true, fornecedor: true, base: false, vencimento: false },
  pedidos: { tipo: true, periodo: true, filial: true, situacao: true, vendedor: true, fornecedor: true, base: false, vencimento: false },
  titulos: { tipo: false, periodo: false, filial: true, situacao: true, vendedor: true, fornecedor: false, base: false, vencimento: true },
};

export function chipsDosFiltros(f: FiltrosRitmo, { supervisor = false, base = true, grupos }: { supervisor?: boolean; base?: boolean; grupos?: Grupos } = {}): string[] {
  const g: Grupos = grupos ?? { ...GRUPOS_TELA.equipe, situacao: supervisor, vendedor: supervisor, base };
  return [
    nomeDaEmpresa(f.empresa),
    g.tipo ? `Tipo de venda: ${f.tipos.join(", ") || "nenhum"}` : null,
    g.periodo ? nomePeriodo(f) : null,
    g.vencimento ? NOME_VENCIMENTO[f.vencimento] : null,
    g.filial ? (f.filial ? `Filial ${f.filial.padStart(2, "0")}` : "Todas as filiais") : null,
    g.situacao && f.situacao === "abaixo" ? "Abaixo do ritmo" : null,
    g.situacao && f.situacao === "batendo" ? "Batendo" : null,
    g.vendedor && f.vendedor ? `Vendedor: ${f.vendedor.nome}` : null,
    g.fornecedor && f.fornecedor ? `Fornecedor: ${f.fornecedor.nome}` : null,
    g.base ? "Pedidos enviados" : null,
  ].filter(Boolean) as string[];
}

// "R$ 38.760" sem centavos; "38.760" sem o R$
export const inteiro = (v: number) => Math.round(v).toLocaleString("pt-BR");
export const porcento = (v: number, casas = 1) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
export const comSinal = (v: number) => (v < 0 ? `−${porcento(Math.abs(v))}` : porcento(v));
export const ddmmDe = ddmm;
