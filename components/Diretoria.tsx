"use client";

// Telas da DIRETORIA (desenho "BI GO · Telas da diretoria"): a empresa toda, com lucro e margem.
// GERENTE (desenho "BI GO · Telas do gerente"): as mesmas telas, só da gerência dele e sem lucro e margem
// (o robô já manda só os vendedores da gerência e não manda o lucro).
// BelPack e Nortão: o botão Todas / BelPack / Nortão vale em todas as telas da diretoria e do gerente.
// Início · Ano (curva do ano) · Gerentes · Filiais · Supervisores · Vendedores · Fornecedores.
// Tudo vem do Power BI na hora (robô ritmo-bi) e os filtros do logo (tipo de venda, período,
// filial) valem em todas as telas da diretoria.
import { useState, type ReactNode } from "react";
import { BarChart3, Building2, Layers, Package, User, Users } from "lucide-react";
import { Anel, CabecalhoRitmo, FaixaPeriodo } from "./AreaRitmo";
import { FaixaFiltros, PainelFiltros, SeletorEmpresa } from "./Filtros";
import Esqueleto from "./Esqueleto";
import TelaFornecedores from "./TelaFornecedores";
import { useRitmo } from "./useRitmo";
import {
  chipsDosFiltros,
  comSinal,
  crescimento,
  GRUPOS_TELA,
  inteiro,
  porcento,
  type AnoDiretoria,
  type ComEmpresas,
  type Empresa,
  type LinhaRanking,
  type PeriodoForn,
  type Ranking,
} from "@/lib/ritmo";
import { nomeProprio, primeiroNome } from "@/lib/supervisor";
import { plural, reais } from "@/lib/telas";
import r from "./ritmo.module.css";
import v from "./vendedor.module.css";
import s from "./supervisor.module.css";
import fo from "./fornecedores.module.css";
import d from "./diretoria.module.css";

export type AbaDiretoria = "inicio" | "ano" | "gerentes" | "filiais" | "supervisores" | "vendedores" | "fornecedores";
type Dim = "gerentes" | "filiais" | "supervisores" | "vendedores";
const TELA = "diretoria"; // memória dos filtros: a mesma em todas as telas da diretoria

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMes = (iso: string) => MESES[Number(iso.slice(5, 7)) - 1];
const mesLongo = (iso: string) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long" });
// "R$ 1,56M" / "R$ 378,6k"
function curto(valor: number): string {
  if (Math.abs(valor) >= 1_000_000) return `R$ ${(valor / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}M`;
  if (Math.abs(valor) >= 1000) return `R$ ${(valor / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`;
  return reais(valor);
}
const seta = (x: number) => `${x >= 0 ? "▲" : "▼"} ${porcento(Math.abs(x))}`;
// "2026-12-01" -> "2026-11-15" (um dia qualquer do mês anterior, só para o nome do mês)
const umMesAntesIso = (iso: string) => {
  const [a, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 2, 15)).toISOString().slice(0, 10);
};
const mesAno = (iso: string) => `${nomeMes(iso)}/${iso.slice(2, 4)}`;

type Props = { aba: AbaDiretoria; toques: number; nome: string; onAba: (aba: AbaDiretoria) => void; gerente?: boolean };

export default function Diretoria({ aba, toques, nome, onAba, gerente = false }: Props) {
  const quem = gerente ? "Gerência" : "Diretoria";
  if (aba === "ano") return <TelaAno key={toques} quem={quem} />;
  if (aba === "gerentes" || aba === "filiais" || aba === "supervisores" || aba === "vendedores") return <TelaRanking key={`${aba}-${toques}`} dim={aba} quem={quem} />;
  if (aba === "fornecedores") return <TelaFornecedores key={toques} diretoria quem={gerente ? `Gerência · ${primeiroNome(nome)}` : "Diretoria · empresa toda"} />;
  return <CapaDiretoria key={toques} nome={nome} onAba={onAba} gerente={gerente} />;
}

// ---------------------------------------------------------------- moldura comum (cabeçalho, filtros, erro, carregando)
type ComPeriodo = ComEmpresas & { atualizado: string | null; periodo: PeriodoForn };
type Uso<T> = ReturnType<typeof useRitmo<T>>;

