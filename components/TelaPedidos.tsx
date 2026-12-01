"use client";

import { useEffect, useState } from "react";
import { Unlock } from "lucide-react";
import { buscarTudo, dataCurta, doVendedor, hojeISO, plural, reais, reaisCent } from "@/lib/telas";
import { bate, CampoBusca } from "./CampoBusca";
import Esqueleto from "./Esqueleto";
import ModalPedido from "./ModalPedido";
import v from "./vendedor.module.css";
import styles from "./pedidos-venda.module.css";

type Pedido = {
  numped: number;
  codcli: number | null;
  cliente: string | null;
  data: string;
  hora: string | null;
  posicao: string;
  valor: number;
  itens: number;
};
type Cliente = { codcli: number; nome: string; fantasia: string | null; disponivel: number; credito: number };
type Filtro = "abertos" | "bloqueados" | "fechados";

// Caminho do pedido no Winthor
const ETAPAS = ["Enviado", "Liberado", "Montado", "Fechado"];
const ETAPA_DA_POSICAO: Record<string, number> = { P: 0, B: 0, L: 1, M: 2, F: 3 };
const TEXTO: Record<string, string> = {
  B: "Bloqueado: verificar crédito ou condição",
  P: "Pendente: aguardando liberação",
  L: "Liberado, aguardando montagem e faturamento",
  M: "Montado, aguardando faturamento",
  F: "Fechado (faturado)",
};

