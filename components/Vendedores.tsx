"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Plus, Search, UserCheck, UserPlus, Users, UserX, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { normalizar, tempoRelativo } from "@/lib/formato";
import { MARCA } from "@/lib/marca";
import { useAviso } from "./Avisos";
import Esqueleto from "./Esqueleto";
import tela from "./tela.module.css";
import modal from "./modal.module.css";
import styles from "./vendedores.module.css";

type Vendedor = {
  id: string;
  nome: string;
  codusur: number;
  empresa?: string; // "BelPack" / "Nortão"
  ativo: boolean;
  email: string | null;
  ultimo_acesso: string | null;
  clientes: number;
};

type Supervisor = {
  id: string;
  nome: string;
  codsupervisor: number;
  equipe: string;
  empresa?: string;
  ativo: boolean;
  email: string | null;
  ultimo_acesso: string | null;
  vendedores: number;
};

// Equipe do Winthor para escolher ao criar um supervisor
type OpcaoEquipe = {
  codsupervisor: number;
  nome: string;
  empresa?: string;
  vendedores: number;
  clientes: number;
  ja_tem_acesso: { nome: string; ativo: boolean } | null;
};

type Gerente = {
  id: string;
  nome: string;
  codgerente: number;
  ativo: boolean;
  email: string | null;
  ultimo_acesso: string | null;
};

type Diretor = {
  id: string;
  nome: string;
  ativo: boolean;
  email: string | null;
  ultimo_acesso: string | null;
};

// Gerência do Winthor para escolher ao criar um gerente
type OpcaoGerencia = {
  codgerente: number;
  nome: string;
  supervisores: number;
  vendedores: number;
  ja_tem_acesso: { nome: string; ativo: boolean } | null;
};

type Papel = "vendedor" | "supervisor" | "gerente" | "diretoria";
// O que as janelas de senha e as ações da lista precisam saber de um acesso
type Acesso = { id: string; nome: string; email: string | null; ativo: boolean; papel: Papel };

type DadosRca = {
  codusur: number;
  nome: string;
  status: string;
  clientes: number;
  ativos: number;
  empresa?: string;
  ja_tem_acesso: { nome: string; ativo: boolean } | null;
};

// Chama o robô "gerenciar-vendedores" no Supabase. Ele é quem cria logins,
// porque precisa da chave mestra (que nunca fica no app).
async function robo<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gerenciar-vendedores", { body: corpo });
  if (error) {
    // O robô manda a explicação do erro em { erro: "..." }
    let mensagem = "Não foi possível falar com o servidor. Tente de novo.";
    try {
      const resposta = (error as { context?: Response }).context;
      const json = resposta ? await resposta.json() : null;
      if (json?.erro) mensagem = json.erro;
    } catch {
      // fica a mensagem padrão
    }
    throw new Error(mensagem);
  }
  return data as T;
}

// Senha forte e fácil de ditar: "Demo@" + 10 letras/números (sem 0/O, 1/l/I).
function gerarSenha(): string {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const sorteio = crypto.getRandomValues(new Uint32Array(10));
  return "Demo@" + Array.from(sorteio, (n) => letras[n % letras.length]).join("");
}

// "Carlos Bastos Garcia" + 1808 -> "carlos.rca1808@demo.solucaointeligente.com"
function emailSugerido(nome: string, codusur: number): string {
  const primeiro = normalizar(nome).split(/\s+/)[0].replace(/[^a-z]/g, "");
  return `${primeiro}.rca${codusur}@${MARCA.dominioEmail}`;
}

// "Sandra Farias" + equipe 9116 -> "sandra.sup9116@demo.solucaointeligente.com"
function emailSupervisor(nome: string, codsupervisor: number): string {
  const primeiro = normalizar(nome).split(/\s+/)[0].replace(/[^a-z]/g, "");
  return primeiro ? `${primeiro}.sup${codsupervisor}@${MARCA.dominioEmail}` : "";
}

const O_QUE_FAZ: Record<Papel, string> = {
  vendedor: "Pelo app você vê seus clientes com o saldo disponível e pede crédito ou aumento de limite.",
  supervisor: "Pelo app você acompanha os vendedores da sua equipe e os clientes de cada um, com o saldo e quem está sem comprar.",
  gerente: "Pelo app você acompanha a meta da sua gerência: curva do ano, equipes, vendedores e fornecedores.",
  diretoria: "Pelo app você acompanha a empresa toda: meta, curva do ano, gerentes, filiais, equipes, vendedores, fornecedores, lucro e margem.",
};