function Moldura<T extends ComPeriodo>({
  titulo,
  quem,
  u,
  alturas,
  rotuloPeriodo,
  children,
}: {
  titulo: string;
  quem: string;
  u: Uso<T>;
  alturas: number[];
  rotuloPeriodo?: (dados: T) => string;
  children: (dados: T) => ReactNode;
}) {
  const chips = chipsDosFiltros(u.filtros, { grupos: GRUPOS_TELA.diretoria });
  return (
    <section className={v.tela}>
      <CabecalhoRitmo titulo={titulo} quem={quem} atualizado={u.dados?.atualizado ?? null} proxima={u.dados?.proxima} onFiltros={u.abrir} />
      <SeletorEmpresa empresas={u.dados?.empresas} valor={u.filtros.empresa} onMudar={(empresa) => u.aplicar({ ...u.filtros, empresa, filial: null })} />
      <FaixaFiltros chips={chips} onClick={u.abrir} />
      {u.erro && (
        <div className={r.erro}>
          {u.erro}
          <button type="button" onClick={u.tentarDeNovo}>
            Tentar de novo
          </button>
        </div>
      )}
      {u.dados ? (
        <div className={u.carregando ? r.recalculando : undefined} aria-busy={u.carregando}>
          <div className={v.tela} style={{ padding: 0 }}>
            <FaixaPeriodo periodo={u.dados.periodo} filtros={u.filtros} rotulo={rotuloPeriodo?.(u.dados)} />
            {/* Dia 1º com "até ontem": o mês ainda não tem dia fechado. Em vez de tudo zerado sem explicação, oferece o mês anterior. */}
            {u.dados.periodo.fim < u.dados.periodo.ini && u.filtros.periodo !== "anterior" && (
              <div className={d.semDias}>
                <span>
                  <b>O mês começou hoje:</b> ainda não há dia fechado para mostrar. Os números de {mesLongo(umMesAntesIso(u.dados.periodo.ini))} já estão completos.
                </span>
                <button type="button" onClick={() => u.aplicar({ ...u.filtros, periodo: "anterior" })}>
                  Ver {mesLongo(umMesAntesIso(u.dados.periodo.ini))}
                </button>
              </div>
            )}
            {children(u.dados)}
          </div>
        </div>
      ) : (
        !u.erro && alturas.map((a, i) => <Esqueleto key={i} linhas={1} altura={a} />)
      )}
      <PainelFiltros
        aberto={u.painel}
        valor={u.filtros}
        opcoes={u.opcoes}
        erroOpcoes={u.erroOpcoes}
        grupos={GRUPOS_TELA.diretoria}
        onAplicar={u.aplicar}
        onFechar={u.fechar}
      />
    </section>
  );
}

