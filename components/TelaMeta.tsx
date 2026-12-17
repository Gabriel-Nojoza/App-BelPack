"use client";

// Acompanhamento de meta (desenho: Tela 1 do vendedor).
// Área azul com todos os indicadores da tela de Ritmo do BI; o logo "BI ▾" abre os filtros
// (tipo de venda, período, filial, fornecedor). Quem calcula é o robô ritmo-bi (Power BI na hora).
import { AreaAzul, CabecalhoRitmo, FaixaPeriodo } from "./AreaRitmo";
import { FaixaFiltros, PainelFiltros } from "./Filtros";
import Esqueleto from "./Esqueleto";
import { useRitmo } from "./useRitmo";
import { chipsDosFiltros, inteiro } from "@/lib/ritmo";
import { nomeProprio } from "@/lib/supervisor";
import { dataCurta, pct, reais } from "@/lib/telas";
import v from "./vendedor.module.css";
import styles from "./meta.module.css";
import r from "./ritmo.module.css";

type Dia = { data: string; meta: number; realizado: number };

// Cores dos gráficos (validadas: dá para separar também com daltonismo)
const COR_REALIZADO = "#1f4fd1";
const COR_BATEU = "#16a34a";
const COR_TENDENCIA = "#d97706";
const COR_SEM_META = "#cbd5e1";
const COR_META = "#64748b";

const nomeDia = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
};
const nomeMes = (iso: string) => {
  const [a, m] = iso.split("-").map(Number);
  return new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long" });
};
const diaDoMes = (iso: string) => Number(iso.slice(8, 10));

// codusur: o supervisor vendo a tela de um vendedor da equipe (sem ele: a do próprio login)
export default function TelaMeta({ codusur }: { codusur?: number } = {}) {
  const tela = codusur === undefined ? "meta" : `meta-${codusur}`;
  const { filtros, aplicar, dados, erro, carregando, painel, abrir, fechar, opcoes, erroOpcoes, tentarDeNovo } = useRitmo(tela, codusur);

  const painelFiltros = (
    <PainelFiltros aberto={painel} valor={filtros} opcoes={opcoes} erroOpcoes={erroOpcoes} onAplicar={aplicar} onFechar={fechar} />
  );

  if (!dados) {
    return (
      <section className={v.tela}>
        <CabecalhoRitmo titulo="Acompanhamento de meta" quem="Carregando…" atualizado={null} onFiltros={abrir} />
        <FaixaFiltros chips={chipsDosFiltros(filtros)} onClick={abrir} />
        {erro ? (
          <div className={r.erro}>
            {erro}
            <button type="button" onClick={tentarDeNovo}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <>
            <Esqueleto linhas={1} altura={46} />
            <Esqueleto linhas={1} altura={340} />
            <Esqueleto linhas={2} altura={140} />
          </>
        )}
        {painelFiltros}
      </section>
    );
  }

  const p = dados.periodo;
  const vendedor = dados.vendedores[0];
  const quem = vendedor ? nomeProprio(vendedor.nome) : "Sem venda no período";
  const ultimo = dados.ultimoDia;
  const bateuDia = ultimo ? ultimo.realizado >= ultimo.meta : false;
  const titulo = p.mesIni.slice(0, 7) === p.mesFim.slice(0, 7) ? `Meta de ${nomeMes(p.mesIni)}` : "Meta do período";

  return (
    <section className={v.tela}>
      <CabecalhoRitmo titulo="Acompanhamento de meta" quem={quem} atualizado={dados.atualizado} proxima={dados.proxima} onFiltros={abrir} />
      <FaixaFiltros chips={chipsDosFiltros(filtros)} onClick={abrir} />
      {erro && (
        <div className={r.erro}>
          {erro}
          <button type="button" onClick={tentarDeNovo}>
            Tentar de novo
          </button>
        </div>
      )}

      <div className={carregando ? r.recalculando : undefined} aria-busy={carregando}>
        <div className={v.tela} style={{ padding: 0 }}>
          <FaixaPeriodo periodo={dados.periodo} filtros={filtros} />
          <AreaAzul dados={dados} titulo={titulo} />

          {/* Último dia útil */}
          {ultimo && ultimo.meta > 0 && (
            <div className={v.cartao}>
              <div className={v.cartaoTopo}>
                <h2>
                  Último dia útil · {nomeDia(ultimo.data)} {dataCurta(ultimo.data)}
                </h2>
                <span className={bateuDia ? v.seloVerde : v.seloLaranja}>{pct((ultimo.realizado / ultimo.meta) * 100, 0)} do dia</span>
              </div>
              <div className={styles.tres}>
                <div>
                  <span>Meta do dia</span>
                  <b>{reais(ultimo.meta)}</b>
                </div>
                <div>
                  <span>Realizado</span>
                  <b>{reais(ultimo.realizado)}</b>
                </div>
                <div>
                  <span>{bateuDia ? "Acima" : "Faltou"}</span>
                  <b style={{ color: bateuDia ? "var(--verde)" : "var(--perigo)" }}>
                    {bateuDia ? "+" : "−"}
                    {reais(Math.abs(ultimo.realizado - ultimo.meta))}
                  </b>
                </div>
              </div>
              <div className={styles.barraDia} aria-hidden="true">
                <i style={{ width: `${Math.min(100, (ultimo.realizado / ultimo.meta) * 100)}%`, background: bateuDia ? COR_BATEU : COR_TENDENCIA }} />
              </div>
            </div>
          )}

          <div className={styles.graficos}>
            <VendaPorDia dias={dados.dias} ate={p.fim} metaDia={p.metaDiaria} />
            {/* Gráficos em pedidos enviados por dia: a tendência do gráfico usa a mesma base */}
            <Acumulado
              dias={dados.dias}
              ate={p.fim}
              meta={dados.total.meta}
              tendencia={p.diasPassados > 0 ? (dados.total.ped / p.diasPassados) * p.diasUteis : dados.total.ped}
            />
          </div>

          <p className={v.dica}>
            Pedidos enviados ({filtros.tipos.length ? `tipo ${filtros.tipos.join(", ")}` : "nenhum tipo"}). Tendência = realizado ÷ {p.diasPassados} dias úteis
            passados × {p.diasUteis}. Meta diária = R$ {inteiro(p.metaDiaria)}. Toque no logo para mudar os filtros.
          </p>
        </div>
      </div>
      {painelFiltros}
    </section>
  );
}

