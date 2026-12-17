// Dados e contas das telas do SUPERVISOR (Capa, Meta por vendedor, Clientes, Pedidos, Títulos e Raio-x).
// Busca uma vez só (o banco já entrega só a equipe do supervisor) e todas as telas usam o mesmo pacote.
import { supabase } from "./supabase";
import { buscarTudo, diasEntre, hojeISO } from "./telas";

// Uma linha por vendedor (função bigo_resumo_capa do banco)
export type Resumo = {
  codusur: number;
  nome: string;
  clientes: number;
  meta_mes: number;
  realizado_mes: number;
  realizado_ate_ontem: number;
  dias_uteis: number;
  dias_decorridos: number;
  ultimo_dia: string | null;
  meta_ultimo_dia: number | null;
  realizado_ultimo_dia: number | null;
  atualizado_em: string | null;
};
export type Cliente = {
  codcli: number;
  nome: string;
  fantasia: string | null;
  codusur: number;
  cidade: string | null;
  telefone: string | null;
  ultima_compra: string | null;
  media_mensal: number;
  bloqueado: boolean | null;
};
export type Pedido = { numped: number; codusur: number; codcli: number | null; cliente: string | null; data: string; posicao: string; valor: number };
export type Titulo = { codusur: number; codcli: number; cliente: string | null; valor: number; vencimento: string };

export type DadosEquipe = {
  resumo: Resumo[];
  clientes: Cliente[];
  pedidos: Pedido[]; // deste mês e do mês passado
  vencidos: Titulo[]; // títulos com vencimento antes de hoje
  hoje: string;
};

const RESUMO_NUM: (keyof Resumo)[] = [
  "clientes", "meta_mes", "realizado_mes", "realizado_ate_ontem", "dias_uteis", "dias_decorridos", "meta_ultimo_dia", "realizado_ultimo_dia",
];

