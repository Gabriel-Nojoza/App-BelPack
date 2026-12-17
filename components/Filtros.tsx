"use client";

// Filtros que abrem ao tocar no logo "BI ▾" (desenho: Tela 1b).
// O vendedor marca, toca em Aplicar, o painel recolhe e a tela recalcula.
// Os filtros ativos ficam numa faixa abaixo do título.
import { useEffect, useMemo, useState } from "react";
import { Check, Lock, Search, X } from "lucide-react";
import {
  FILTROS_PADRAO,
  GRUPOS_TELA,
  NOME_VENCIMENTO,
  nomeTipo,
  type Escolha,
  type FiltrosRitmo,
  type Grupos,
  type Opcoes,
  type Periodo,
  type Situacao,
  type Vencimento,
} from "@/lib/ritmo";
import type { CodEmpresa, EmpresaDoApp } from "@/lib/empresa";
import f from "./filtros.module.css";

// ---------------------------------------------------------------- logo que abre os filtros
export function BotaoFiltro({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={f.logo} onClick={onClick} aria-label="Abrir filtros" title="Filtros">
      BI
      <i aria-hidden="true">▾</i>
    </button>
  );
}

// ---------------------------------------------------------------- faixa "Filtros: ..."
export function FaixaFiltros({ chips, onClick }: { chips: string[]; onClick: () => void }) {
  return (
    <button type="button" className={f.faixa} onClick={onClick} aria-label="Filtros ativos. Toque para mudar.">
      <span>Filtros:</span>
      {chips.map((c) => (
        <span key={c} className={f.chip}>
          {c === "Pedidos enviados" && <Lock size={10} aria-hidden="true" />}
          {c}
        </span>
      ))}
    </button>
  );
}

// ---------------------------------------------------------------- botão Todas / BelPack / Nortão
// Só aparece para quem pode ver as duas empresas (diretoria e gerente).
let vistas: EmpresaDoApp[] = []; // para o botão não sumir enquanto a próxima tela carrega