// ---------------------------------------------------------------- venda por dia (barras)
function VendaPorDia({ dias, ate, metaDia }: { dias: Dia[]; ate: string; metaDia: number }) {
  const L = 340, A = 150, esq = 30, base = 128, topo = 12;
  const max = Math.max(metaDia * 1.3, ...dias.map((d) => d.realizado), 1);
  const y = (val: number) => base - (val / max) * (base - topo);
  const passo = (L - esq - 4) / Math.max(1, dias.length);
  const larg = Math.max(3, passo - 2);
  const marcas = [0, max / 2, max].map((m) => Math.round(m / 1000) * 1000);

  return (
    <div className={v.cartao}>
      <div className={v.cartaoTopo}>
        <h2>Venda por dia</h2>
        <span className={v.dica}>┄ meta do dia {reais(metaDia)}</span>
      </div>
      <svg viewBox={`0 0 ${L} ${A}`} className={styles.grafico} role="img" aria-label="Venda por dia">
        {marcas.map((m) => (
          <g key={m}>
            <line x1={esq} x2={L} y1={y(m)} y2={y(m)} stroke="var(--borda)" strokeWidth="1" />
            <text x={esq - 4} y={y(m) + 3} textAnchor="end" fontSize="8" fill="var(--texto-fraco)">
              {m >= 1000 ? `${Math.round(m / 1000)}k` : m}
            </text>
          </g>
        ))}
        {dias.map((d, i) => {
          const x = esq + i * passo + 1;
          const cor = d.meta <= 0 ? COR_SEM_META : d.realizado >= d.meta ? COR_BATEU : COR_REALIZADO;
          const h = Math.max(d.realizado > 0 ? 2 : 0, base - y(d.realizado));
          const curva = Math.min(3, h, larg / 2);
          const dia = diaDoMes(d.data);
          return (
            <g key={d.data}>
              {h > 0 && (
                <path d={`M${x},${base} v${-(h - curva)} q0,-${curva} ${curva},-${curva} h${larg - 2 * curva} q${curva},0 ${curva},${curva} v${h - curva} z`} fill={cor}>
                  <title>{`${dataCurta(d.data)}: ${reais(d.realizado)}${d.meta > 0 ? ` de ${reais(d.meta)} (${pct((d.realizado / d.meta) * 100, 0)})` : " · sem meta"}`}</title>
                </path>
              )}
              {d.data > ate && d.meta > 0 && <rect x={x} y={base - 2} width={larg} height="2" fill="var(--borda-forte)" />}
              {(i === 0 || dia % 5 === 0) && (
                <text x={x + larg / 2} y={A - 8} textAnchor="middle" fontSize="8" fill="var(--texto-fraco)">
                  {dia}
                </text>
              )}
            </g>
          );
        })}
        <line x1={esq} x2={L} y1={y(metaDia)} y2={y(metaDia)} stroke={COR_META} strokeWidth="1.5" strokeDasharray="4 3" />
        <line x1={esq} x2={L} y1={base} y2={base} stroke="var(--borda-forte)" strokeWidth="1" />
      </svg>
      <div className={styles.legenda}>
        <span><i style={{ background: COR_BATEU }} />bateu</span>
        <span><i style={{ background: COR_REALIZADO }} />abaixo</span>
        <span><i style={{ background: COR_SEM_META }} />sábado/feriado</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- acumulado x meta (linhas)
function Acumulado({ dias, ate, meta, tendencia }: { dias: Dia[]; ate: string; meta: number; tendencia: number }) {
  const L = 340, A = 150, esq = 30, base = 128, topo = 14, dir = 8;
  const n = Math.max(2, dias.length);
  const x = (i: number) => esq + (i / (n - 1)) * (L - esq - dir);
  const max = Math.max(meta, tendencia, 1) * 1.08;
  const y = (val: number) => base - (val / max) * (base - topo);

  let somaMeta = 0;
  let somaReal = 0;
  const pontosMeta: string[] = [];
  const pontosReal: string[] = [];
  let iUlt = -1;
  dias.forEach((d, i) => {
    somaMeta += d.meta;
    pontosMeta.push(`${x(i)},${y(somaMeta)}`);
    if (d.data <= ate) {
      somaReal += d.realizado;
      pontosReal.push(`${x(i)},${y(somaReal)}`);
      iUlt = i;
    }
  });
  const marcas = [0, max / 2, max].map((m) => Math.round(m / 1000) * 1000);
  const rotulos = dias.length ? [0, Math.floor((dias.length - 1) / 3), Math.floor(((dias.length - 1) * 2) / 3), dias.length - 1] : [];

  return (
    <div className={v.cartao}>
      <div className={v.cartaoTopo}>
        <h2>Acumulado x meta</h2>
      </div>
      <svg viewBox={`0 0 ${L} ${A}`} className={styles.grafico} role="img" aria-label="Realizado acumulado comparado com a meta ideal e a tendência">
        {marcas.map((m) => (
          <g key={m}>
            <line x1={esq} x2={L - dir} y1={y(m)} y2={y(m)} stroke="var(--borda)" strokeWidth="1" />
            <text x={esq - 4} y={y(m) + 3} textAnchor="end" fontSize="8" fill="var(--texto-fraco)">
              {m >= 1000 ? `${Math.round(m / 1000)}k` : m}
            </text>
          </g>
        ))}
        {meta > 0 && (
          <polyline points={pontosMeta.join(" ")} fill="none" stroke={COR_META} strokeWidth="1.5" strokeDasharray="4 3">
            <title>{`Meta ideal: ${reais(meta)} no fim do período`}</title>
          </polyline>
        )}
        {iUlt >= 0 && iUlt < dias.length - 1 && (
          <line x1={x(iUlt)} y1={y(somaReal)} x2={x(dias.length - 1)} y2={y(tendencia)} stroke={COR_TENDENCIA} strokeWidth="2" strokeDasharray="5 3">
            <title>{`Tendência: ${reais(tendencia)}`}</title>
          </line>
        )}
        <polyline points={pontosReal.join(" ")} fill="none" stroke={COR_REALIZADO} strokeWidth="2" strokeLinejoin="round" />
        {iUlt >= 0 && (
          <g>
            <circle cx={x(iUlt)} cy={y(somaReal)} r="4" fill={COR_REALIZADO} stroke="#fff" strokeWidth="2">
              <title>{`Até ${dataCurta(dias[iUlt].data)}: ${reais(somaReal)}`}</title>
            </circle>
            <text x={x(iUlt) - 6} y={y(somaReal) + 16} textAnchor="end" fontSize="9" fontWeight="700" fill="var(--texto)">
              {reais(somaReal)}
            </text>
          </g>
        )}
        {meta > 0 && (
          <text x={L - dir} y={y(meta) - 5} textAnchor="end" fontSize="9" fill="var(--texto-medio)">
            meta {reais(meta)}
          </text>
        )}
        <line x1={esq} x2={L - dir} y1={base} y2={base} stroke="var(--borda-forte)" strokeWidth="1" />
        {rotulos.map((i) => (
          <text key={i} x={x(i)} y={A - 8} textAnchor="middle" fontSize="8" fill="var(--texto-fraco)">
            {dataCurta(dias[i].data)}
          </text>
        ))}
      </svg>
      <div className={styles.legenda}>
        <span><i style={{ background: COR_REALIZADO }} />realizado</span>
        <span><i className={styles.tracejado} style={{ borderColor: COR_META }} />meta ideal</span>
        <span><i className={styles.tracejado} style={{ borderColor: COR_TENDENCIA }} />tendência</span>
      </div>
    </div>
  );
}