// "Mardoni Cesar" + gerência 2 -> "mardoni.ger2@belpack.com"; diretoria: "nome@belpack.com"
function emailGerente(nome: string, codgerente: number): string {
  const primeiro = normalizar(nome).split(/\s+/)[0].replace(/[^a-z]/g, "");
  return primeiro ? `${primeiro}.ger${codgerente}@${MARCA.dominioEmail}` : "";
}
function emailDiretoria(nome: string): string {
  const primeiro = normalizar(nome).split(/\s+/)[0].replace(/[^a-z]/g, "");
  return primeiro ? `${primeiro}@${MARCA.dominioEmail}` : "";
}

function mensagemDeAcesso(nome: string, email: string, senha: string, nova = false, papel: Papel = "vendedor"): string {
  const primeiro = nome.split(/\s+/)[0];
  return [
    `Olá, ${primeiro}! ${nova ? `Sua senha do ${MARCA.nome} foi trocada.` : `Seu acesso ao ${MARCA.nome} está pronto.`}`,
    "",
    `Link: ${window.location.origin}/login`,
    `E-mail: ${email}`,
    `Senha: ${senha}`,
    "",
    O_QUE_FAZ[papel],
  ].join("\n");
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.at(-1)?.[0] ?? "")).toUpperCase();
}

