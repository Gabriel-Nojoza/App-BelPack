"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, MapPin, MessageCircle, Phone } from "lucide-react";
import { quemFala } from "@/lib/empresa";
import { supabase } from "@/lib/supabase";
import { dataCurta, diasEntre, hojeISO, linkLigar, linkMapa, linkWhatsApp, mesCurto, plural, reais } from "@/lib/telas";
import Esqueleto from "./Esqueleto";
import v from "./vendedor.module.css";
import styles from "./ficha.module.css";

type Cliente = {
  codcli: number;
  nome: string;
  fantasia: string | null;
  cidade: string | null;
  telefone: string | null;
  ultima_compra: string | null;
  media_mensal: number;
  limite: number;
  em_aberto: number;
  disponivel: number;
  bloqueado: boolean;
};
type Pedido = { numped: number; data: string; valor: number };
type Produto = { codprod: number; descricao: string | null; valor: number; ultima: string | null };
type Titulo = { valor: number; vencimento: string };

const COR_BARRA = "#1f4fd1";
const COR_MEDIA = "#64748b";

export default function TelaFicha({ codcli, onVoltar }: { codcli: number; onVoltar: () => void }) {
  const [dados, setDados] = useState<{ c: Cliente; pedidos: Pedido[]; produtos: Produto[]; titulos: Titulo[] } | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase
        .from("bigo_clientes")
        .select("codcli, nome, fantasia, cidade, telefone, ultima_compra, media_mensal, limite, em_aberto, disponivel, bloqueado")
        .eq("codcli", codcli)
        .maybeSingle(),
      supabase.from("bigo_pedidos").select("numped, data, valor").eq("codcli", codcli).order("data"),
      supabase.from("bigo_produtos_parados").select("codprod, descricao, valor, ultima").eq("codcli", codcli).order("valor", { ascending: false }),
      supabase.from("bigo_titulos").select("valor, vencimento").eq("codcli", codcli),
    ]).then(([c, p, pr, t]) => {
      if (c.error || !c.data) {
        setErro(true);
        return;
      }
      const n = (x: unknown) => Number(x ?? 0);
      setDados({
        c: { ...c.data, media_mensal: n(c.data.media_mensal), limite: n(c.data.limite), em_aberto: n(c.data.em_aberto), disponivel: n(c.data.disponivel) },
        pedidos: (p.data ?? []).map((x) => ({ ...x, valor: n(x.valor) })),
        produtos: (pr.data ?? []).map((x) => ({ ...x, valor: n(x.valor) })),
        titulos: (t.data ?? []).map((x) => ({ ...x, valor: n(x.valor) })),
      });
    });
  }, [codcli]);

  const voltar = (
    <button type="button" className={v.voltar} onClick={onVoltar}>
      <ArrowLeft size={18} /> Voltar
    </button>
  );

  if (erro) {
    return (
      <section className={v.tela}>
        {voltar}
        <p className={v.erro}>Não foi possível abrir a ficha deste cliente.</p>
      </section>
    );
  }
  if (!dados) {
    return (
      <section className={v.tela}>
        {voltar}
        <Esqueleto linhas={1} altura={90} />
        <Esqueleto linhas={2} altura={80} />
        <Esqueleto linhas={1} altura={160} />
      </section>
    );
  }

  const { c, pedidos, produtos, titulos } = dados;
  const hoje = hojeISO();
  const nome = c.fantasia ?? c.nome;
  const diasSem = c.ultima_compra ? diasEntre(c.ultima_compra, hoje) : null;
  const vencido = titulos.filter((t) => t.vencimento < hoje).reduce((s, t) => s + t.valor, 0);
  const qtdVencidos = titulos.filter((t) => t.vencimento < hoje).length;

  // Compras por mês (os meses que o Power BI guarda, até 6)
  const porMes = new Map<string, number>();
  for (const p of pedidos) porMes.set(p.data.slice(0, 7), (porMes.get(p.data.slice(0, 7)) ?? 0) + p.valor);
  const meses: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 - i, 1);
    meses.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  const datas = pedidos.map((p) => p.data).sort();
  const primeiroMes = datas[0]?.slice(0, 7);
  const mesesComDado = meses.filter((m) => porMes.has(m) || (primeiroMes !== undefined && m >= primeiroMes));

  // Frequência: de quanto em quanto tempo ele compra
  const primeira = datas[0];
  const intervalo = pedidos.length > 1 && primeira ? diasEntre(primeira, hoje) / pedidos.length : null;
  const frequencia =
    intervalo === null
      ? pedidos.length === 1
        ? "1 pedido no período"
        : "sem pedidos no período"
      : intervalo >= 14
        ? `a cada ${Math.round(intervalo / 7)} semanas`
        : `a cada ${Math.max(1, Math.round(intervalo))} dias`;

  const whats = linkWhatsApp(c.telefone, `Olá! Aqui é da ${quemFala()}.`);
  const ligar = linkLigar(c.telefone);

  return (
    <section className={v.tela}>
      {voltar}

      <div className={styles.cabeca}>
        <span className={styles.avatar}>{nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}</span>
        <div className={styles.nomes}>
          <h1>{nome}</h1>
          <p>
            Cód. {c.codcli}
            {c.cidade ? ` · ${c.cidade}` : ""}
          </p>
          <div className={styles.selos}>
            {diasSem === null ? (
              <span className={v.seloVermelho}>Sem compra há +90 dias</span>
            ) : diasSem > 30 ? (
              <span className={diasSem > 60 ? v.seloVermelho : v.seloLaranja}>Sem compra há {diasSem} dias</span>
            ) : (
              <span className={v.seloVerde}>Comprou há {diasSem} {diasSem === 1 ? "dia" : "dias"}</span>
            )}
            {qtdVencidos > 0 ? (
              <span className={v.seloVermelho}>{plural(qtdVencidos, "título vencido", "títulos vencidos")}</span>
            ) : (
              <span className={v.seloVerde}>Sem títulos vencidos</span>
            )}
            {c.bloqueado ? <span className={v.seloVermelho}>Crédito bloqueado</span> : <span className={v.seloVerde}>Crédito liberado</span>}
          </div>
        </div>
      </div>

      <div className={v.grade2}>
        <div className={v.numero}>
          <span>Compra média/mês</span>
          <strong>{c.media_mensal > 0 ? reais(c.media_mensal) : "–"}</strong>
          <small>meses completos do Power BI</small>
        </div>
        <div className={v.numero}>
          <span>Frequência</span>
          <strong>{frequencia}</strong>
          <small>
            {plural(pedidos.length, "pedido", "pedidos")}
            {c.ultima_compra ? ` · última ${dataCurta(c.ultima_compra)}` : ""}
          </small>
        </div>
        <div className={v.numero}>
          <span>Limite livre</span>
          <strong style={{ color: c.disponivel > 0 ? "var(--verde)" : "var(--perigo)" }}>{reais(c.disponivel)}</strong>
          <small>{c.disponivel > 0 && !c.bloqueado ? "pode vender a prazo" : "sem limite para prazo"}</small>
        </div>
        <div className={v.numero}>
          <span>Em aberto</span>
          <strong>{reais(c.em_aberto)}</strong>
          <small style={{ color: vencido > 0 ? "var(--perigo)" : undefined }}>{vencido > 0 ? `${reais(vencido)} vencido` : "nada vencido"}</small>
        </div>
      </div>

      <ComprasPorMes meses={mesesComDado.length ? mesesComDado : meses} porMes={porMes} media={c.media_mensal} />

      <div className={v.cartao}>
        <div className={v.cartaoTopo}>
          <h2>Parou de comprar</h2>
          <span className={v.dica}>sugestão de pedido</span>
        </div>
        {produtos.length === 0 ? (
          <p className={v.dica}>Nenhum produto parado: ele continua comprando o que costumava.</p>
        ) : (
          <ul className={styles.produtos}>
            {produtos.map((p) => (
              <li key={p.codprod}>
                <div>
                  <b>{p.descricao ?? `Produto ${p.codprod}`}</b>
                  <small>{reais(p.valor)} nos últimos meses</small>
                </div>
                <span className={p.ultima && diasEntre(p.ultima, hoje) > 60 ? v.seloVermelho : v.seloLaranja}>desde {dataCurta(p.ultima)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={v.acoes}>
        <a className={v.acaoWhats} href={whats ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!whats}>
          <MessageCircle size={16} /> WhatsApp
        </a>
        <a className={v.acao} href={ligar ?? undefined} aria-disabled={!ligar}>
          <Phone size={16} /> Ligar
        </a>
        <a className={v.acao} href={linkMapa(nome, c.cidade)} target="_blank" rel="noreferrer">
          <MapPin size={16} /> Rota no mapa
        </a>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- compras por mês (barras)
function ComprasPorMes({ meses, porMes, media }: { meses: string[]; porMes: Map<string, number>; media: number }) {
  const L = 340, A = 150, base = 120, topo = 18;
  const valores = meses.map((m) => porMes.get(m) ?? 0);
  const max = Math.max(media * 1.2, ...valores, 1);
  const y = (val: number) => base - (val / max) * (base - topo);
  const passo = L / meses.length;
  const larg = Math.min(44, passo - 12);
  // "Parou de comprar": comprava antes e zerou nos últimos meses
  const iUltimaCompra = valores.reduce((u, val, i) => (val > 0 ? i : u), -1);
  const parou = iUltimaCompra >= 0 && iUltimaCompra < valores.length - 1;

  return (
    <div className={v.cartao}>
      <div className={v.cartaoTopo}>
        <h2>Compras por mês</h2>
        {media > 0 && <span className={v.dica}>┄ média {reais(media)}</span>}
      </div>
      <svg viewBox={`0 0 ${L} ${A}`} className={styles.grafico} role="img" aria-label="Compras por mês">
        {valores.map((val, i) => {
          const x = i * passo + (passo - larg) / 2;
          const h = Math.max(val > 0 ? 2 : 0, base - y(val));
          const r = Math.min(4, h);
          return (
            <g key={meses[i]}>
              {h > 0 && (
                <path d={`M${x},${base} v${-(h - r)} q0,-${r} ${r},-${r} h${larg - 2 * r} q${r},0 ${r},${r} v${h - r} z`} fill={COR_BARRA}>
                  <title>{`${mesCurto(meses[i])}: ${reais(val)}`}</title>
                </path>
              )}
              {val > 0 && (
                <text x={x + larg / 2} y={y(val) - 4} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--texto-medio)">
                  {val >= 1000 ? `${(val / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : Math.round(val)}
                </text>
              )}
              {val === 0 && i > iUltimaCompra && parou && (
                <text x={x + larg / 2} y={base - 4} textAnchor="middle" fontSize="8" fontWeight="700" fill="var(--perigo)">
                  zero
                </text>
              )}
              <text x={x + larg / 2} y={A - 14} textAnchor="middle" fontSize="9" fill="var(--texto-fraco)">
                {mesCurto(meses[i])}
              </text>
            </g>
          );
        })}
        {media > 0 && <line x1="0" x2={L} y1={y(media)} y2={y(media)} stroke={COR_MEDIA} strokeWidth="1.5" strokeDasharray="4 3" />}
        <line x1="0" x2={L} y1={base} y2={base} stroke="var(--borda-forte)" strokeWidth="1" />
      </svg>
      {parou && <p className={styles.parou}>Parou de comprar depois de {mesCurto(meses[iUltimaCompra])}.</p>}
    </div>
  );
}
