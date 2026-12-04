"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { MARCA } from "@/lib/marca";
import styles from "./login.module.css";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [verSenha, setVerSenha] = useState(false);
  const [erro, setErro] = useState("");
  const [entrando, setEntrando] = useState(false);

  // Libera o formulÃ¡rio ao voltar de outro acesso, mesmo se a rota vier do cache.
  useEffect(() => {
    setEntrando(false);
    const { data: inscricao } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_OUT") {
        setEntrando(false);
        setSenha("");
        setErro("");
      }
    });
    return () => inscricao.subscription.unsubscribe();
  }, []);

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro("");

    if (!email.includes("@")) {
      setErro("Digite um e-mail válido.");
      return;
    }
    if (senha.length < 6) {
      setErro("A senha tem pelo menos 6 caracteres.");
      return;
    }

    setEntrando(true);

    // 1) Confere e-mail e senha no Supabase.
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password: senha,
    });

    if (error) {
      setEntrando(false);
      if (error.message.includes("Invalid login credentials")) {
        setErro("E-mail ou senha incorretos.");
      } else if (error.message.includes("fetch")) {
        setErro("Sem conexão. Confira a internet e tente de novo.");
      } else {
        setErro("Não foi possível entrar: " + error.message);
      }
      return;
    }

    // 2) Confere se essa pessoa tem acesso ao app (tem perfil e está ativa).
    const { data: perfil } = await supabase
      .from("bigo_perfis")
      .select("ativo")
      .eq("id", data.user.id)
      .maybeSingle();

    if (!perfil || !perfil.ativo) {
      await supabase.auth.signOut();
      setEntrando(false);
      setErro(`Seu usuário não tem acesso ao ${MARCA.nome}. Fale com o administrador.`);
      return;
    }

    // 3) Tudo certo: vai para a tela inicial.
    router.replace("/inicio");
  }

  return (
    <main className={styles.tela}>
      <div className={styles.marca} role="img" aria-label={MARCA.empresa} />

      <section className={styles.lado}>
        <form className={styles.cartao} onSubmit={entrar} noValidate>
          <p className={styles.app}>{MARCA.nome}</p>
          <h1>Entrar</h1>
          <p className={styles.dica}>{MARCA.dicaLogin}</p>

          <label htmlFor="email">E-mail</label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            placeholder={MARCA.exemploEmail}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <label htmlFor="senha">Senha</label>
          <div className={styles.campoSenha}>
            <input
              id="senha"
              type={verSenha ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Sua senha"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
            <button type="button" className={styles.mostrar} onClick={() => setVerSenha(!verSenha)}>
              {verSenha ? "Esconder" : "Mostrar"}
            </button>
          </div>

          {erro && (
            <p className={styles.erro} role="alert">
              {erro}
            </p>
          )}

          <button type="submit" className={styles.entrar} disabled={entrando}>
            {entrando ? "Entrando..." : "Entrar"}
          </button>

          <p className={styles.ajuda}>Esqueceu a senha? Fale com o administrador.</p>
        </form>
      </section>
    </main>
  );
}