// ---------------------------------------------------------------- caixa da mensagem para copiar
function MensagemParaCopiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  }
  return (
    <div className={styles.mensagem}>
      <pre>{texto}</pre>
      <button type="button" className={styles.copiar} onClick={copiar}>
        {copiado ? <Check size={17} /> : <Copy size={17} />}
        {copiado ? "Copiado!" : "Copiar mensagem"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- campo de senha com "Gerar"
function CampoSenha({ id, valor, onChange }: { id: string; valor: string; onChange: (v: string) => void }) {
  return (
    <div className={styles.senha}>
      <input
        id={id}
        type="text"
        autoComplete="new-password"
        spellCheck={false}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Mínimo 8 caracteres"
      />
      <button type="button" className={styles.gerar} onClick={() => onChange(gerarSenha())}>
        Gerar
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- janela: novo vendedor
function NovoVendedor({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [rca, setRca] = useState("");
  const [dados, setDados] = useState<DadosRca | null>(null);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState<"" | "buscando" | "criando">("");
  const [pronto, setPronto] = useState<{ nome: string; mensagem: string; clientes: number } | null>(null);

  async function buscar() {
    setErro("");
    setDados(null);
    if (!rca.trim()) {
      setErro("Digite o código RCA do vendedor.");
      return;
    }
    setOcupado("buscando");
    try {
      const r = await robo<DadosRca>({ acao: "buscar_rca", codusur: Number(rca) });
      setDados(r);
      setEmail(emailSugerido(r.nome, r.codusur));
      setSenha(gerarSenha());
    } catch (e) {
      setErro((e as Error).message);
    }
    setOcupado("");
  }

  async function criar() {
    if (!dados) return;
    setErro("");
    setOcupado("criando");
    try {
      await robo({ acao: "criar", codusur: dados.codusur, email, senha });
      setPronto({ nome: dados.nome, mensagem: mensagemDeAcesso(dados.nome, email.trim().toLowerCase(), senha), clientes: dados.clientes });
      onCriado();
    } catch (e) {
      setErro((e as Error).message);
    }
    setOcupado("");
  }

  return (
    <div className={modal.fundo} onClick={onFechar}>
      <div className={modal.janela} role="dialog" aria-modal="true" aria-labelledby="titulo-novo" onClick={(e) => e.stopPropagation()}>
        <div className={modal.topo}>
          <div>
            <h2 id="titulo-novo">{pronto ? "Acesso criado" : "Novo vendedor"}</h2>
            <p>{pronto ? `${pronto.nome} já pode entrar no app` : "O nome e os clientes vêm do Winthor (Power BI)"}</p>
          </div>
          <button type="button" className={modal.fechar} aria-label="Fechar" onClick={onFechar}>
            <X size={20} />
          </button>
        </div>

        {pronto ? (
          <>
            <p className={styles.sucesso}>
              <Check size={18} /> Login criado. Os {pronto.clientes} clientes dele(a) já estão sendo copiados.
            </p>
            <p className={styles.dica}>Envie esta mensagem para o vendedor (WhatsApp, por exemplo):</p>
            <MensagemParaCopiar texto={pronto.mensagem} />
            <button type="button" className={`${modal.enviar} ${styles.concluir}`} onClick={onFechar}>
              Concluir
            </button>
          </>
        ) : (
          <>
            <label htmlFor="rca" className={modal.rotulo}>
              Código RCA
            </label>
            <div className={styles.buscaRca}>
              <input
                id="rca"
                inputMode="numeric"
                placeholder="Ex.: 815"
                value={rca}
                onChange={(e) => {
                  setRca(e.target.value.replace(/\D/g, ""));
                  setDados(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && buscar()}
              />
              <button type="button" className={styles.buscar} onClick={buscar} disabled={ocupado !== ""}>
                <Search size={17} />
                {ocupado === "buscando" ? "Buscando..." : "Buscar"}
              </button>
            </div>

            {dados && (
              <div className={dados.ja_tem_acesso ? styles.achadoAviso : styles.achado}>
                <strong>{dados.nome}</strong>
                <span>
                  {dados.empresa ? `${dados.empresa} · ` : ""}RCA {dados.codusur} · {dados.clientes} clientes ({dados.ativos} compraram nos últimos 90 dias)
                  {dados.status && dados.status !== "ATIVO" ? ` · ${dados.status.toLowerCase()} no Winthor` : ""}
                </span>
                {dados.ja_tem_acesso && (
                  <em>
                    {dados.ja_tem_acesso.ativo
                      ? "Este vendedor já tem acesso. Para trocar a senha, use “Nova senha” na lista."
                      : "Este vendedor já teve acesso e está desativado. Use “Reativar” na lista."}
                  </em>
                )}
              </div>
            )}

            {dados && !dados.ja_tem_acesso && (
              <>
                <label htmlFor="email-vendedor" className={modal.rotulo}>
                  E-mail (é o login dele)
                </label>
                <input
                  id="email-vendedor"
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <label htmlFor="senha-vendedor" className={modal.rotulo}>
                  Senha
                </label>
                <CampoSenha id="senha-vendedor" valor={senha} onChange={setSenha} />
              </>
            )}

            {erro && (
              <p className={modal.erro} role="alert">
                {erro}
              </p>
            )}

            <div className={modal.botoes}>
              <button type="button" className={modal.cancelar} onClick={onFechar}>
                Cancelar
              </button>
              <button
                type="button"
                className={modal.enviar}
                onClick={criar}
                disabled={!dados || !!dados.ja_tem_acesso || ocupado !== ""}
              >
                <UserPlus size={18} />
                {ocupado === "criando" ? "Criando..." : "Criar acesso"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- janela: novo supervisor
function NovoSupervisor({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [equipes, setEquipes] = useState<OpcaoEquipe[] | null>(null);
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [emailMexido, setEmailMexido] = useState(false); // a Flávia digitou o e-mail? então não sugere mais
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState("");
  const [criando, setCriando] = useState(false);
  const [pronto, setPronto] = useState<{ nome: string; equipe: string; mensagem: string } | null>(null);

  useEffect(() => {
    robo<{ equipes: OpcaoEquipe[] }>({ acao: "listar_equipes" })
      .then((r) => setEquipes(r.equipes))
      .catch((e: Error) => {
        setErro(e.message);
        setEquipes([]);
      });
  }, []);

  const escolhida = equipes?.find((e) => String(e.codsupervisor) === codigo) ?? null;

  function sugerir(novoNome: string, novoCodigo: string) {
    if (!emailMexido && novoCodigo) setEmail(emailSupervisor(novoNome, Number(novoCodigo)));
  }

  async function criar() {
    setErro("");
    if (!escolhida) return setErro("Escolha a equipe.");
    if (nome.trim().length < 3) return setErro("Digite o nome do supervisor.");
    setCriando(true);
    try {
      const r = await robo<{ nome: string; equipe: string }>({
        acao: "criar_supervisor",
        codsupervisor: escolhida.codsupervisor,
        nome,
        email,
        senha,
      });
      setPronto({
        nome: r.nome,
        equipe: r.equipe,
        mensagem: mensagemDeAcesso(r.nome, email.trim().toLowerCase(), senha, false, "supervisor"),
      });
      onCriado();
    } catch (e) {
      setErro((e as Error).message);
    }
    setCriando(false);
  }

  return (
    <div className={modal.fundo} onClick={onFechar}>
      <div className={modal.janela} role="dialog" aria-modal="true" aria-labelledby="titulo-sup" onClick={(e) => e.stopPropagation()}>
        <div className={modal.topo}>
          <div>
            <h2 id="titulo-sup">{pronto ? "Acesso criado" : "Novo supervisor"}</h2>
            <p>{pronto ? `${pronto.nome} já pode entrar no app` : "Ele vai ver os vendedores da equipe e os clientes de cada um"}</p>
          </div>
          <button type="button" className={modal.fechar} aria-label="Fechar" onClick={onFechar}>
            <X size={20} />
          </button>
        </div>

        {pronto ? (
          <>
            <p className={styles.sucesso}>
              <Check size={18} /> Login criado para a {pronto.equipe}. Os clientes da equipe já estão sendo copiados.
            </p>
            <p className={styles.dica}>Envie esta mensagem para o supervisor (WhatsApp, por exemplo):</p>
            <MensagemParaCopiar texto={pronto.mensagem} />
            <button type="button" className={`${modal.enviar} ${styles.concluir}`} onClick={onFechar}>
              Concluir
            </button>
          </>
        ) : (
          <>
            <label htmlFor="equipe" className={modal.rotulo}>
              Equipe (do Winthor)
            </label>
            <select
              id="equipe"
              className={styles.escolha}
              value={codigo}
              disabled={equipes === null}
              onChange={(e) => {
                setCodigo(e.target.value);
                sugerir(nome, e.target.value);
              }}
            >
              <option value="">{equipes === null ? "Carregando as equipes..." : "Escolha a equipe"}</option>
              {(equipes ?? []).map((e) => (
                <option key={e.codsupervisor} value={e.codsupervisor} disabled={!!e.ja_tem_acesso}>
                  {e.empresa ? `${e.empresa} · ` : ""}
                  {e.nome} · {e.vendedores} {e.vendedores === 1 ? "vendedor" : "vendedores"}
                  {e.ja_tem_acesso ? ` (já tem: ${e.ja_tem_acesso.nome})` : ""}
                </option>
              ))}
            </select>

            {escolhida && (
              <div className={styles.achado}>
                <strong>{escolhida.nome}</strong>
                <span>
                  Código {escolhida.codsupervisor} · {escolhida.vendedores} vendedores com clientes ·{" "}
                  {escolhida.clientes.toLocaleString("pt-BR")} clientes
                </span>
              </div>
            )}

            <label htmlFor="nome-supervisor" className={modal.rotulo}>
              Nome do supervisor
            </label>
            <input
              id="nome-supervisor"
              autoComplete="off"
              placeholder="Ex.: Carlos Souza"
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                sugerir(e.target.value, codigo);
              }}
            />

            <label htmlFor="email-supervisor" className={modal.rotulo}>
              E-mail (é o login dele)
            </label>
            <input
              id="email-supervisor"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEmailMexido(true);
              }}
            />
            <label htmlFor="senha-supervisor" className={modal.rotulo}>
              Senha
            </label>
            <CampoSenha id="senha-supervisor" valor={senha} onChange={setSenha} />

            {erro && (
              <p className={modal.erro} role="alert">
                {erro}
              </p>
            )}

            <div className={modal.botoes}>
              <button type="button" className={modal.cancelar} onClick={onFechar}>
                Cancelar
              </button>
              <button type="button" className={modal.enviar} onClick={criar} disabled={criando || equipes === null}>
                <UserPlus size={18} />
                {criando ? "Criando..." : "Criar acesso"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- janela: novo gerente
function NovoGerente({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [gerencias, setGerencias] = useState<OpcaoGerencia[] | null>(null);
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [emailMexido, setEmailMexido] = useState(false);
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState("");
  const [criando, setCriando] = useState(false);
  const [pronto, setPronto] = useState<{ nome: string; mensagem: string } | null>(null);

  useEffect(() => {
    robo<{ gerencias: OpcaoGerencia[] }>({ acao: "listar_gerentes" })
      .then((r) => setGerencias(r.gerencias))
      .catch((e: Error) => {
        setErro(e.message);
        setGerencias([]);
      });
  }, []);

  const escolhida = gerencias?.find((g) => String(g.codgerente) === codigo) ?? null;

  function escolher(novoCodigo: string) {
    setCodigo(novoCodigo);
    const g = gerencias?.find((x) => String(x.codgerente) === novoCodigo);
    // O nome do gerente vem do Winthor; dá para corrigir no campo
    if (g) {
      setNome(g.nome);
      if (!emailMexido) setEmail(emailGerente(g.nome, g.codgerente));
    }
  }

  async function criar() {
    setErro("");
    if (!escolhida) return setErro("Escolha a gerência.");
    if (nome.trim().length < 3) return setErro("Digite o nome do gerente.");
    setCriando(true);
    try {
      const r = await robo<{ nome: string }>({ acao: "criar_gerente", codgerente: escolhida.codgerente, nome, email, senha });
      setPronto({ nome: r.nome, mensagem: mensagemDeAcesso(r.nome, email.trim().toLowerCase(), senha, false, "gerente") });
      onCriado();
    } catch (e) {
      setErro((e as Error).message);
    }
    setCriando(false);
  }

  return (
    <div className={modal.fundo} onClick={onFechar}>
      <div className={modal.janela} role="dialog" aria-modal="true" aria-labelledby="titulo-ger" onClick={(e) => e.stopPropagation()}>
        <div className={modal.topo}>
          <div>
            <h2 id="titulo-ger">{pronto ? "Acesso criado" : "Novo gerente"}</h2>
            <p>{pronto ? `${pronto.nome} já pode entrar no app` : "Ele vai ver a meta da gerência, as equipes e os vendedores (sem lucro e margem)"}</p>
          </div>
          <button type="button" className={modal.fechar} aria-label="Fechar" onClick={onFechar}>
            <X size={20} />
          </button>
        </div>

        {pronto ? (
          <>
            <p className={styles.sucesso}>
              <Check size={18} /> Login criado.
            </p>
            <p className={styles.dica}>Envie esta mensagem para o gerente (WhatsApp, por exemplo):</p>
            <MensagemParaCopiar texto={pronto.mensagem} />
            <button type="button" className={`${modal.enviar} ${styles.concluir}`} onClick={onFechar}>
              Concluir
            </button>
          </>
        ) : (
          <>
            <label htmlFor="gerencia" className={modal.rotulo}>
              Gerência (do Winthor)
            </label>
            <select
              id="gerencia"
              className={styles.escolha}
              value={codigo}
              disabled={gerencias === null}
              onChange={(e) => escolher(e.target.value)}
            >
              <option value="">{gerencias === null ? "Carregando as gerências..." : "Escolha a gerência"}</option>
              {(gerencias ?? []).map((g) => (
                <option key={g.codgerente} value={g.codgerente} disabled={!!g.ja_tem_acesso}>
                  {g.nome} · {g.supervisores} {g.supervisores === 1 ? "equipe" : "equipes"}
                  {g.ja_tem_acesso ? ` (já tem: ${g.ja_tem_acesso.nome})` : ""}
                </option>
              ))}
            </select>

            {escolhida && (
              <div className={styles.achado}>
                <strong>{escolhida.nome}</strong>
                <span>
                  Código {escolhida.codgerente} · {escolhida.supervisores} equipes · {escolhida.vendedores} vendedores com venda nos últimos 6 meses
                </span>
              </div>
            )}

            <label htmlFor="nome-gerente" className={modal.rotulo}>
              Nome do gerente
            </label>
            <input id="nome-gerente" autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} />

            <label htmlFor="email-gerente" className={modal.rotulo}>
              E-mail (é o login dele)
            </label>
            <input
              id="email-gerente"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEmailMexido(true);
              }}
            />
            <label htmlFor="senha-gerente" className={modal.rotulo}>
              Senha
            </label>
            <CampoSenha id="senha-gerente" valor={senha} onChange={setSenha} />

            {erro && (
              <p className={modal.erro} role="alert">
                {erro}
              </p>
            )}

            <div className={modal.botoes}>
              <button type="button" className={modal.cancelar} onClick={onFechar}>
                Cancelar
              </button>
              <button type="button" className={modal.enviar} onClick={criar} disabled={criando || gerencias === null}>
                <UserPlus size={18} />
                {criando ? "Criando..." : "Criar acesso"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- janela: novo acesso da diretoria
function NovaDiretoria({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [emailMexido, setEmailMexido] = useState(false);
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState("");
  const [criando, setCriando] = useState(false);
  const [pronto, setPronto] = useState<{ nome: string; mensagem: string } | null>(null);

  async function criar() {
    setErro("");
    if (nome.trim().length < 3) return setErro("Digite o nome.");
    setCriando(true);
    try {
      const r = await robo<{ nome: string }>({ acao: "criar_diretoria", nome, email, senha });
      setPronto({ nome: r.nome, mensagem: mensagemDeAcesso(r.nome, email.trim().toLowerCase(), senha, false, "diretoria") });
      onCriado();
    } catch (e) {
      setErro((e as Error).message);
    }
    setCriando(false);
  }

  return (
    <div className={modal.fundo} onClick={onFechar}>
      <div className={modal.janela} role="dialog" aria-modal="true" aria-labelledby="titulo-dir" onClick={(e) => e.stopPropagation()}>
        <div className={modal.topo}>
          <div>
            <h2 id="titulo-dir">{pronto ? "Acesso criado" : "Novo acesso da diretoria"}</h2>
            <p>{pronto ? `${pronto.nome} já pode entrar no app` : "Vê a empresa toda, inclusive lucro e margem"}</p>
          </div>
          <button type="button" className={modal.fechar} aria-label="Fechar" onClick={onFechar}>
            <X size={20} />
          </button>
        </div>

        {pronto ? (
          <>
            <p className={styles.sucesso}>
              <Check size={18} /> Login criado.
            </p>
            <p className={styles.dica}>Envie esta mensagem (WhatsApp, por exemplo):</p>
            <MensagemParaCopiar texto={pronto.mensagem} />
            <button type="button" className={`${modal.enviar} ${styles.concluir}`} onClick={onFechar}>
              Concluir
            </button>
          </>
        ) : (
          <>
            <label htmlFor="nome-diretoria" className={modal.rotulo}>
              Nome
            </label>
            <input
              id="nome-diretoria"
              autoComplete="off"
              placeholder="Ex.: Ana Souza"
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                if (!emailMexido) setEmail(emailDiretoria(e.target.value));
              }}
            />
            <label htmlFor="email-diretoria" className={modal.rotulo}>
              E-mail (é o login)
            </label>
            <input
              id="email-diretoria"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEmailMexido(true);
              }}
            />
            <label htmlFor="senha-diretoria" className={modal.rotulo}>
              Senha
            </label>
            <CampoSenha id="senha-diretoria" valor={senha} onChange={setSenha} />

            {erro && (
              <p className={modal.erro} role="alert">
                {erro}
              </p>
            )}

            <div className={modal.botoes}>
              <button type="button" className={modal.cancelar} onClick={onFechar}>
                Cancelar
              </button>
              <button type="button" className={modal.enviar} onClick={criar} disabled={criando}>
                <UserPlus size={18} />
                {criando ? "Criando..." : "Criar acesso"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- janela: nova senha
function NovaSenha({ acesso, onFechar }: { acesso: Acesso; onFechar: () => void }) {
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState("");

  async function salvar() {
    setErro("");
    setSalvando(true);
    try {
      await robo({ acao: "nova_senha", id: acesso.id, senha });
      setMensagem(mensagemDeAcesso(acesso.nome, acesso.email ?? "", senha, true, acesso.papel));
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  return (
    <div className={modal.fundo} onClick={onFechar}>
      <div className={modal.janela} role="dialog" aria-modal="true" aria-labelledby="titulo-senha" onClick={(e) => e.stopPropagation()}>
        <div className={modal.topo}>
          <div>
            <h2 id="titulo-senha">Nova senha</h2>
            <p>
              {acesso.nome} · {acesso.email}
            </p>
          </div>
          <button type="button" className={modal.fechar} aria-label="Fechar" onClick={onFechar}>
            <X size={20} />
          </button>
        </div>

        {mensagem ? (
          <>
            <p className={styles.sucesso}>
              <Check size={18} /> Senha trocada. A antiga não funciona mais.
            </p>
            <MensagemParaCopiar texto={mensagem} />
            <button type="button" className={`${modal.enviar} ${styles.concluir}`} onClick={onFechar}>
              Concluir
            </button>
          </>
        ) : (
          <>
            <label htmlFor="nova-senha" className={modal.rotulo}>
              Nova senha
            </label>
            <CampoSenha id="nova-senha" valor={senha} onChange={setSenha} />
            {erro && (
              <p className={modal.erro} role="alert">
                {erro}
              </p>
            )}
            <div className={modal.botoes}>
              <button type="button" className={modal.cancelar} onClick={onFechar}>
                Cancelar
              </button>
              <button type="button" className={modal.enviar} onClick={salvar} disabled={salvando}>
                <KeyRound size={18} />
                {salvando ? "Salvando..." : "Trocar senha"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
// ---------------------------------------------------------------- uma linha da lista (vendedor ou supervisor)
function LinhaAcesso({
  acesso,
  detalhe,
  mudando,
  onNovaSenha,
  onAlternar,
}: {
  acesso: Acesso & { ultimo_acesso: string | null };
  detalhe: string;
  mudando: boolean;
  onNovaSenha: () => void;
  onAlternar: () => void;
}) {
  return (
    <li className={acesso.ativo ? styles.item : styles.itemDesativado}>
      <span className={styles.avatar}>{iniciais(acesso.nome)}</span>
      <span className={styles.info}>
        <strong>{acesso.nome}</strong>
        <small>{detalhe}</small>
        <small className={styles.email}>{acesso.email ?? "sem e-mail"}</small>
        <small>{acesso.ultimo_acesso ? `Último acesso ${tempoRelativo(acesso.ultimo_acesso)}` : "Ainda não entrou"}</small>
      </span>
      <span className={styles.lado}>
        <span className={acesso.ativo ? styles.seloAtivo : styles.seloInativo}>{acesso.ativo ? "Ativo" : "Desativado"}</span>
        <span className={styles.acoes}>
          {acesso.ativo && (
            <button type="button" className={styles.acao} onClick={onNovaSenha}>
              <KeyRound size={16} />
              Nova senha
            </button>
          )}
          <button
            type="button"
            className={acesso.ativo ? styles.acaoPerigo : styles.acao}
            onClick={onAlternar}
            disabled={mudando}
          >
            {acesso.ativo ? <UserX size={16} /> : <UserCheck size={16} />}
            {mudando ? "..." : acesso.ativo ? "Desativar" : "Reativar"}
          </button>
        </span>
      </span>
    </li>
  );
}

// ---------------------------------------------------------------- tela "Acessos"
export default function Vendedores() {
  const mostrarAviso = useAviso();
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [supervisores, setSupervisores] = useState<Supervisor[]>([]);
  const [gerentes, setGerentes] = useState<Gerente[]>([]);
  const [diretoria, setDiretoria] = useState<Diretor[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [criando, setCriando] = useState<"" | Papel>("");
  const [trocandoSenha, setTrocandoSenha] = useState<Acesso | null>(null);
  const [mudando, setMudando] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await robo<{ vendedores: Vendedor[]; supervisores?: Supervisor[]; gerentes?: Gerente[]; diretoria?: Diretor[] }>({ acao: "listar" });
      setVendedores(r.vendedores);
      setSupervisores(r.supervisores ?? []);
      setGerentes(r.gerentes ?? []);
      setDiretoria(r.diretoria ?? []);
      setErro("");
    } catch (e) {
      setErro((e as Error).message);
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function alternarAtivo(a: Acesso) {
    if (a.ativo && !window.confirm(`Desativar o acesso de ${a.nome}? Ele(a) não vai conseguir entrar no app.`)) return;
    setMudando(a.id);
    try {
      await robo({ acao: "ativar", id: a.id, ativo: !a.ativo });
      mostrarAviso(a.ativo ? `${a.nome}: acesso desativado.` : `${a.nome}: acesso reativado.`);
      await carregar();
    } catch (e) {
      mostrarAviso((e as Error).message, "erro");
    }
    setMudando(null);
  }

  const ativos = vendedores.filter((v) => v.ativo).length;
  const supAtivos = supervisores.filter((s) => s.ativo).length;
  const gerAtivos = gerentes.filter((g) => g.ativo).length;
  const dirAtivos = diretoria.filter((d) => d.ativo).length;
  const conta = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

  return (
    <section>
      <div className={tela.cabecalho}>
        <div>
          <h1>Acessos</h1>
          <p>
            {carregando
              ? "Carregando..."
              : `Com acesso ativo: ${conta(dirAtivos, "na diretoria", "na diretoria")}, ${conta(gerAtivos, "gerente", "gerentes")}, ${conta(supAtivos, "supervisor", "supervisores")} e ${conta(ativos, "vendedor", "vendedores")}`}
          </p>
        </div>
        <button type="button" className={styles.novo} onClick={() => setCriando("vendedor")}>
          <UserPlus size={18} />
          <span>Novo vendedor</span>
        </button>
      </div>

      {carregando ? (
        <Esqueleto linhas={3} />
      ) : erro ? (
        <p className={tela.erroCarregar}>{erro}</p>
      ) : (
        <>
          {/* Diretoria */}
          <div className={styles.secao}>
            <h2>Diretoria</h2>
            <button type="button" className={styles.acao} onClick={() => setCriando("diretoria")}>
              <UserPlus size={16} />
              Novo acesso
            </button>
          </div>
          {diretoria.length === 0 ? (
            <p className={styles.semNinguem}>Ninguém da diretoria ainda. A diretoria vê a empresa toda, com lucro e margem.</p>
          ) : (
            <ul className={styles.lista}>
              {diretoria.map((d) => (
                <LinhaAcesso
                  key={d.id}
                  acesso={{ ...d, papel: "diretoria" }}
                  detalhe="Diretoria · empresa toda, com lucro e margem"
                  mudando={mudando === d.id}
                  onNovaSenha={() => setTrocandoSenha({ ...d, papel: "diretoria" })}
                  onAlternar={() => alternarAtivo({ ...d, papel: "diretoria" })}
                />
              ))}
            </ul>
          )}

          {/* Gerentes */}
          <div className={styles.secao}>
            <h2>Gerentes</h2>
            <button type="button" className={styles.acao} onClick={() => setCriando("gerente")}>
              <UserPlus size={16} />
              Novo gerente
            </button>
          </div>
          {gerentes.length === 0 ? (
            <p className={styles.semNinguem}>Nenhum gerente ainda. O gerente vê a meta da gerência, as equipes e os vendedores, sem lucro e margem.</p>
          ) : (
            <ul className={styles.lista}>
              {gerentes.map((g) => (
                <LinhaAcesso
                  key={g.id}
                  acesso={{ ...g, papel: "gerente" }}
                  detalhe={`Gerência ${g.codgerente} · sem lucro e margem`}
                  mudando={mudando === g.id}
                  onNovaSenha={() => setTrocandoSenha({ ...g, papel: "gerente" })}
                  onAlternar={() => alternarAtivo({ ...g, papel: "gerente" })}
                />
              ))}
            </ul>
          )}

          {/* Supervisores */}
          <div className={styles.secao}>
            <h2>Supervisores</h2>
            <button type="button" className={styles.acao} onClick={() => setCriando("supervisor")}>
              <UserPlus size={16} />
              Novo supervisor
            </button>
          </div>
          {supervisores.length === 0 ? (
            <p className={styles.semNinguem}>
              Nenhum supervisor ainda. O supervisor vê os vendedores da equipe dele e os clientes de cada um.
            </p>
          ) : (
            <ul className={styles.lista}>
              {supervisores.map((s) => (
                <LinhaAcesso
                  key={s.id}
                  acesso={{ ...s, papel: "supervisor" }}
                  detalhe={`${s.empresa ? `${s.empresa} · ` : ""}${s.equipe} · ${s.vendedores} ${s.vendedores === 1 ? "vendedor" : "vendedores"}`}
                  mudando={mudando === s.id}
                  onNovaSenha={() => setTrocandoSenha({ ...s, papel: "supervisor" })}
                  onAlternar={() => alternarAtivo({ ...s, papel: "supervisor" })}
                />
              ))}
            </ul>
          )}

          {/* Vendedores */}
          <div className={styles.secao}>
            <h2>Vendedores</h2>
          </div>
          {vendedores.length === 0 ? (
            <div className={tela.vazio}>
              <Users size={28} />
              <strong>Nenhum vendedor com acesso</strong>
              <span>Toque em “Novo vendedor” e digite o código RCA.</span>
            </div>
          ) : (
            <ul className={styles.lista}>
              {vendedores.map((v) => (
                <LinhaAcesso
                  key={v.id}
                  acesso={{ ...v, papel: "vendedor" }}
                  detalhe={`${v.empresa ? `${v.empresa} · ` : ""}RCA ${v.codusur} · ${v.clientes} clientes`}
                  mudando={mudando === v.id}
                  onNovaSenha={() => setTrocandoSenha({ ...v, papel: "vendedor" })}
                  onAlternar={() => alternarAtivo({ ...v, papel: "vendedor" })}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {criando === "vendedor" && <NovoVendedor onFechar={() => setCriando("")} onCriado={carregar} />}
      {criando === "supervisor" && <NovoSupervisor onFechar={() => setCriando("")} onCriado={carregar} />}
      {criando === "gerente" && <NovoGerente onFechar={() => setCriando("")} onCriado={carregar} />}
      {criando === "diretoria" && <NovaDiretoria onFechar={() => setCriando("")} onCriado={carregar} />}
      {trocandoSenha && <NovaSenha acesso={trocandoSenha} onFechar={() => setTrocandoSenha(null)} />}

      <p className={styles.rodape}>
        <Plus size={14} /> Os clientes de um acesso novo aparecem em alguns segundos. Depois, se atualizam sozinhos
        sempre que o Power BI atualizar.
      </p>
    </section>
  );
}
