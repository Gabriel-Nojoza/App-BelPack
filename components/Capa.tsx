"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, DollarSign, FileText, Gauge, Package, Receipt, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { quandoProxima } from "@/lib/supervisor";
import { moeda } from "@/lib/formato";
import { buscarRitmo, FILTROS_PADRAO, type Ritmo } from "@/lib/ritmo";
import Esqueleto from "./Esqueleto";
import styles from "./capa.module.css";

// Uma linha por vendedor (função bigo_resumo_capa do banco).
type LinhaCapa = {
  codusur: number;
  nome: string;
  clientes: number;
  sem_compra_30: number;
  sem_compra_90: number;
  meta_mes: number;
  realizado_mes: number;
  realizado_ate_ontem: number;
  dias_uteis: number;
  dias_decorridos: number;
  ultimo_dia: string | null;
  meta_ultimo_dia: number | null;
  realizado_ultimo_dia: number | null;
  bloqueados: number;
  valor_bloqueado: number;
  titulos_vencidos: number;
  clientes_vencidos: number;
  valor_vencido: number;
  titulos_7d: number;
  valor_7d: number;
  atualizado_em: string | null;
  abertos?: number;
  clientes_bloqueados?: number;
};

// Para onde os atalhos levam (a tela inicial do app decide como abrir).
export type Destino = "meta" | "clientes" | "titulos" | "credito" | "pedidos" | "ficha" | "equipe" | "semcompra" | "fornecedores";

type Props = {
  papel: "vendedor" | "supervisor";
  nome: string;
  codusur?: number | null;
  equipe?: string;
  onIr: (destino: Destino) => void;
  somenteLeitura?: boolean; // supervisor vendo a capa de um vendedor: sem "Pedir crédito"
};

const NUMEROS: (keyof LinhaCapa)[] = [
  "clientes", "sem_compra_30", "sem_compra_90", "meta_mes", "realizado_mes", "realizado_ate_ontem", "dias_uteis",
  "dias_decorridos", "meta_ultimo_dia", "realizado_ultimo_dia", "bloqueados", "valor_bloqueado", "titulos_vencidos",
  "clientes_vencidos", "valor_vencido", "titulos_7d", "valor_7d", "abertos", "clientes_bloqueados",
];

function saudacao(): string {
  const hora = new Date().getHours();
  return hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
}

const reais = (v: number) => moeda(Math.round(v)).replace(/,00$/, ""); // "R$ 60.969" (arredondado, sem centavos)
const pct = (v: number) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

