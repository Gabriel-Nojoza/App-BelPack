"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Clock,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { moeda, normalizar } from "@/lib/formato";
import Esqueleto from "./Esqueleto";
import ModalPedido from "./ModalPedido";
import tela from "./tela.module.css";
import styles from "./carteira.module.css";

type Cliente = {
  codcli: number;
  nome: string;
  fantasia: string | null;
  limite: number;
  em_aberto: number;
  credito: number;
  disponivel: number;
  ultima_compra: string | null; // "2026-11-15" ou null (nunca comprou)
  atualizado_em: string; // hora da atualização do Power BI de onde veio o saldo
};

// "2026-11-27T19:33:41+00:00" -> "27/11 às 16:33" (horário de Fortaleza)
function quando(iso: string): string {
  const d = new Date(iso);
  const opcoes = { timeZone: "America/Fortaleza" } as const;
  const dia = d.toLocaleDateString("pt-BR", { ...opcoes, day: "2-digit", month: "2-digit" });
  const hora = d.toLocaleTimeString("pt-BR", { ...opcoes, hour: "2-digit", minute: "2-digit" });
  return `${dia} às ${hora}`;
}

// Qual lista está aberta: a carteira toda ou uma das telas de "sem comprar".
type Lista = "todos" | "ativos" | "inativos";

const LIMITE_DIAS = 90;
// Faixas da tela "Mais de X dias sem comprar"
export const FAIXAS_DIAS = [20, 30, 60, 90] as const;

// Textos das telas de "sem comprar". "quem" é "você" (vendedor) ou o nome do vendedor (supervisor).
function textosDaLista(lista: Exclude<Lista, "todos">, dias: number, quem: string) {
  if (lista === "ativos") {
    return {
      titulo: "Até 90 dias sem comprar",
      dica: `Clientes que compraram com ${quem} nos últimos 90 dias. Os que estão há mais tempo sem comprar aparecem primeiro.`,
      vazio: `Nenhum cliente comprou com ${quem} nos últimos 90 dias.`,
    };
  }
  return {
    titulo: `Mais de ${dias} dias sem comprar`,
    dica: "Clientes para recuperar. Os que pararam há menos tempo aparecem primeiro; os sem data de compra ficam no fim.",
    vazio: `Nenhum cliente há mais de ${dias} dias sem comprar com ${quem}.`,
  };
}

// Quantos dias desde a última compra (null = nunca comprou).
// A data vem do banco como "AAAA-MM-DD"; comparamos só o dia, sem a hora.
function diasSemComprar(c: Cliente): number | null {
  if (!c.ultima_compra) return null;
  const [ano, mes, dia] = c.ultima_compra.split("-").map(Number);
  const compra = new Date(ano, mes - 1, dia);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((hoje.getTime() - compra.getTime()) / 86_400_000));
}

// Comprou nos últimos "limite" dias? Quem nunca comprou conta como "não".
function comprouEm(c: Cliente, limite: number): boolean {
  const dias = diasSemComprar(c);
  return dias !== null && dias <= limite;
}

// Ativo = comprou nos últimos 90 dias.
function ehAtivo(c: Cliente): boolean {
  return comprouEm(c, LIMITE_DIAS);
}

function textoCompra(c: Cliente, quem: string): string {
  const dias = diasSemComprar(c);
  // Sem data: não comprou com o vendedor no período que o Power BI guarda (~90 dias)
  // ou nunca comprou. Não dá para saber a data exata, então não inventamos.
  if (dias === null) return `Sem compra com ${quem} há +90 dias`;
  if (dias === 0) return "Comprou hoje";
  if (dias === 1) return "Comprou ontem";
  return `Há ${dias} dias sem comprar`;
}

// Lê a lista aberta pelo endereço (?lista=inativos&dias=30), para o "voltar" do celular funcionar.
function listaDoEndereco(): { lista: Lista; dias: number } {
  const busca = new URLSearchParams(window.location.search);
  const valor = busca.get("lista");
  const dias = Number(busca.get("dias"));
  return {
    lista: valor === "ativos" || valor === "inativos" ? valor : "todos",
    dias: (FAIXAS_DIAS as readonly number[]).includes(dias) ? dias : LIMITE_DIAS,
  };
}

// Monta o endereço mantendo o que já estava nele (ex.: ?rca=345 do supervisor).
function enderecoCom(mudancas: Record<string, string | null>): string {
  const busca = new URLSearchParams(window.location.search);
  for (const [chave, valor] of Object.entries(mudancas)) {
    if (valor === null) busca.delete(chave);
    else busca.set(chave, valor);
  }
  const texto = busca.toString();
  return texto ? `?${texto}` : window.location.pathname;
}

