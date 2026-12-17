"use client";

// As 4 listas do supervisor (uma linha por vendedor): Meta, Clientes sem compra, Pedidos e Títulos vencidos.
// Tocar no vendedor abre o raio-x dele.
import { useState } from "react";
import { Check, FileText, MessageCircle, Phone } from "lucide-react";
import { quemFala } from "@/lib/empresa";
import { AreaAzul, CabecalhoRitmo, FaixaPeriodo } from "./AreaRitmo";
import { bate, CampoBusca } from "./CampoBusca";
import Esqueleto from "./Esqueleto";
import { FaixaFiltros, PainelFiltros } from "./Filtros";
import { useRitmo } from "./useRitmo";
import {
  chipsDosFiltros,
  GRUPOS_TELA,
  inteiro,
  nomePeriodo,
  NOME_VENCIMENTO,
  porcento,
  type Abertos,
  type Compras,
  type Escolha,
  type FiltrosRitmo,
  type Grupos,
  type LinhaRitmo,
  type TituloBI,
  type Vencidos,
} from "@/lib/ritmo";
import { iniciais, nomeCliente, nomeProprio, primeiroNome, situacao, type Equipe, type Vendedor } from "@/lib/supervisor";
import { dataCurta, diasEntre, linkLigar, linkWhatsApp, pct, plural, reais, reaisCent } from "@/lib/telas";
import v from "./vendedor.module.css";
import s from "./supervisor.module.css";
import r from "./ritmo.module.css";
import cl from "./clientes.module.css";
import pv from "./pedidos-venda.module.css";
import tt from "./titulos.module.css";

export type FiltroMeta = "todos" | "abaixo" | "batendo";