// "2026-11-28" -> "2026-10-01"
export function inicioMesPassado(hoje: string): string {
  const [a, m] = hoje.split("-").map(Number);
  const d = new Date(a, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export async function carregarEquipe(): Promise<DadosEquipe> {
  const hoje = hojeISO();
  const [r, clientes, pedidos, vencidos] = await Promise.all([
    supabase.rpc("bigo_resumo_capa"),
    buscarTudo<Cliente>("bigo_clientes", "codcli, nome, fantasia, codusur, cidade, telefone, ultima_compra, media_mensal, bloqueado", "codcli"),
    buscarTudo<Pedido>("bigo_pedidos", "numped, codusur, codcli, cliente, data, posicao, valor", "numped", { gte: { data: inicioMesPassado(hoje) } }),
    buscarTudo<Titulo>("bigo_titulos", "codusur, codcli, cliente, valor, vencimento", "vencimento", { lt: { vencimento: hoje } }),
  ]);
  if (r.error) throw r.error;
  const resumo = ((r.data ?? []) as Resumo[]).map((l) => {
    const n = { ...l } as Record<string, unknown>;
    for (const k of RESUMO_NUM) n[k] = l[k] === null ? null : Number(l[k]);
    return n as Resumo;
  });
  return {
    resumo,
    clientes: clientes.map((c) => ({ ...c, media_mensal: Number(c.media_mensal ?? 0) })),
    pedidos: pedidos.map((p) => ({ ...p, valor: Number(p.valor) })),
    vencidos: vencidos.map((t) => ({ ...t, valor: Number(t.valor) })),
    hoje,
  };
}

// ---------------------------------------------------------------- contas por vendedor
export type Vendedor = {
  codusur: number;
  nome: string;
  clientes: number;
  meta: number;
  realizado: number;
  pct: number; // % da meta (0 se não tem meta)
  temMeta: boolean;
  positivados: number;
  pedidosMes: Pedido[];
  pedidosAnt: Pedido[]; // mês passado até o mesmo dia
  abertos: Pedido[]; // do mês, ainda não faturados e NÃO bloqueados (bloqueado fica à parte)
  bloqueados: Pedido[]; // do mês, posição B
  vencidos: Titulo[];
  carteira: Cliente[];
  resumo: Resumo;
};

export type Equipe = {
  vendedores: Vendedor[]; // quem tem cliente, meta ou venda no mês
  ritmo: number; // 0 a 1: dias úteis passados ÷ dias úteis do mês
  diasUteis: number;
  diasPassados: number;
  meta: number;
  realizado: number;
  projecao: number;
  clientes: number;
  positivados: number;
  atualizado: string | null;
  hoje: string;
};

export function montarEquipe(d: DadosEquipe): Equipe {
  const mes = d.hoje.slice(0, 7);
  const passado = inicioMesPassado(d.hoje).slice(0, 7);
  const diaHoje = Number(d.hoje.slice(8, 10));
  const porVendedor = <T extends { codusur: number }>(lista: T[]) => {
    const m = new Map<number, T[]>();
    for (const x of lista) m.set(x.codusur, [...(m.get(x.codusur) ?? []), x]);
    return m;
  };
  const ped = porVendedor(d.pedidos);
  const tit = porVendedor(d.vencidos);
  const cli = porVendedor(d.clientes);

  const vendedores = d.resumo
    .map((r): Vendedor => {
      const todos = ped.get(r.codusur) ?? [];
      const pedidosMes = todos.filter((p) => p.data.startsWith(mes));
      const pedidosAnt = todos.filter((p) => p.data.startsWith(passado) && Number(p.data.slice(8, 10)) <= diaHoje);
      const carteira = cli.get(r.codusur) ?? [];
      return {
        codusur: r.codusur,
        nome: nomeProprio(r.nome),
        clientes: carteira.length || r.clientes,
        meta: r.meta_mes,
        realizado: r.realizado_mes,
        pct: r.meta_mes > 0 ? (r.realizado_mes / r.meta_mes) * 100 : 0,
        temMeta: r.meta_mes > 0,
        positivados: new Set(pedidosMes.map((p) => p.codcli).filter((c) => c !== null)).size,
        pedidosMes,
        pedidosAnt,
        abertos: pedidosMes.filter((p) => p.posicao !== "F" && p.posicao !== "B"),
        bloqueados: pedidosMes.filter((p) => p.posicao === "B"),
        vencidos: tit.get(r.codusur) ?? [],
        carteira,
        resumo: r,
      };
    })
    .filter((v) => v.clientes > 0 || v.meta > 0 || v.realizado > 0);

  const diasUteis = Math.max(0, ...d.resumo.map((l) => l.dias_uteis));
  const diasPassados = Math.max(0, ...d.resumo.map((l) => l.dias_decorridos));
  const meta = vendedores.reduce((s, v) => s + v.meta, 0);
  const realizado = vendedores.reduce((s, v) => s + v.realizado, 0);
  const projecao = vendedores.reduce((s, v) => {
    const r = v.resumo;
    return s + (r.dias_decorridos > 0 ? (r.realizado_ate_ontem / r.dias_decorridos) * r.dias_uteis : r.realizado_mes);
  }, 0);
  const atualizado = d.resumo.reduce<string | null>(
    (maior, l) => (l.atualizado_em && (!maior || l.atualizado_em > maior) ? l.atualizado_em : maior),
    null,
  );
  return {
    vendedores,
    ritmo: diasUteis > 0 ? diasPassados / diasUteis : 0,
    diasUteis,
    diasPassados,
    meta,
    realizado,
    projecao,
    clientes: vendedores.reduce((s, v) => s + v.clientes, 0),
    positivados: vendedores.reduce((s, v) => s + v.positivados, 0),
    atualizado,
    hoje: d.hoje,
  };
}

// Ranking da meta: quem tem meta, do maior % para o menor
export const ranking = (e: Equipe) => e.vendedores.filter((v) => v.temMeta).sort((a, b) => b.pct - a.pct);

// Situação na meta (cores do desenho): batendo / no ritmo / um pouco abaixo / muito abaixo
export type Situacao = "batendo" | "ritmo" | "abaixo" | "longe";
export function situacao(pct: number, ritmo: number): Situacao {
  if (pct >= 100) return "batendo";
  if (pct >= ritmo * 100) return "ritmo";
  return pct >= 80 ? "abaixo" : "longe";
}

// Clientes parados: sem comprar há mais de "dias" (ou sem compra no período que o Power BI guarda)
export function parados(carteira: Cliente[], dias: number, hoje: string): Cliente[] {
  return carteira.filter((c) => !c.ultima_compra || diasEntre(c.ultima_compra, hoje) > dias);
}

// Títulos vencidos agrupados: total, clientes e o mais antigo
export function resumoVencido(t: Titulo[], hoje: string) {
  const porCliente = new Map<number, { nome: string; valor: number }>();
  for (const x of t) {
    const atual = porCliente.get(x.codcli);
    porCliente.set(x.codcli, { nome: x.cliente ?? atual?.nome ?? `Cliente ${x.codcli}`, valor: (atual?.valor ?? 0) + x.valor });
  }
  const maisAntigo = t.reduce<string | null>((m, x) => (!m || x.vencimento < m ? x.vencimento : m), null);
  const maior = [...porCliente.values()].sort((a, b) => b.valor - a.valor)[0] ?? null;
  return {
    valor: t.reduce((s, x) => s + x.valor, 0),
    clientes: porCliente.size,
    atraso: maisAntigo ? diasEntre(maisAntigo, hoje) : 0,
    maior,
  };
}

// "R$ 58k", "R$ 36,8k", "R$ 950"
export function milhar(v: number): string {
  if (Math.abs(v) < 1000) return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
  return `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`;
}

// "CARLOS BASTOS DA SILVA" (como vem do Winthor) -> "Carlos Bastos da Silva"; nome já escrito certo fica igual
const LIGACOES = new Set(["de", "da", "do", "das", "dos", "e"]);
export function nomeProprio(nome: string): string {
  if (nome !== nome.toUpperCase()) return nome;
  return nome
    .toLowerCase()
    .split(/\s+/)
    .map((p, i) => (i > 0 && LIGACOES.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

// "Carlos Bastos Garcia" -> "CB"
export function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase();
}

export const primeiroNome = (nome: string) => {
  const n = nome.trim().split(/\s+/)[0] ?? nome;
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
};

// Nome do cliente para mostrar (fantasia quando tem)
export const nomeCliente = (c: { nome: string; fantasia: string | null }) => c.fantasia?.trim() || c.nome;

// "hoje às 07:15" ou "em 28/11 às 07:15"
export function quandoAtualizou(iso: string): { texto: string; hoje: boolean } {
  const d = new Date(iso);
  const fuso = { timeZone: "America/Fortaleza" } as const;
  const dia = d.toLocaleDateString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit" });
  const hora = d.toLocaleTimeString("pt-BR", { ...fuso, hour: "2-digit", minute: "2-digit" });
  const hoje = new Date().toLocaleDateString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit" }) === dia;
  return { texto: hoje ? `hoje às ${hora}` : `em ${dia} às ${hora}`, hoje };
}

// Próxima atualização agendada do Power BI ("2026-12-17T14:00:00", já na hora de Fortaleza) -> "às 14:00" / "amanhã às 09:30"
export function quandoProxima(proxima: string): string {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
  const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const dia = proxima.slice(0, 10);
  const hora = proxima.slice(11, 16);
  if (dia === hoje) return `às ${hora}`;
  return dia === amanha ? `amanhã às ${hora}` : `em ${dia.slice(8, 10)}/${dia.slice(5, 7)} às ${hora}`;
}

// Cor da barra conforme a situação na meta
export const COR_SITUACAO: Record<Situacao, string> = { batendo: "#15803d", ritmo: "#1d4ed8", abaixo: "#d97706", longe: "#dc2626" };

// "A e B" ou "A, B e mais 2"
export function juntarNomes(nomes: string[], max = 2): string {
  if (nomes.length <= max) return nomes.join(" e ");
  return `${nomes.slice(0, max).join(", ")} e mais ${nomes.length - max}`;
}