// O banco devolve no máximo 1.000 linhas por vez: busca de 1.000 em 1.000.
async function carregarTodos(codusur: number | undefined): Promise<Cliente[]> {
  const todos: Cliente[] = [];
  for (let inicio = 0; ; inicio += 1000) {
    let consulta = supabase
      .from("bigo_clientes")
      .select("codcli, nome, fantasia, limite, em_aberto, credito, disponivel, ultima_compra, atualizado_em")
      .order("fantasia")
      .order("codcli")
      .range(inicio, inicio + 999);
    if (codusur !== undefined) consulta = consulta.eq("codusur", codusur);
    const { data, error } = await consulta;
    if (error) throw error;
    todos.push(...(data ?? []));
    if (!data || data.length < 1000) return todos;
  }
}

// Quanto do limite já está usado (0 a 100%).
function percentualUsado(c: Cliente): number {
  return c.limite > 0 ? Math.min(100, Math.round((c.em_aberto / c.limite) * 100)) : 100;
}

// Situação do crédito: estourado (passou do limite), atenção (90% ou mais) ou livre.
function situacao(c: Cliente) {
  if (c.disponivel < 0) return { texto: "Acima do limite", cor: "var(--perigo)", fundo: "var(--perigo-claro)" };
  if (percentualUsado(c) >= 90) return { texto: "Perto do limite", cor: "var(--laranja)", fundo: "var(--laranja-claro)" };
  return { texto: "Com saldo", cor: "var(--verde)", fundo: "var(--verde-claro)" };
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase();
}

type Props = {
  // Só para o supervisor: a carteira de qual vendedor mostrar (só para olhar, sem "Pedir").
  // Sem isso, é a carteira de quem está logado (o vendedor).
  vendedor?: { codusur: number; nome: string };
  onVoltarEquipe?: () => void;
  titulo?: string;
  subtitulo?: string;
};