// ---------------------------------------------------------------- 1. Meta por vendedor
// Área azul com os indicadores da equipe + a tabela da tela de Ritmo do BI, vendedor por vendedor
// (rola para o lado com o nome fixo). O logo "BI ▾" abre os filtros. Dados: robô ritmo-bi.
const COR_PILULA: Record<string, string> = { batendo: r.pVerde, ritmo: r.pAzul, abaixo: r.pLaranja, longe: r.pVermelho };
const casa1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function ListaMeta({
  nome,
  equipe,
  situacaoInicial,
  onVendedor,
}: {
  nome: string;
  equipe: Escolha[];
  situacaoInicial?: FiltroMeta;
  onVendedor: (codusur: number) => void;
}) {
  const { filtros, aplicar, dados, erro, carregando, painel, abrir, fechar, opcoes, erroOpcoes, tentarDeNovo } = useRitmo("equipe", undefined, situacaoInicial);
  const quem = `Equipe ${nome ? `de ${primeiroNome(nome)}` : ""}`.trim();
  const chips = chipsDosFiltros(filtros, { supervisor: true });
  const painelFiltros = (
    <PainelFiltros aberto={painel} valor={filtros} opcoes={opcoes} erroOpcoes={erroOpcoes} supervisor equipe={equipe} onAplicar={aplicar} onFechar={fechar} />
  );

  if (!dados) {
    return (
      <section className={v.tela}>
        <CabecalhoRitmo titulo="Meta por vendedor" quem={quem} atualizado={null} onFiltros={abrir} />
        <FaixaFiltros chips={chips} onClick={abrir} />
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
            <Esqueleto linhas={1} altura={260} />
          </>
        )}
        {painelFiltros}
      </section>
    );
  }

  const p = dados.periodo;
  const ritmo = p.diasRestantes > 0 ? p.ritmo : 1;
  const comMeta = dados.vendedores.filter((x) => x.pct !== null);
  const sit = (x: LinhaRitmo) => situacao(x.pct ?? 0, ritmo);
  const batendo = comMeta.filter((x) => sit(x) === "batendo");
  const noRitmo = comMeta.filter((x) => sit(x) === "ritmo");
  const abaixo = comMeta.filter((x) => sit(x) === "abaixo" || sit(x) === "longe");
  const linhas = filtros.situacao === "abaixo" ? abaixo : filtros.situacao === "batendo" ? batendo : dados.vendedores;
  const t = dados.total;
  const mes = new Date(`${p.mesIni}T12:00:00`).toLocaleDateString("pt-BR", { month: "long" });
  const titulo = p.mesIni.slice(0, 7) === p.mesFim.slice(0, 7) ? `Meta da equipe · ${mes}` : "Meta da equipe · período";
  const trocaSituacao = (s: FiltroMeta) => aplicar({ ...filtros, situacao: filtros.situacao === s ? "todos" : s });
  const abrirLinha = (codusur: number) => (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      onVendedor(codusur);
    }
  };

  return (
    <section className={v.tela}>
      <CabecalhoRitmo titulo="Meta por vendedor" quem={quem} atualizado={dados.atualizado} proxima={dados.proxima} onFiltros={abrir} />
      <FaixaFiltros chips={chips} onClick={abrir} />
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
          <AreaAzul dados={dados} titulo={titulo} equipe />

          <div className={r.kpi3}>
            <button type="button" aria-pressed={filtros.situacao === "batendo"} onClick={() => trocaSituacao("batendo")}>
              <span>Batendo</span>
              <strong style={{ color: "var(--verde)" }}>
                {batendo.length} de {comMeta.length}
              </strong>
              <small>≥ 100%</small>
            </button>
            <div>
              <span>No ritmo</span>
              <strong style={{ color: "#1d4ed8" }}>{noRitmo.length}</strong>
              <small>{ritmo < 1 ? `${pct(ritmo * 100)} a 99%` : "–"}</small>
            </div>
            <button type="button" aria-pressed={filtros.situacao === "abaixo"} onClick={() => trocaSituacao("abaixo")}>
              <span>Abaixo</span>
              <strong style={{ color: "var(--perigo)" }}>{abaixo.length}</strong>
              <small>{abaixo.length ? "precisam de ajuda" : "ninguém"}</small>
            </button>
          </div>

          <div className={r.tituloTabela}>
            <span>
              <b>Vendedores</b> · ordenado por %{filtros.situacao !== "todos" && ` · só ${filtros.situacao === "abaixo" ? "abaixo do ritmo" : "batendo"}`}
            </span>
            <span>arraste para o lado →</span>
          </div>

          {linhas.length === 0 ? (
            <div className={s.semAvisos}>
              <Check size={18} />{" "}
              {filtros.situacao === "abaixo"
                ? "Ninguém abaixo do ritmo."
                : filtros.situacao === "batendo"
                  ? "Ninguém bateu a meta ainda."
                  : "Nenhum vendedor com venda no período."}
            </div>
          ) : (
            <div className={r.tabelaCaixa} tabIndex={0} aria-label="Tabela de vendedores. Role para o lado para ver mais colunas.">
              <table className={r.tabela}>
                <thead>
                  <tr>
                    {[
                      "Vendedor",
                      "Meta",
                      "Ped. env.",
                      "Faturado",
                      "Em aberto",
                      "Fat+Abe",
                      "Saldo",
                      "Diária",
                      "%",
                      "Desc.",
                      "Cad.",
                      "PMR",
                      "Clientes",
                      "Pedidos",
                      "Mix",
                      "Vd méd.",
                    ].map((c, i) => (
                      <th key={c} className={i === 0 ? r.fixo : undefined} scope="col">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((x) => {
                    const pos = comMeta.indexOf(x);
                    return (
                      <tr key={x.codusur} className={r.link} tabIndex={0} onClick={() => onVendedor(x.codusur)} onKeyDown={abrirLinha(x.codusur)}>
                        <td className={r.fixo} title={nomeProprio(x.nome)}>
                          {pos >= 0 ? `${pos + 1}. ` : ""}
                          {nomeProprio(x.nome).split(" ").slice(0, 2).join(" ")} ›
                        </td>
                        <td>{x.meta > 0 ? inteiro(x.meta) : "—"}</td>
                        <td>{inteiro(x.ped)}</td>
                        <td>{inteiro(x.fat)}</td>
                        <td>{inteiro(x.aberto)}</td>
                        <td>
                          <b>{inteiro(x.fatAberto)}</b>
                        </td>
                        <td className={x.saldo > 0 ? r.neg : undefined}>{x.meta > 0 ? inteiro(x.saldo) : "—"}</td>
                        <td>{x.meta > 0 && x.diaria !== null ? inteiro(x.diaria) : "—"}</td>
                        <td>{x.pct === null ? "sem meta" : <span className={`${r.p} ${COR_PILULA[sit(x)]}`}>{porcento(x.pct)}</span>}</td>
                        <td>{x.desconto === null ? "–" : `${casa1(x.desconto)}%`}</td>
                        <td>{inteiro(x.cadastros)}</td>
                        <td>{x.pmr === null ? "–" : casa1(x.pmr)}</td>
                        <td>{inteiro(x.clientes)}</td>
                        <td>{inteiro(x.pedidos)}</td>
                        <td>{inteiro(x.mix)}</td>
                        <td>{inteiro(x.vendaMedia)}</td>
                      </tr>
                    );
                  })}
                  {filtros.situacao === "todos" && (
                    <tr className={r.total}>
                      <td className={r.fixo}>Total equipe</td>
                      <td>{inteiro(t.meta)}</td>
                      <td>{inteiro(t.ped)}</td>
                      <td>{inteiro(t.fat)}</td>
                      <td>{inteiro(t.aberto)}</td>
                      <td>{inteiro(t.fatAberto)}</td>
                      <td className={t.saldo > 0 ? r.neg : undefined}>{inteiro(t.saldo)}</td>
                      <td>{t.diaria !== null ? inteiro(t.diaria) : "—"}</td>
                      <td>{t.pct === null ? "–" : <span className={`${r.p} ${COR_PILULA[situacao(t.pct, ritmo)]}`}>{porcento(t.pct)}</span>}</td>
                      <td>{t.desconto === null ? "–" : `${casa1(t.desconto)}%`}</td>
                      <td>{inteiro(t.cadastros)}</td>
                      <td>{t.pmr === null ? "–" : casa1(t.pmr)}</td>
                      <td>{inteiro(t.clientes)}</td>
                      <td>{inteiro(t.pedidos)}</td>
                      <td>{inteiro(t.mix)}</td>
                      <td>{inteiro(t.vendaMedia)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <p className={r.rodape}>Toque no vendedor para abrir o raio-x dele.</p>
        </div>
      </div>
      {painelFiltros}
    </section>
  );
}

// ---------------------------------------------------------------- telas com os filtros do logo (Clientes, Pedidos, Títulos)
// Mesmo painel da Equipe e a MESMA memória de filtros: escolheu um vendedor numa tela, vale em todas.
// Os números vêm do Power BI na hora (robô ritmo-bi), já com tipo de venda, filial, fornecedor e período.
type ComFiltros = { e: Equipe; nome: string; onFicha: (codusur: number, codcli: number) => void }; // Ficha = a ficha do cliente nas telas do vendedor dele

const equipeParaBusca = (e: Equipe): Escolha[] => e.vendedores.map((x) => ({ cod: x.codusur, nome: x.nome }));

// Vendedores que aparecem na lista: filtro de vendedor e de situação (abaixo do ritmo / batendo)
function visiveis(e: Equipe, f: FiltrosRitmo): Vendedor[] {
  return e.vendedores.filter((x) => {
    if (f.vendedor && x.codusur !== f.vendedor.cod) return false;
    if (f.situacao === "todos") return true;
    if (!x.temMeta) return false;
    const sit = situacao(x.pct, e.ritmo);
    return f.situacao === "batendo" ? sit === "batendo" : sit === "abaixo" || sit === "longe";
  });
}

// Título + logo dos filtros + faixa "Filtros:" + painel; mostra o esqueleto ou o erro até os dados chegarem
function TelaComFiltros<T>({
  titulo,
  sub,
  e,
  b,
  grupos,
  filho,
}: {
  titulo: string;
  sub: string;
  e: Equipe;
  b: ReturnType<typeof useRitmo<T>>;
  grupos: Grupos;
  filho: (dados: T) => React.ReactNode;
}) {
  return (
    <section className={v.tela}>
      <CabecalhoRitmo titulo={titulo} quem={sub} atualizado={e.atualizado} onFiltros={b.abrir} />
      <FaixaFiltros chips={chipsDosFiltros(b.filtros, { grupos })} onClick={b.abrir} />
      {b.erro && (
        <div className={r.erro}>
          {b.erro}
          <button type="button" onClick={b.tentarDeNovo}>
            Tentar de novo
          </button>
        </div>
      )}
      {b.dados ? (
        <div className={b.carregando ? r.recalculando : undefined} aria-busy={b.carregando}>
          <div className={v.tela} style={{ padding: 0 }}>
            {filho(b.dados)}
          </div>
        </div>
      ) : (
        !b.erro && (
          <>
            <Esqueleto linhas={1} altura={80} />
            <Esqueleto linhas={4} altura={70} />
          </>
        )
      )}
      <PainelFiltros
        aberto={b.painel}
        valor={b.filtros}
        opcoes={b.opcoes}
        erroOpcoes={b.erroOpcoes}
        supervisor
        equipe={equipeParaBusca(e)}
        grupos={grupos}
        onAplicar={b.aplicar}
        onFechar={b.fechar}
      />
    </section>
  );
}

const subEquipe = (nome: string, f: FiltrosRitmo) => (f.vendedor ? `Só ${f.vendedor.nome}` : `Equipe ${nome ? `de ${primeiroNome(nome)}` : ""}`.trim());

// ---------------------------------------------------------------- 2. Clientes sem compra (um cartão por CLIENTE)
// Igual à tela do vendedor, com o nome do vendedor na linha cinza. Filtro de vendedor = só os clientes dele.
const FAIXAS = [0, 20, 30, 60, 90]; // 0 = todos
type OrdemCli = "media" | "mais_dias" | "menos_dias" | "nome" | "vendedor";

export function ListaClientes({ e, nome, onFicha }: ComFiltros) {
  const [faixa, setFaixa] = useState(30);
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<OrdemCli>("media");
  const [mostrar, setMostrar] = useState(60);
  const b = useRitmo<Compras>("equipe", undefined, undefined, "clientes");
  return (
    <TelaComFiltros
      titulo={faixa === 0 ? "Clientes" : "Clientes sem compra"}
      sub={subEquipe(nome, b.filtros)}
      e={e}
      b={b}
      grupos={GRUPOS_TELA.clientes}
      filho={(d) => {
        // Última compra COM o vendedor e média dos 6 meses cheios, já com os filtros (tipo, filial, fornecedor)
        const compra = new Map(d.compras.map((c) => [`${c.codusur}|${c.codcli}`, c]));
        const vendedores = visiveis(e, b.filtros);
        const todos = vendedores.flatMap((x) =>
          x.carteira.map((c) => {
            const k = compra.get(`${x.codusur}|${c.codcli}`);
            const vencido = x.vencidos.filter((t) => t.codcli === c.codcli).reduce((s, t) => s + t.valor, 0);
            return { c, vend: x, ultima: k?.ultima ?? null, media: k?.media ?? 0, dias: k?.ultima ? diasEntre(k.ultima, d.hoje) : null, vencido };
          }),
        );
        const base = faixa === 0 ? todos : todos.filter((l) => l.dias === null || l.dias > faixa);
        const achados = base.filter((l) => bate(busca, [l.c.codcli], [l.c.nome, l.c.fantasia, l.c.cidade, l.vend.nome]));
        const ordenados = [...achados].sort((a, z) => {
          if (ordem === "media") return z.media - a.media;
          if (ordem === "nome") return nomeCliente(a.c).localeCompare(nomeCliente(z.c), "pt-BR");
          if (ordem === "vendedor") return a.vend.nome.localeCompare(z.vend.nome, "pt-BR") || z.media - a.media;
          const da = a.dias ?? 9999;
          const dz = z.dias ?? 9999;
          return ordem === "mais_dias" ? dz - da : da - dz;
        });
        const emRisco = base.reduce((s, l) => s + l.media, 0);
        return (
          <>
            <div>
              <p className={s.sub} style={{ marginBottom: 6, fontWeight: 600 }}>
                Sem comprar há mais de
              </p>
              <div className={v.chips} role="group" aria-label="Dias sem comprar">
                {FAIXAS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={f === faixa ? v.chipAtivo : v.chip}
                    aria-pressed={f === faixa}
                    onClick={() => {
                      setFaixa(f);
                      setMostrar(60);
                    }}
                  >
                    {f === 0 ? "Todos" : `${f} dias`}
                  </button>
                ))}
              </div>
            </div>

            {faixa > 0 && (
              <div className={v.grade2}>
                <div className={v.numero}>
                  <span>Clientes parados</span>
                  <strong>{base.length.toLocaleString("pt-BR")}</strong>
                  <small>
                    {todos.length ? pct((base.length / todos.length) * 100, 0) : "–"} de {plural(todos.length, "cliente", "clientes")}
                  </small>
                </div>
                <div className={v.numero}>
                  <span>Compravam por mês</span>
                  <strong style={{ color: emRisco > 0 ? "var(--perigo)" : undefined }}>{reais(emRisco)}</strong>
                  <small>venda em risco</small>
                </div>
              </div>
            )}

            <CampoBusca valor={busca} onMudar={setBusca} texto="Buscar por nome, código, cidade ou vendedor" rotulo="Buscar cliente da equipe" />

            <div className={cl.ordenar}>
              <label>
                Ordenar:{" "}
                <select value={ordem} onChange={(ev) => setOrdem(ev.target.value as OrdemCli)}>
                  <option value="media">maior compra média</option>
                  <option value="mais_dias">mais dias sem comprar</option>
                  <option value="menos_dias">menos dias sem comprar</option>
                  <option value="nome">nome</option>
                  <option value="vendedor">vendedor</option>
                </select>
              </label>
              <span>
                {Math.min(mostrar, ordenados.length)} de {ordenados.length.toLocaleString("pt-BR")}
              </span>
            </div>

            {ordenados.length === 0 ? (
              <p className={cl.vazio}>
                {busca.trim() ? "Nenhum cliente encontrado." : vendedores.length ? "Nenhum cliente nessa faixa. Boa!" : "Nenhum vendedor com esses filtros."}
              </p>
            ) : (
              <ul className={cl.lista}>
                {ordenados.slice(0, mostrar).map((l) => {
                  const nm = nomeCliente(l.c);
                  const whats = linkWhatsApp(l.c.telefone, `Olá! Aqui é da ${quemFala()}.`);
                  const ligar = linkLigar(l.c.telefone);
                  return (
                    <li key={`${l.vend.codusur}-${l.c.codcli}`} className={cl.cartao}>
                      <div className={cl.cabeca}>
                        <span className={cl.avatar}>{iniciais(nm)}</span>
                        <span className={cl.nomes}>
                          <strong>{nm}</strong>
                          <small>
                            Cód. {l.c.codcli}
                            {l.c.cidade ? ` · ${l.c.cidade}` : ""} · <b className={s.vendLinha}>{l.vend.nome}</b>
                          </small>
                        </span>
                        <span className={l.dias === null || l.dias > 60 ? v.seloVermelho : l.dias > 30 ? v.seloLaranja : v.seloVerde}>
                          {l.dias === null ? "+6 meses" : l.dias === 0 ? "hoje" : `${l.dias} dias`}
                        </span>
                      </div>
                      <div className={cl.tres}>
                        <div>
                          <span>Última compra</span>
                          <b>{l.ultima ? dataCurta(l.ultima) : "+6 meses"}</b>
                        </div>
                        <div>
                          <span>Média/mês</span>
                          <b>{l.media > 0 ? reais(l.media) : "–"}</b>
                        </div>
                        <div>
                          <span>Vencido</span>
                          <b style={{ color: l.vencido > 0 ? "var(--perigo)" : "var(--verde)" }}>{l.vencido > 0 ? reais(l.vencido) : "em dia"}</b>
                        </div>
                      </div>
                      <div className={v.acoes}>
                        <a className={v.acaoWhats} href={whats ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!whats}>
                          <MessageCircle size={16} /> WhatsApp
                        </a>
                        <a className={v.acao} href={ligar ?? undefined} aria-disabled={!ligar}>
                          <Phone size={16} /> Ligar
                        </a>
                        <button type="button" className={v.acao} onClick={() => onFicha(l.vend.codusur, l.c.codcli)}>
                          <FileText size={16} /> Ficha
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {ordenados.length > mostrar && (
              <button type="button" className={cl.mais} onClick={() => setMostrar((m) => m + 60)}>
                Mostrar mais {Math.min(60, ordenados.length - mostrar)}
              </button>
            )}
            <p className={v.dica}>
              Sem compra = sem comprar com o vendedor dele, contando só{" "}
              {b.filtros.tipos.length ? `o tipo de venda ${b.filtros.tipos.join(", ")}` : "nenhum tipo"}
              {b.filtros.fornecedor ? ` do fornecedor ${b.filtros.fornecedor.nome}` : ""}. Média/mês = média dos últimos {d.meses} meses.
            </p>
          </>
        );
      }}
    />
  );
}

// ---------------------------------------------------------------- 3. Pedidos da equipe (um cartão por PEDIDO)
type AbaPed = "abertos" | "bloqueados";
const ETAPAS = ["Enviado", "Liberado", "Montado", "Fechado"];
const ETAPA_DA_POSICAO: Record<string, number> = { P: 0, B: 0, L: 1, M: 2, F: 3 };
const TEXTO_POSICAO: Record<string, string> = {
  B: "Bloqueado: verificar crédito ou condição",
  P: "Pendente: aguardando liberação",
  L: "Liberado, aguardando montagem e faturamento",
  M: "Montado, aguardando faturamento",
};

export function ListaPedidos({ e, nome, onFicha }: ComFiltros) {
  const b = useRitmo<Abertos>("equipe", undefined, undefined, "pedidos");
  const [aba, setAba] = useState<AbaPed>("abertos");
  const [busca, setBusca] = useState("");
  const [mostrar, setMostrar] = useState(40);
  return (
    <TelaComFiltros
      titulo="Pedidos da equipe"
      sub={subEquipe(nome, b.filtros)}
      e={e}
      b={b}
      grupos={GRUPOS_TELA.pedidos}
      filho={(d) => {
        const vend = new Map(visiveis(e, b.filtros).map((x) => [x.codusur, x]));
        const daEquipe = d.pedidos.filter((p) => vend.has(p.codusur));
        // Em aberto = não faturado e NÃO bloqueado; bloqueado fica só na aba "Bloqueados"
        const abertos = daEquipe.filter((p) => p.posicao !== "B");
        const bloqueados = daEquipe.filter((p) => p.posicao === "B");
        const soma = (l: Abertos["pedidos"]) => l.reduce((t, p) => t + p.valor, 0);
        const daAba = aba === "abertos" ? abertos : bloqueados;
        const lista = daAba
          .filter((p) => bate(busca, [p.codcli, p.numped], [p.cliente, vend.get(p.codusur)?.nome]))
          .sort((a, z) => `${z.data}${z.hora ?? ""}`.localeCompare(`${a.data}${a.hora ?? ""}`));
        return (
          <>
            <div className={v.grade2}>
              <div className={v.numero}>
                <span>Em aberto</span>
                <strong style={{ color: abertos.length ? "var(--laranja)" : undefined }}>{plural(abertos.length, "pedido", "pedidos")}</strong>
                <small>{reaisCent(soma(abertos))}</small>
              </div>
              <div className={v.numero}>
                <span>Bloqueados</span>
                <strong style={{ color: bloqueados.length ? "var(--perigo)" : undefined }}>{plural(bloqueados.length, "pedido", "pedidos")}</strong>
                <small>{bloqueados.length ? `${reaisCent(soma(bloqueados))} · resolver hoje` : "nenhum parado"}</small>
              </div>
            </div>

            <div className={v.chips} role="group" aria-label="Quais pedidos">
              {(
                [
                  ["abertos", `Em aberto (${abertos.length})`],
                  ["bloqueados", `Bloqueados (${bloqueados.length})`],
                ] as [AbaPed, string][]
              ).map(([id, rotulo]) => (
                <button
                  key={id}
                  type="button"
                  className={id === aba ? v.chipAtivo : v.chip}
                  aria-pressed={id === aba}
                  onClick={() => {
                    setAba(id);
                    setMostrar(40);
                  }}
                >
                  {rotulo}
                </button>
              ))}
            </div>

            <CampoBusca valor={busca} onMudar={setBusca} texto="Buscar por cliente, código, nº do pedido ou vendedor" rotulo="Buscar pedido da equipe" />

            {lista.length === 0 ? (
              <p className={pv.vazio}>
                {busca.trim()
                  ? `Nenhum pedido com “${busca.trim()}” em ${aba === "abertos" ? "Em aberto" : "Bloqueados"}.`
                  : aba === "bloqueados"
                    ? "Nenhum pedido bloqueado."
                    : "Nenhum pedido em aberto no período."}
              </p>
            ) : (
              <ul className={pv.lista}>
                {lista.slice(0, mostrar).map((p) => {
                  const etapa = ETAPA_DA_POSICAO[p.posicao] ?? 0;
                  const bloqueado = p.posicao === "B";
                  const x = vend.get(p.codusur);
                  return (
                    <li key={`${p.codusur}-${p.numped}`} className={bloqueado ? pv.cartaoBloqueado : pv.cartao}>
                      <div className={pv.cabeca}>
                        <span className={pv.nomes}>
                          <strong>{nomeProprio(p.cliente ?? `Cliente ${p.codcli}`)}</strong>
                          <small>
                            Pedido {p.numped} · {dataCurta(p.data)}
                            {p.hora ? ` ${p.hora}` : ""} · {plural(p.itens, "item", "itens")}
                          </small>
                          <small>
                            {p.codcli !== null ? `Cód. ${p.codcli} · ` : ""}
                            <b className={s.vendLinha}>{x?.nome}</b>
                          </small>
                        </span>
                        <b className={pv.valor}>{reaisCent(p.valor)}</b>
                      </div>
                      <ol className={pv.etapas} aria-label={`Etapa: ${ETAPAS[etapa]}`}>
                        {ETAPAS.map((nomeEtapa, i) => {
                          const feita = bloqueado ? i === 0 : i <= etapa;
                          const parouAqui = bloqueado && i === 1;
                          return (
                            <li key={nomeEtapa} className={parouAqui ? pv.etapaBloqueada : feita ? pv.etapaFeita : pv.etapa}>
                              <i />
                              <span>{parouAqui ? "Bloqueado" : nomeEtapa}</span>
                            </li>
                          );
                        })}
                      </ol>
                      <div className={pv.rodape}>
                        <span className={bloqueado ? pv.textoBloqueado : undefined}>{TEXTO_POSICAO[p.posicao] ?? `Posição ${p.posicao}`}</span>
                        {p.codcli !== null && (
                          <button type="button" className={v.acao} onClick={() => onFicha(p.codusur, p.codcli as number)}>
                            <FileText size={15} /> Ficha
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {lista.length > mostrar && (
              <button type="button" className={pv.mais} onClick={() => setMostrar((m) => m + 40)}>
                Mostrar mais {Math.min(40, lista.length - mostrar)}
              </button>
            )}
            <p className={v.dica}>
              {nomePeriodo(b.filtros)}. Em aberto = ainda não faturado (enviado, liberado, montado ou pendente). Bloqueado = parou no crédito ou no comercial
              (aparece só em Bloqueados).
            </p>
          </>
        );
      }}
    />
  );
}

// ---------------------------------------------------------------- 4. Títulos vencidos (um cartão por CLIENTE)
export function ListaTitulos({ e, nome, onFicha }: ComFiltros) {
  const [ordem, setOrdem] = useState<"valor" | "atraso">("valor");
  const [busca, setBusca] = useState("");
  const [mostrar, setMostrar] = useState(40);
  const b = useRitmo<Vencidos>("equipe", undefined, undefined, "titulos");
  return (
    <TelaComFiltros
      titulo="Títulos vencidos"
      sub={subEquipe(nome, b.filtros)}
      e={e}
      b={b}
      grupos={GRUPOS_TELA.titulos}
      filho={(d) => {
        const vend = new Map(visiveis(e, b.filtros).map((x) => [x.codusur, x]));
        const telefone = new Map(e.vendedores.flatMap((x) => x.carteira.map((c) => [c.codcli, c] as const)));
        const grupos = new Map<string, TituloBI[]>();
        for (const t of d.titulos) {
          if (!vend.has(t.codusur)) continue;
          const k = `${t.codusur}-${t.codcli}`;
          grupos.set(k, [...(grupos.get(k) ?? []), t]);
        }
        const clientes = [...grupos.values()].map((ts) => {
          const primeiro = ts[0];
          const cart = telefone.get(primeiro.codcli);
          return {
            ts: [...ts].sort((a, z) => a.vencimento.localeCompare(z.vencimento)),
            codusur: primeiro.codusur,
            codcli: primeiro.codcli,
            nome: cart ? nomeCliente(cart) : nomeProprio(primeiro.cliente ?? `Cliente ${primeiro.codcli}`),
            cidade: cart?.cidade ?? (primeiro.cidade ? nomeProprio(primeiro.cidade) : null),
            fone: cart?.telefone ?? null,
            bloqueado: cart?.bloqueado ?? false,
            valor: ts.reduce((s, t) => s + t.valor, 0),
            atraso: Math.max(0, ...ts.map((t) => diasEntre(t.vencimento, d.hoje))),
          };
        });
        const total = clientes.reduce((s, c) => s + c.valor, 0);
        const mais90 = clientes.reduce((s, c) => s + c.ts.filter((t) => diasEntre(t.vencimento, d.hoje) > 90).reduce((x, t) => x + t.valor, 0), 0);
        const qtd = clientes.reduce((s, c) => s + c.ts.reduce((x, t) => x + t.quantidade, 0), 0);
        const lista = clientes
          .filter((c) => bate(busca, [c.codcli], [c.nome, c.cidade, vend.get(c.codusur)?.nome]))
          .sort((a, z) => (ordem === "valor" ? z.valor - a.valor : z.atraso - a.atraso));

        function cobranca(c: (typeof clientes)[number]): string {
          const linhas = c.ts.map((t) => `• NF ${t.numnota ?? t.duplicata ?? "-"}: ${reaisCent(t.valor)}, venceu em ${dataCurta(t.vencimento)}`);
          return [`Olá, ${c.nome}! Aqui é da ${quemFala()}.`, "Consta em aberto:", ...linhas, "Pode verificar o pagamento? Obrigado!"].join("\n");
        }

        return (
          <>
            <div className={v.grade2}>
              <div className={v.numero}>
                <span>{b.filtros.vendedor ? "Vencido" : "Vencido na equipe"}</span>
                <strong style={{ color: total > 0 ? "var(--perigo)" : undefined }}>{reais(total)}</strong>
                <small>
                  {plural(qtd, "título", "títulos")} · {plural(clientes.length, "cliente", "clientes")}
                </small>
              </div>
              <div className={v.numero}>
                <span>Mais de 90 dias</span>
                <strong style={{ color: mais90 > 0 ? "var(--perigo)" : undefined }}>{reais(mais90)}</strong>
                <small>{total > 0 ? `${pct((mais90 / total) * 100, 0)} do vencido` : "–"}</small>
              </div>
            </div>

            <CampoBusca valor={busca} onMudar={setBusca} texto="Buscar por nome, código, cidade ou vendedor" rotulo="Buscar cliente nos títulos" />

            <div className={s.ordenar}>
              <button type="button" aria-pressed={ordem === "valor"} onClick={() => setOrdem("valor")}>
                Ordenar: valor vencido
              </button>
              <button type="button" aria-pressed={ordem === "atraso"} onClick={() => setOrdem("atraso")}>
                maior atraso
              </button>
            </div>

            {lista.length === 0 ? (
              <p className={tt.vazio}>{busca.trim() ? `Nenhum cliente com “${busca.trim()}”.` : "Nenhum título vencido com esses filtros."}</p>
            ) : (
              <ul className={tt.lista}>
                {lista.slice(0, mostrar).map((c) => {
                  const whats = linkWhatsApp(c.fone, cobranca(c));
                  return (
                    <li key={`${c.codusur}-${c.codcli}`} className={c.atraso > 90 ? tt.cartaoGrave : tt.cartaoVencido}>
                      <button type="button" className={tt.cabeca} onClick={() => onFicha(c.codusur, c.codcli)}>
                        <span className={tt.nomes}>
                          <strong>{c.nome}</strong>
                          <small>
                            Cód. {c.codcli}
                            {c.cidade ? ` · ${c.cidade}` : ""} · <b className={s.vendLinha}>{vend.get(c.codusur)?.nome}</b>
                          </small>
                        </span>
                        <span className={v.seloVermelho}>{reais(c.valor)} vencido</span>
                      </button>
                      <ul className={tt.titulos}>
                        {c.ts.map((t, i) => {
                          const atraso = diasEntre(t.vencimento, d.hoje);
                          return (
                            <li key={`${t.duplicata}-${t.prestacao}-${i}`}>
                              <div>
                                <b>
                                  Título {t.duplicata ?? "-"}
                                  {t.prestacao ? `-${t.prestacao}` : ""}
                                  {t.numnota ? ` · NF ${t.numnota}` : ""}
                                </b>
                                <small>
                                  Venceu {dataCurta(t.vencimento)}
                                  {t.cobranca ? ` · ${t.cobranca.toLowerCase()}` : ""}
                                </small>
                              </div>
                              <div className={tt.direita}>
                                <b>{reaisCent(t.valor)}</b>
                                <span className={atraso > 90 ? v.seloVermelho : v.seloLaranja}>{`${atraso} ${atraso === 1 ? "dia" : "dias"}`}</span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                      {c.bloqueado && (
                        <div className={tt.rodape}>
                          <span>Vendas a prazo travadas</span>
                          <span className={v.seloVermelho}>crédito bloqueado</span>
                        </div>
                      )}
                      <div className={v.acoes}>
                        <a className={v.acaoWhats} href={whats ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!whats}>
                          <MessageCircle size={16} /> Cobrar no WhatsApp
                        </a>
                        <button type="button" className={v.acao} onClick={() => onFicha(c.codusur, c.codcli)}>
                          <FileText size={16} /> Ficha
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {lista.length > mostrar && (
              <button type="button" className={pv.mais} onClick={() => setMostrar((m) => m + 40)}>
                Mostrar mais {Math.min(40, lista.length - mostrar)}
              </button>
            )}
            <p className={v.dica}>
              {NOME_VENCIMENTO[b.filtros.vencimento]}: títulos sem pagamento com vencimento antes de hoje. Vermelho forte = mais de 90 dias de atraso.
            </p>
          </>
        );
      }}
    />
  );
}
