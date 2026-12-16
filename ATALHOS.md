# Captura automática no iPhone com o app Atalhos

O iOS não deixa nenhum app ler as notificações push de outros apps. A captura funciona por
automações do app **Atalhos** (Shortcuts), que já vem no iPhone. Cada automação manda o texto do aviso
para o seu banco de dados no Supabase. Quando você abre o Finanças, ele interpreta o texto e lança sozinho.

| Gatilho no Atalhos | Pega o quê | Observação |
|---|---|---|
| **Mensagem** | SMS do banco | Ative os alertas por SMS no app do banco. |
| **E-mail** | E-mail de alerta do banco | Só funciona com o app Mail da Apple. |
| **Transação** | Compras com Apple Pay (Carteira) | Pega valor e comerciante de qualquer cartão na Carteira. |

> Notificações push do app do banco (Nubank, Itaú etc.) **não** chegam aqui. A maioria dos bancos oferece
> alertas por SMS ou e-mail; ative em Configurações → Notificações dentro do app do banco.

## Antes de começar

1. No Finanças, em **Ajustes**, conecte a nuvem (Supabase), entre na conta e toque em **Gerar chave do Atalho**.
2. Toque em **Copiar tudo**: copia a URL, a chave pública (`apikey`) e a chave do Atalho (`p_token`).
   Cole numa nota para consultar enquanto monta o Atalho.

## 1. SMS do banco

1. Abra **Atalhos** → aba **Automação** → **+** (ou **Nova Automação**).
2. Escolha **Mensagem**.
3. Em **Remetente**, escolha o número do banco. Se o banco usa vários números, deixe em branco e use
   **Mensagem Contém** = `R$`.
4. Marque **Executar Imediatamente** e desligue **Notificar ao Executar** → **Seguinte**.
5. Toque em **Nova Automação em Branco** e adicione a ação **Obter Conteúdo do URL**.
6. No campo URL, cole a URL (`https://SEU-PROJETO.supabase.co/rest/v1/rpc/capturar`).
7. Toque na seta **›** (Mostrar Mais) e configure:
   - **Método**: `POST`
   - **Cabeçalhos** → Adicionar novo cabeçalho: chave `apikey`, valor = sua chave pública
   - **Corpo da Solicitação**: `JSON`, com quatro campos de **Texto**:

     | Chave | Valor |
     |---|---|
     | `p_token` | sua chave do Atalho |
     | `p_texto` | variável **Conteúdo** (da Mensagem do Atalho) |
     | `p_origem` | `sms` |
     | `p_remetente` | variável **Remetente** (opcional) |

8. Toque em **OK**.

## 2. Apple Pay (Carteira)

1. **Automação** → **+** → **Transação**.
2. Marque os cartões e, em **Categoria**, deixe todas. **Executar Imediatamente**.
3. Ação **Obter Conteúdo do URL**, igual ao passo 1, mas com:

   | Chave | Valor |
   |---|---|
   | `p_token` | sua chave do Atalho |
   | `p_texto` | `Apple Pay: compra de ` + variável **Valor** + ` em ` + variável **Comerciante** |
   | `p_origem` | `wallet` |

Se a mesma compra chegar também por SMS, o app percebe a repetição (mesmo valor, mesmo dia, até 15 minutos
de diferença) e deixa a segunda para você revisar em vez de lançar duas vezes.

## 3. E-mail do banco

1. **Automação** → **+** → **E-mail**.
2. **Remetente**: o endereço de alertas do banco. Opcional: **Assunto contém** `compra`.
3. **Executar Imediatamente**.
4. Ação **Obter Conteúdo do URL**, com `p_texto` = variável **Assunto** + espaço + variável **Corpo**
   (ou **Conteúdo**), e `p_origem` = `email`.

## Testar

- No Finanças, em **Ajustes**, toque em **Testar envio**: confirma que URL, `apikey` e chave estão certos.
- Faça uma compra pequena. Abra o Finanças: ela aparece em **Lançamentos** com a etiqueta *auto*.
- Se um aviso não for entendido, ele fica em **Capturas → Para revisar**. Cole o texto em **Colar um aviso**
  para ver como o app interpreta. O interpretador está em `parser.js`, com exemplos em `parser.test.mjs`.

## O que é lançado e o que é ignorado

| Aviso | Resultado |
|---|---|
| Compra aprovada, Pix enviado, pagamento, saque, débito | Saída |
| Pix/transferência recebida, estorno, reembolso, salário, cashback | Entrada |
| Compra recusada, código de segurança, Pix agendado, transação cancelada | Ignorado |
| Fatura fechou, pagamento de fatura, aviso de limite ou saldo | Ignorado (para não contar as compras duas vezes) |
| Tem valor mas não diz se entrou ou saiu | Vai para revisão |

## Segurança

- A chave do Atalho só permite **enviar** textos para a sua conta; não lê nada.
- Se ela vazar, toque em **Trocar chave** em Ajustes e atualize os Atalhos.
- O banco recusa mais de 200 envios por hora da mesma chave.
