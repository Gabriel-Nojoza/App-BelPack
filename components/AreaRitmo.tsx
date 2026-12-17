"use client";

// Peças da tela de Ritmo do BI (desenho: Tela 1 do vendedor e do supervisor):
// cabeçalho com o logo dos filtros, faixa do período e a área azul com todos os indicadores.
import { BotaoFiltro } from "./Filtros";
import { comSinal, ddmmDe, inteiro, nomePeriodo, porcento, type FiltrosRitmo, type Ritmo } from "@/lib/ritmo";
import { quandoAtualizou, quandoProxima } from "@/lib/supervisor";
import { plural } from "@/lib/telas";
import r from "./ritmo.module.css";

// ---------------------------------------------------------------- cabeçalho
export function CabecalhoRitmo({
  titulo,
  quem,
  atualizado,
  proxima,
  onFiltros,
}: {
  titulo: string;
  quem: string;
  atualizado: string | null;
  proxima?: string | null; // próxima atualização agendada no Power BI
  onFiltros: () => void;
}) {
  return (
    <div className={r.cabecalho}>
      <BotaoFiltro onClick={onFiltros} />
      <div>
        <h1>{titulo}</h1>
        <p>
          {quem}
          {atualizado && ` · atualizado ${quandoAtualizou(atualizado).texto}`}
          {atualizado && proxima && ` · próxima ${quandoProxima(proxima)}`}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Período · Dados até · Final · Faltam
// (usa só o período: serve para a Meta, a Equipe e os Fornecedores)
export function FaixaPeriodo({
  periodo: p,
  filtros,
  rotulo,
}: {
  periodo: Pick<Ritmo["periodo"], "ini" | "fim" | "mesFim" | "diasRestantes">;
  filtros: FiltrosRitmo;
  rotulo?: string; // ex.: "Ano 2026" na curva do ano
}) {
  const comecou = p.fim < p.ini; // dia 1º com "até ontem": nenhum dia fechado ainda
  const fechado = !comecou && p.diasRestantes === 0;
  return (
    <div className={r.periodo}>
      <div>
        <span>Período</span>
        <b>{rotulo ?? nomePeriodo(filtros)}</b>
      </div>
      <div>
        <span>Dados até</span>
        <b>{p.fim >= p.ini ? ddmmDe(p.fim) : "–"}</b>
      </div>
      <div>
        <span>Final</span>
        <b>{ddmmDe(p.mesFim)}</b>
      </div>
      <div className={r.faltam}>
        <span>Faltam</span>
        <b>{comecou ? "mês todo" : fechado ? "fechado" : plural(p.diasRestantes, "dia útil", "dias úteis")}</b>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- área azul
type Hero = {
  dados: Ritmo;
  titulo: string; // "Meta de novembro" / "Meta da equipe · novembro"
  equipe?: boolean;
};

export function AreaAzul({ dados, titulo, equipe = false }: Hero) {
  const t = dados.total;
  const p = dados.periodo;
  const temMeta = t.meta > 0;
  const pctMeta = t.pct ?? 0;
  const ritmo = p.ritmo * 100;
  const bateu = temMeta && t.fatAberto >= t.meta; // como na Ritmo do BI: meta × faturado + aberto
  const pctTend = temMeta ? (t.tendencia / t.meta) * 100 : 0;
  // Vendeu para mais clientes do que tem na carteira (clientes de outro RCA): o % não faz sentido
  const positivacao = t.carteira > 0 && t.clientes <= t.carteira ? (t.clientes / t.carteira) * 100 : null;

  const indicadores: [string, string][] = [
    ["Ped. enviados", inteiro(t.ped)],
    ["Faturado", inteiro(t.fat)],
    ["Em aberto", inteiro(t.aberto)],
    ["Fat + aberto", inteiro(t.fatAberto)],
    ["Desconto", t.desconto === null ? "–" : comSinal(t.desconto)],
    ["Cadastros", inteiro(t.cadastros)],
    ["PMR", t.pmr === null ? "–" : `${t.pmr.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} dias`],
    ["Clientes", `${inteiro(t.clientes)}/${inteiro(t.carteira)}`],
    ["Pedidos", inteiro(t.pedidos)],
    ["Mix", inteiro(t.mix)],
    ["Venda média", `R$ ${inteiro(t.vendaMedia)}`],
    ["Positivação", positivacao === null ? "–" : porcento(positivacao, 0)],
  ];

  return (
    <div className={r.azul}>
      <div className={r.azulTopo}>
        <span>{titulo}</span>
        <span className={r.pilula}>Base: faturado + aberto</span>
      </div>

      <div className={r.anelLinha}>
        <Anel pct={temMeta ? pctMeta : 0} ritmo={p.diasRestantes > 0 ? ritmo : 0} />
        <div className={r.numeros}>
          <div>
            <span>Faturado + aberto</span>
            <b className={r.grande}>R$ {inteiro(t.fatAberto)}</b>
          </div>
          <div className={r.dupla}>
            <div>
              <span>Meta</span>
              <b>{temMeta ? `R$ ${inteiro(t.meta)}` : "sem meta"}</b>
            </div>
            <div>
              <span>{bateu ? "Acima" : "Falta (saldo)"}</span>
              <b style={{ color: bateu ? "#7fe3ae" : "#ffd38a" }}>{temMeta ? `R$ ${inteiro(Math.abs(t.saldo))}` : "–"}</b>
            </div>
          </div>
        </div>
      </div>

      {temMeta && p.diasPassados > 0 && (
        <div className={r.tendencia}>
          <div>
            <span>Tendência no ritmo atual</span>
            <b>
              R$ {inteiro(t.tendencia)} · {porcento(pctTend)}
            </b>
          </div>
          <span className={r.trilho} aria-hidden="true">
            <i style={{ width: `${Math.min(100, pctTend)}%` }} />
          </span>
          <small>
            {p.diasRestantes > 0
              ? `Ritmo de hoje: ${porcento(ritmo)} (${p.diasPassados} de ${p.diasUteis} dias úteis)`
              : `Período fechado: ${plural(p.diasUteis, "dia útil", "dias úteis")}`}
          </small>
        </div>
      )}

      {temMeta && p.diasRestantes > 0 && (t.diaria ?? 0) > 0 && (
        <div className={r.diaria}>
          <span>{equipe ? "Diária necessária da equipe" : "Diária necessária"}</span>
          <b>R$ {inteiro(t.diaria ?? 0)}/dia</b>
          <small>{`saldo ÷ dias úteis que faltam (${p.diasRestantes})`}</small>
        </div>
      )}
      {bateu && <div className={r.bateu}>Meta batida! R$ {inteiro(t.fatAberto - t.meta)} acima.</div>}

      <dl className={r.indicadores}>
        {indicadores.map(([nome, valor]) => (
          <div key={nome}>
            <dt>{nome}</dt>
            <dd>{valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// Anel do % com a marca branca do ritmo de hoje (a diretoria também usa)
export function Anel({ pct, ritmo }: { pct: number; ritmo: number }) {
  const raio = 46;
  const volta = 2 * Math.PI * raio;
  const cheio = (Math.min(100, Math.max(0, pct)) / 100) * volta;
  const marca = (Math.min(100, ritmo) / 100) * volta;
  return (
    <svg viewBox="0 0 112 112" className={r.anel} role="img" aria-label={`${porcento(pct)} da meta`}>
      <circle cx="56" cy="56" r={raio} fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="11" />
      <circle
        cx="56"
        cy="56"
        r={raio}
        fill="none"
        stroke={pct >= 100 ? "#5bd69a" : pct >= ritmo ? "#8fb1ff" : "#ffc069"}
        strokeWidth="11"
        strokeLinecap="round"
        strokeDasharray={`${cheio} ${volta}`}
        transform="rotate(-90 56 56)"
      />
      {ritmo > 0 && ritmo < 100 && (
        <circle
          cx="56"
          cy="56"
          r={raio}
          fill="none"
          stroke="#ffffff"
          strokeWidth="11"
          strokeDasharray={`2.5 ${volta}`}
          strokeDashoffset={-(marca - 1.25)}
          transform="rotate(-90 56 56)"
        />
      )}
      <text x="56" y="57" textAnchor="middle" fill="#fff" fontWeight="800" fontSize="20">
        {porcento(pct)}
      </text>
      <text x="56" y="75" textAnchor="middle" fill="#b9c6e6" fontSize="10">
        da meta
      </text>
    </svg>
  );
}