export default function Carteira({ vendedor, onVoltarEquipe, titulo = "Clientes", subtitulo = "Toda a sua carteira" }: Props) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [lista, setLista] = useState<Lista>("todos");
  const [dias, setDias] = useState<number>(LIMITE_DIAS);
  // Linha aberta mostrando os detalhes (null = nenhuma).
  const [aberto, setAberto] = useState<number | null>(null);
  // Cliente com a janela de pedido aberta (null = janela fechada).
  const [pedindo, setPedindo] = useState<Cliente | null>(null);

  const soOlhar = vendedor !== undefined;
  const primeiroNome = vendedor?.nome.split(/\s+/)[0] ?? "";
  const quem = soOlhar ? primeiroNome : "você";

  useEffect(() => {
    async function carregar() {
      // Vendedor: não precisa filtrar, a segurança do banco (RLS) já devolve só a carteira dele.
      // Supervisor: o banco devolve a equipe toda, então filtramos o vendedor escolhido.
      try {
        setClientes(await carregarTodos(vendedor?.codusur));
      } catch {
        setErro("Não foi possível carregar os clientes. Recarregue a página para tentar de novo.");
      }
      setCarregando(false);
    }

    carregar();
  }, [vendedor?.codusur]);

  // Abre na lista que está no endereço e acompanha o botão "voltar" do navegador/celular.
  useEffect(() => {
    const sincronizar = () => {
      const doEndereco = listaDoEndereco();
      setLista(doEndereco.lista);
      setDias(doEndereco.dias);
      setBusca("");
      setAberto(null);
    };
    sincronizar();
    window.addEventListener("popstate", sincronizar);
    return () => window.removeEventListener("popstate", sincronizar);
  }, []);

  function abrirLista(nova: Exclude<Lista, "todos">) {
    window.history.pushState(null, "", enderecoCom({ lista: nova, dias: nova === "inativos" ? String(LIMITE_DIAS) : null }));
    setLista(nova);
    setDias(LIMITE_DIAS);
    setBusca("");
    setAberto(null);
    window.scrollTo({ top: 0 });
  }

  // Troca a faixa (20/30/60/90) sem criar mais um passo no "voltar".
  function trocarDias(novo: number) {
    window.history.replaceState(null, "", enderecoCom({ dias: String(novo) }));
    setDias(novo);
    setAberto(null);
  }

  function voltar() {
    // Volta uma página no histórico: o "popstate" acima devolve para a carteira toda.
    window.history.back();
  }

  const ativos = clientes.filter(ehAtivo);
  const inativos = clientes.filter((c) => !ehAtivo(c));
  const semComprar = clientes.filter((c) => !comprouEm(c, dias));

  // Ordem das telas de "sem comprar": quem precisa de atenção primeiro.
  //   Ativos:   mais dias sem comprar primeiro (perto de virar inativo).
  //   Inativos: menos dias primeiro (mais fácil de recuperar); "nunca comprou" no fim.
  let base = clientes;
  if (lista === "ativos") {
    base = [...ativos].sort((a, b) => (diasSemComprar(b) ?? 0) - (diasSemComprar(a) ?? 0));
  } else if (lista === "inativos") {
    base = [...semComprar].sort((a, b) => (diasSemComprar(a) ?? Infinity) - (diasSemComprar(b) ?? Infinity));
  }

  const termo = normalizar(busca);
  const filtrados =
    termo === ""
      ? base
      : base.filter(
          (c) =>
            String(c.codcli).includes(termo) ||
            normalizar(c.nome).includes(termo) ||
            normalizar(c.fantasia ?? "").includes(termo),
        );

  // Números do resumo (sempre dos clientes da tela).
  const noLimite = filtrados.filter((c) => c.disponivel < 0 || percentualUsado(c) >= 90).length;
  const totalDisponivel = filtrados.reduce((soma, c) => soma + Math.max(0, c.disponivel), 0);

  const textos = lista === "todos" ? null : textosDaLista(lista, dias, quem);

  // A atualização mais recente entre os clientes (todos vêm da mesma cópia do Power BI).
  const atualizacao = clientes.reduce<string | null>(
    (maior, c) => (maior === null || c.atualizado_em > maior ? c.atualizado_em : maior),
    null,
  );

  return (
    <section>
      {textos ? (
        <div className={styles.topoLista}>
          <button type="button" className={styles.voltar} onClick={voltar}>
            <ArrowLeft size={18} />
            {soOlhar ? primeiroNome : "Clientes"}
          </button>
          <div className={tela.cabecalho}>
            <div>
              <h1>{textos.titulo}</h1>
              <p>
                {soOlhar && <>{vendedor.nome} · </>}
                {textos.dica}
              </p>
            </div>
          </div>
          {lista === "inativos" && (
            <div className={styles.faixas} role="group" aria-label="Dias sem comprar">
              {FAIXAS_DIAS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={d === dias ? styles.faixaAtiva : styles.faixa}
                  aria-pressed={d === dias}
                  onClick={() => trocarDias(d)}
                >
                  +{d} dias
                </button>
              ))}
            </div>
          )}
        </div>
      ) : soOlhar ? (
        <div className={styles.topoLista}>
          {onVoltarEquipe && (
            <button type="button" className={styles.voltar} onClick={onVoltarEquipe}>
              <ArrowLeft size={18} />
              Equipe
            </button>
          )}
          <div className={tela.cabecalho}>
            <div>
              <h1>{vendedor.nome}</h1>
              <p>
                RCA {vendedor.codusur} · carteira do vendedor
                {atualizacao && <> · saldos de {quando(atualizacao)}</>}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className={tela.cabecalho}>
          <div>
            <h1>{titulo}</h1>
            <p>
              {subtitulo}
              {atualizacao && <> · saldos de {quando(atualizacao)}</>}
            </p>
          </div>
        </div>
      )}

      <div className={tela.kpis3}>
        <div className={tela.kpi}>
          <span className={tela.kpiIcone} style={{ background: "var(--azul-claro)", color: "var(--azul)" }}>
            <Users size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : filtrados.length}</strong>
            <span>{filtrados.length === 1 ? "cliente" : "clientes"}</span>
          </span>
        </div>
        <div className={tela.kpi}>
          <span className={tela.kpiIcone} style={{ background: "var(--laranja-claro)", color: "var(--laranja)" }}>
            <AlertTriangle size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : noLimite}</strong>
            <span>perto ou acima do limite</span>
          </span>
        </div>
        <div className={`${tela.kpi} ${tela.kpiLargo}`}>
          <span className={tela.kpiIcone} style={{ background: "var(--verde-claro)", color: "var(--verde)" }}>
            <Wallet size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : moeda(totalDisponivel)}</strong>
            <span>disponível para vender</span>
          </span>
        </div>
      </div>

      {/* Só na carteira toda: os dois cartões que abrem as telas de "sem comprar" */}
      {lista === "todos" && (
        <div className={styles.atalhos}>
          <button type="button" className={styles.atalho} onClick={() => abrirLista("ativos")}>
            <span className={styles.atalhoIcone} style={{ background: "var(--verde-claro)", color: "var(--verde)" }}>
              <ShoppingCart size={20} />
            </span>
            <span className={styles.atalhoTexto}>
              <strong>Até 90 dias sem comprar</strong>
              <small>{carregando ? "Carregando..." : `${ativos.length} ${ativos.length === 1 ? "cliente" : "clientes"}`}</small>
            </span>
            <ChevronRight size={20} className={styles.atalhoSeta} />
          </button>
          <button type="button" className={styles.atalho} onClick={() => abrirLista("inativos")}>
            <span className={styles.atalhoIcone} style={{ background: "var(--perigo-claro)", color: "var(--perigo)" }}>
              <Clock size={20} />
            </span>
            <span className={styles.atalhoTexto}>
              <strong>Mais de 90 dias sem comprar</strong>
              <small>{carregando ? "Carregando..." : `${inativos.length} ${inativos.length === 1 ? "cliente" : "clientes"}`}</small>
            </span>
            <ChevronRight size={20} className={styles.atalhoSeta} />
          </button>
        </div>
      )}

      <label className={styles.busca}>
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          placeholder="Buscar por nome ou código"
          aria-label="Buscar cliente"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </label>

      {carregando ? (
        <Esqueleto linhas={4} />
      ) : erro ? (
        <p className={tela.erroCarregar}>{erro}</p>
      ) : filtrados.length === 0 ? (
        <div className={tela.vazio}>
          <Users size={28} />
          <strong>{termo !== "" ? "Nenhum cliente encontrado" : "Lista vazia"}</strong>
          <span>
            {termo !== ""
              ? "Confira o nome ou o código."
              : (textos?.vazio ?? (soOlhar ? "Este vendedor não tem clientes." : "Você ainda não tem clientes."))}
          </span>
        </div>
      ) : (
        <ul className={styles.lista}>
          {filtrados.map((c) => {
            const s = situacao(c);
            const estaAberto = aberto === c.codcli;
            const nome = c.fantasia ?? c.nome;
            const inativo = !comprouEm(c, lista === "inativos" ? dias : LIMITE_DIAS);

            return (
              <li key={c.codcli} className={styles.item}>
                <div className={styles.linha}>
                  {/* Tocar na linha abre/fecha os detalhes */}
                  <button
                    type="button"
                    className={styles.cliente}
                    aria-expanded={estaAberto}
                    onClick={() => setAberto(estaAberto ? null : c.codcli)}
                  >
                    <span className={styles.avatar} style={{ background: s.fundo, color: s.cor }}>
                      {iniciais(nome)}
                    </span>
                    <span className={styles.nomes}>
                      <strong>{nome}</strong>
                      <small>
                        Cód. {c.codcli} ·{" "}
                        <span className={inativo ? styles.compraAtrasada : undefined}>{textoCompra(c, quem)}</span>
                      </small>
                    </span>
                    <span className={styles.valores}>
                      <strong style={{ color: s.cor }}>{moeda(c.disponivel)}</strong>
                      <small>{s.texto}</small>
                    </span>
                    <ChevronDown size={18} className={estaAberto ? styles.setaAberta : styles.seta} />
                  </button>

                  {!soOlhar && (
                    <button
                      type="button"
                      className={styles.pedirMini}
                      aria-label={`Pedir crédito para ${nome}`}
                      onClick={() => setPedindo(c)}
                    >
                      <Plus size={18} />
                      <span>Pedir</span>
                    </button>
                  )}
                </div>

                {estaAberto && (
                  <div className={styles.detalhes}>
                    <p className={styles.razao}>{c.nome}</p>
                    <dl className={styles.numeros}>
                      <div>
                        <dt>Limite</dt>
                        <dd>{moeda(c.limite)}</dd>
                      </div>
                      <div>
                        <dt>Em aberto</dt>
                        <dd>{moeda(c.em_aberto)}</dd>
                      </div>
                      <div>
                        <dt>Crédito</dt>
                        <dd>{moeda(c.credito)}</dd>
                      </div>
                      <div>
                        <dt>Limite usado</dt>
                        <dd>{percentualUsado(c)}%</dd>
                      </div>
                    </dl>
                    <div className={styles.trilho} aria-hidden="true">
                      <div className={styles.uso} style={{ width: `${percentualUsado(c)}%`, background: s.cor }} />
                    </div>
                    {!soOlhar && (
                      <button type="button" className={styles.pedir} onClick={() => setPedindo(c)}>
                        <Send size={17} />
                        Pedir crédito para {nome}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {pedindo && <ModalPedido cliente={pedindo} onFechar={() => setPedindo(null)} onEnviado={() => setPedindo(null)} />}
    </section>
  );
}
