# Publicar a demonstração na VPS (sem domínio, pelo IP)

Endereço final: **http://IP-DA-VPS:3020**
Não mexe na plataforma que já roda lá (porta 3000) nem no robô do WhatsApp (porta 3010).

## 1. Conferir o Node no servidor
```bash
node -v
```
Precisa ser **20.9 ou mais novo** (o Next.js 16 exige). A plataforma já usa Node, então deve estar ok.

## 2. Trazer o código
Pelo repositório privado do GitHub (só da demonstração):
```bash
cd /root
git clone https://github.com/SEU-USUARIO/solucao-demo.git
cd solucao-demo
```

## 3. Configuração (o mesmo .env.local do computador, só a parte pública)
```bash
nano .env.local
```
Colar estas 2 linhas (a chave é a "anonymous API key" do projeto Portifolio) e salvar (Ctrl+O, Enter, Ctrl+X):
```
NEXT_PUBLIC_SUPABASE_URL=https://bawubmfgctumajansgpo.supabase.co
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
Deve aparecer `solucao-demo` como **online**, ao lado do `dashpro-app`.

## 6. Abrir a porta 3020
No servidor:
```bash
ufw status
ufw allow 3020/tcp
```
(Se o `ufw status` disser "inactive", pule o `ufw allow`.)
No painel da Hostinger: VPS > Firewall > se existir regra, adicionar **TCP 3020** liberado.

## 7. Testar
No navegador: **http://IP-DA-VPS:3020**

## Atualizar depois (quando o código mudar)
```bash
cd /root/solucao-demo
git pull
npm ci
npm run build
pm2 restart solucao-demo
```

## Quando tiver domínio
Criar o subdomínio (ex.: demo.seudominio.com.br) apontando para o IP, um bloco do nginx levando para a porta 3020
e o certbot para o cadeado. Aí pode fechar a porta 3020 no firewall.
