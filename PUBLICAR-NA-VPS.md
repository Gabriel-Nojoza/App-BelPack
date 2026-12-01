# Publicar o BIGO da BelPack na VPS (sem domínio, pelo IP)

Endereço final: **http://IP-DA-VPS:3030**
Não mexe na plataforma (porta 3000), no robô do WhatsApp (3010) nem na demonstração (3030).

## 1. Conferir o Node no servidor
```bash
node -v
```
Precisa ser **20.9 ou mais novo** (o Next.js 16 exige). A plataforma já usa Node, então deve estar ok.

## 2. Trazer o código
Pelo repositório privado do GitHub (só da BelPack):
```bash
cd /root
git clone https://github.com/SEU-USUARIO/belpack.git
cd belpack
```

## 3. Configuração (o mesmo .env.local do computador, só a parte pública)
```bash
nano .env.local
```
Colar estas 2 linhas (a chave é a "anonymous API key" do projeto Supabase da BelPack) e salvar (Ctrl+O, Enter, Ctrl+X):
```
NEXT_PUBLIC_SUPABASE_URL=https://ID-DO-PROJETO-BELPACK.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
```
As chaves do Power BI NÃO vão para o servidor: elas ficam só no Supabase (Secrets).

## 4. Instalar e montar
```bash
npm ci
npm run build
```

## 5. Ligar com o PM2
```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 list
```
Deve aparecer `belpack` como **online**, ao lado do `dashpro-app`.

## 6. Abrir a porta 3030
No servidor:
```bash
ufw status
ufw allow 3030/tcp
```
(Se o `ufw status` disser "inactive", pule o `ufw allow`.)
No painel da Hostinger: VPS > Firewall > se existir regra, adicionar **TCP 3030** liberado.

## 7. Testar
No navegador: **http://IP-DA-VPS:3030**

## Atualizar depois (quando o código mudar)
```bash
cd /root/belpack
git pull
npm ci
npm run build
pm2 restart belpack
```

## Quando tiver domínio
Criar o subdomínio (ex.: belpack.seudominio.com.br) apontando para o IP, um bloco do nginx levando para a porta 3030
e o certbot para o cadeado. Aí pode fechar a porta 3030 no firewall.
