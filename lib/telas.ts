// Ajudantes usados pelas telas do vendedor (Meta, Clientes, Títulos, Pedidos, Ficha).
import { supabase } from "./supabase";
import { moeda } from "./formato";

// Filtros simples para buscarTudo: { eq: { codusur: 1808 }, gte: { data: "2026-10-01" } }
export type Filtro = {
  eq?: Record<string, string | number>;
  gte?: Record<string, string | number>;
  lt?: Record<string, string | number>;
};

// Só um vendedor (o supervisor vendo "as telas dele"); sem código = o que o login enxerga.
export const doVendedor = (codusur?: number): Filtro | undefined => (codusur === undefined ? undefined : { eq: { codusur } });

// O banco devolve no máximo 1.000 linhas por vez: busca de 1.000 em 1.000.
export async function buscarTudo<T>(tabela: string, colunas: string, ordem?: string, filtro?: Filtro): Promise<T[]> {
  const todos: T[] = [];
  for (let inicio = 0; ; inicio += 1000) {
    let consulta = supabase.from(tabela).select(colunas).range(inicio, inicio + 999);
    for (const [coluna, valor] of Object.entries(filtro?.eq ?? {})) consulta = consulta.eq(coluna, valor);
    for (const [coluna, valor] of Object.entries(filtro?.gte ?? {})) consulta = consulta.gte(coluna, valor);
    for (const [coluna, valor] of Object.entries(filtro?.lt ?? {})) consulta = consulta.lt(coluna, valor);
    if (ordem) consulta = consulta.order(ordem);
    const { data, error } = await consulta;
    if (error) throw error;
    todos.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return todos;
  }
}

// "R$ 60.969" (sem centavos) e "R$ 60.968,75"
export const reais = (v: number) => moeda(Math.round(v)).replace(/,00$/, "");
export const reaisCent = (v: number) => moeda(v);
export const pct = (v: number, casas = 1) =>
  `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
export const numero = (n: number) => n.toLocaleString("pt-BR");
export const plural = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;

// Hoje no fuso de Fortaleza, "2026-11-28"
export function hojeISO(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
}

// "2026-11-16" -> "16/11"
export function dataCurta(iso: string | null): string {
  if (!iso) return "–";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

// Dias entre duas datas "AAAA-MM-DD" (b - a)
export function diasEntre(a: string, b: string): number {
  const [y1, m1, d1] = a.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = b.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

// "2026-11" -> "nov"
export function mesCurto(anoMes: string): string {
  const [a, m] = anoMes.split("-").map(Number);
  return new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
}

// Telefone do Winthor ("(88) 9 9999-9999", "8899999999") -> só números com DDD
function soNumeros(telefone: string | null): string {
  const d = (telefone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return d.length >= 10 ? d : "";
}
export function linkWhatsApp(telefone: string | null, texto?: string): string | null {
  const d = soNumeros(telefone);
  if (!d) return null;
  const numero = d.startsWith("55") && d.length > 11 ? d : `55${d}`;
  return `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}
export function linkLigar(telefone: string | null): string | null {
  const d = soNumeros(telefone);
  return d ? `tel:${d}` : null;
}
export function linkMapa(nome: string, cidade: string | null): string {
  return `https://www.google.com/maps/search/${encodeURIComponent(`${nome} ${cidade ?? ""}`.trim())}`;
}

// Nome da posição do pedido no Winthor
export const POSICOES: Record<string, string> = {
  B: "Bloqueado",
  P: "Pendente",
  L: "Liberado",
  M: "Montado",
  F: "Fechado",
};