// "2026-11-27" -> "Sexta" (ou "Ontem"; mais de uma semana atrás: "27/11")
function nomeDoDia(data: string): string {
  const [a, m, d] = data.slice(0, 10).split("-").map(Number);
  const dia = new Date(a, m - 1, d);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const atras = Math.round((hoje.getTime() - dia.getTime()) / 86_400_000);
  if (atras === 1) return "Ontem";
  if (atras > 6) return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
  const nome = dia.toLocaleDateString("pt-BR", { weekday: "long" }).split("-")[0];
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

// Hora da atualização: "hoje às 14:07" ou "em 27/11 às 16:33"
function quandoAtualizou(iso: string): { texto: string; hoje: boolean } {
  const d = new Date(iso);
  const fuso = { timeZone: "America/Fortaleza" } as const;
  const dia = d.toLocaleDateString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit" });
  const hora = d.toLocaleTimeString("pt-BR", { ...fuso, hour: "2-digit", minute: "2-digit" });
  const hoje = new Date().toLocaleDateString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit" }) === dia;
  return { texto: hoje ? `hoje às ${hora}` : `em ${dia} às ${hora}`, hoje };
}

// Ritmo = quanto da meta já deveria ter sido feito (dias úteis passados / dias úteis do mês)
const ritmo = (l: { dias_decorridos: number; dias_uteis: number }) => (l.dias_uteis > 0 ? l.dias_decorridos / l.dias_uteis : 0);

// Projeção no ritmo atual: o que foi feito até ontem, esticado para o mês todo
const projecao = (l: LinhaCapa) =>
  l.dias_decorridos > 0 ? (l.realizado_ate_ontem / l.dias_decorridos) * l.dias_uteis : l.realizado_mes;

export default function Capa({ papel, nome, codusur, equipe, onIr, somenteLeitura = false }: Props) {
  const [linhas, setLinhas] = useState<LinhaCapa[] | null>(null);
  const [erro, setErro] = useState(false);
  // Meta do mês pelas regras da página Ritmo do BI (faturado + aberto ÷ meta). undefined = carregando; null = falhou
  const [bi, setBi] = useState<Ritmo | null | undefined>(undefined);

  useEffect(() => {
    let vivo = true;
    buscarRitmo(FILTROS_PADRAO, somenteLeitura && codusur ? codusur : undefined)
      .then((r) => vivo && setBi(r))
      .catch(() => vivo && setBi(null));
    return () => {
      vivo = false;
    };
  }, [papel, codusur, somenteLeitura]);

  useEffect(() => {
    supabase.rpc("bigo_resumo_capa").then(({ data, error }) => {
      if (error) {
        setErro(true);
        setLinhas([]);
        return;
      }
      setLinhas(
        (data ?? []).map((l: LinhaCapa) => {
          const n = { ...l } as Record<string, unknown>;
          for (const k of NUMEROS) n[k] = l[k] === null ? null : Number(l[k]);
          return n as LinhaCapa;
        }),
      );
    });
  }, [papel]);

  const primeiroNome = nome.split(/\s+/)[0];
  // Mês do período do BI (o BI pode estar parado no mês anterior, se o modelo não foi atualizado)
  const mes = (bi ? new Date(`${bi.periodo.mesIni}T12:00:00`) : new Date()).toLocaleDateString("pt-BR", { month: "long" });

  if (linhas === null || bi === undefined) {
    return (
      <section className={styles.capa}>
        <Esqueleto linhas={1} altura={60} />
        <Esqueleto linhas={1} altura={150} />
        <Esqueleto linhas={2} altura={70} />
      </section>
    );
  }

  // Vendedor: a linha dele. Supervisor: soma da equipe (só quem tem clientes).
  const daEquipe = linhas.filter((l) => l.clientes > 0 || l.meta_mes > 0);
  const base = papel === "vendedor" ? linhas.filter((l) => l.codusur === codusur) : daEquipe;
  const soma = (k: keyof LinhaCapa) => base.reduce((s, l) => s + (Number(l[k]) || 0), 0);
  // Com o BI: os números da página Ritmo (mês até ontem). Sem o BI: o resumo do banco (pedidos enviados).
  const rt = bi?.total;
  const meta = rt ? rt.meta : soma("meta_mes");
  const realizado = rt ? rt.fatAberto : soma("realizado_mes");
  const percentual = meta > 0 ? (realizado / meta) * 100 : 0;
  const diasUteis = bi ? bi.periodo.diasUteis : Math.max(0, ...base.map((l) => l.dias_uteis));
  const diasPassados = bi ? bi.periodo.diasPassados : Math.max(0, ...base.map((l) => l.dias_decorridos));
  const baseMeta = rt ? "faturado + aberto" : "pedidos enviados";
  const ritmoHoje = diasUteis > 0 ? diasPassados / diasUteis : 0;
  const atualizacao = base.reduce<string | null>(
    (maior, l) => (l.atualizado_em && (!maior || l.atualizado_em > maior) ? l.atualizado_em : maior),
    null,
  );
  const quando = atualizacao ? quandoAtualizou(atualizacao) : null;
  const corBarra = percentual >= 100 ? "#5BD69A" : percentual / 100 >= ritmoHoje ? "#5BD69A" : "#F5B84A";

  // Avisos do dia
  const bloqueados = soma("bloqueados");
  const clientesVencidos = soma("clientes_vencidos");
  const valorVencido = soma("valor_vencido");
  const titulos7d = soma("titulos_7d");
  const abaixo: { nome: string; pct: number }[] = bi
    ? bi.vendedores
        .filter((v) => v.meta > 0 && v.pct !== null && diasPassados > 0 && v.pct / 100 < diasPassados / Math.max(1, diasUteis))
        .map((v) => ({ nome: v.nome, pct: v.pct ?? 0 }))
        .sort((a, b) => a.pct - b.pct)
    : daEquipe
        .filter((l) => l.meta_mes > 0 && l.dias_decorridos > 0 && l.realizado_mes / l.meta_mes < ritmo(l))
        .map((l) => ({ nome: l.nome, pct: (l.realizado_mes / l.meta_mes) * 100 }))
        .sort((a, b) => a.pct - b.pct);

  const avisos: { texto: string; detalhe?: string }[] = [];
  if (papel === "supervisor" && abaixo.length > 0) {
    avisos.push({
      texto: `${plural(abaixo.length, "vendedor abaixo", "vendedores abaixo")} do ritmo`,
      detalhe: abaixo
        .slice(0, 3)
        .map((l) => `${l.nome.split(/\s+/)[0]} ${pct(l.pct)}`)
        .join(" · "),
    });
  }
  if (bloqueados > 0) avisos.push({ texto: plural(bloqueados, "pedido bloqueado", "pedidos bloqueados"), detalhe: reais(soma("valor_bloqueado")) });
  if (clientesVencidos > 0) {
    avisos.push({
      texto:
        papel === "supervisor"
          ? `${reais(valorVencido)} vencidos na equipe`
          : plural(clientesVencidos, "cliente com título vencido", "clientes com título vencido"),
      detalhe: papel === "supervisor" ? plural(clientesVencidos, "cliente", "clientes") : reais(valorVencido),
    });
  }
  if (titulos7d > 0) avisos.push({ texto: `${plural(titulos7d, "título vence", "títulos vencem")} em 7 dias`, detalhe: reais(soma("valor_7d")) });

  // Último dia útil (só no vendedor)
  const eu = papel === "vendedor" ? base[0] : undefined;
  const ultimoDia =
    eu?.ultimo_dia && eu.meta_ultimo_dia
      ? { nome: nomeDoDia(eu.ultimo_dia), pct: ((eu.realizado_ultimo_dia ?? 0) / eu.meta_ultimo_dia) * 100 }
      : null;
  const projetado = rt ? rt.tendencia : base.reduce((s, l) => s + projecao(l), 0);
  const falta = rt ? rt.saldo : meta - realizado;
  const diasRestantes = Math.max(0, diasUteis - diasPassados);

  const clientes = soma("clientes");
  const vendedoresComClientes = daEquipe.filter((l) => l.clientes > 0).length;

  return (
    <section className={styles.capa}>
      <div className={styles.ola}>
        <h1>
          {saudacao()}, {primeiroNome}
        </h1>
        <p>
          {papel === "vendedor"
            ? `RCA ${codusur} · carteira de ${plural(clientes, "cliente", "clientes")}`
            : `${equipe} · ${plural(vendedoresComClientes, "vendedor", "vendedores")} · ${plural(clientes, "cliente", "clientes")}`}
        </p>
      </div>

      {quando && (
        <p className={quando.hoje ? styles.atualizado : styles.atualizadoVelho}>
          <i aria-hidden="true" />
          BI atualizado {quando.texto}
          {bi?.proxima && ` · próxima ${quandoProxima(bi.proxima)}`}
        </p>
      )}

      {erro ? (
        <p className={styles.semDados}>Não foi possível carregar o resumo agora. Os atalhos abaixo continuam funcionando.</p>
      ) : (
        <div className={styles.meta}>
          <div className={styles.metaTopo}>
            <span>{papel === "vendedor" ? `Meta de ${mes} · ${baseMeta}` : `Meta da equipe em ${mes} · ${baseMeta}`}</span>
            <strong>{meta > 0 ? pct(percentual) : "–"}</strong>
          </div>
          <div className={styles.trilho} aria-hidden="true">
            <i style={{ width: `${Math.min(100, percentual)}%`, background: corBarra }} />
            {ritmoHoje > 0 && ritmoHoje < 1 && <b style={{ left: `${ritmoHoje * 100}%` }} title="Ritmo de hoje" />}
          </div>
          {meta > 0 ? (
            <>
              <div className={styles.metaLinha}>
                <span>
                  {reais(realizado)} de {reais(meta)}
                </span>
                {papel === "vendedor" && ultimoDia ? (
                  <span>
                    {ultimoDia.nome}: <b style={{ color: ultimoDia.pct >= 100 ? "#7FE3AE" : "#FFD27A" }}>{Math.round(ultimoDia.pct)}%</b>
                  </span>
                ) : papel === "supervisor" && diasPassados > 0 ? (
                  <span>
                    Projeção: <b>{pct((projetado / meta) * 100)}</b>
                  </span>
                ) : null}
              </div>
              <p className={styles.metaRodape}>
                {falta <= 0
                  ? `Meta batida! ${reais(-falta)} acima.`
                  : `Falta ${reais(falta)}${diasRestantes > 0 ? ` · ${plural(diasRestantes, "dia útil", "dias úteis")}` : ""} · ritmo de hoje ${pct(ritmoHoje * 100)}`}
              </p>
            </>
          ) : (
            <p className={styles.metaRodape}>
              Sem meta cadastrada em {mes}. {rt ? "Faturado + aberto" : "Pedidos enviados"} no mês: {reais(realizado)}.
            </p>
          )}
        </div>
      )}

      {papel === "vendedor" ? (
        // Os 6 cartões do desenho, na mesma ordem
        <div className={styles.cartoes}>
          <Cartao
            icone={<Gauge size={20} />}
            cor="azul"
            titulo="Acompanhamento de meta"
            texto={meta > 0 ? `${pct(percentual)} do mês` : "sem meta no mês"}
            onClick={() => onIr("meta")}
          />
          <Cartao
            icone={<Users size={20} />}
            cor="vermelho"
            titulo="Clientes sem compra"
            texto={`${soma("sem_compra_30").toLocaleString("pt-BR")} há +30 dias`}
            onClick={() => onIr("clientes")}
          />
          <Cartao
            icone={<Receipt size={20} />}
            cor="laranja"
            titulo="Títulos em aberto"
            texto={valorVencido > 0 ? `${reais(valorVencido)} vencido` : "nada vencido"}
            onClick={() => onIr("titulos")}
          />
          {!somenteLeitura && <Cartao
            icone={<DollarSign size={20} />}
            cor="verde"
            titulo="Pedir crédito / limite"
            texto={
              soma("clientes_bloqueados") > 0
                ? plural(soma("clientes_bloqueados"), "cliente bloqueado", "clientes bloqueados")
                : "crédito e aumento de limite"
            }
            onClick={() => onIr("credito")}
          />}
          <Cartao
            icone={<FileText size={20} />}
            cor="cinza"
            titulo="Pedidos em aberto"
            texto={`${plural(Math.max(0, soma("abertos") - bloqueados), "em aberto", "em aberto")} · ${plural(bloqueados, "bloqueado", "bloqueados")}`}
            onClick={() => onIr("pedidos")}
          />
          <Cartao icone={<Package size={20} />} cor="azul" titulo="Fornecedores" texto="venda por fornecedor · raio-x" onClick={() => onIr("fornecedores")} />
        </div>
      ) : (
        <div className={styles.atalhos}>
          <>
            <Atalho icone={<Users size={20} />} titulo="Equipe" texto={plural(vendedoresComClientes, "vendedor", "vendedores")} onClick={() => onIr("equipe")} />
            <Atalho
              icone={<Clock size={20} />}
              titulo="Sem compra"
              texto={`${soma("sem_compra_30").toLocaleString("pt-BR")} há +30 dias`}
              alerta={soma("sem_compra_30") > 0}
              onClick={() => onIr("semcompra")}
            />
          </>
        </div>
      )}

      {!erro &&
        (avisos.length === 0 ? (
          <div className={styles.semAvisos}>
            <CheckCircle2 size={20} />
            <span>Nenhum aviso para hoje.</span>
          </div>
        ) : (
          <div className={styles.avisos}>
            <div className={styles.avisosTopo}>
              <span className={styles.avisosIcone}>
                <AlertTriangle size={18} />
              </span>
              <strong>{plural(avisos.length, "aviso para hoje", "avisos para hoje")}</strong>
            </div>
            <ul>
              {avisos.map((a) => (
                <li key={a.texto}>
                  <span>{a.texto}</span>
                  {a.detalhe && <small>{a.detalhe}</small>}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </section>
  );
}

// Cartão grande da capa do vendedor (ícone em cima, título e o número que pede atenção)
const CORES: Record<string, { fundo: string; cor: string }> = {
  azul: { fundo: "var(--azul-claro)", cor: "var(--azul)" },
  vermelho: { fundo: "var(--perigo-claro)", cor: "var(--perigo)" },
  laranja: { fundo: "var(--laranja-claro)", cor: "var(--laranja)" },
  verde: { fundo: "var(--verde-claro)", cor: "var(--verde)" },
  cinza: { fundo: "var(--fundo)", cor: "var(--texto-medio)" },
};

function Cartao({ icone, cor, titulo, texto, onClick }: { icone: React.ReactNode; cor: string; titulo: string; texto: string; onClick: () => void }) {
  return (
    <button type="button" className={styles.cartao} onClick={onClick}>
      <span className={styles.cartaoIcone} style={{ background: CORES[cor].fundo, color: CORES[cor].cor }}>
        {icone}
      </span>
      <strong>{titulo}</strong>
      <small>{texto}</small>
    </button>
  );
}

function Atalho({
  icone,
  titulo,
  texto,
  alerta = false,
  onClick,
}: {
  icone: React.ReactNode;
  titulo: string;
  texto: string;
  alerta?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={styles.atalho} onClick={onClick}>
      <span className={alerta ? styles.atalhoIconeAlerta : styles.atalhoIcone}>{icone}</span>
      <span className={styles.atalhoTexto}>
        <strong>{titulo}</strong>
        <small>{texto}</small>
      </span>
      <ChevronRight size={18} className={styles.atalhoSeta} />
    </button>
  );
}
