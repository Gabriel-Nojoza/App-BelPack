"use client";

// Fornecedores + Raio-x do fornecedor (desenho BI GO, telas do vendedor e do supervisor).
// Quanto a carteira vendeu de cada fornecedor no período (pedidos enviados), clientes e produtos
// positivados e o crescimento sobre o MESMO período do ano anterior. Tocar em "Raio-x" abre o detalhe:
// mês a mês, produtos mais vendidos e categorias (seções). Quem calcula é o robô ritmo-bi.
// Meta por fornecedor: a BelPack não cadastra (tabela 399 vazia), então a tela mostra a participação.
// Endereço: ?forn=123 abre o raio-x (o "voltar" do celular funciona).
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Package } from "lucide-react";
import { CabecalhoRitmo, FaixaPeriodo } from "./AreaRitmo";
import { FaixaFiltros, PainelFiltros, SeletorEmpresa } from "./Filtros";
import Esqueleto from "./Esqueleto";
import { useRitmo } from "./useRitmo";
import {
  buscarBI,
  chipsDosFiltros,
  crescimento,
  GRUPOS_TELA,
  inteiro,
  porcento,
  type Comparar,
  type Escolha,
  type FiltrosRitmo,
  type Fornecedores,
  type RaioXFornecedor,
} from "@/lib/ritmo";
import { nomeProprio } from "@/lib/supervisor";
import { plural, reais } from "@/lib/telas";
import r from "./ritmo.module.css";
import v from "./vendedor.module.css";
import fo from "./fornecedores.module.css";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMes = (iso: string) => MESES[Number(iso.slice(5, 7)) - 1];
// "nov/25": o mesmo período do ano anterior
const rotuloAnterior = (c: Comparar) => `${nomeMes(c.ini1)}/${c.ini1.slice(2, 4)}`;
// "R$ 15,4k" / "R$ 1,2M"
function curto(valor: number): string {
  if (Math.abs(valor) >= 1_000_000) return `R$ ${(valor / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}M`;
  if (Math.abs(valor) >= 1000) return `R$ ${(valor / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`;
  return reais(valor);
}
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter((p) => p.length > 2)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

// "MEIWA INDUSTRIA E COMERCIO" -> "Meiwa Industria e Comercio"
const nomeForn = (nome: string) => nomeProprio(nome);

// Pílula de crescimento: ▲ verde, ▼ vermelha ou "sem base" (sem venda no ano anterior / Power BI não guarda)
function Cresc({ v: valor, semBase, prefixo = "" }: { v: number | null; semBase: string; prefixo?: string }) {
  if (valor === null) return <span className={fo.pNeutro}>{semBase}</span>;
  const sobe = valor >= 0;
  return (
    <span className={sobe ? fo.pVerde : fo.pVermelho}>
      {prefixo}
      {sobe ? "▲" : "▼"} {porcento(Math.abs(valor))}
    </span>
  );
}

// Abre/fecha o raio-x pelo endereço (?forn=123), mantendo o resto (ex.: ?rca=1808&ver=... do supervisor)
function fornDoEndereco(): number | null {
  const n = Number(new URLSearchParams(window.location.search).get("forn"));
  return Number.isInteger(n) && n > 0 ? n : null;
}
function enderecoCom(forn: number | null): string {
  const q = new URLSearchParams(window.location.search);
  if (forn) q.set("forn", String(forn));
  else q.delete("forn");
  const t = q.toString();
  return t ? `?${t}` : window.location.pathname;
}

type Props = {
  codusur?: number; // supervisor vendo as telas de um vendedor
  supervisor?: boolean; // supervisor: a equipe toda, com o filtro de vendedor
  equipe?: Escolha[];
  quem: string; // "Carlos Bastos Garcia" / "Equipe da Sandra"
  diretoria?: boolean; // a empresa toda, com a margem de cada fornecedor
};