// ---------------------------------------------------------------- Início
function CapaDiretoria({ nome, onAba, gerente }: { nome: string; onAba: (aba: AbaDiretoria) => void; gerente: boolean }) {
  const u = useRitmo<Empresa>(TELA, undefined, undefined, "empresa");
  const filial = u.filtros.filial ? `Filial ${u.filtros.filial.padStart(2, "0")}` : "Todas as filiais";

  return (
    <Moldura titulo={gerente ? `Olá, ${primeiroNome(nome)}` : "Diretoria"} quem={gerente ? "Gerente comercial" : `Diretoria comercial · ${primeiroNome(nome)}`} u={u} alturas={[46, 360, 90, 200]}>
      {(e) => {
        const t = e.total;
        const p = e.periodo;
        const temMeta = t.meta > 0;
        const bateu = temMeta && t.realizado >= t.meta; // como na Ritmo do BI: meta × faturado + aberto
        const ritmo = p.diasRestantes > 0 ? p.ritmo * 100 : 0;
        const pctTend = temMeta ? (t.tendencia / t.meta) * 100 : null;
        const ly = crescimento(t.valor, t.valor1);
        const ma = crescimento(t.valor, t.mesAnt);
        const anoC = crescimento(t.ano, t.ano1);
        const ant = mesAno(e.comparar.ini1);
        const mesAntNome = MESES[(Number(p.ini.slice(5, 7)) + 10) % 12];
        // Os 15 indicadores do desenho, na mesma ordem (o gerente não vê lucro e margem: 12)
        const indicadores: [string, string][] = [
          ...(gerente
            ? []
            : ([
                ["Lucro", t.lucro === null ? "–" : curto(t.lucro)],
                ["Margem", t.margem === null ? "–" : porcento(t.margem)],
                [`Margem ${ant}`, t.margem1 === null ? "–" : porcento(t.margem1)],
              ] as [string, string][])),
          ["Ped. enviados", curto(t.valor)],
          ["Faturado", curto(t.fat)],
          ["Em aberto", curto(t.aberto)],
          ["Fat + aberto", curto(t.fatAberto)],
          ["Desconto", t.desconto === null ? "–" : comSinal(t.desconto)],
          ["Clientes", inteiro(t.clientes)],
          ["Pedidos", inteiro(t.pedidos)],
          ["Mix", inteiro(t.produtos)],
          ["Venda média", `R$ ${inteiro(t.vendaMedia)}`],
          [`vs ${ant}`, ly === null ? "sem base" : seta(ly)],
          [`vs ${mesAntNome}`, ma === null ? "sem base" : seta(ma)],
          [`Ano vs ${Number(p.fim.slice(0, 4)) - 1}`, anoC === null ? "sem base" : seta(anoC)],
        ];
        return (
          <>
            <div className={r.azul}>
              <div className={r.azulTopo}>
                <span>
                  Meta de {mesLongo(p.ini)} · {filial} · {gerente ? plural(t.supervisores, "supervisor", "supervisores") : plural(t.gerentes, "gerente", "gerentes")} ·{" "}
                  {plural(t.vendedores, "vendedor", "vendedores")}
                </span>
                <span className={r.pilula}>Base: faturado + aberto</span>
              </div>
              <div className={r.anelLinha}>
                <Anel pct={temMeta ? (t.pct ?? 0) : 0} ritmo={ritmo} />
                <div className={r.numeros}>
                  <div>
                    <span>Faturado + aberto</span>
                    <b className={r.grande}>R$ {inteiro(t.realizado)}</b>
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
              {temMeta && p.diasPassados > 0 && pctTend !== null && (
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
              {temMeta && !bateu && p.diasRestantes > 0 && (
                <div className={r.diaria}>
                  <span>Diária necessária</span>
                  <b>R$ {inteiro(t.diaria ?? t.saldo / p.diasRestantes)}/dia</b>
                  <small>{plural(p.diasRestantes, "dia útil restante", "dias úteis restantes")}</small>
                </div>
              )}
              {bateu && <div className={r.bateu}>Meta batida! R$ {inteiro(t.realizado - t.meta)} acima.</div>}
              <dl className={r.indicadores}>
                {indicadores.map(([n, x]) => (
                  <div key={n}>
                    <dt>{n}</dt>
                    <dd>{x}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <p className={fo.leitura}>
              <b>Leitura</b>{" "}
              {temMeta ? (
                <>
                  {gerente ? "A gerência" : "A empresa"} está em <b>{porcento(t.pct ?? 0)}</b> da meta
                  {pctTend !== null && p.diasRestantes > 0 ? (
                    <>
                      {" "}
                      e a tendência aponta <b>{porcento(pctTend)}</b>:{" "}
                      {pctTend >= 100 ? <span className={fo.bom}>bate a meta no ritmo atual</span> : <span className={fo.alerta}>não bate no ritmo atual</span>}
                    </>
                  ) : null}
                  .{" "}
                </>
              ) : (
                <>Sem meta cadastrada no período. </>
              )}
              {ly !== null && (
                <>
                  {ly >= 0 ? "Crescimento" : "Queda"} de <span className={ly >= 0 ? fo.bom : fo.alerta}>{porcento(Math.abs(ly))}</span> sobre {ant}
                  {ma !== null ? (
                    <>
                      {" "}
                      e de <b>{porcento(Math.abs(ma))}</b> {ma >= 0 ? "acima" : "abaixo"} de {mesAntNome}
                    </>
                  ) : null}
                  .{" "}
                </>
              )}
              {t.margem !== null && t.margem1 !== null && t.margem < t.margem1 - 0.5 ? (
                <>
                  <span className={fo.alerta}>Atenção: a margem caiu para {porcento(t.margem)}</span> (era {porcento(t.margem1)} em {ant})
                  {t.desconto !== null ? `, junto com desconto de ${comSinal(t.desconto)}` : ""}: a venda {ly !== null && ly > 0 ? "cresce" : "sai"}, mas deixa menos lucro.{" "}
                </>
              ) : t.margem !== null ? (
                <>
                  Margem de <b>{porcento(t.margem)}</b> (lucro {curto(t.lucro ?? 0)}).{" "}
                </>
              ) : null}
              {t.parados > 0 && (
                <>
                  <span className={fo.alerta}>{inteiro(t.parados)} clientes</span> que compraram nos 3 meses anteriores ainda não compraram no período (
                  {curto(t.paradosMes)}/mês em risco).
                </>
              )}
            </p>

            <div className={d.cartoes2}>
              <div className={v.cartao}>
                <span>Clientes sem venda no período</span>
                <b style={{ color: "var(--perigo)" }}>{inteiro(t.parados)}</b>
                <small>
                  de {inteiro(t.ativos)} ativos nos 3 meses anteriores · compravam {curto(t.paradosMes)}/mês
                </small>
              </div>
              <div className={v.cartao}>
                <span>Pedidos em aberto</span>
                <b style={{ color: "var(--laranja)" }}>{plural(t.abertos, "pedido", "pedidos")}</b>
                <small>
                  {reais(t.aberto)} · <b style={{ color: "var(--perigo)" }}>{plural(t.bloqueados, "bloqueado", "bloqueados")}</b>
                </small>
              </div>
            </div>

            <div className={s.cartoes}>
              {(
                [
                  ["ano", "Curva do ano", "mês a mês com a meta", <BarChart3 key="a" size={20} />],
                  ["gerentes", "Gerentes", plural(t.gerentes, "gerência", "gerências"), <Layers key="g" size={20} />],
                  ["filiais", "Filiais", `${plural(t.filiais, "filial", "filiais")} com venda`, <Building2 key="f" size={20} />],
                  ["supervisores", "Supervisores", `${inteiro(t.supervisores)} na lista`, <Users key="s" size={20} />],
                  ["vendedores", "Vendedores", `${inteiro(t.vendedores)} com venda`, <User key="v" size={20} />],
                  ["fornecedores", "Fornecedores", gerente ? "venda e raio-x" : "venda e margem", <Package key="p" size={20} />],
                ] as [AbaDiretoria, string, string, ReactNode][]
              )
                // Gerente: sem os cartões de gerentes e filiais (desenho do gerente)
                .filter(([id]) => !gerente || (id !== "gerentes" && id !== "filiais"))
                .map(([id, titulo, texto, icone]) => (
                <button key={id} type="button" className={s.cartao} onClick={() => onAba(id)}>
                  <span className={s.icone} style={{ background: "#e7edfc", color: "#1d4ed8" }}>
                    {icone}
                  </span>
                  <strong>{titulo}</strong>
                  <small>{texto}</small>
                </button>
              ))}
            </div>
          </>
        );
      }}
    </Moldura>
  );
}

// ---------------------------------------------------------------- Curva do ano
function TelaAno({ quem }: { quem: string }) {
  const u = useRitmo<AnoDiretoria>(TELA, undefined, undefined, "ano");
  return (
    <Moldura titulo="Curva do ano" quem={`${quem} · pedidos enviados`} u={u} alturas={[46, 70, 90, 240, 300]} rotuloPeriodo={(a) => `Ano ${a.ano}`}>
      {(a) => {
        const comValor = a.meses.filter((m) => m.valor !== null && m.valor > 0);
        const fechados = comValor.filter((m) => !m.aberto);
        const comMeta = fechados.filter((m) => (m.meta ?? 0) > 0);
        const naMeta = comMeta.filter((m) => (m.valor ?? 0) >= (m.meta ?? 0));
        const melhor = [...fechados].sort((x, y) => (y.valor ?? 0) - (x.valor ?? 0))[0];
        const pior = [...fechados].sort((x, y) => (x.valor ?? 0) - (y.valor ?? 0))[0];
        const cAno = crescimento(a.acumulado, a.acumulado1);
        const comAnterior = a.meses.filter((m) => m.anterior !== null && m.valor !== null);
        // Meses fechados que venderam menos que o mesmo mês do ano anterior
        const abaixoAnterior = comAnterior.filter((m) => !m.aberto && (m.anterior ?? 0) > 0 && (m.valor ?? 0) < (m.anterior ?? 0));
        const margens = a.meses.filter((m) => m.margem !== null);
        const ultMargem = margens.at(-1);
        const penultMargem = margens.at(-2);
        const margemCaiu = ultMargem && penultMargem && (ultMargem.margem ?? 0) < (penultMargem.margem ?? 0) - 0.5;
        return (
          <>
            <div className={d.ano}>
              <div>
                <span>Acumulado {a.ano}</span>
                <b>{curto(a.acumulado)}</b>
              </div>
              <div>
                <span>vs acum. {a.ano - 1}</span>
                <b style={{ color: cAno === null ? undefined : cAno >= 0 ? "var(--verde)" : "var(--perigo)" }}>{cAno === null ? "sem base" : seta(cAno)}</b>
              </div>
              <div>
                <span>Meses na meta</span>
                <b>{comMeta.length ? `${naMeta.length} de ${comMeta.length}` : "–"}</b>
              </div>
            </div>

            <p className={fo.leitura}>
              <b>Leitura</b>{" "}
              {comMeta.length > 0 && (
                <>
                  {naMeta.length} dos {comMeta.length} meses fechados bateram a meta.{" "}
                </>
              )}
              {melhor && (
                <>
                  Melhor mês: <span className={fo.bom}>{MESES[melhor.mes - 1]} ({curto(melhor.valor ?? 0)})</span>
                  {pior && pior !== melhor ? (
                    <>
                      ; mais baixo: <b>{MESES[pior.mes - 1]} ({curto(pior.valor ?? 0)})</b>
                    </>
                  ) : null}
                  .{" "}
                </>
              )}
              {cAno !== null ? (
                <>O acumulado {cAno >= 0 ? "cresce" : "cai"} {porcento(Math.abs(cAno))} sobre {a.ano - 1}. </>
              ) : (
                <>O Power BI só tem {a.ano - 1} a partir de {a.desde ? mesAno(a.desde) : "–"}: o ano anterior aparece só nesses meses. </>
              )}
              {abaixoAnterior.length > 0 && (
                <span className={fo.alerta}>Abaixo do ano anterior em: {abaixoAnterior.map((m) => MESES[m.mes - 1]).join(", ")}. </span>
              )}
              {a.meses.some((m) => m.aberto && m.valor) && <>{mesLongo(a.periodo.fim)} ainda está aberto (dados até {a.periodo.fim.slice(8, 10)}/{a.periodo.fim.slice(5, 7)}).</>}
            </p>

            <div className={v.cartao}>
              <div className={v.cartaoTopo}>
                <h2>Curva do ano · {a.ano}</h2>
                <span className={v.dica}>pedidos enviados</span>
              </div>
              <CurvaAno meses={a.meses} />
              <div className={fo.legenda}>
                <span>
                  <i style={{ background: "var(--verde)" }} />
                  bateu
                </span>
                <span>
                  <i style={{ background: "#e89a1c" }} />
                  90–99%
                </span>
                <span>
                  <i style={{ background: "var(--perigo)" }} />
                  abaixo
                </span>
                <span>
                  <i style={{ background: "var(--texto)", height: 2, width: 12, borderRadius: 0, verticalAlign: 3 }} />
                  meta
                </span>
                {comAnterior.length > 0 && (
                  <span>
                    <i className={fo.bola} />
                    ano anterior
                  </span>
                )}
              </div>
            </div>

            {margens.length > 0 && (
              <div className={v.cartao}>
                <div className={v.cartaoTopo}>
                  <h2>Margem mês a mês</h2>
                  {margemCaiu ? <span className={fo.pVermelho}>{MESES[(ultMargem?.mes ?? 1) - 1]} caiu</span> : <span className={v.dica}>lucro ÷ venda bruta</span>}
                </div>
                <LinhaMargem meses={a.meses} />
              </div>
            )}

            <div className={v.cartao}>
              <h2 className={d.h2}>Mês a mês</h2>
              {comValor.map((m) => {
                const c = crescimento(m.valor ?? 0, m.anterior);
                const pct = m.meta ? ((m.valor ?? 0) / m.meta) * 100 : null;
                return (
                  <div key={m.mes} className={fo.prod}>
                    <span className={fo.nome}>
                      {MESES[m.mes - 1]}
                      {m.aberto ? " (aberto)" : ""}
                    </span>
                    <b>{reais(m.valor ?? 0)}</b>
                    <small>{m.meta ? `meta ${reais(m.meta)} · ${porcento(pct ?? 0)}` : "sem meta"}</small>
                    <span>{c === null ? <span className={fo.pNeutro}>sem base</span> : <span className={c >= 0 ? fo.pVerde : fo.pVermelho}>{seta(c)}</span>}</span>
                  </div>
                );
              })}
            </div>
          </>
        );
      }}
    </Moldura>
  );
}

const corDoPct = (pct: number | null) => (pct === null ? "var(--borda-forte)" : pct >= 100 ? "var(--verde)" : pct >= 90 ? "#e89a1c" : "var(--perigo)");

function CurvaAno({ meses }: { meses: AnoDiretoria["meses"] }) {
  const L = 340, A = 190, esq = 8, base = 150, topo = 22;
  const max = Math.max(1, ...meses.map((m) => Math.max(m.valor ?? 0, m.meta ?? 0, m.anterior ?? 0)));
  const y = (val: number) => base - (val / max) * (base - topo);
  const passo = (L - esq * 2) / 12;
  const larg = passo * 0.62;
  const comValor = meses.filter((m) => !m.aberto && (m.valor ?? 0) > 0);
  const maior = [...comValor].sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0))[0]?.mes;
  const menor = [...comValor].sort((a, b) => (a.valor ?? 0) - (b.valor ?? 0))[0]?.mes;
  // Linha tracejada do ano anterior (só nos meses que o Power BI guarda)
  const linhaAnterior = meses
    .filter((m) => m.anterior !== null && m.anterior > 0)
    .map((m) => `${esq + (m.mes - 0.5) * passo},${y(m.anterior ?? 0)}`)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${L} ${A}`} className={fo.grafico} role="img" aria-label="Venda de cada mês do ano com a meta e o ano anterior">
      <line x1={esq} x2={L - esq} y1={base} y2={base} stroke="var(--borda-forte)" />
      {linhaAnterior && <polyline points={linhaAnterior} fill="none" stroke="var(--texto-fraco)" strokeWidth="1.2" strokeDasharray="3 3" />}
      {meses.map((m) => {
        const cx = esq + (m.mes - 0.5) * passo;
        const valor = m.valor ?? 0;
        const pct = m.meta ? (valor / m.meta) * 100 : null;
        return (
          <g key={m.mes}>
            {valor > 0 && (
              <>
                <rect x={cx - larg / 2} y={y(valor)} width={larg} height={base - y(valor)} rx="3" fill={corDoPct(pct)} opacity={m.aberto ? 1 : 0.88}>
                  <title>{`${MESES[m.mes - 1]}: ${reais(valor)}${m.meta ? ` · meta ${reais(m.meta)} (${porcento(pct ?? 0)})` : ""}${m.anterior !== null ? ` · ano anterior ${reais(m.anterior)}` : ""}`}</title>
                </rect>
                {pct !== null && (
                  <text x={cx} y={y(valor) - 4} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="var(--texto)">
                    {Math.round(pct)}%
                  </text>
                )}
              </>
            )}
            {m.meta ? <line x1={cx - larg / 2 - 2} x2={cx + larg / 2 + 2} y1={y(m.meta)} y2={y(m.meta)} stroke="var(--texto)" strokeWidth="1.6" /> : null}
            {m.anterior !== null && m.anterior > 0 && <circle cx={cx} cy={y(m.anterior)} r="2.6" fill="var(--cartao)" stroke="var(--texto-fraco)" strokeWidth="1.4" />}
            {m.mes === maior && (
              <text x={cx} y={12} textAnchor="middle" fontSize="8" fontWeight="800" fill="var(--verde)">
                ▲ maior
              </text>
            )}
            {m.mes === menor && menor !== maior && (
              <text x={cx} y={12} textAnchor="middle" fontSize="8" fontWeight="800" fill="var(--perigo)">
                ▼ menor
              </text>
            )}
            <text x={cx} y={A - 24} textAnchor="middle" fontSize="8.5" fill="var(--texto-fraco)" fontWeight={m.aberto ? 700 : 400}>
              {MESES[m.mes - 1]}
            </text>
            {valor > 0 && (
              <text x={cx} y={A - 12} textAnchor="middle" fontSize="7" fill="var(--texto-fraco)">
                {valor >= 1_000_000 ? `${(valor / 1_000_000).toFixed(2).replace(".", ",")}M` : `${Math.round(valor / 1000)}k`}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function LinhaMargem({ meses }: { meses: AnoDiretoria["meses"] }) {
  const L = 340, A = 110, esq = 16, dir = 16, base = 92, topo = 22;
  const pts = meses.filter((m) => m.margem !== null) as (AnoDiretoria["meses"][number] & { margem: number })[];
  const vals = pts.map((m) => m.margem);
  const min = Math.min(0, ...vals);
  const max = Math.max(1, ...vals);
  const x = (mes: number) => esq + ((mes - 1) / 11) * (L - esq - dir);
  const y = (val: number) => base - ((val - min) / (max - min)) * (base - topo);
  const ultimo = pts.at(-1);
  return (
    <svg viewBox={`0 0 ${L} ${A}`} className={fo.grafico} role="img" aria-label="Margem de cada mês">
      {min < 0 && <line x1={esq} x2={L - dir} y1={y(0)} y2={y(0)} stroke="var(--borda-forte)" strokeDasharray="3 3" />}
      <polyline points={pts.map((m) => `${x(m.mes)},${y(m.margem)}`).join(" ")} fill="none" stroke="var(--info)" strokeWidth="2" />
      {pts.map((m) => {
        const destaque = m === ultimo;
        return (
          <g key={m.mes}>
            <circle cx={x(m.mes)} cy={y(m.margem)} r={destaque ? 4 : 2.6} fill={m.margem < 0 ? "var(--perigo)" : "var(--info)"} />
            <text x={x(m.mes)} y={y(m.margem) - 7} textAnchor="middle" fontSize="7.5" fontWeight="700" fill={m.margem < 0 ? "var(--perigo)" : "var(--texto)"}>
              {m.margem.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
            </text>
            <text x={x(m.mes)} y={A - 4} textAnchor="middle" fontSize="8" fill="var(--texto-fraco)">
              {MESES[m.mes - 1]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- Rankings (gerentes, filiais, supervisores, vendedores)
const TEXTOS: Record<Dim, { titulo: string; um: string; varios: string }> = {
  gerentes: { titulo: "Meta por gerente", um: "gerente", varios: "gerentes" },
  filiais: { titulo: "Meta por filial", um: "filial", varios: "filiais" },
  supervisores: { titulo: "Meta por supervisor", um: "supervisor", varios: "supervisores" },
  vendedores: { titulo: "Meta por vendedor", um: "vendedor", varios: "vendedores" },
};

function TelaRanking({ dim, quem }: { dim: Dim; quem: string }) {
  const u = useRitmo<Ranking>(TELA, undefined, undefined, dim);
  const tx = TEXTOS[dim];
  return (
    <Moldura titulo={tx.titulo} quem={`${quem} · M = meta · T = tendência`} u={u} alturas={[46, 80, 90, 400]}>
      {(rk) => <ConteudoRanking rk={rk} dim={dim} />}
    </Moldura>
  );
}


// "meta parcial": a meta cadastrada cobre só uma parte do que vende (ex.: R$ 37 mil de meta para R$ 1,18M vendidos)
const metaParcial = (x: LinhaRanking) => x.pct !== null && x.pct > 300;

function ConteudoRanking({ rk, dim }: { rk: Ranking; dim: Dim }) {
  const [todos, setTodos] = useState(false);
  const tx = TEXTOS[dim];
  const ritmo = rk.periodo.diasRestantes > 0 ? rk.periodo.ritmo * 100 : 0;
  const comMeta = rk.linhas.filter((x) => x.pct !== null && !metaParcial(x));
  const batendo = comMeta.filter((x) => (x.pct ?? 0) >= 100);
  const noRitmo = comMeta.filter((x) => (x.pct ?? 0) < 100 && (x.pctTendencia ?? 0) >= 100);
  const abaixo = comMeta.filter((x) => (x.pctTendencia ?? 0) < 100);
  const ant = mesAno(rk.comparar.ini1);
  const comBase = rk.linhas.filter((x) => (x.valor1 ?? 0) > 0);
  const cresce = [...comBase].sort((a, b) => (crescimento(b.valor, b.valor1) ?? 0) - (crescimento(a.valor, a.valor1) ?? 0))[0];
  const pior = [...abaixo].sort((a, b) => (a.pctTendencia ?? 0) - (b.pctTendencia ?? 0))[0];
  const margens = rk.linhas.filter((x) => x.margem !== null && x.valor >= rk.total.valor * 0.02);
  const menorMargem = [...margens].sort((a, b) => (a.margem ?? 0) - (b.margem ?? 0))[0];
  const maiorLucro = [...rk.linhas].filter((x) => x.lucro !== null).sort((a, b) => (b.lucro ?? 0) - (a.lucro ?? 0))[0];
  const nome = (x: LinhaRanking) => nomeProprio(x.nome);
  const pedidos = rk.linhas.reduce((s, x) => s + x.pedidos, 0);
  const top10 = rk.linhas.slice(0, 10);
  const top10Meta = top10.filter((x) => x.pct !== null && !metaParcial(x));
  const top10Bateu = top10Meta.filter((x) => (x.pct ?? 0) >= 100);
  const top10Abaixo = top10Meta.filter((x) => (x.pct ?? 0) < 100);

  if (dim === "filiais") return <Filiais rk={rk} ant={ant} ritmo={ritmo} />;

  // Quadros de cima: cada tela do desenho tem os seus
  const kpis: [string, string, string, string][] =
    dim === "gerentes"
      ? [
          ["Gerências", inteiro(rk.linhas.length), "var(--texto)", "com venda no período"],
          ["Na meta", comMeta.length ? `${batendo.length} de ${comMeta.length}` : "–", "var(--verde)", "com meta completa"],
          ["Margem média", rk.total.margem === null ? "–" : porcento(rk.total.margem), "var(--perigo)", "da empresa"],
        ]
      : dim === "vendedores"
        ? [
            ["Com venda", inteiro(rk.linhas.length), "var(--texto)", "no período"],
            ["Top 10 na meta", top10Meta.length ? `${top10Bateu.length} de ${top10Meta.length}` : "–", "var(--verde)", "maiores vendas"],
            ["Venda média", rk.total.vendaMedia ? `R$ ${inteiro(rk.total.vendaMedia)}` : pedidos ? `R$ ${inteiro(rk.total.realizado / pedidos)}` : "–", "var(--texto)", "fat + aberto ÷ pedidos"],
          ]
        : [
            ["Batendo", comMeta.length ? `${batendo.length} de ${comMeta.length}` : "–", "var(--verde)", "≥ 100% da meta"],
            ["Batem no ritmo", inteiro(noRitmo.length), "var(--info)", "tendência ≥ 100%"],
            ["Abaixo", inteiro(abaixo.length), "var(--perigo)", "precisam de ajuda"],
          ];

  const lista = dim === "vendedores" && !todos ? top10 : rk.linhas;

  return (
    <>
      <div className={r.kpi3}>
        {kpis.map(([titulo, valor, cor, sub]) => (
          <div key={titulo}>
            <span>{titulo}</span>
            <strong style={{ color: cor }}>{valor}</strong>
            <small>{sub}</small>
          </div>
        ))}
      </div>

      <p className={fo.leitura}>
        <b>Leitura</b>{" "}
        {dim === "vendedores" ? (
          <>
            {top10Bateu.length} dos {top10Meta.length} maiores vendedores com meta já bateram.{" "}
            {top10Abaixo.length > 0 && (
              <>
                Abaixo: <span className={fo.alerta}>{top10Abaixo.map((x) => nome(x).split(" ").slice(0, 2).join(" ")).join(", ")}</span>.{" "}
              </>
            )}
          </>
        ) : dim === "gerentes" && maiorLucro && maiorLucro.lucro !== null ? (
          <>
            {nome(maiorLucro)} lidera em lucro ({curto(maiorLucro.lucro)}
            {maiorLucro.margem !== null ? `, margem ${porcento(maiorLucro.margem)}` : ""})
            {maiorLucro.pct !== null && !metaParcial(maiorLucro) ? ` e está em ${porcento(maiorLucro.pct)} da meta` : ""}.{" "}
          </>
        ) : comMeta.length > 0 ? (
          <>
            {batendo.length} de {plural(comMeta.length, tx.um, tx.varios)} com meta já bateram.{" "}
          </>
        ) : (
          <>Sem meta cadastrada no período. </>
        )}
        {dim !== "vendedores" && cresce && (crescimento(cresce.valor, cresce.valor1) ?? 0) > 0 ? (
          <>
            Maior crescimento: <span className={fo.bom}>{nome(cresce)} (+{porcento(crescimento(cresce.valor, cresce.valor1) ?? 0)} sobre {ant})</span>.{" "}
          </>
        ) : null}
        {dim !== "vendedores" && pior ? (
          <>
            Atenção para <span className={fo.alerta}>{nome(pior)}</span>, em {porcento(pior.pct ?? 0)} da meta (tendência {porcento(pior.pctTendencia ?? 0)}).{" "}
          </>
        ) : null}
        {rk.linhas.some(metaParcial) && (
          <>
            <span className={fo.alerta}>{rk.linhas.filter(metaParcial).map(nome).join(", ")} com meta parcial cadastrada</span>: rever a meta.{" "}
          </>
        )}
        {menorMargem && menorMargem.margem !== null && rk.total.margem !== null && menorMargem.margem < rk.total.margem - 3 ? (
          <>
            Menor margem: <b>{nome(menorMargem)}</b> ({porcento(menorMargem.margem)}; a média é {porcento(rk.total.margem)}).
          </>
        ) : null}
      </p>

      <div className={fo.titulo}>
        <span>
          <b>{tx.varios[0].toUpperCase() + tx.varios.slice(1)}</b> · M = meta · T = tendência
        </span>
        {ritmo > 0 && <span>┃ ritmo {porcento(ritmo)}</span>}
      </div>

      <div className={fo.lista}>
        {lista.map((x, i) => {
          const c = crescimento(x.valor, x.valor1);
          const parcial = metaParcial(x);
          const cor = parcial || x.pct === null ? "#9db3ea" : x.pct >= 100 ? "var(--verde)" : (x.pctTendencia ?? 0) >= 100 ? "var(--info)" : x.pct >= 90 ? "#e89a1c" : "var(--perigo)";
          const pilula =
            parcial ? fo.pLaranja : x.pct === null ? fo.pNeutro : x.pct >= 100 ? fo.pVerde : (x.pctTendencia ?? 0) >= 100 ? fo.pAzul : x.pct >= 90 ? fo.pLaranja : fo.pVermelho;
          return (
            <div key={x.cod} className={fo.forn}>
              <div className={fo.fornTopo}>
                <span className={fo.nome}>
                  <span className={d.pos}>{i + 1}</span>
                  {nome(x)}
                </span>
                <b>{reais(x.realizado)}</b>
              </div>
              <span className={fo.trilho} aria-hidden="true">
                <i style={{ width: `${parcial ? 100 : Math.min(100, x.pct ?? (x.realizado / Math.max(1, rk.linhas[0].realizado)) * 100)}%`, background: cor }} />
                {x.pct !== null && !parcial && ritmo > 0 && <b style={{ left: `${ritmo}%` }} />}
              </span>
              <div className={fo.fornLinha}>
                <span>{x.meta > 0 ? `meta ${reais(x.meta)}` : "sem meta"}</span>
                <span>
                  {x.pctTendencia !== null ? `T ${porcento(x.pctTendencia, 0)} · ` : ""}
                  {inteiro(x.clientes)} cli{dim !== "vendedores" ? ` · ${inteiro(x.vendedores)} vend.` : ""}
                </span>
              </div>
              <div className={fo.chips}>
                {x.empresa && <span className={fo.pNeutro}>{x.empresa}</span>}
                <span className={pilula}>{parcial ? "meta parcial" : x.pct === null ? "sem meta" : `M ${porcento(x.pct, 0)} · T ${porcento(x.pctTendencia ?? 0, 0)}`}</span>
                {c === null ? <span className={fo.pNeutro}>sem base {ant}</span> : <span className={c >= 0 ? fo.pVerde : fo.pVermelho}>{`${seta(c)} vs ${ant}`}</span>}
                {x.margem !== null && <span className={fo.pNeutro}>margem {porcento(x.margem)}</span>}
              </div>
            </div>
          );
        })}
        {rk.linhas.length === 0 && <p className={v.dica}>Nenhuma venda no período com estes filtros.</p>}
      </div>
      {dim === "vendedores" && rk.linhas.length > 10 && (
        <button type="button" className={fo.verTodos} onClick={() => setTodos((x) => !x)}>
          {todos ? "Mostrar só os 10 maiores" : `Ver todos (${rk.linhas.length})`}
        </button>
      )}
      <p className={v.dica}>
        Valor = faturado + em aberto. M = % da meta (faturado + aberto ÷ meta, como na página Ritmo do BI). T = tendência no ritmo atual. Barra = % da meta; ┃ = ritmo de hoje. Crescimento: pedidos enviados. Margem: lucro ÷ venda bruta, como no BI.
        {dim === "gerentes" ? " A meta do gerente é a soma da meta dos vendedores que venderam por ele no período." : ""}
      </p>
    </>
  );
}

// ---------------------------------------------------------------- Filiais (cartões, como no desenho)
function Filiais({ rk, ant, ritmo }: { rk: Ranking; ant: string; ritmo: number }) {
  const semMeta = rk.linhas.filter((x) => x.meta <= 0);
  const maior = rk.linhas[0];
  const menorMargem = [...rk.linhas].filter((x) => x.margem !== null).sort((a, b) => (a.margem ?? 0) - (b.margem ?? 0))[0];
  return (
    <>
      <p className={fo.leitura}>
        <b>Leitura</b>{" "}
        {maior && (
          <>
            A {maior.nome} vende mais ({curto(maior.realizado)}
            {maior.pct !== null ? `, ${porcento(maior.pct)} da meta, tendência ${porcento(maior.pctTendencia ?? 0)}` : ""}).{" "}
          </>
        )}
        {semMeta.length > 0 && (
          <>
            <span className={fo.alerta}>{semMeta.map((x) => `${x.nome} (${curto(x.realizado)} no período)`).join(", ")} sem meta cadastrada:</span> cadastrar a meta no ERP
            permite acompanhar a tendência.{" "}
          </>
        )}
        {menorMargem && menorMargem.margem !== null && rk.linhas.length > 1 && (
          <>
            Menor margem: {menorMargem.nome} ({porcento(menorMargem.margem)}).
          </>
        )}
      </p>

      {rk.linhas.map((x) => {
        const c = crescimento(x.valor, x.valor1);
        const ca = crescimento(x.ano, x.ano1);
        const temMeta = x.meta > 0;
        const cor = !temMeta ? "#9db3ea" : (x.pct ?? 0) >= 100 ? "var(--verde)" : (x.pctTendencia ?? 0) >= 100 ? "var(--info)" : (x.pct ?? 0) >= 90 ? "#e89a1c" : "var(--perigo)";
        const pilula = !temMeta ? fo.pLaranja : (x.pct ?? 0) >= 100 ? fo.pVerde : (x.pctTendencia ?? 0) >= 100 ? fo.pAzul : fo.pVermelho;
        return (
          <div key={x.cod} className={`${v.cartao} ${d.filial}`}>
            <div className={d.filialTopo}>
              <b>{x.nome}</b>
              <span className={pilula}>{temMeta ? `${porcento(x.pct ?? 0)} da meta` : "sem meta cadastrada"}</span>
            </div>
            <span className={fo.trilho} aria-hidden="true">
              <i style={{ width: `${temMeta ? Math.min(100, x.pct ?? 0) : 100}%`, background: cor }} />
              {temMeta && ritmo > 0 && <b style={{ left: `${ritmo}%` }} />}
            </span>
            <div className={d.mini4}>
              <div>
                <span>Fat + aberto</span>
                <b>{curto(x.realizado)}</b>
              </div>
              <div>
                <span>Meta</span>
                <b>{temMeta ? curto(x.meta) : "—"}</b>
              </div>
              <div>
                <span>Tendência</span>
                <b>{temMeta ? porcento(x.pctTendencia ?? 0, 0) : curto(x.tendencia)}</b>
              </div>
              <div>
                <span>Margem</span>
                <b>{x.margem === null ? "–" : porcento(x.margem)}</b>
              </div>
              <div>
                <span>Lucro</span>
                <b>{x.lucro === null ? "–" : curto(x.lucro)}</b>
              </div>
              <div>
                <span>Clientes</span>
                <b>{inteiro(x.clientes)}</b>
              </div>
              <div>
                <span>vs {ant}</span>
                <b>{c === null ? "–" : seta(c)}</b>
              </div>
              <div>
                <span>Ano</span>
                <b>{ca === null ? "–" : seta(ca)}</b>
              </div>
            </div>
            <small className={d.filialPe}>{plural(x.vendedores, "vendedor", "vendedores")} com venda no período</small>
          </div>
        );
      })}
      {rk.linhas.length === 0 && <p className={v.dica}>Nenhuma venda no período com estes filtros.</p>}
    </>
  );
}
