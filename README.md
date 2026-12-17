# Calculadora de Escala

Página web com login onde cada pessoa salva a própria escala de trabalho
(padrão **6x2 · 6x2 · 6x2 · 5x3**, ciclo de 32 dias — e também 6x1, 5x2 e 12x36)
e vê, ao entrar, se hoje é trabalho ou folga, a posição no ciclo, a próxima
folga e um calendário mensal completo.

**Stack:** Vite + TypeScript (sem framework) + Supabase (Auth e Postgres com RLS).
Deploy pensado para a Vercel.

## Passo a passo para colocar no ar

### 1. Criar o projeto no Supabase

1. Acesse [supabase.com](https://supabase.com) e crie uma conta (pode ser com o GitHub).
2. **New project**: dê um nome (ex.: `escala-app`), crie uma senha forte para o
   banco (guarde essa senha) e escolha a região **South America (São Paulo)**.
3. Aguarde o projeto terminar de provisionar (1–2 minutos).

### 2. Criar a tabela

1. No menu lateral, abra **SQL Editor → New query**.
2. Cole todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e clique em **Run**.
3. Deve aparecer "Success". Isso cria a tabela `public.escalas` com segurança
   por linha (RLS): cada usuário só acessa a própria escala.

### 3. Pegar a URL e a chave pública

1. **Settings → API** (em projetos novos: **Settings → API Keys**).
2. Copie a **Project URL** e a chave **`anon` `public`**.
3. ⚠️ Use só a chave **anon**. A `service_role` é secreta e **nunca** vai
   para o navegador nem para o GitHub.

### 4. (Recomendado) Ajustar a confirmação de e-mail

Por padrão, o Supabase manda um e-mail de confirmação no cadastro. Para uso
interno (você e colegas), o mais prático é desligar:

**Authentication → Sign In / Providers → Email → Confirm email: desligado.**

Assim a pessoa cria a conta e já entra direto. Se preferir manter a
confirmação, a página avisa o usuário para confirmar o e-mail antes de entrar
— só lembre que o plano gratuito tem limite baixo de e-mails por hora.

### 5. Subir o código no GitHub

1. Crie um repositório novo (ex.: `escala-app`) — pode ser público, **não há
   nenhuma chave no código**.
2. Envie os arquivos deste projeto para a branch `main`
   (o `.env` fica de fora pelo `.gitignore`).

### 6. Importar na Vercel

1. Na Vercel: **Add New → Project → Import** o repositório `escala-app`.
2. Framework preset: **Vite** (ela detecta sozinha).
   Build command `npm run build`, output directory `dist`.
3. Antes de clicar em Deploy, abra **Environment Variables** e cadastre:

   | Nome | Valor |
   |---|---|
   | `VITE_SUPABASE_URL` | a Project URL do passo 3 |
   | `VITE_SUPABASE_ANON_KEY` | a chave anon public do passo 3 |

4. **Deploy**. Ao abrir o endereço, crie sua conta, responda os 4 passos
   (nome → modelo → etapa → dia que a etapa começou) e pronto: nas próximas
   visitas você entra e já cai direto no resultado.

> Se você esquecer as variáveis, a página mostra um aviso amigável pedindo a
> configuração. Depois de cadastrá-las, faça um **Redeploy** para valerem.

### 7. Depois do deploy: apontar os e-mails para o site (importante)

Sem isso, os links de confirmação de e-mail e de **"esqueci minha senha"**
apontam para `localhost` e não funcionam para ninguém.

1. Copie o endereço final da Vercel (ex.: `https://escala-facil.vercel.app`).
2. No Supabase: **Authentication → URL Configuration**.
3. **Site URL**: cole o endereço da Vercel.
4. **Redirect URLs**: adicione o mesmo endereço (e, se for testar local,
   `http://localhost:5173` também).
5. **Save**.

Pronto: quem esquecer a senha toca em "Receber link por e-mail" na tela de
login, recebe o link, cria a senha nova e já cai na própria escala.

## Rodar localmente

```bash
npm install
cp .env.example .env   # preencha com a URL e a chave anon do seu Supabase
npm run dev
```

## Como o cálculo funciona

- **Padrão Ambev:** blocos de 6 trabalho + 2 folga, 6+2, 6+2 e 5+3.
  Ciclo total de **32 dias** (23 trabalhados, 9 de folga), repetindo para sempre.
- A pessoa informa em qual **etapa** está (1ª, 2ª ou 3ª semana 6x2, ou a
  semana 5x3) e o **dia em que essa etapa começou** (primeiro dia de trabalho
  do bloco). Com isso a posição exata no ciclo é conhecida e qualquer data —
  passada ou futura — é calculada por aritmética de dias, sem erro de fuso.
- A escala fica salva na tabela `escalas`, uma por usuário, protegida por RLS.

## Instalar como aplicativo (PWA)

O Escala Fácil pode ser instalado na tela inicial do celular:

- Um pop-up estilizado convida a instalar ~2,5 segundos depois que a home
  ou a tela principal abre, inclusive na primeira visita (no máximo uma vez
  por sessão). No Android/Chrome ele usa o fluxo nativo de instalação — se
  o prompt do navegador ainda não chegou, mostra as instruções do menu
  **⋮ → Instalar aplicativo**; no iPhone/Safari, o passo a passo
  **Compartilhar → Adicionar à Tela de Início**.
- Se a pessoa tocar em **Agora não**, o convite só volta depois de 7 dias.
- Enquanto não estiver instalado, fica a opção permanente: uma aba
  discreta **Instalar app** saindo da lateral da tela (e **Instalar
  aplicativo** na tela principal). Depois de instalado e aberto como
  aplicativo, o convite e a aba somem.

## Área do admin

Quem administra o app enxerga um link **Admin** no topo (e pode abrir
direto pelo endereço com `#admin` no final). O painel mostra KPIs
(colaboradores, novos na semana, escalas configuradas, marcações),
gráficos animados (cadastros por dia, modelos mais usados, marcações por
tipo), a lista de colaboradores com busca/ordenação/detalhe e a seção
**Monetização (em breve)** com planos e espaços de anúncio — estrutura
pronta, tudo desligado, sem cobrança.

Para ativar, rode a migração
`supabase/migrations/20261217020000_admin_e_monetizacao.sql` no
**SQL Editor** do Supabase. Ela cria a tabela `public.admins` (com
`eclesia082@gmail.com` como admin), as funções seguras `eh_admin()`,
`admin_colaboradores()` e `admin_resumo()` — que só retornam dados se o
e-mail de quem chama estiver em `admins` — e as tabelas `planos`,
`assinaturas` e `espacos_anuncio` com RLS. Para dar acesso a outra
pessoa depois, basta inserir o e-mail dela em `public.admins` pelo
Table Editor/SQL. Usuários comuns não veem o link e, se tentarem abrir
`#admin`, recebem "acesso negado" (o banco também nega os dados).

As consultas do painel passam por um proxy same-origin
(`api/supabase-proxy.js`, função serverless da Vercel): o navegador chama
`/api/supabase-proxy` e a função repassa ao Supabase com o token do
usuário, só para caminhos de uma allowlist (RPCs do admin e
`planos`/`espacos_anuncio`). Se o proxy não existir no deploy, o painel
cai automaticamente para a chamada direta. Para depurar tempos de
conexão, abra o app com `#diagnostico` no final do endereço.
