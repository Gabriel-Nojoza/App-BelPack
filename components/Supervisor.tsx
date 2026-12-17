"use client";

// Telas do SUPERVISOR, iguais ao desenho "App do Supervisor":
// Capa · Meta por vendedor · Clientes sem compra · Pedidos da equipe · Títulos vencidos · Raio-x do vendedor.
// Os dados vêm uma vez só (lib/supervisor.ts) e as 5 abas usam o mesmo pacote.
// Endereço: ?rca=1808 abre o raio-x; ?rca=1808&ver=meta abre "as telas dele" (como o vendedor vê).
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, BarChart3, Check, ChevronLeft, ChevronRight, FileText, MessageCircle, Package, Receipt, Users } from "lucide-react";
import Capa, { type Destino } from "./Capa";
import Esqueleto from "./Esqueleto";
import TelaClientes from "./TelaClientes";
import TelaFicha from "./TelaFicha";
import TelaFornecedores from "./TelaFornecedores";
import TelaMeta from "./TelaMeta";
import TelaPedidos from "./TelaPedidos";
import TelaTitulos from "./TelaTitulos";
import { ListaClientes, ListaMeta, ListaPedidos, ListaTitulos, type FiltroMeta } from "./SupervisorListas";
import { AreaAzul } from "./AreaRitmo";
import { FaixaFiltros, PainelFiltros } from "./Filtros";
import { useRitmo } from "./useRitmo";
import { buscarRitmo, chipsDosFiltros, FILTROS_PADRAO, type Ritmo } from "@/lib/ritmo";
import rt from "./ritmo.module.css";
import {
  carregarEquipe,
  iniciais,
  juntarNomes,
  milhar,
  montarEquipe,
  nomeCliente,
  parados,
  primeiroNome,
  quandoAtualizou,
  quandoProxima,
  ranking,
  resumoVencido,
  type Equipe,
  type Vendedor,
} from "@/lib/supervisor";
import { diasEntre, pct, plural, reais, reaisCent } from "@/lib/telas";
import capa from "./capa.module.css";
import v from "./vendedor.module.css";
import s from "./supervisor.module.css";

export type AbaSupervisor = "inicio" | "equipe" | "clientes" | "pedidos" | "titulos" | "fornecedores";
type Ver = "inicio" | "meta" | "clientes" | "pedidos" | "titulos" | "fornecedores";
const VER: { id: Ver; rotulo: string }[] = [
  { id: "inicio", rotulo: "Início" },
  { id: "meta", rotulo: "Meta" },
  { id: "clientes", rotulo: "Clientes" },
  { id: "pedidos", rotulo: "Pedidos" },
  { id: "titulos", rotulo: "Títulos" },
  { id: "fornecedores", rotulo: "Fornecedores" },
];

type Props = {
  aba: AbaSupervisor;
  toques: number; // muda quando o supervisor toca no menu: volta para o começo da aba
  nome: string;
  onAba: (aba: AbaSupervisor) => void;
};

type Endereco = { rca: number | null; ver: Ver | null; cli: number | null };
function lerEndereco(): Endereco {
  const q = new URLSearchParams(window.location.search);
  const n = (k: string) => {
    const x = Number(q.get(k));
    return Number.isInteger(x) && x > 0 ? x : null;
  };
  const ver = q.get("ver") as Ver | null;
  return { rca: n("rca"), ver: ver && VER.some((x) => x.id === ver) ? ver : null, cli: n("cli") };
}
function montarEndereco(e: Endereco): string {
  const q = new URLSearchParams();
  if (e.rca) q.set("rca", String(e.rca));
  if (e.rca && e.ver) q.set("ver", e.ver);
  if (e.rca && e.ver && e.cli) q.set("cli", String(e.cli));
  const t = q.toString();
  return t ? `?${t}` : window.location.pathname;
}

