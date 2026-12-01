const formatoReal = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const formatoDataHora = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

// 1800 vira "R$ 1.800,00"
export function moeda(valor: number): string {
  return formatoReal.format(valor);
}

// "2026-11-24T17:53:00Z" vira "24/11 14:53" (no horário do celular)
export function dataHora(iso: string): string {
  return formatoDataHora.format(new Date(iso)).replace(",", "");
}

// Quanto tempo faz: "agora", "há 5 min", "há 2 h", ou a data se for mais antigo.
export function tempoRelativo(iso: string): string {
  const minutos = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  if (minutos < 12 * 60) return `há ${Math.floor(minutos / 60)} h`;
  return dataHora(iso);
}

// Tira acentos e deixa minúsculo: "São José" vira "sao jose".
// Assim a busca acha o cliente digitando com ou sem acento.
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}