export function SeletorEmpresa({ empresas, valor, onMudar }: { empresas?: EmpresaDoApp[]; valor: CodEmpresa | null; onMudar: (e: CodEmpresa | null) => void }) {
  if (empresas) vistas = empresas;
  if (vistas.length < 2) return null;
  const botoes: [CodEmpresa | null, string][] = [[null, "Todas"], ...vistas.map((e): [CodEmpresa, string] => [e.cod, e.nome])];
  return (
    <div className={f.empresas} role="group" aria-label="Empresa">
      {botoes.map(([cod, nome]) => (
        <button key={nome} type="button" className={valor === cod ? f.empresaOn : undefined} aria-pressed={valor === cod} onClick={() => valor !== cod && onMudar(cod)}>
          {nome}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- painel
type Props = {
  aberto: boolean;
  valor: FiltrosRitmo;
  opcoes: Opcoes | null; // null = carregando
  erroOpcoes?: string | null;
  supervisor?: boolean;
  equipe?: Escolha[]; // supervisor: lista de vendedores para o filtro "Vendedor"
  grupos?: Grupos; // quais filtros esta tela mostra (sem isso: os da Meta / da Equipe)
  onAplicar: (f: FiltrosRitmo) => void;
  onFechar: () => void;
};

const PERIODOS: [Periodo, string][] = [
  ["ontem", "Mês atual até ontem"],
  ["hoje", "Mês atual até hoje"],
  ["anterior", "Mês anterior"],
  ["personalizado", "Personalizado"],
];
const SITUACOES: [Situacao, string][] = [
  ["todos", "Todos"],
  ["abaixo", "Abaixo do ritmo"],
  ["batendo", "Batendo"],
];

export function PainelFiltros({ aberto, valor, opcoes, erroOpcoes, supervisor = false, equipe = [], grupos, onAplicar, onFechar }: Props) {
  const g: Grupos = grupos ?? (supervisor ? GRUPOS_TELA.equipe : GRUPOS_TELA.meta);
  const [rascunho, setRascunho] = useState<FiltrosRitmo>(valor);
  const [aviso, setAviso] = useState("");

  // Abriu de novo: começa do que está valendo
  useEffect(() => {
    if (aberto) {
      setRascunho(valor);
      setAviso("");
    }
  }, [aberto, valor]);

  // Esc fecha
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aberto, onFechar]);

  const tipos = useMemo(() => [...new Set([1, 5, ...(opcoes?.tipos ?? []), ...valor.tipos])].sort((a, b) => a - b), [opcoes, valor.tipos]);
  const filiais = opcoes?.filiais ?? [];

  if (!aberto) return null;

  const muda = (parte: Partial<FiltrosRitmo>) => setRascunho((r) => ({ ...r, ...parte }));
  const alternaTipo = (t: number) =>
    muda({
      tipos: rascunho.tipos.includes(t) ? rascunho.tipos.filter((x) => x !== t) : [...rascunho.tipos, t].sort((a, b) => a - b),
    });

  function aplicar() {
    if (g.tipo && rascunho.tipos.length === 0) return setAviso("Marque pelo menos um tipo de venda.");
    if (g.periodo && rascunho.periodo === "personalizado") {
      if (!rascunho.de || !rascunho.ate) return setAviso("Escolha a data de início e de fim.");
      if (rascunho.de > rascunho.ate) return setAviso("A data de início precisa ser antes da data de fim.");
    }
    onAplicar(rascunho);
  }

  return (
    <div className={f.fundo} onClick={onFechar} role="presentation">
      <div className={f.painel} role="dialog" aria-modal="true" aria-label="Filtros" onClick={(e) => e.stopPropagation()}>
        <div className={f.topo}>
          <b>Filtros</b>
          <button type="button" className={f.fechar} onClick={onFechar} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>

        {g.tipo && (
          <Grupo titulo="Tipo de venda">
            {tipos.map((t) => (
              <Opcao key={t} marcado={rascunho.tipos.includes(t)} onClick={() => alternaTipo(t)}>
                {t} · {nomeTipo(t)}
              </Opcao>
            ))}
          </Grupo>
        )}

        {g.periodo && (
          <Grupo titulo="Período">
            {PERIODOS.map(([id, rotulo]) => (
              <Opcao key={id} radio marcado={rascunho.periodo === id} onClick={() => muda({ periodo: id })}>
                {rotulo}
              </Opcao>
            ))}
            {rascunho.periodo === "personalizado" && (
              <div className={f.datas}>
                <label>
                  De
                  <input type="date" value={rascunho.de ?? ""} onChange={(e) => muda({ de: e.target.value || null })} />
                </label>
                <label>
                  Até
                  <input type="date" value={rascunho.ate ?? ""} onChange={(e) => muda({ ate: e.target.value || null })} />
                </label>
              </div>
            )}
          </Grupo>
        )}

        {g.vencimento && (
          <Grupo titulo="Período (vencimento)">
            {(Object.keys(NOME_VENCIMENTO) as Vencimento[]).map((id) => (
              <Opcao key={id} radio marcado={rascunho.vencimento === id} onClick={() => muda({ vencimento: id })}>
                {NOME_VENCIMENTO[id]}
              </Opcao>
            ))}
          </Grupo>
        )}

        {g.filial && (
          <Grupo titulo="Filial">
            <Opcao radio marcado={rascunho.filial === null} onClick={() => muda({ filial: null })}>
              Todas
            </Opcao>
            {filiais.map((x) => (
              <Opcao key={x} radio marcado={rascunho.filial === x} onClick={() => muda({ filial: x })}>
                Filial {x.padStart(2, "0")}
              </Opcao>
            ))}
            {opcoes === null && !erroOpcoes && <span className={f.carregando}>carregando…</span>}
          </Grupo>
        )}

        {g.situacao && (
          <Grupo titulo="Situação do vendedor">
            {SITUACOES.map(([id, rotulo]) => (
              <Opcao key={id} radio marcado={rascunho.situacao === id} onClick={() => muda({ situacao: id })}>
                {rotulo}
              </Opcao>
            ))}
          </Grupo>
        )}
        {g.vendedor && <Busca titulo="Vendedor" lista={equipe} escolhido={rascunho.vendedor} onEscolher={(vendedor) => muda({ vendedor })} />}

        {g.fornecedor && (
          <Busca
            titulo="Fornecedor"
            lista={opcoes?.fornecedores ?? []}
            escolhido={rascunho.fornecedor}
            carregando={opcoes === null && !erroOpcoes}
            onEscolher={(fornecedor) => muda({ fornecedor })}
          />
        )}

        {g.base && (
          <Grupo titulo="Base da meta">
            <span className={f.trava}>
              <Lock size={12} aria-hidden="true" /> Pedidos enviados · definido pela empresa
            </span>
          </Grupo>
        )}

        {erroOpcoes && <p className={f.aviso}>Não deu para carregar filiais e fornecedores: {erroOpcoes}</p>}
        {aviso && <p className={f.aviso}>{aviso}</p>}

        <div className={f.botoes}>
          <button type="button" className={f.limpar} onClick={() => setRascunho({ ...FILTROS_PADRAO, empresa: valor.empresa })}>
            Limpar
          </button>
          <button type="button" className={f.aplicar} onClick={aplicar}>
            Aplicar
          </button>
        </div>
      </div>
    </div>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className={f.grupo}>
      <legend>{titulo}</legend>
      <div className={f.ops}>{children}</div>
    </fieldset>
  );
}

function Opcao({ marcado, radio = false, onClick, children }: { marcado: boolean; radio?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className={`${f.op} ${radio ? f.radio : ""} ${marcado ? f.on : ""}`} aria-pressed={marcado} onClick={onClick}>
      <i aria-hidden="true">{marcado && !radio && <Check size={10} strokeWidth={3} />}</i>
      {children}
    </button>
  );
}

// Campo de busca com lista (fornecedor, vendedor). Escolhe um só; "Todos" = nenhum.
function Busca({
  titulo,
  lista,
  escolhido,
  carregando = false,
  onEscolher,
}: {
  titulo: string;
  lista: Escolha[];
  escolhido: Escolha | null;
  carregando?: boolean;
  onEscolher: (e: Escolha | null) => void;
}) {
  const [texto, setTexto] = useState("");
  const termo = texto.trim().toLowerCase();
  const achados = termo ? lista.filter((x) => x.nome.toLowerCase().includes(termo) || String(x.cod) === termo).slice(0, 8) : [];
  return (
    <fieldset className={f.grupo}>
      <legend>{titulo}</legend>
      {escolhido ? (
        <div className={f.ops}>
          <Opcao marcado onClick={() => onEscolher(null)}>
            {escolhido.nome}
          </Opcao>
          <button type="button" className={f.tirar} onClick={() => onEscolher(null)}>
            Tirar (todos)
          </button>
        </div>
      ) : (
        <>
          <label className={f.busca}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={carregando ? "carregando…" : `Todos · buscar ${titulo.toLowerCase()}`}
              disabled={carregando}
              aria-label={`Buscar ${titulo.toLowerCase()}`}
            />
          </label>
          {achados.length > 0 && (
            <div className={f.achados}>
              {achados.map((x) => (
                <button
                  key={x.cod}
                  type="button"
                  onClick={() => {
                    onEscolher(x);
                    setTexto("");
                  }}
                >
                  {x.nome}
                </button>
              ))}
            </div>
          )}
          {termo && achados.length === 0 && !carregando && (
            <span className={f.carregando}>
              Nenhum {titulo.toLowerCase()} com “{texto.trim()}”.
            </span>
          )}
        </>
      )}
    </fieldset>
  );
}