// codusur: o supervisor vendo os pedidos de um vendedor (só olha: sem "Pedir liberação")
export default function TelaPedidos({ codusur }: { codusur?: number } = {}) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [clientes, setClientes] = useState<Map<number, Cliente>>(new Map());
  const [erro, setErro] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("abertos");
  const [mostrar, setMostrar] = useState(40);
  const [pedindo, setPedindo] = useState<Cliente | null>(null);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    Promise.all([
      buscarTudo<Pedido>("bigo_pedidos", "numped, codcli, cliente, data, hora, posicao, valor, itens", "data", doVendedor(codusur)),
      buscarTudo<Cliente>("bigo_clientes", "codcli, nome, fantasia, disponivel, credito", "codcli", doVendedor(codusur)),
    ])
      .then(([p, c]) => {
        setPedidos(p.map((x) => ({ ...x, valor: Number(x.valor) })));
        setClientes(new Map(c.map((x) => [x.codcli, { ...x, disponivel: Number(x.disponivel), credito: Number(x.credito) }])));
      })
      .catch(() => {
        setErro(true);
        setPedidos([]);
      });
  }, [codusur]);

  if (pedidos === null) {
    return (
      <section className={v.tela}>
        <Esqueleto linhas={1} altura={50} />
        <Esqueleto linhas={2} altura={80} />
        <Esqueleto linhas={3} altura={120} />
      </section>
    );
  }
  if (erro) return <p className={v.erro}>Não foi possível carregar os pedidos agora. Tente de novo em instantes.</p>;

  const mes = hojeISO().slice(0, 7);
  const doMes = pedidos.filter((p) => p.data.startsWith(mes));
  // Em aberto = enviado, liberado, montado ou pendente (ainda não faturado). Bloqueado fica só em "Bloqueados".
  const abertos = doMes.filter((p) => p.posicao !== "F" && p.posicao !== "B");
  const bloqueados = doMes.filter((p) => p.posicao === "B");
  const fechados = doMes.filter((p) => p.posicao === "F");
  const soma = (l: Pedido[]) => l.reduce((s, p) => s + p.valor, 0);
  const nomeMes = new Date().toLocaleDateString("pt-BR", { month: "long" });

  const daLista = filtro === "abertos" ? abertos : filtro === "bloqueados" ? bloqueados : fechados;
  const nomeDe = (p: Pedido) => {
    const c = p.codcli !== null ? clientes.get(p.codcli) : undefined;
    return c?.fantasia ?? c?.nome ?? p.cliente ?? `Cliente ${p.codcli}`;
  };
  // Busca: nome do cliente, código do cliente ou número do pedido
  const achados = daLista.filter((p) => {
    const c = p.codcli !== null ? clientes.get(p.codcli) : undefined;
    return bate(busca, [p.codcli, p.numped], [c?.nome, c?.fantasia, p.cliente]);
  });
  // Do mais novo para o mais antigo
  const ordenados = [...achados].sort((a, b) => `${b.data}${b.hora ?? ""}`.localeCompare(`${a.data}${a.hora ?? ""}`));

  return (
    <section className={v.tela}>
      <div className={v.topo}>
        <h1>Meus pedidos</h1>
        <p>{nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1)} · pedidos de venda do Winthor</p>
      </div>

      <div className={v.grade2}>
        <div className={v.numero}>
          <span>Em aberto</span>
          <strong style={{ color: abertos.length ? "var(--laranja)" : undefined }}>{plural(abertos.length, "pedido", "pedidos")}</strong>
          <small>{reaisCent(soma(abertos))}</small>
        </div>
        <div className={v.numero}>
          <span>Bloqueados</span>
          <strong style={{ color: bloqueados.length ? "var(--perigo)" : undefined }}>{plural(bloqueados.length, "pedido", "pedidos")}</strong>
          <small>{bloqueados.length ? "precisam de ação" : "nenhum parado"}</small>
        </div>
        <div className={v.numero}>
          <span>Fechados no mês</span>
          <strong>{fechados.length}</strong>
          <small>{reais(soma(fechados))}</small>
        </div>
        <div className={v.numero}>
          <span>Enviados no mês</span>
          <strong>{doMes.length}</strong>
          <small>{reais(soma(doMes))}</small>
        </div>
      </div>

      <div className={v.chips} role="group" aria-label="Quais pedidos">
        {(
          [
            ["abertos", "Em aberto"],
            ["bloqueados", "Bloqueados"],
            ["fechados", "Fechados"],
          ] as [Filtro, string][]
        ).map(([f, rotulo]) => (
          <button
            key={f}
            type="button"
            className={f === filtro ? v.chipAtivo : v.chip}
            aria-pressed={f === filtro}
            onClick={() => {
              setFiltro(f);
              setMostrar(40);
            }}
          >
            {rotulo}
          </button>
        ))}
      </div>

      <CampoBusca valor={busca} onMudar={setBusca} texto="Buscar por cliente, código ou nº do pedido" rotulo="Buscar pedido" />

      {ordenados.length === 0 ? (
        <p className={styles.vazio}>
          {busca.trim()
            ? `Nenhum pedido com “${busca.trim()}” em ${filtro === "abertos" ? "Em aberto" : filtro === "bloqueados" ? "Bloqueados" : "Fechados"}.`
            : filtro === "bloqueados"
              ? "Nenhum pedido bloqueado."
              : filtro === "abertos"
                ? "Nenhum pedido em aberto: tudo faturado."
                : "Nenhum pedido fechado neste mês ainda."}
        </p>
      ) : (
        <ul className={styles.lista}>
          {ordenados.slice(0, mostrar).map((p) => {
            const c = p.codcli !== null ? clientes.get(p.codcli) : undefined;
            const nome = nomeDe(p);
            const etapa = ETAPA_DA_POSICAO[p.posicao] ?? 0;
            const bloqueado = p.posicao === "B";
            return (
              <li key={`${p.numped}`} className={bloqueado ? styles.cartaoBloqueado : p.posicao === "F" ? styles.cartaoFechado : styles.cartao}>
                <div className={styles.cabeca}>
                  <span className={styles.nomes}>
                    <strong>{nome}</strong>
                    <small>
                      Pedido {p.numped} · {dataCurta(p.data)}
                      {p.hora ? ` ${p.hora}` : ""} · {plural(p.itens, "item", "itens")}
                    </small>
                  </span>
                  <b className={styles.valor}>{reaisCent(p.valor)}</b>
                </div>
                <ol className={styles.etapas} aria-label={`Etapa: ${ETAPAS[etapa]}`}>
                  {ETAPAS.map((nomeEtapa, i) => {
                    const feita = bloqueado ? i === 0 : i <= etapa;
                    const parouAqui = bloqueado && i === 1;
                    return (
                      <li key={nomeEtapa} className={parouAqui ? styles.etapaBloqueada : feita ? styles.etapaFeita : styles.etapa}>
                        <i />
                        <span>{parouAqui ? "Bloqueado" : nomeEtapa}</span>
                      </li>
                    );
                  })}
                </ol>
                <div className={styles.rodape}>
                  <span className={bloqueado ? styles.textoBloqueado : undefined}>{TEXTO[p.posicao] ?? `Posição ${p.posicao}`}</span>
                  {bloqueado && c && codusur === undefined && (
                    <button type="button" className={v.acao} onClick={() => setPedindo(c)}>
                      <Unlock size={15} /> Pedir liberação
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {ordenados.length > mostrar && (
        <button type="button" className={styles.mais} onClick={() => setMostrar((m) => m + 40)}>
          Mostrar mais {Math.min(40, ordenados.length - mostrar)}
        </button>
      )}

      <p className={v.dica}>
        Caminho do pedido: Enviado → Liberado → Montado → Fechado (faturado). Em aberto = ainda não faturado. Bloqueado = parou no crédito ou no comercial
        (aparece só em Bloqueados).
      </p>

      {pedindo && <ModalPedido cliente={pedindo} onFechar={() => setPedindo(null)} onEnviado={() => setPedindo(null)} />}
    </section>
  );
}