export default function Supervisor({ aba, toques, nome, onAba }: Props) {
  const [equipe, setEquipe] = useState<Equipe | null>(null);
  const [erro, setErro] = useState(false);
  const [end, setEnd] = useState<Endereco>({ rca: null, ver: null, cli: null });
  const [filtroMeta, setFiltroMeta] = useState<FiltroMeta>("todos");
  const filtroPendente = useRef<FiltroMeta | null>(null);

  useEffect(() => {
    carregarEquipe()
      .then((d) => setEquipe(montarEquipe(d)))
      .catch(() => setErro(true));
  }, []);

  // Endereço -> tela aberta (e acompanha o "voltar" do celular)
  useEffect(() => {
    const ler = () => setEnd(lerEndereco());
    ler();
    window.addEventListener("popstate", ler);
    return () => window.removeEventListener("popstate", ler);
  }, []);

  // Tocou no menu: a tela inicial (app.tsx já limpou o endereço) e o filtro pedido pela capa
  useEffect(() => {
    setEnd(lerEndereco());
    setFiltroMeta(filtroPendente.current ?? "todos");
    filtroPendente.current = null;
  }, [toques]);

  const ir = useCallback((e: Endereco, empilhar: boolean) => {
    const url = montarEndereco(e);
    if (empilhar) window.history.pushState({ sup: true }, "", url);
    else window.history.replaceState(window.history.state, "", url);
    setEnd(e);
    window.scrollTo({ top: 0 });
  }, []);

  const voltar = useCallback(() => {
    // Aberto pelo app: igual ao "voltar" do celular. Aberto recarregando a página: sobe um nível.
    if (window.history.state?.sup) {
      window.history.back();
      return;
    }
    const acima: Endereco = end.cli ? { ...end, cli: null } : end.ver ? { ...end, ver: null } : { rca: null, ver: null, cli: null };
    window.history.replaceState(null, "", montarEndereco(acima));
    setEnd(acima);
  }, [end]);

  const abrirVendedor = (codusur: number) => ir({ rca: codusur, ver: null, cli: null }, true);
  // Ficha do cliente (abre nas telas do vendedor dele; Voltar volta para a lista)
  const abrirFicha = (codusur: number, codcli: number) => ir({ rca: codusur, ver: "clientes", cli: codcli }, true);

  function irDaCapa(aba: AbaSupervisor, filtro?: FiltroMeta) {
    filtroPendente.current = filtro ?? null;
    onAba(aba);
  }

  if (erro) return <p className={v.erro}>Não foi possível carregar a equipe agora. Recarregue a página para tentar de novo.</p>;
  if (!equipe) {
    return (
      <section className={v.tela}>
        <Esqueleto linhas={1} altura={60} />
        <Esqueleto linhas={1} altura={120} />
        <Esqueleto linhas={3} altura={90} />
      </section>
    );
  }

  if (end.rca) {
    const vend = equipe.vendedores.find((x) => x.codusur === end.rca);
    if (!vend) {
      return (
        <section className={v.tela}>
          <button type="button" className={v.voltar} onClick={voltar}>
            <ChevronLeft size={18} /> Voltar
          </button>
          <p className={v.aviso}>Esse vendedor não está na sua equipe ou ainda não tem dados no Power BI.</p>
        </section>
      );
    }
    if (end.ver) {
      return (
        <TelasDele
          vend={vend}
          ver={end.ver}
          cli={end.cli}
          onVer={(ver) => ir({ ...end, ver, cli: null }, false)}
          onFicha={(cli) => ir({ ...end, cli }, true)}
          onVoltar={voltar}
        />
      );
    }
    return <RaioX e={equipe} vend={vend} onVoltar={voltar} onVerTelas={() => ir({ ...end, ver: "inicio", cli: null }, true)} />;
  }

  return (
    <div className={s.marinho}>
      {aba === "equipe" ? (
        <ListaMeta
          key={toques}
          nome={nome}
          equipe={equipe.vendedores.map((x) => ({ cod: x.codusur, nome: x.nome }))}
          situacaoInicial={filtroMeta === "todos" ? undefined : filtroMeta}
          onVendedor={abrirVendedor}
        />
      ) : aba === "clientes" ? (
        <ListaClientes key={toques} e={equipe} nome={nome} onFicha={abrirFicha} />
      ) : aba === "pedidos" ? (
        <ListaPedidos key={toques} e={equipe} nome={nome} onFicha={abrirFicha} />
      ) : aba === "titulos" ? (
        <ListaTitulos key={toques} e={equipe} nome={nome} onFicha={abrirFicha} />
      ) : aba === "fornecedores" ? (
        <TelaFornecedores
          key={toques}
          supervisor
          equipe={equipe.vendedores.map((x) => ({ cod: x.codusur, nome: x.nome }))}
          quem={`Equipe de ${primeiroNome(nome)} · ${plural(equipe.vendedores.length, "vendedor", "vendedores")}`}
        />
      ) : (
        <CapaSupervisor e={equipe} nome={nome} onIr={irDaCapa} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Capa
function CapaSupervisor({ e, nome, onIr }: { e: Equipe; nome: string; onIr: (aba: AbaSupervisor, filtro?: FiltroMeta) => void }) {
  // Meta da equipe pelas regras da página Ritmo do BI (faturado + aberto ÷ meta, "hoje" do BI).
  // undefined = carregando; null = o BI falhou (aí usa o resumo do banco, pelos pedidos enviados)
  const [bi, setBi] = useState<Ritmo | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    buscarRitmo(FILTROS_PADRAO)
      .then((r) => vivo && setBi(r))
      .catch(() => vivo && setBi(null));
    return () => {
      vivo = false;
    };
  }, []);
  const tb = bi?.total;
  const ritmoEq = bi ? bi.periodo.ritmo : e.ritmo;
  const rank = ranking(e);
  const comMetaBI = bi ? bi.vendedores.filter((x) => x.meta > 0 && x.pct !== null) : null;
  const nRank = comMetaBI ? comMetaBI.length : rank.length;
  const batendo = comMetaBI ? comMetaBI.filter((x) => (x.pct ?? 0) >= 100).length : rank.filter((x) => x.pct >= 100).length;
  const abaixo = comMetaBI ? comMetaBI.filter((x) => (x.pct ?? 0) < ritmoEq * 100).length : rank.filter((x) => x.pct < e.ritmo * 100).length;
  const parados30 = e.vendedores.reduce((n, x) => n + parados(x.carteira, 30, e.hoje).length, 0);
  const abertos = e.vendedores.reduce((n, x) => n + x.abertos.length, 0);
  const bloqueados = e.vendedores.reduce((n, x) => n + x.bloqueados.length, 0);
  const vencido = e.vendedores.reduce((n, x) => n + x.vencidos.reduce((t, y) => t + y.valor, 0), 0);
  const metaEq = tb ? tb.meta : e.meta;
  const realizadoEq = tb ? tb.fatAberto : e.realizado;
  const pctEquipe = metaEq > 0 ? (realizadoEq / metaEq) * 100 : 0;
  const pctTend = metaEq > 0 ? (tb ? (tb.tendencia / metaEq) * 100 : e.diasPassados > 0 ? (e.projecao / e.meta) * 100 : null) : null;
  const quando = e.atualizado ? quandoAtualizou(e.atualizado) : null;
  const mes = (bi ? new Date(`${bi.periodo.mesIni}T12:00:00`) : new Date()).toLocaleDateString("pt-BR", { month: "long" });
  const hora = new Date().getHours();
  const ola = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";

  const avisos = [
    abaixo > 0 && plural(abaixo, "vendedor abaixo do ritmo", "vendedores abaixo do ritmo"),
    bloqueados > 0 && plural(bloqueados, "pedido bloqueado", "pedidos bloqueados"),
    vencido > 0 && `${milhar(vencido)} vencido na equipe`,
  ].filter(Boolean) as string[];

  const cartoes: { titulo: string; texto: string; fundo: string; cor: string; icone: React.ReactNode; ir: () => void }[] = [
    {
      titulo: "Meta por vendedor",
      texto: nRank ? `${batendo} de ${nRank} batendo` : "sem meta no mês",
      fundo: "var(--verde-claro)",
      cor: "var(--verde)",
      icone: <BarChart3 size={20} />,
      ir: () => onIr("equipe"),
    },
    {
      titulo: "Abaixo do ritmo",
      texto: abaixo ? plural(abaixo, "vendedor", "vendedores") : "ninguém",
      fundo: "var(--perigo-claro)",
      cor: "var(--perigo)",
      icone: <AlertTriangle size={20} />,
      ir: () => onIr("equipe", "abaixo"),
    },
    {
      titulo: "Clientes sem compra",
      texto: `${parados30.toLocaleString("pt-BR")} há +30 dias`,
      fundo: "var(--laranja-claro)",
      cor: "var(--laranja)",
      icone: <Users size={20} />,
      ir: () => onIr("clientes"),
    },
    {
      titulo: "Pedidos da equipe",
      texto: `${abertos.toLocaleString("pt-BR")} abertos · ${plural(bloqueados, "bloqueado", "bloqueados")}`,
      fundo: "#eef0f4",
      cor: "#13233f",
      icone: <FileText size={20} />,
      ir: () => onIr("pedidos"),
    },
    {
      titulo: "Títulos vencidos",
      texto: vencido > 0 ? `${milhar(vencido)} na equipe` : "nada vencido",
      fundo: "var(--perigo-claro)",
      cor: "var(--perigo)",
      icone: <Receipt size={20} />,
      ir: () => onIr("titulos"),
    },
    {
      titulo: "Fornecedores",
      texto: "venda da equipe · raio-x",
      fundo: "#e7edfc",
      cor: "#1d4ed8",
      icone: <Package size={20} />,
      ir: () => onIr("fornecedores"),
    },
  ];

  return (
    <section className={capa.capa}>
      <div className={capa.ola}>
        <h1>
          {ola}, {primeiroNome(nome)}
        </h1>
        <p>
          Supervisão · {plural(e.vendedores.length, "vendedor", "vendedores")} · {plural(e.clientes, "cliente", "clientes")}
        </p>
      </div>

      {quando && (
        <p className={quando.hoje ? capa.atualizado : capa.atualizadoVelho}>
          <i aria-hidden="true" />
          BI atualizado {quando.texto}
          {bi?.proxima && ` · próxima ${quandoProxima(bi.proxima)}`}
        </p>
      )}

      <button type="button" className={s.hero} onClick={() => onIr("equipe")}>
        <span className={s.heroTopo}>
          <span>
            Meta da equipe · {mes} · {tb ? "faturado + aberto" : "pedidos enviados"}
          </span>
          <strong>{metaEq > 0 ? pct(pctEquipe) : "–"}</strong>
        </span>
        <span className={s.heroTrilho} aria-hidden="true">
          <i style={{ width: `${Math.min(100, pctEquipe)}%`, background: pctEquipe >= ritmoEq * 100 ? "#5bd69a" : "#f5b84a" }} />
          {ritmoEq > 0 && ritmoEq < 1 && <b style={{ left: `${ritmoEq * 100}%` }} />}
        </span>
        <span className={s.heroLinha}>
          <span>{metaEq > 0 ? `${reais(realizadoEq)} de ${reais(metaEq)}` : `Sem meta cadastrada · ${tb ? "faturado + aberto" : "vendido"} ${reais(realizadoEq)}`}</span>
          {pctTend !== null && (
            <span>
              Tendência <b>{pct(pctTend)}</b>
            </span>
          )}
        </span>
      </button>

      <div className={s.cartoes}>
        {cartoes.map((c) => (
          <button key={c.titulo} type="button" className={s.cartao} onClick={c.ir}>
            <span className={s.icone} style={{ background: c.fundo, color: c.cor }}>
              {c.icone}
            </span>
            <strong>{c.titulo}</strong>
            <small>{c.texto}</small>
          </button>
        ))}
      </div>

      {avisos.length === 0 ? (
        <div className={s.semAvisos}>
          <Check size={18} /> Nenhum aviso para hoje.
        </div>
      ) : (
        <button type="button" className={s.avisos} onClick={() => onIr("equipe", abaixo > 0 ? "abaixo" : undefined)}>
          <span className={s.icone} style={{ background: "var(--perigo-claro)", color: "var(--perigo)", fontWeight: 700 }}>
            !
          </span>
          <span>
            <b>{plural(avisos.length, "aviso para hoje", "avisos para hoje")}</b>
            <small>{avisos.join(" · ")}</small>
          </span>
          <ChevronRight size={18} color="var(--texto-fraco)" />
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Raio-x do vendedor
function tituloMeta(d: Ritmo) {
  const p = d.periodo;
  if (p.mesIni.slice(0, 7) !== p.mesFim.slice(0, 7)) return "Meta do período";
  return `Meta de ${new Date(`${p.mesIni}T12:00:00`).toLocaleDateString("pt-BR", { month: "long" })}`;
}

function RaioX({ e, vend, onVoltar, onVerTelas }: { e: Equipe; vend: Vendedor; onVoltar: () => void; onVerTelas: () => void }) {
  const rank = ranking(e);
  const posicao = rank.findIndex((x) => x.codusur === vend.codusur) + 1;
  const falta = vend.meta - vend.realizado;
  const r = vend.resumo;
  // Área azul: o robô ritmo-bi com os números só deste vendedor, usando os filtros da tela Equipe
  const ritmo = useRitmo("equipe", vend.codusur);
  const tr = ritmo.dados?.total; // números da Ritmo do BI (quando já carregou)

  // Positivação, ticket e pedidos do mês
  const valorMes = vend.pedidosMes.reduce((t, p) => t + p.valor, 0);
  const ticket = vend.pedidosMes.length ? valorMes / vend.pedidosMes.length : 0;
  const ticketAnt = vend.pedidosAnt.length ? vend.pedidosAnt.reduce((t, p) => t + p.valor, 0) / vend.pedidosAnt.length : 0;
  const difTicket = ticketAnt > 0 ? ((ticket - ticketAnt) / ticketAnt) * 100 : null;
  const [a, m] = e.hoje.split("-").map(Number);
  const mesAnt = new Date(a, m - 2, 1).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");

  // O que pede atenção
  const semCompra = parados(vend.carteira, 30, e.hoje).sort((x, y) => y.media_mensal - x.media_mensal);
  const risco = semCompra.reduce((t, c) => t + c.media_mensal, 0);
  const maiorParado = semCompra[0];
  const venc = resumoVencido(vend.vencidos, e.hoje);
  const valorBloq = vend.bloqueados.reduce((t, p) => t + p.valor, 0);
  const nomesBloq = [...new Set(vend.bloqueados.map((p) => p.cliente ?? `Cliente ${p.codcli}`))];
  const creditoBloq = vend.carteira.filter((c) => c.bloqueado).length;

  // Último dia útil e o que falta
  const restantes = Math.max(0, r.dias_uteis - r.dias_decorridos);
  const ultimoPct = r.ultimo_dia && r.meta_ultimo_dia ? ((r.realizado_ultimo_dia ?? 0) / r.meta_ultimo_dia) * 100 : null;

  const textoWhats =
    `Oi ${primeiroNome(vend.nome)}, tudo bem? Vamos ver a carteira:\n` +
    (tr
      ? tr.meta > 0
        ? `• Meta: ${pct((tr.fatAberto / tr.meta) * 100)} (${reais(tr.fatAberto)} de ${reais(tr.meta)}, faturado + aberto)${tr.saldo > 0 ? `, falta ${reais(tr.saldo)}` : ""}\n`
        : ""
      : vend.temMeta
        ? `• Meta: ${pct(vend.pct)} (${reais(vend.realizado)} de ${reais(vend.meta)})${falta > 0 ? `, falta ${reais(falta)}` : ""}\n`
        : "") +
    (semCompra.length ? `• ${plural(semCompra.length, "cliente sem compra", "clientes sem compra")} há +30 dias\n` : "") +
    (venc.valor > 0 ? `• ${reais(venc.valor)} vencido em ${plural(venc.clientes, "cliente", "clientes")}\n` : "") +
    (vend.bloqueados.length ? `• ${plural(vend.bloqueados.length, "pedido bloqueado", "pedidos bloqueados")}\n` : "");

  return (
    <section className={`${v.tela} ${s.marinho}`}>
      <button type="button" className={v.voltar} onClick={onVoltar}>
        <ChevronLeft size={18} /> Voltar
      </button>
      <div className={s.topo}>
        <h1>Raio-x do vendedor</h1>
        <p>Equipe{e.atualizado ? ` · atualizado ${quandoAtualizou(e.atualizado).texto}` : ""}</p>
      </div>

      {/* Quem é + a área azul com os números DELE (mesmos filtros da tela Equipe) */}
      <div className={s.pessoa}>
        <span className={s.avatar}>{iniciais(vend.nome)}</span>
        <div>
          <strong>{vend.nome}</strong>
          <span className={s.sub}>
            RCA {vend.codusur} · {plural(vend.clientes, "cliente", "clientes")}
            {posicao > 0 && ` · ${posicao}º no ranking`}
          </span>
        </div>
      </div>
      <FaixaFiltros chips={chipsDosFiltros(ritmo.filtros)} onClick={ritmo.abrir} />
      {ritmo.dados ? (
        <div className={ritmo.carregando ? rt.recalculando : undefined} aria-busy={ritmo.carregando}>
          <AreaAzul dados={ritmo.dados} titulo={tituloMeta(ritmo.dados)} />
        </div>
      ) : ritmo.erro ? (
        <div className={rt.erro}>
          {ritmo.erro}
          <button type="button" onClick={ritmo.tentarDeNovo}>
            Tentar de novo
          </button>
        </div>
      ) : (
        <Esqueleto linhas={1} altura={330} />
      )}
      <PainelFiltros
        aberto={ritmo.painel}
        valor={ritmo.filtros}
        opcoes={ritmo.opcoes}
        erroOpcoes={ritmo.erroOpcoes}
        onAplicar={ritmo.aplicar}
        onFechar={ritmo.fechar}
      />

      <div className={s.meta3}>
        <div className={s.kpi}>
          <span>Positivação</span>
          <strong>
            {vend.positivados}/{vend.clientes}
          </strong>
          <small>{vend.clientes && vend.positivados <= vend.clientes ? pct((vend.positivados / vend.clientes) * 100, 0) : "–"}</small>
        </div>
        <div className={s.kpi}>
          <span>Ticket médio</span>
          <strong>{reais(ticket)}</strong>
          <small style={difTicket !== null ? { color: difTicket < 0 ? "var(--perigo)" : "var(--verde)" } : undefined}>
            {difTicket === null ? "sem comparação" : `${difTicket >= 0 ? "+" : "−"}${Math.abs(Math.round(difTicket))}% x ${mesAnt}`}
          </small>
        </div>
        <div className={s.kpi}>
          <span>Pedidos</span>
          <strong>{vend.pedidosMes.length.toLocaleString("pt-BR")}</strong>
          <small>no mês</small>
        </div>
      </div>

      <div className={v.cartao}>
        <div className={v.cartaoTopo} style={{ marginBottom: 0 }}>
          <h2>O que pede atenção</h2>
        </div>
        {!semCompra.length && venc.valor === 0 && !vend.bloqueados.length && !creditoBloq ? (
          <p className={s.sub} style={{ padding: "10px 0" }}>
            Nada pedindo atenção agora.
          </p>
        ) : (
          <ul className={s.atencao}>
            {semCompra.length > 0 && (
              <li>
                <div className={s.cima}>
                  <span className={s.nm}>{plural(semCompra.length, "cliente sem compra", "clientes sem compra")} há +30 dias</span>
                  {risco > 0 && <span className={v.seloVermelho}>{reais(risco)}/mês</span>}
                </div>
                {maiorParado && maiorParado.media_mensal > 0 && (
                  <span className={s.sub}>
                    Maior: {nomeCliente(maiorParado)}, {reais(maiorParado.media_mensal)}/mês,{" "}
                    {maiorParado.ultima_compra ? `${diasEntre(maiorParado.ultima_compra, e.hoje)} dias parado` : "sem compra registrada"}
                  </span>
                )}
              </li>
            )}
            {venc.valor > 0 && (
              <li>
                <div className={s.cima}>
                  <span className={s.nm}>
                    {reais(venc.valor)} vencido em {plural(venc.clientes, "cliente", "clientes")}
                  </span>
                  <span className={venc.atraso > 90 ? v.seloVermelho : venc.atraso > 30 ? v.seloLaranja : v.seloAzul}>até {venc.atraso} dias</span>
                </div>
                {venc.maior && (
                  <span className={s.sub}>
                    Maior: {venc.maior.nome}, {reaisCent(venc.maior.valor)}
                  </span>
                )}
              </li>
            )}
            {vend.bloqueados.length > 0 && (
              <li>
                <div className={s.cima}>
                  <span className={s.nm}>{plural(vend.bloqueados.length, "pedido bloqueado", "pedidos bloqueados")}</span>
                  <span className={v.seloVermelho}>{reaisCent(valorBloq)}</span>
                </div>
                <span className={s.sub}>{juntarNomes(nomesBloq)}</span>
              </li>
            )}
            {creditoBloq > 0 && (
              <li>
                <div className={s.cima}>
                  <span className={s.nm}>{plural(creditoBloq, "cliente com crédito bloqueado", "clientes com crédito bloqueado")}</span>
                  <span className={v.seloAzul}>rever limite</span>
                </div>
                <span className={s.sub}>Vendas a prazo travadas nesses clientes</span>
              </li>
            )}
          </ul>
        )}
      </div>

      {vend.temMeta && (ultimoPct !== null || falta > 0) && (
        <div className={s.diaUtil}>
          {ultimoPct !== null && (
            <>
              Último dia útil: {ultimoPct >= 100 ? "bateu" : "fez"} <b>{Math.round(ultimoPct)}%</b> da meta do dia ({reais(r.realizado_ultimo_dia ?? 0)}).{" "}
            </>
          )}
          {falta <= 0
            ? "Meta do mês já batida."
            : restantes === 0
              ? `Faltaram ${reais(falta)} para a meta do mês.`
              : restantes === 1
                ? <>Para fechar o mês precisa de <b>{reais(falta)}</b> no último dia útil.</>
                : <>Para fechar o mês precisa de <b>{reais(falta)}</b> em {restantes} dias úteis ({reais(falta / restantes)} por dia).</>}
        </div>
      )}

      <div className={v.acoes} style={{ marginTop: 0 }}>
        <a className={v.acaoWhats} href={`https://wa.me/?text=${encodeURIComponent(textoWhats)}`} target="_blank" rel="noreferrer">
          <MessageCircle size={16} /> WhatsApp
        </a>
        <button type="button" className={v.acao} onClick={onVerTelas}>
          Ver telas dele <ChevronRight size={16} />
        </button>
      </div>
      <p className={v.dica}>O WhatsApp abre com o resumo pronto; é só escolher o contato do vendedor.</p>
    </section>
  );
}

// ---------------------------------------------------------------- "Ver telas dele": as telas do vendedor, só para olhar
function TelasDele({
  vend,
  ver,
  cli,
  onVer,
  onFicha,
  onVoltar,
}: {
  vend: Vendedor;
  ver: Ver;
  cli: number | null;
  onVer: (ver: Ver) => void;
  onFicha: (codcli: number) => void;
  onVoltar: () => void;
}) {
  function irDaCapa(destino: Destino) {
    if (destino === "meta" || destino === "clientes" || destino === "pedidos" || destino === "titulos" || destino === "fornecedores") onVer(destino);
    else if (destino === "ficha") onVer("clientes");
  }

  return (
    <section className={v.tela}>
      <div className={s.dele}>
        <button type="button" onClick={onVoltar}>
          <ChevronLeft size={16} /> {cli ? "Voltar" : "Raio-x"}
        </button>
        <div>
          <strong>Telas de {vend.nome}</strong>
          <small>Como o vendedor vê · só para olhar</small>
        </div>
      </div>
      {!cli && (
        <div className={v.chips} role="group" aria-label="Telas do vendedor">
          {VER.map((x) => (
            <button key={x.id} type="button" className={x.id === ver ? v.chipAtivo : v.chip} aria-pressed={x.id === ver} onClick={() => onVer(x.id)}>
              {x.rotulo}
            </button>
          ))}
        </div>
      )}
      {cli ? (
        <TelaFicha key={cli} codcli={cli} onVoltar={onVoltar} />
      ) : ver === "meta" ? (
        <TelaMeta key={vend.codusur} codusur={vend.codusur} />
      ) : ver === "clientes" ? (
        <TelaClientes key={vend.codusur} codusur={vend.codusur} onFicha={onFicha} />
      ) : ver === "pedidos" ? (
        <TelaPedidos key={vend.codusur} codusur={vend.codusur} />
      ) : ver === "titulos" ? (
        <TelaTitulos key={vend.codusur} codusur={vend.codusur} onFicha={onFicha} />
      ) : ver === "fornecedores" ? (
        <TelaFornecedores key={vend.codusur} codusur={vend.codusur} quem={vend.nome} />
      ) : (
        <Capa key={vend.codusur} papel="vendedor" nome={vend.nome} codusur={vend.codusur} onIr={irDaCapa} somenteLeitura />
      )}
    </section>
  );
}
