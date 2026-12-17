"use client";

import { useEffect, useState } from "react";
import { MessageCircle, Unlock } from "lucide-react";
import { quemFala } from "@/lib/empresa";
import { buscarTudo, dataCurta, diasEntre, doVendedor, hojeISO, linkWhatsApp, numero, plural, reais, reaisCent } from "@/lib/telas";
import { bate, CampoBusca } from "./CampoBusca";
import Esqueleto from "./Esqueleto";
import ModalPedido from "./ModalPedido";
import v from "./vendedor.module.css";
import styles from "./titulos.module.css";

type Titulo = {
  codcli: number;
  cliente: string | null;
  duplicata: string | null;
  prestacao: string | null;
  valor: number;
  vencimento: string;
  cobranca: string | null;
  numnota: string | null;
};
type Cliente = {
  codcli: number;
  nome: string;
  fantasia: string | null;
  cidade: string | null;
  telefone: string | null;
  limite: number;
  em_aberto: number;
  credito: number;
  disponivel: number;
  bloqueado: boolean;
};
type Filtro = "vencidos" | "avencer" | "todos";

// codusur: o supervisor vendo os títulos de um vendedor (só olha: sem "Pedir liberação")
export default function TelaTitulos({ onFicha, codusur }: { onFicha: (codcli: number) => void; codusur?: number }) {
  const [titulos, setTitulos] = useState<Titulo[] | null>(null);
  const [clientes, setClientes] = useState<Map<number, Cliente>>(new Map());
  const [erro, setErro] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("vencidos");
  const [pedindo, setPedindo] = useState<Cliente | null>(null);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    Promise.all([
      buscarTudo<Titulo>("bigo_titulos", "codcli, cliente, duplicata, prestacao, valor, vencimento, cobranca, numnota", "vencimento", doVendedor(codusur)),
      buscarTudo<Cliente>(
        "bigo_clientes",
        "codcli, nome, fantasia, cidade, telefone, limite, em_aberto, credito, disponivel, bloqueado",
        "codcli",
        doVendedor(codusur),
      ),
    ])
      .then(([t, c]) => {
        setTitulos(t.map((x) => ({ ...x, valor: Number(x.valor) })));
        setClientes(
          new Map(
            c.map((x) => [
              x.codcli,
              { ...x, limite: Number(x.limite), em_aberto: Number(x.em_aberto), credito: Number(x.credito), disponivel: Number(x.disponivel) },
            ]),
          ),
        );
      })
      .catch(() => {
        setErro(true);
        setTitulos([]);
      });
  }, [codusur]);

  if (titulos === null) {
    return (
      <section className={v.tela}>
        <Esqueleto linhas={1} altura={50} />
        <Esqueleto linhas={2} altura={80} />
        <Esqueleto linhas={3} altura={140} />
      </section>
    );
  }
  if (erro) return <p className={v.erro}>Não foi possível carregar os títulos agora. Tente de novo em instantes.</p>;

  const hoje = hojeISO();
  const vencidos = titulos.filter((t) => t.vencimento < hoje);
  const em7 = titulos.filter((t) => t.vencimento >= hoje && diasEntre(hoje, t.vencimento) <= 7);
  const soma = (l: Titulo[]) => l.reduce((s, t) => s + t.valor, 0);
  const clientesDe = (l: Titulo[]) => new Set(l.map((t) => t.codcli)).size;
  const bloqueados = [...clientes.values()].filter((c) => c.bloqueado);

  const daLista = filtro === "vencidos" ? vencidos : filtro === "avencer" ? titulos.filter((t) => t.vencimento >= hoje) : titulos;
  // Agrupa por cliente; quem tem mais vencido aparece primeiro
  const grupos = new Map<number, Titulo[]>();
  for (const t of daLista) grupos.set(t.codcli, [...(grupos.get(t.codcli) ?? []), t]);
  const lista = [...grupos.entries()]
    .filter(([codcli, ts]) => {
      const c = clientes.get(codcli);
      return bate(busca, [codcli], [c?.nome, c?.fantasia, c?.cidade, ts[0]?.cliente]);
    })
    .map(([codcli, ts]) => ({ codcli, ts, vencido: soma(ts.filter((t) => t.vencimento < hoje)), total: soma(ts) }))
    .sort((a, b) => b.vencido - a.vencido || b.total - a.total);

  function mensagemCobranca(nome: string, ts: Titulo[]): string {
    const linhas = ts
      .filter((t) => t.vencimento < hoje)
      .map((t) => `• NF ${t.numnota ?? t.duplicata ?? "-"}: ${reaisCent(t.valor)}, venceu em ${dataCurta(t.vencimento)}`);
    return [`Olá, ${nome}! Aqui é da ${quemFala()}.`, "Consta em aberto:", ...linhas, "Pode verificar o pagamento? Obrigado!"].join("\n");
  }

  return (
    <section className={v.tela}>
      <div className={v.topo}>
        <h1>Títulos em aberto</h1>
        <p>Sua carteira</p>
      </div>

      <div className={v.grade2}>
        <div className={v.numero}>
          <span>Total em aberto</span>
          <strong>{reais(soma(titulos))}</strong>
          <small>
            {plural(titulos.length, "título", "títulos")} · {plural(clientesDe(titulos), "cliente", "clientes")}
          </small>
        </div>
        <div className={v.numero}>
          <span>Vencido</span>
          <strong style={{ color: vencidos.length ? "var(--perigo)" : undefined }}>{reais(soma(vencidos))}</strong>
          <small>
            {plural(vencidos.length, "título", "títulos")} · {plural(clientesDe(vencidos), "cliente", "clientes")}
          </small>
        </div>
        <div className={v.numero}>
          <span>Vence em 7 dias</span>
          <strong style={{ color: em7.length ? "var(--laranja)" : undefined }}>{reais(soma(em7))}</strong>
          <small>{plural(em7.length, "título", "títulos")}</small>
        </div>
        <div className={v.numero}>
          <span>Crédito bloqueado</span>
          <strong>{plural(bloqueados.length, "cliente", "clientes")}</strong>
          <small>pedir liberação</small>
        </div>
      </div>

      <div className={v.chips} role="group" aria-label="Quais títulos">
        {(
          [
            ["vencidos", "Vencidos"],
            ["avencer", "A vencer"],
            ["todos", "Todos"],
          ] as [Filtro, string][]
        ).map(([f, rotulo]) => (
          <button key={f} type="button" className={f === filtro ? v.chipAtivo : v.chip} aria-pressed={f === filtro} onClick={() => setFiltro(f)}>
            {rotulo}
          </button>
        ))}
      </div>

      <CampoBusca valor={busca} onMudar={setBusca} texto="Buscar por nome, código ou cidade" rotulo="Buscar cliente nos títulos" />

      {lista.length === 0 ? (
        <p className={styles.vazio}>
          {busca.trim()
            ? `Nenhum cliente com “${busca.trim()}” aqui.`
            : filtro === "vencidos"
              ? "Nenhum título vencido. Carteira em dia!"
              : "Nenhum título aqui."}
        </p>
      ) : (
        <ul className={styles.lista}>
          {lista.map(({ codcli, ts, vencido }) => {
            const c = clientes.get(codcli);
            const nome = c?.fantasia ?? c?.nome ?? ts[0].cliente ?? `Cliente ${codcli}`;
            const whats = linkWhatsApp(c?.telefone ?? null, vencido > 0 ? mensagemCobranca(nome, ts) : undefined);
            const atrasoMax = Math.max(0, ...ts.filter((t) => t.vencimento < hoje).map((t) => diasEntre(t.vencimento, hoje)));
            return (
              <li key={codcli} className={vencido > 0 ? (atrasoMax > 90 ? styles.cartaoGrave : styles.cartaoVencido) : styles.cartao}>
                <button type="button" className={styles.cabeca} onClick={() => onFicha(codcli)}>
                  <span className={styles.nomes}>
                    <strong>{nome}</strong>
                    <small>
                      Cód. {codcli}
                      {c?.cidade ? ` · ${c.cidade}` : ""}
                    </small>
                  </span>
                  {vencido > 0 ? <span className={v.seloVermelho}>{reais(vencido)} vencido</span> : <span className={v.seloAzul}>a vencer</span>}
                </button>
                <ul className={styles.titulos}>
                  {ts.map((t, i) => {
                    const atraso = diasEntre(t.vencimento, hoje);
                    return (
                      <li key={`${t.duplicata}-${t.prestacao}-${i}`}>
                        <div>
                          <b>
                            Título {t.duplicata ?? "-"}
                            {t.prestacao ? `-${t.prestacao}` : ""}
                            {t.numnota ? ` · NF ${t.numnota}` : ""}
                          </b>
                          <small>
                            {atraso > 0 ? "Venceu" : "Vence"} {dataCurta(t.vencimento)}
                            {t.cobranca ? ` · ${t.cobranca.toLowerCase()}` : ""}
                          </small>
                        </div>
                        <div className={styles.direita}>
                          <b>{reaisCent(t.valor)}</b>
                          <span className={atraso > 90 ? v.seloVermelho : atraso > 0 ? v.seloLaranja : atraso === 0 ? v.seloLaranja : v.selo}>
                            {atraso > 0
                              ? `${atraso} ${atraso === 1 ? "dia" : "dias"}`
                              : atraso === 0
                                ? "hoje"
                                : `em ${-atraso} ${atraso === -1 ? "dia" : "dias"}`}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {c && (
                  <div className={styles.rodape}>
                    <span>
                      Limite {reais(c.limite)} · em aberto {reais(c.em_aberto)}
                    </span>
                    {c.bloqueado && <span className={v.seloVermelho}>crédito bloqueado</span>}
                  </div>
                )}
                <div className={v.acoes}>
                  <a className={v.acaoWhats} href={whats ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!whats}>
                    <MessageCircle size={16} /> Cobrar no WhatsApp
                  </a>
                  {c && codusur === undefined && (
                    <button type="button" className={v.acao} onClick={() => setPedindo(c)}>
                      <Unlock size={16} /> Pedir liberação
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className={v.dica}>
        {numero(titulos.length)} títulos sem pagamento no Winthor. Vencido = vencimento antes de hoje. Vermelho forte = mais de 90 dias de atraso.
      </p>

      {pedindo && <ModalPedido cliente={pedindo} onFechar={() => setPedindo(null)} onEnviado={() => setPedindo(null)} />}
    </section>
  );
}
