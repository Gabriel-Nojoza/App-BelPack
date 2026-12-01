#!/usr/bin/env bash
# Publica os robôs (Edge Functions) no Supabase da BelPack, sem copiar e colar no painel.
#
# Uso:  npm run publicar              -> publica os 3 robôs
#       npm run publicar -- ritmo-bi  -> publica só um
#
# Precisa no .env.local (nunca vai para o git):
#   SUPABASE_ACCESS_TOKEN=sbp_...   token só com "Edge Functions: Read and write" no projeto belpack
#   (Supabase > ícone da conta > Account preferences > Access Tokens; vale 90 dias)
set -euo pipefail
cd "$(dirname "$0")/.."

PROJETO="vmknslgcchpaqjtwogyt" # Supabase da BelPack

set -a
# shellcheck disable=SC1091
. ./.env.local
set +a
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "Falta SUPABASE_ACCESS_TOKEN no .env.local (veja o começo deste arquivo)." >&2
  exit 1
fi

# "Verify JWT": ritmo-bi e gerenciar-vendedores conferem o login sozinhos (desligado);
# sincronizar-clientes só aceita a chave do agendamento (ligado).
publicar() {
  local nome="$1" jwt="$2"
  local flag=""
  [ "$jwt" = "nao" ] && flag="--no-verify-jwt"
  echo "== publicando $nome"
  npx --yes supabase@latest functions deploy "$nome" --project-ref "$PROJETO" $flag --use-api --yes
}

ROBOS="${1:-todos}"
case "$ROBOS" in
  ritmo-bi) publicar ritmo-bi nao ;;
  gerenciar-vendedores) publicar gerenciar-vendedores nao ;;
  sincronizar-clientes) publicar sincronizar-clientes sim ;;
  todos)
    publicar ritmo-bi nao
    publicar gerenciar-vendedores nao
    publicar sincronizar-clientes sim
    ;;
  *) echo "Robô desconhecido: $ROBOS (use ritmo-bi, gerenciar-vendedores ou sincronizar-clientes)" >&2; exit 1 ;;
esac
echo "Pronto."