export default function TelaFornecedores({ codusur, supervisor = false, equipe = [], quem, diretoria = false }: Props) {
  // Mesma memória de filtros da Meta (vendedor), da Equipe (supervisor) ou da Diretoria: o período escolhido vale em todas
  const tela = diretoria ? "diretoria" : supervisor ? "equipe" : codusur === undefined ? "meta" : `meta-${codusur}`;
  const grupos = diretoria ? GRUPOS_TELA.diretoria : supervisor ? GRUPOS_TELA.fornecedoresEquipe : GRUPOS_TELA.fornecedores;
  const { filtros, aplicar, dados, erro, carregando, painel, abrir, fechar, opcoes, erroOpcoes, tentarDeNovo } = useRitmo<Fornecedores>(
    tela,
    codusur,
    undefined,
    "fornecedores",
  );
  const [forn, setForn] = useState<number | null>(null);
  const [todos, setTodos] = useState(false);

  useEffect(() => {
    const ler = () => setForn(fornDoEndereco());
    ler();
    window.addEventListener("popstate", ler);
    return () => window.removeEventListener("popstate", ler);
  }, []);

  function abrirRaioX(cod: number) {
    window.history.pushState({ ...window.history.state, forn: true }, "", enderecoCom(cod));
    setForn(cod);
    window.scrollTo({ top: 0 });
  }
  function voltar() {
    if (window.history.state?.forn) window.history.back();
    else {
      window.history.replaceState(window.history.state, "", enderecoCom(null));
      setForn(null);
    }
  }

  if (forn) return <RaioX forn={forn} filtros={filtros} codusur={codusur} quem={quem} onVoltar={voltar} />;

  const chips = chipsDosFiltros(filtros, { grupos });
  const painelFiltros = (
    <PainelFiltros
      aberto={painel}
      valor={filtros}
      opcoes={opcoes}
      erroOpcoes={erroOpcoes}
      supervisor={supervisor}
      equipe={equipe}
      grupos={grupos}
      onAplicar={aplicar}
      onFechar={fechar}
    />
  );
  const seletor = diretoria && <SeletorEmpresa empresas={dados?.empresas} valor={filtros.empresa} onMudar={(empresa) => aplicar({ ...filtros, empresa, filial: null })} />;
  const caixaErro = erro && (
    <div className={r.erro}>
      {erro}
      <button type="button" onClick={tentarDeNovo}>
        Tentar de novo
      </button>
    </div>
  );

  if (!dados) {
    return (
      <section className={v.tela}>
        <CabecalhoRitmo titulo="Fornecedores" quem={quem} atualizado={null} onFiltros={abrir} />
        {seletor}
        <FaixaFiltros chips={chips} onClick={abrir} />
        {caixaErro || (
          <>
            <Esqueleto linhas={1} altura={46} />
            <Esqueleto linhas={1} altura={220} />
            <Esqueleto linhas={4} altura={90} />
          </>
        )}
        {painelFiltros}
      </section>
    );
  }

  const t = dados.total;
  const c = dados.comparar;
  const ant = rotuloAnterior(c);
  const semBase = `sem base ${ant}`;
  const lista = dados.fornecedores;
  const maior = lista[0];
  const maiorValor = maior?.valor ?? 0;
  const mostrar = todos ? lista : lista.slice(0, 15);
  const crescTotal = crescimento(t.valor, t.valor1);
  const crescAno = crescimento(t.ano, t.ano1);
  const ritmo = dados.periodo.diasRestantes > 0 ? dados.periodo.ritmo * 100 : 0;

  // Leitura: o maior, quem mais cresceu e quem mais caiu (só com base de comparação)
  const comBase = lista.filter((x) => (x.valor1 ?? 0) > 0 && x.valor >= maiorValor * 0.02);
  const sobe = [...comBase].sort((a, b) => (crescimento(b.valor, b.valor1) ?? 0) - (crescimento(a.valor, a.valor1) ?? 0))[0];
  const cai = [...comBase].sort((a, b) => (crescimento(a.valor, a.valor1) ?? 0) - (crescimento(b.valor, b.valor1) ?? 0))[0];
  const cSobe = sobe ? crescimento(sobe.valor, sobe.valor1) : null;
  const cCai = cai ? crescimento(cai.valor, cai.valor1) : null;

  return (
    <section className={v.tela}>
      <CabecalhoRitmo titulo="Fornecedores" quem={quem} atualizado={dados.atualizado} proxima={dados.proxima} onFiltros={abrir} />
      {seletor}
      <FaixaFiltros chips={chips} onClick={abrir} />
      {caixaErro}

      <div className={carregando ? r.recalculando : undefined} aria-busy={carregando}>
        <div className={v.tela} style={{ padding: 0 }}>
          <FaixaPeriodo periodo={dados.periodo} filtros={filtros} />

          <div className={r.azul}>
            <div className={r.azulTopo}>
              <span>Fornecedores · {nomeMes(dados.periodo.ini)}</span>
              <span className={r.pilula}>Base: pedidos enviados</span>
            </div>
            <div className={fo.heroLinha}>
              <div>
                <span>Realizado</span>
                <b className={fo.heroGrande}>R$ {inteiro(t.valor)}</b>
                <small>{plural(t.fornecedores, "fornecedor", "fornecedores")}</small>
              </div>
              <b className={fo.heroPct}>{crescTotal === null ? "–" : `${crescTotal >= 0 ? "▲" : "▼"} ${porcento(Math.abs(crescTotal))}`}</b>
            </div>
            <dl className={r.indicadores}>
              <div>
                <dt>vs {ant}</dt>
                <dd>{crescTotal === null ? "sem base" : `${crescTotal >= 0 ? "▲" : "▼"} ${porcento(Math.abs(crescTotal))}`}</dd>
              </div>
              <div>
                <dt>Ano vs {Number(dados.periodo.fim.slice(0, 4)) - 1}</dt>
                <dd>{crescAno === null ? "sem base" : `${crescAno >= 0 ? "▲" : "▼"} ${porcento(Math.abs(crescAno))}`}</dd>
              </div>
              {t.margem !== null ? (
                <div>
                  <dt>Margem</dt>
                  <dd>{porcento(t.margem)}</dd>
                </div>
              ) : (
                <div>
                  <dt>Tendência</dt>
                  <dd>{curto(t.tendencia)}</dd>
                </div>
              )}
              <div>
                <dt>Clientes</dt>
                <dd>{inteiro(t.clientes)}</dd>
              </div>
              <div>
                <dt>Produtos</dt>
                <dd>{inteiro(t.produtos)}</dd>
              </div>
              <div>
                <dt>Fornecedores</dt>
                <dd>{inteiro(t.fornecedores)}</dd>
              </div>
            </dl>
          </div>

          {maior && (
            <p className={fo.leitura}>
              <b>Leitura</b> O maior é <b>{nomeForn(maior.nome)}</b> ({reais(maior.valor)}, {porcento((maior.valor / Math.max(1, t.valor)) * 100, 0)} do total).{" "}
              {sobe && cSobe !== null && cSobe > 0 ? (
                <>
                  Maior crescimento sobre {ant}: <span className={fo.bom}>{nomeForn(sobe.nome)} (+{porcento(cSobe)})</span>.{" "}
                </>
              ) : null}
              {cai && cCai !== null && cCai < 0 ? (
                <>
                  Atenção para <span className={fo.alerta}>{nomeForn(cai.nome)} ({porcento(cCai)})</span>.
                </>
              ) : null}
              {comBase.length === 0 && <>Sem venda em {ant} para comparar o crescimento.</>}
            </p>
          )}

          <div className={fo.titulo}>
            <span>
              <b>Fornecedores</b> · maior venda
            </span>
            <span>barra = participação no total</span>
          </div>

          {lista.length === 0 ? (
            <div className={v.aviso}>Nenhum pedido no período com estes filtros.</div>
          ) : (
            <div className={fo.lista}>
              {mostrar.map((x) => {
                const cx = crescimento(x.valor, x.valor1);
                const ca = crescimento(x.ano, x.ano1);
                const pctMeta = x.meta ? (x.valor / x.meta) * 100 : null;
                return (
                  <div key={x.cod} className={fo.forn}>
                    <div className={fo.fornTopo}>
                      <span className={fo.nome}>{nomeForn(x.nome)}</span>
                      <b>{reais(x.valor)}</b>
                    </div>
                    <span className={fo.trilho} aria-hidden="true">
                      <i
                        style={{
                          width: `${Math.min(100, pctMeta ?? (x.valor / Math.max(1, maiorValor)) * 100)}%`,
                          background: pctMeta === null ? "var(--azul)" : pctMeta >= 100 ? "var(--verde)" : "var(--perigo)",
                        }}
                      />
                      {pctMeta !== null && ritmo > 0 && <b style={{ left: `${ritmo}%` }} />}
                    </span>
                    <div className={fo.fornLinha}>
                      <span>{pctMeta === null ? `${porcento((x.valor / Math.max(1, t.valor)) * 100)} do total` : `meta ${reais(x.meta ?? 0)}`}</span>
                      <span>
                        {plural(x.clientes, "cliente", "clientes")} · {plural(x.produtos, "produto", "produtos")}
                      </span>
                    </div>
                    <div className={fo.chips}>
                      {pctMeta !== null && <span className={pctMeta >= 100 ? fo.pVerde : fo.pVermelho}>{porcento(pctMeta, 0)} da meta</span>}
                      <span className={fo.rot}>mês</span>
                      <Cresc v={cx} semBase={semBase} />
                      {c.ano && (
                        <>
                          <span className={fo.rot}>ano</span>
                          <Cresc v={ca} semBase="sem base" />
                        </>
                      )}
                      {x.margem !== null && <span className={fo.pNeutro}>margem {porcento(x.margem)}</span>}
                      <button type="button" className={fo.rx} onClick={() => abrirRaioX(x.cod)}>
                        Raio-x <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {lista.length > 15 && (
            <button type="button" className={fo.verTodos} onClick={() => setTodos((x) => !x)}>
              {todos ? "Mostrar só os 15 maiores" : `Ver todos (${lista.length})`}
            </button>
          )}
          <p className={v.dica}>
            Pedidos enviados ({filtros.tipos.length ? `tipo ${filtros.tipos.join(", ")}` : "nenhum tipo"}). Crescimento = mesmo período de {ant}
            {dados.desde ? ` (o Power BI guarda pedidos desde ${dados.desde.slice(8, 10)}/${dados.desde.slice(5, 7)}/${dados.desde.slice(0, 4)})` : ""}. Toque em
            Raio-x para ver produtos, categorias e o mês a mês.
          </p>
        </div>
      </div>
      {painelFiltros}
    </section>
  );
}

// ---------------------------------------------------------------- Raio-x do fornecedor
function RaioX({ forn, filtros, codusur, quem, onVoltar }: { forn: number; filtros: FiltrosRitmo; codusur?: number; quem: string; onVoltar: () => void }) {
  const [dados, setDados] = useState<RaioXFornecedor | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    buscarBI<RaioXFornecedor>("raiox", { ...filtros, fornecedor: { cod: forn, nome: "" } }, codusur)
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [forn, filtros, codusur, tentativa]);

  const topo = (
    <button type="button" className={v.voltar} onClick={onVoltar}>
      <ChevronLeft size={18} /> Fornecedores
    </button>
  );

  if (!dados) {
    return (
      <section className={v.tela}>
        {topo}
        {erro ? (
          <div className={r.erro}>
            {erro}
            <button type="button" onClick={() => setTentativa((n) => n + 1)}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <>
            <Esqueleto linhas={1} altura={110} />
            <Esqueleto linhas={2} altura={70} />
            <Esqueleto linhas={1} altura={220} />
            <Esqueleto linhas={3} altura={60} />
          </>
        )}
      </section>
    );
  }

  const t = dados.total;
  const c = dados.comparar;
  const ant = rotuloAnterior(c);
  const nome = nomeForn(dados.fornecedor.nome);
  const cx = crescimento(t.valor, t.valor1);
  const ca = crescimento(t.ano, t.ano1);
  const ano = dados.periodo.fim.slice(0, 4);
  const prods = dados.produtos;
  const comBase = prods.filter((p) => (p.valor1 ?? 0) > 0);
  const alta = [...comBase].sort((a, b) => (crescimento(b.valor, b.valor1) ?? 0) - (crescimento(a.valor, a.valor1) ?? 0))[0];
  const queda = [...comBase].sort((a, b) => (crescimento(a.valor, a.valor1) ?? 0) - (crescimento(b.valor, b.valor1) ?? 0))[0];
  const cQueda = queda ? crescimento(queda.valor, queda.valor1) : null;
  const ganhou = t.clientes1 !== null && t.clientes1 > 0 ? t.clientes - t.clientes1 : null;
  const maxSecao = Math.max(1, ...dados.secoes.map((s) => s.valor));

  return (
    <section className={v.tela}>
      {topo}

      <div className={v.cartao}>
        <div className={fo.cabRaio}>
          <span className={fo.ini}>{iniciais(nome) || <Package size={18} />}</span>
          <div>
            <b>{nome}</b>
            <small>{quem}</small>
          </div>
        </div>
        <div className={fo.chips} style={{ marginTop: 10 }}>
          <Cresc v={cx} semBase={`sem base ${ant}`} prefixo={`vs ${ant} `} />
          {c.ano && <Cresc v={ca} semBase="sem base no ano" prefixo="no ano " />}
        </div>
      </div>

      <div className={fo.mini}>
        <div>
          <span>Realizado</span>
          <b>{curto(t.valor)}</b>
        </div>
        <div>
          <span>Tendência</span>
          <b>{curto(t.tendencia)}</b>
        </div>
        <div>
          <span>Clientes</span>
          <b>{inteiro(t.clientes)}</b>
          {t.clientes1 !== null && t.clientes1 > 0 && <small>{`${t.clientes - t.clientes1 >= 0 ? "+" : ""}${t.clientes - t.clientes1} vs ${ant}`}</small>}
        </div>
        <div>
          <span>Produtos</span>
          <b>{inteiro(t.produtos)}</b>
          {t.produtos1 !== null && t.produtos1 > 0 && <small>{`${t.produtos - t.produtos1 >= 0 ? "+" : ""}${t.produtos - t.produtos1} vs ${ant}`}</small>}
        </div>
        <div>
          <span>{ant}</span>
          <b>{t.valor1 === null ? "–" : curto(t.valor1)}</b>
        </div>
        <div>
          <span>Ano {ano}</span>
          <b>{curto(t.ano)}</b>
        </div>
        {t.margem !== null && (
          <div>
            <span>Margem</span>
            <b>{porcento(t.margem)}</b>
          </div>
        )}
      </div>

      <p className={fo.leitura}>
        <b>Leitura</b> {nome} vendeu <b>{reais(t.valor)}</b>
        {cx !== null ? (
          <>
            , {cx >= 0 ? "crescendo" : "caindo"} <b>{porcento(Math.abs(cx))}</b> sobre {ant}
          </>
        ) : null}
        .{prods[0] ? (
          <>
            {" "}
            Carro-chefe: <b>{prods[0].nome}</b>.
          </>
        ) : null}
        {alta && (crescimento(alta.valor, alta.valor1) ?? 0) > 0 ? (
          <>
            {" "}
            Maior alta: <span className={fo.bom}>{alta.nome}</span>.
          </>
        ) : null}
        {queda && cQueda !== null && cQueda < 0 ? (
          <>
            {" "}
            Queda: <span className={fo.alerta}>{queda.nome} ({porcento(cQueda)})</span>, vale ofertar a quem já compra.
          </>
        ) : null}
        {ganhou !== null && ganhou !== 0 ? ` ${ganhou > 0 ? "Ganhou" : "Perdeu"} ${plural(Math.abs(ganhou), "cliente", "clientes")} no fornecedor.` : ""}
      </p>

      <div className={v.cartao}>
        <div className={v.cartaoTopo}>
          <h2>Mês a mês</h2>
          <span className={v.dica}>
            {ano} × {Number(ano) - 1}
          </span>
        </div>
        <MesAMes meses={dados.meses} mesAtual={Number(dados.periodo.fim.slice(5, 7))} />
        <div className={fo.legenda}>
          <span>
            <i style={{ background: "var(--azul)" }} />
            {ano}
          </span>
          <span>
            <i className={fo.bola} />
            {Number(ano) - 1}
          </span>
        </div>
      </div>

      <div className={v.cartao}>
        <div className={v.cartaoTopo}>
          <h2>Produtos mais vendidos</h2>
          <span className={v.dica}>vs {ant}</span>
        </div>
        {prods.length === 0 ? (
          <p className={v.dica}>Nenhum produto vendido no período.</p>
        ) : (
          prods.map((p, i) => {
            const cp = crescimento(p.valor, p.valor1);
            return (
              <div key={p.cod} className={fo.prod}>
                <span className={fo.nome}>
                  {i + 1}. {p.nome}
                </span>
                <b>{reais(p.valor)}</b>
                <small>
                  {plural(p.clientes, "cliente", "clientes")} · {porcento((p.valor / Math.max(1, t.valor)) * 100)} do fornecedor
                </small>
                <span>
                  {p.valor1 === 0 && c.mesmoPeriodo && (t.valor1 ?? 0) > 0 ? <span className={fo.pAzul}>novo</span> : <Cresc v={cp} semBase="sem base" />}
                </span>
              </div>
            );
          })
        )}
      </div>

      <div className={v.cartao}>
        <div className={v.cartaoTopo}>
          <h2>Categorias (seções)</h2>
          <span className={v.dica}>vs {ant}</span>
        </div>
        {dados.secoes.map((s) => (
          <div key={s.nome} className={fo.secao}>
            <div>
              <b>{nomeProprio(s.nome)}</b>
              <span>
                {reais(s.valor)} <Cresc v={crescimento(s.valor, s.valor1)} semBase="sem base" />
              </span>
            </div>
            <span className={fo.trilho} aria-hidden="true">
              <i style={{ width: `${(s.valor / maxSecao) * 100}%`, background: "var(--azul)", opacity: 0.75 }} />
            </span>
            <small>{plural(s.produtos, "produto vendido", "produtos vendidos")}</small>
          </div>
        ))}
      </div>
      <p className={v.dica}>Pedidos enviados, com os filtros da tela de Fornecedores. O detalhe completo continua no BI.</p>
    </section>
  );
}

// Barras do ano (o mês do período em destaque) e bolinhas do ano anterior
function MesAMes({ meses, mesAtual }: { meses: RaioXFornecedor["meses"]; mesAtual: number }) {
  const L = 340, A = 170, esq = 8, base = 136, topo = 16;
  const max = Math.max(1, ...meses.map((m) => Math.max(m.atual ?? 0, m.anterior ?? 0)));
  const y = (val: number) => base - (val / max) * (base - topo);
  const passo = (L - esq * 2) / 12;
  const larg = passo * 0.62;
  return (
    <svg viewBox={`0 0 ${L} ${A}`} className={fo.grafico} role="img" aria-label="Venda mês a mês deste ano e do ano anterior">
      <line x1={esq} x2={L - esq} y1={base} y2={base} stroke="var(--borda-forte)" />
      {meses.map((m) => {
        const cx = esq + (m.mes - 0.5) * passo;
        const atual = m.atual ?? 0;
        return (
          <g key={m.mes}>
            {m.atual !== null && atual > 0 && (
              <rect x={cx - larg / 2} y={y(atual)} width={larg} height={base - y(atual)} rx="3" fill="var(--azul)" opacity={m.mes === mesAtual ? 1 : 0.55}>
                <title>{`${MESES[m.mes - 1]}: ${reais(atual)}${m.anterior !== null ? ` · ano anterior ${reais(m.anterior)}` : ""}`}</title>
              </rect>
            )}
            {m.anterior !== null && (
              <circle cx={cx} cy={y(m.anterior)} r="3" fill="var(--cartao)" stroke="var(--texto-fraco)" strokeWidth="1.5">
                <title>{`${MESES[m.mes - 1]} do ano anterior: ${reais(m.anterior)}`}</title>
              </circle>
            )}
            <text x={cx} y={A - 20} textAnchor="middle" fontSize="8.5" fill="var(--texto-fraco)" fontWeight={m.mes === mesAtual ? 700 : 400}>
              {MESES[m.mes - 1]}
            </text>
            {m.atual !== null && atual > 0 && (
              <text x={cx} y={A - 8} textAnchor="middle" fontSize="7" fill="var(--texto-fraco)">
                {atual >= 1_000_000 ? `${(atual / 1_000_000).toFixed(1).replace(".", ",")}M` : `${Math.round(atual / 1000)}k`}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
