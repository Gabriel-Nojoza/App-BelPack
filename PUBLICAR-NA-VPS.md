# Publicar o BIGO da BelPack na VPS (sem domínio, pelo IP)

Endereço final: **http://72.60.12.165:3030**
Não mexe na plataforma (porta 3000), no robô do WhatsApp (3010) nem na demonstração (3020).
Os comandos são para o terminal da VPS (Hostinger > VPS > Terminal do navegador, ou SSH como root).

## 1. Conferir o Node no servidor
```bash
node -v
```
Precisa ser **20.9 ou mais novo** (o Next.js 16 exige). A demonstração já roda com v20.20.2, então está ok.

## 2. Chave de leitura do GitHub (só na primeira vez)
O repositório é **privado**: a VPS precisa de uma chave que só deixa LER o código.
```bash
ssh-keygen -t ed25519 -f ~/.ssh/belpack_github -N "" -C "vps-belpack"
cat ~/.ssh/belpack_github.pub
```
Copiar a linha que aparece (começa com `ssh-ed25519`) e colar no GitHub:
repositório **belpack** > Settings > **Deploy keys** > Add deploy key > título `VPS Hostinger` > colar > **NÃO** marcar
"Allow write access" > Add key.

Depois, ensinar a VPS a usar essa chave para o GitHub:
```bash
cat >> ~/.ssh/config <<'EOF'
Host github-belpack
  HostName github.com
  User git
  IdentityFile ~/.ssh/belpack_github
  IdentitiesOnly yes
EOF
ssh -o StrictHostKeyChecking=accept-new -T github-belpack
```
A última linha deve responder algo como "Hi Gabriel-Nojoza/belpack! You've successfully authenticated".

## 3. Trazer o código
```bash
cd /root
git clone github-belpack:Gabriel-Nojoza/belpack.git
cd belpack
```

## 4. Configuração (só a parte pública)
```bash
nano .env.local
```
Colar estas 2 linhas e salvar (Ctrl+O, Enter, Ctrl+X):
```
NEXT_PUBLIC_SUPABASE_URL=https://vmknslgcchpaqjtwogyt.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=(a "anon" / publishable key do projeto belpack no Supabase)
```
Nada mais: as chaves do Power BI e a chave secreta do Supabase **não** vão para o servidor (ficam no Supabase,
em Edge Functions > Secrets). O `NEXT_PUBLIC_ROBOS_LOCAIS` também não: no servidor o app usa os robôs publicados.

## 5. Instalar e montar
```bash
npm ci
npm run build
```

## 6. Ligar com o PM2
```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 list
```
Deve aparecer `belpack` como **online**, ao lado do `solucao-demo` e do `dashpro-app`.

## 7. Abrir a porta 3030
```bash
ufw status
ufw allow 3030/tcp
```
(Se o `ufw status` disser "inactive", pule o `ufw allow`.)
No painel da Hostinger: VPS > Firewall > se existir regra, adicionar **TCP 3030** liberado.

## 8. Testar
No navegador (computador ou celular): **http://72.60.12.165:3030**

## Atualizar depois (quando o código mudar)
```bash
cd /root/belpack
git pull
npm ci
npm run build
pm2 restart belpack
```

## Quando tiver domínio
Criar o subdomínio (ex.: belpack.bigo.com.br) apontando para o IP, um bloco do nginx levando para a porta 3030
e o certbot para o cadeado (ver `estudos\bigo-um-dominio-varios-clientes.md`). Aí pode fechar a porta 3030 no firewall.
Sem https, o celular não deixa "instalar" o app na tela inicial; com o domínio isso resolve.
