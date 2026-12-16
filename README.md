# Finanças pessoais

App de finanças pessoais para iPhone (e qualquer navegador) com:

- **Lançamento manual** de entradas e saídas, com categoria, conta/cartão e data.
- **Captura automática** de avisos do banco via app **Atalhos** do iPhone: SMS, e-mail e compras com
  Apple Pay viram lançamentos sozinhos, já categorizados.
- **Resumo do mês**: saldo, entradas, saídas, comparação com o mês anterior, saldo dia a dia e gastos por categoria.
- **Orçamento por categoria**: quanto você planeja gastar por mês em cada categoria, quanto já saiu e o que resta,
  com alerta em verde, âmbar (85%+) e vermelho (estourou). Dá para começar pela média dos últimos 3 meses.
  Há um orçamento padrão e cada mês pode ter o seu próprio (por exemplo, dezembro maior).
- **Parcelas e repetições**: ao lançar, escolha "Parcelado" (divide o total ou repete o valor da parcela) ou
  "Todo mês" e por quantos meses. As parcelas futuras aparecem como agendadas, entram no orçamento de cada mês
  e no cartão "Já comprometido nos próximos meses". Editar ou excluir vale para uma parcela ou "esta e as próximas".
  Na nuvem, rode o `schema.sql` atualizado uma vez (pode repetir, não apaga nada).
- **Categorias de entrada próprias**: ao escolher Entrada, o lançamento mostra Salário, Rendimentos, Décimo terceiro e
  Férias (mais Transferências e Outros). Em Ajustes você cria categorias novas de saída ou de entrada.
- **Forma de pagamento**: cada saída pode ser marcada como cartão de crédito ou dinheiro. O app lembra a última
  escolha, sugere crédito em compras parceladas e reconhece nos avisos capturados (crédito/cartão/Apple Pay ou
  débito/Pix). Aparece na lista, nos filtros, no Resumo e na planilha. Na nuvem, rode o `schema.sql` atualizado uma vez.
- **Patrimônio e investimentos**: cadastre contas, investimentos (renda fixa, Tesouro, ações, FIIs, previdência, cripto…),
  bens e dívidas, e atualize os saldos uma vez por mês. Mostra o patrimônio líquido e sua evolução, a divisão dos
  investimentos por classe, o rendimento estimado (descontando as aplicações lançadas na categoria Investimentos)
  e quantos meses de gastos a reserva de emergência cobre. Fica salvo junto das preferências: na nuvem, não precisa
  rodar nada novo no Supabase.
- Regras de categoria que aprendem com você, exportação para planilha (CSV) e backup.

É um site estático (HTML, CSS e JavaScript, sem etapa de build) que se instala na Tela de Início como um app (PWA).

## Como colocar no ar

### 1. Publicar o app (GitHub Pages)

Todos os arquivos ficam na raiz do repositório, sem pastas (fora a `.github`), para o upload pelo navegador funcionar.

1. No GitHub, abra o repositório → **Settings** → **Pages** → em **Source**, escolha **Deploy from a branch**,
   branch **main**, pasta **/ (root)** → **Save**.
2. Em 1 ou 2 minutos o endereço aparece no topo de Settings → Pages, algo como
   `https://SEU-USUARIO.github.io/financas-pessoais/`.

Opcional: com **Source = GitHub Actions**, o workflow `.github/workflows/pages.yml` roda os testes antes de publicar.

### 2. Instalar no iPhone

Abra o endereço no **Safari** → botão **Compartilhar** → **Adicionar à Tela de Início**.

Neste ponto o app já funciona no modo **Neste aparelho** (dados só no iPhone). Para a captura automática,
siga os passos 3 e 4.

### 3. Banco de dados na nuvem (Supabase, gratuito)

1. Crie uma conta e um projeto em [supabase.com](https://supabase.com).
2. No projeto: **SQL Editor** → **New query** → cole o conteúdo de [`schema.sql`](schema.sql) → **Run**.
3. **Authentication → URL Configuration**: em **Site URL**, coloque o endereço do GitHub Pages
   (assim o link de confirmação do e-mail volta para o app). Se preferir, desligue a confirmação de e-mail
   em **Authentication → Sign In / Providers → Email → Confirm email**.
4. **Project Settings → API** (ou **API Keys**): copie a **Project URL** e a chave **anon public** (ou **publishable**).
5. No app: **Ajustes** → **Nuvem (Supabase)** → cole URL e chave → **Salvar conexão** → **Criar conta** → **Entrar**.
6. Se já tinha lançamentos no modo local, use **Enviar lançamentos deste aparelho para a nuvem**.

### 4. Atalhos do iPhone

Em **Ajustes** → **Gerar chave do Atalho**, e siga o passo a passo em [`ATALHOS.md`](ATALHOS.md).

## Como funciona a captura

```
SMS / e-mail / Apple Pay
        │  automação do app Atalhos (Executar Imediatamente)
        ▼
POST /rest/v1/rpc/capturar  { p_token, p_texto, p_origem }
        │  função SQL valida a chave, evita repetição e guarda em "capturas" (status pendente)
        ▼
App abre (ou a cada 30 s aberto) → parser.js interpreta o texto
        ├─ entendeu valor e direção → vira lançamento (categoria pelas regras)
        ├─ ambíguo ou possível repetição → "Para revisar"
        └─ não é transação (fatura, código, recusada) → ignorado, com o motivo
```

O iPhone não permite ler as notificações push de outros apps, por isso a captura depende de SMS, e-mail ou
Apple Pay. No Android isso seria possível com um app nativo (NotificationListenerService), mas não com este site.

## Estrutura

| Caminho | O que é |
|---|---|
| `index.html`, `app.css` | Interface |
| `app.js` | Telas, formulário, ações |
| `parser.js` | Interpretador de avisos de banco (Nubank, Itaú, Inter, C6, Bradesco, Santander, Apple Pay…) |
| `categorias.js` | Categorias e regras prontas |
| `processamento.js` | Transforma capturas pendentes em lançamentos |
| `store.js` | Armazenamento local (localStorage) e nuvem (Supabase via REST, sem bibliotecas) |
| `grafico.js` | Gráfico de saldo acumulado (SVG) |
| `schema.sql` | Tabelas, segurança por usuário (RLS) e a função `capturar` |
| `parser.test.mjs` | Testes do interpretador (`npm test`, Node 18+) |
| `sw.js`, `manifest.webmanifest` | Funciona offline e instala como app |

## Rodar no computador

```bash
python3 -m http.server 8000
```

Abra <http://localhost:8000>. Para os testes:

```bash
npm test
```

## Adicionar o formato de aviso do seu banco

Se um aviso do seu banco cair em revisão, copie o texto, acrescente um caso em `parser.test.mjs` com o
resultado esperado e ajuste `parser.js` até o teste passar.
