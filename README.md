# T-Rex Finance

App de finanças pessoais para iPhone (e qualquer navegador) com:

- **Primeiros passos**: no primeiro uso (app vazio, neste aparelho), uma tela de boas-vindas mostra três passos com
  botão para cada um: guardar na nuvem (leva ao cadastro em Ajustes), lançar a primeira despesa e importar a primeira
  fatura. Depois, o Dashboard Mensal mostra um cartão com o progresso até os três estarem feitos ou você dispensar; dá para rever
  em Ajustes. Quem já tem dados não vê a tela.
- **Seu nome no app**: na tela de boas-vindas (ou em Ajustes, no quadro "Você"), diga como quer ser chamado. O nome
  aparece nas instruções, nos avisos, nas confirmações e no Dashboard Mensal ("Ana, sua vida financeira em…").
- **Lançamento manual** de entradas e saídas, com categoria, conta/cartão e data.
- **Repetir no próximo mês**: na aba Lançamentos, marque um ou mais lançamentos e toque em Repetir, ou abra um
  lançamento e toque em "Repetir no próximo mês". A cópia entra no mesmo dia do mês seguinte. O que já está lá (mesma
  descrição, valor e conta) não é repetido, e parcelas ficam de fora porque as próximas já vêm da compra parcelada.
- **Ajustes**: o quadro "Regras de categoria" começa fechado, com o número de regras no título; toque para abrir.
- **Voltar**: o botão Voltar no topo desfaz a última ação (lançar, editar, excluir, repetir, importar, mudar orçamento,
  regras, categorias ou patrimônio). Toque de novo para desfazer a anterior; no computador, Ctrl+Z (Cmd+Z no Mac) faz
  o mesmo. As últimas 15 ações ficam guardadas no aparelho e valem mesmo depois de fechar o app (sair da conta ou apagar os
  dados limpa a lista). Se algo mudou depois em outro aparelho, o app pergunta antes de desfazer.
- **Avançar**: ao lado do Voltar, refaz o que ele desfez, um toque por ação (no computador, Ctrl+Y ou Ctrl+Shift+Z). Uma ação
  nova limpa a lista do Avançar.
- **Importar arquivo (PDF, CSV ou OFX)**: um botão só, na aba Lançamentos, no formulário Lançar e em Ajustes, para faturas e
  extratos, um ou vários de uma vez. O app reconhece qual é qual: extrato sempre abre a janela para conferir; fatura
  conferida entra direto. Em Ajustes, "Conferir sempre antes de importar" abre a janela em todos. Lê o OFX dos bancos
  (conta e cartão) e CSV de faturas e planilhas (escolha das colunas, lembrada para o próximo arquivo do mesmo banco).
  Mostra uma prévia com categoria sugerida; pagamentos de fatura e lançamentos parecidos vêm desmarcados, e importar
  o mesmo extrato de novo não duplica nada.
- **Extrato de conta em PDF**: o extrato que o banco gera em PDF (com a tabela Data · Descrição · Valor · Saldo) é lido
  pela posição das colunas na página: aceita valor com o sinal antes ou depois do R$, ou D/C no fim, colunas de Débito e
  Crédito separadas, texto picado em pedaços (XP) e descrições quebradas em 2 ou 3 linhas em volta da data (Mercado Pago).
  Linhas de saldo (anterior, do dia) ficam fora. Vira as linhas de um CSV de extrato (Data, Descrição, Valor, Saldo) e
  segue o caminho do CSV; a conta sugerida é "banco final 1234" ou o nome já lembrado de um OFX da mesma conta. O
  diálogo confere a leitura pelo saldo de cada linha e por saldo inicial + entradas − saídas = saldo final impresso.
  Lê também o extrato de cartão de benefício com a data como título (Pluxee): cada lançamento precisa ter sinal de + ou −.
  Um crédito e a reversão dele vêm desmarcados, porque se anulam.
- **Mesma titularidade**: Pix, TED e transferências entre contas da própria pessoa não são receita nem despesa. O
  importador lê o nome do titular no cabeçalho do extrato em PDF (nas cooperativas, "Associado"; o OFX não traz; vale o nome já guardado) e mostra o
  campo "Titular das contas" para conferir ou digitar. Linha com o primeiro nome seguido de outra parte do nome
  ("PEDRO SILVA", "Pedro Augusto Silva De") leva a etiqueta "mesma titularidade" e, no extrato, vem desmarcada: é
  mostrada, mas não é lançada. Vale também quando o banco escreve "mesma titularidade" ou "contas próprias"; parentes com o mesmo sobrenome e outro primeiro nome não entram. Resumo e
  Dashboard Anual deixam os que já estavam no app (em Transferências) fora de entradas, saídas e taxa de poupança, e o Dashboard Anual diz quanto ficou de fora.
  Trocar a categoria de um deles para outra faz ele voltar a contar. Os nomes ficam nas preferências (`titulares`).
- **O que o extrato lança**: só entradas e saídas. Linhas de saldo (anterior, do dia, "SDO", "S A L D O") são ignoradas em
  PDF, OFX e CSV; pagamento de fatura vem desmarcado. Boleto pago a um banco é tratado como fatura quando o valor é o
  total de uma fatura importada no app; sem isso, continua marcado com o aviso "pode ser fatura: confira" e
  um botão que deixa todos esses fora de uma vez.
  No PDF, a descrição que começa no pé de uma página e continua na seguinte é juntada.
- **Fatura em PDF**: o PDF que o banco gera (com texto; foto ou digitalização não serve) é lido no próprio aparelho
  (pdf.js em `vendor/pdfjs`, baixado só na primeira vez) e vira as mesmas linhas do CSV da fatura (Data, Estabelecimento,
  Portador, Valor, Parcela). Daí em diante segue o caminho do CSV, sem regra própria: mesmo mapeamento e cartão
  lembrados, parcelas já lançadas reconhecidas, agendamentos e duplicados como no CSV. O diálogo confere a soma lida
  com o total impresso na fatura (sem o pagamento da anterior) e avisa se não bater. PDF sem lançamentos mostra um
  aviso. PDF com senha abre um passo a passo para tirar a senha: abrir no navegador, digitar a senha, Ctrl+P (⌘+P no
  Mac), Salvar como PDF e importar a cópia (com botão para escolher o arquivo salvo e a dica para o celular).
- **Fatura que entra direto**: funciona com ou sem nuvem. O arquivo é lido no aparelho e não é enviado a lugar nenhum. Quando está conferida e não há nada para
  decidir, a fatura entra direto, com Desfazer no aviso; senão abre a janela dizendo o motivo. Conferida quer dizer:
  no PDF, cartão reconhecido pelo final impresso e soma igual ao total; no OFX, conta já importada num cartão ou final
  do número igual ao de um cartão; no CSV, formato já confirmado uma vez e cartão certo (coluna com o final, um só
  cartão no app ou parcelas já lançadas nele). CSV e OFX não trazem o total: o aviso mostra a soma para conferir com o
  banco. O cartão escolhido na janela fica lembrado, e fatura que já está no app não entra de novo.
- **Compras parceladas na importação**: ao importar uma parcela (por exemplo 2/6), o app já agenda as próximas
  (3/6 a 6/6) na mesma série. Cada parcela tem identidade fixa (conta, loja, valor e número), então a fatura do mês
  seguinte, um arquivo importado duas vezes ou uma parcela já lançada à mão não viram lançamento duplicado. Mudar a
  categoria de uma parcela muda também a das próximas, na importação e na edição; as que já passaram não mudam.
- **Mês das despesas na importação**: ao abrir um CSV ou OFX, o app pergunta em qual mês as despesas entram (sugere o
  mês da maior parte das linhas). Linhas com data de outro mês passam para o mês escolhido, no mesmo dia, e tudo fica
  em ordem cronológica. Nas compras parceladas, a parcela do arquivo fica nesse mês e as seguintes vão uma por mês depois.
  Extrato de conta em PDF ou OFX de conta corrente que cobre mais de um mês vem com "Cada lançamento na sua data": nada
  muda de mês, e o diálogo mostra o período (por exemplo, 3 meses, de outubro a dezembro). Dá para trocar por um mês só;
  no CSV a opção também aparece na lista, mas o padrão continua sendo um mês. Fatura de cartão vai toda para o mês
  escolhido, como antes.
- **Filtro por importação**: na aba Lançamentos, "Por importação" mostra os lançamentos do mês que vieram de arquivos
  importados e acompanha a troca de mês. Na lista de arquivos (os do mês primeiro), escolher um mostra tudo o que ele
  trouxe, de todos os meses, com as parcelas que agendou; um arquivo de outro mês leva ao mês dele. Ao trocar de mês,
  a escolha volta para "Todas as importações do mês".
- **Cartões no filtro Crédito**: na aba Lançamentos, com o filtro Crédito, aparece uma fileira de cartões entre os
  filtros e "Selecionar todos", um para cada cartão importado (pela conta do arquivo, como "Nubank •••• 3356"), com o
  total do mês como na fatura (compras menos estornos e créditos lançados no cartão, mostrados no próprio cartão quando
  existem; em todo o app o estorno abate as saídas e a categoria, não conta como entrada) e
  quantos lançamentos. Todos os cartões aparecem em todos os meses, sempre na mesma ordem: ao trocar de mês só mudam os
  valores (mês sem compras mostra R$ 0,00). Tocar num cartão mostra só os lançamentos dele (a escolha continua ao trocar
  de mês); tocar de novo volta a mostrar todos. O último quadro, "+ Adicionar cartão", cadastra um cartão à mão (nome e,
  se quiser, os 4 últimos números).
- **Resumo no filtro Todos**: a fileira de cartões (total do mês como na fatura) e, embaixo, um quadro por conta. Tocar num
  cartão abre o filtro Crédito com ele escolhido; tocar nas entradas ou saídas de uma conta abre o filtro Dinheiro nelas.
- **Contas no filtro Dinheiro**: um quadro por conta, com as entradas e as saídas do mês em dinheiro, débito e Pix (os
  estornos de cartão ficam no Crédito). Com uma conta escolhida, **Passar** e **Excluir** valem para os marcados, os do mês ou, marcando a opção, só os programados daqui para frente: o que já aconteceu não entra. Os lançamentos sem conta ficam em "Sem conta informada", e as contas sem movimento
  no mês numa linha embaixo. Tocar num lado mostra só aqueles lançamentos e permite passá-los para outra
  conta: os marcados na lista ou, sem marcar nada, os do mês aberto (ou só os programados daqui para frente, marcando a opção). "+ Adicionar conta" cadastra uma conta; uma conta cadastrada sem lançamentos pode ser removida. As contas
  cadastradas aparecem no campo Conta do lançamento e vão no backup e na nuvem.
- **Cores dos bancos**: 18 bancos aparecem nas duas cores da marca (`bancos.js`), reconhecidos pelo nome do cartão ou da
  conta; a cor do texto é escolhida pelo contraste. Banco sem paleta usa um dos quatro tons do app, sempre o mesmo para o
  mesmo nome. Para incluir um banco, acrescente uma linha em `BANCOS`.
- **Conta da entrada**: no lançamento à mão, ao escolher "Entrada" o campo Conta vira uma lista com as contas do filtro
  Dinheiro, "Sem conta informada" e "＋ Adicionar conta…"; a entrada vai para a conta escolhida. O app
  sugere a última conta usada numa entrada.
- **Conferência na importação**: a janela de importação mostra o total de despesas que a fatura vai deixar no app
  (parcelas que já estavam lançadas + o que entra agora) e um campo para digitar o total da fatura no banco: o app diz se
  bate ou qual linha explica a diferença. Ali mesmo aparecem as possíveis duplicidades: linhas do arquivo que parecem já
  estar no app (vêm desmarcadas) e lançamentos repetidos no app naquele mês e cartão, com sugestão de qual excluir
  (fica o reconhecido pela fatura ou o lançado à mão). "Excluir marcados" pede confirmação e dá para desfazer com Voltar;
  "Não é duplicidade" tira o aviso. O total do banco digitado já vem preenchido na conferência do filtro "Por importação".
- **Modo escuro**: em Ajustes → Aparência, escolha Claro, Escuro ou "Igual ao aparelho" (segue o modo do celular ou do
  computador, inclusive quando ele troca sozinho à noite). A escolha vale para o aparelho e o app já abre no tema certo.
  No escuro, os gráficos usam tons próprios, conferidos para fundo escuro.
- **Toda compra no crédito em um cartão**: no lançamento à mão, ao escolher "Cartão de crédito" o campo Conta vira
  Cartão, com os cartões do app (importados ou cadastrados) e "＋ Adicionar cartão…"; sem cartão, a compra não é salva.
  O app sugere o último cartão usado. Trocar o cartão ou a categoria de uma parcela vale para ela e para as
  próximas; as que já passaram não mudam. Na importação de fatura (Crédito), o app pede o cartão da fatura (ou oferece o do
  arquivo OFX como novo) e lembra a escolha para a próxima. Compras antigas sem cartão aparecem em "Sem cartão
  informado", com um botão para vincular todas de uma vez; tocar num cartão permite juntá-lo a outro (mover as compras)
  e remover um cartão cadastrado que ficou sem compras. Os cartões cadastrados vão no backup e na nuvem.
- **Conferência com a fatura**: no filtro "Por importação", o app mostra o total de despesas daquela fatura no app
  (parcelas que já estavam no app + o que foi importado agora, com estornos descontados), que tem que ser igual ao
  total da fatura no app do banco. Dá para digitar o total do banco: o app diz se bate ou qual é a diferença e, quando
  uma linha sozinha explica, qual é. Pagamento de fatura, linhas não importadas, excluídas depois e parcelas futuras
  ficam em "Fora desta conta". Vale para arquivos importados a partir da versão 2.17.
- **Estorno de compra parcelada**: um crédito do mesmo lugar no valor das parcelas já cobradas indica compra cancelada:
  o app não agenda as próximas parcelas e exclui as que já estavam agendadas (dá para desmarcar na importação). Estorno
  do valor total mantém as parcelas, que continuam vindo na fatura. "Pagamentos Validos Normais" conta como pagamento de fatura.
- **Categoria do estorno**: um crédito no cartão usa as categorias de saída e já vem na categoria da compra que ele devolve,
  reconhecida pelo identificador do banco (OFX), pelo lugar e valor ou, no estorno parcial, só pelo lugar. Na aba Lançamentos,
  um aviso mostra os estornos do mês que estão em outra categoria e acerta com um toque (dá para desfazer em Voltar).
- **Conferir e juntar**: um gasto no cartão lançado à mão (ou por foto) que também veio na fatura é apontado mesmo com nomes
  diferentes: mesmo cartão e valor em até 3 dias; com o mesmo lugar, até 10 dias, até R$ 1,00 (e 2%) de diferença, ou o valor
  inteiro de uma compra parcelada. Juntar deixa um só, com valor e data da fatura e o nome e a categoria da pessoa (dá para
  desfazer em Voltar). Na importação, esses pares vêm marcados para juntar.
- **Compras em duplicidade**: o app compara valor, data e lugar (até 3 dias de diferença) e, nas compras parceladas,
  o número da parcela (2/6 só duplica 2/6, até 45 dias de diferença). Avisa na importação, ao lançar e na aba
  Lançamentos (filtro Duplicados), onde dá para excluir os repetidos ou marcar "não é duplicidade".
- **Lançar por foto ou print**: no formulário de lançamento, tire uma foto do cupom ou comprovante, ou escolha o
  print de uma notificação do banco. O texto é lido no próprio aparelho (Tesseract, em `vendor/tesseract`) e os
  campos são preenchidos para você conferir e salvar.
- **Dashboard Mensal** (antes, Painel financeiro e Resumo mensal): indicadores do mês (taxa de poupança, orçamento usado,
  reserva, endividamento…), o Consultor financeiro, o resumo do mês (saldo, entradas, saídas, comparação com o mês
  anterior, saldo dia a dia e gastos por categoria) e as análises do mês e do ano (calendário com o saldo de cada dia,
  gráficos de entradas e saídas, poupança, patrimônio e compromissos futuros). O **Ritmo dos gastos** compara o mês
  com o anterior até o mesmo dia, e o calendário **Gastos por dia** abre os lançamentos do dia tocado. Links antigos para o Resumo abrem o Dashboard Mensal.
- **Do Dashboard Anual para os lançamentos**: tocar num mês do Balanço mês a mês (no gráfico ou na tabela) ou numa categoria de
  ganhos ou saídas abre a aba Lançamentos já filtrada, com o mesmo total. No balanço do mês, o quadro mostra sempre o fluxo, as
  entradas e as saídas; na categoria, dá para ver o ano ou um mês. Voltar ao Dashboard Anual devolve o mês e o filtro de antes.
- **Dashboard Anual**: o ano inteiro numa tela, com filtro de ano (o atual e os anos com lançamentos).
  - Totais e médias por mês: entradas, saídas, saldo atual consolidado (contas + investimentos do Patrimônio, último
    valor informado até o fim do período), balanço mensal (fluxo líquido médio e do ano), taxa de poupança, gasto médio
    por dia (sem investimentos), orçamento usado e compras no crédito (% das saídas). O ano corrente vai até hoje, sem o
    agendado; as médias contam a partir do primeiro mês com lançamento.
  - *Meta de poupança*: definida no gráfico Taxa de poupança (número inteiro de 1 a 100%; o padrão é 20%). A linha tracejada
    é a meta; os indicadores dos dois Dashboards só mostram o valor e usam a meta na bolinha de estado. Fica salva
    nas preferências, vai no backup e é separada das metas da regra 50/30/20.
  - *Burn rate*: entradas (linha verde) e saídas (linha vermelha) acumuladas mês a mês no mesmo gráfico; a distância
    entre elas é o que sobrou. Meses que faltam no ano corrente aparecem tracejados, estimados pela média dos meses
    fechados.
  - Balanço mês a mês: barras de entradas e saídas e a tabela (recolhida) com o fluxo líquido de cada mês.
  - Análise vertical das despesas e a regra 50/30/20 (Necessidades, Desejos, Objetivos financeiros) sobre a renda do
    ano. Objetivos = categorias desse grupo (como Investimentos) + o que sobrou da renda. As metas e o grupo de cada
    categoria se editam na própria tela (as metas precisam somar 100%) e ficam salvos nas preferências; Transferências
    ficam fora, e dá para tirar qualquer categoria da regra ou voltar ao padrão. A análise fica sempre à vista; a
    tabela das despesas por categoria, para classificar cada uma, abre no botão "Classificar despesas por categoria".
    Impostos e contribuições (IRRF, INSS, tributos) entram em Necessidades por padrão.
- **Consultor financeiro** (no Dashboard Mensal), com as regras de previsão de caixa:
  - *Como o mês deve fechar*: previsão por item, nunca por categoria: o que já aconteceu, o agendado (parcelas,
    repetições), as contas que se repetem e ainda não vieram (mesma descrição em 2 dos 3 últimos meses fechados, com
    até 4 dias de diferença; valor normal, no dia delas) e o dia a dia em dinheiro, débito e Pix esticado pelo ritmo
    até hoje. O cartão entra pela fatura do mês (estimada pelo normal enquanto não for importada). Transferências,
    aplicações e rendimentos ficam fora. Até cinco conselhos em três estados (vermelho, âmbar, verde).
  - *Normal*: mediana (não média) dos 6 meses fechados anteriores, por categoria; com menos meses, usa os que houver
    e diz quantos.
  - *O dia em que aperta*: caixa dia a dia (fato até hoje, previsto tracejado depois), com o cartão saindo pela fatura
    no dia 10. Parte do saldo em contas do Patrimônio quando houver; senão mostra a variação desde o dia 1 e nunca diz
    que a conta fica negativa. Faixa de três dias em volta do pior dia; pouca folga abaixo de 8% das saídas do mês.
  - *O que dá para cortar*: só o que se resolve cancelando (assinaturas, lazer, seguros, e assinaturas conhecidas pela
    descrição), repetido em 2 dos 3 últimos meses, em todas as formas de pagamento. Quem marca é você (fica salvo
    neste aparelho); seguro avisa antes. O gasto acima do normal aparece à parte, dizendo quantas vezes é maior que
    tudo o que dá para cancelar.
  - *Próximos 3 meses*: entradas pela mediana, parcelas que de fato restam, contas fixas, dia a dia pelo ritmo e o
    cartão pelo normal; cenário "com corte" e confiança que cai mês a mês.
  - *Parcelas em aberto* (quanto falta e até quando) e *A previsão acerta?*: os 3 últimos meses fechados previstos a
    partir do mesmo dia de hoje e comparados com o que aconteceu, com o erro em reais e por cento, sem ajuste.
- **Orçamento por categoria**: quanto você planeja gastar por mês em cada categoria, quanto já saiu e o que resta,
  com alerta em verde, âmbar (85%+) e vermelho (estourou). Dá para começar pela média dos últimos 3 meses.
  Há um orçamento padrão e cada mês pode ter o seu próprio (por exemplo, dezembro maior).
  - *Orçamento sugerido*: um valor por categoria pela mediana dos 6 meses fechados anteriores (um mês fora do comum não
    pesa), mais as parcelas do mês, com o motivo. Categoria que aparece em metade dos meses ou menos fica sem valor.
  - *Como cada categoria deve fechar* (mês atual): o que saiu, o agendado, as contas que se repetem e ainda não vieram e o
    gasto normal do dia a dia proporcional aos dias que faltam. Com a fatura do mês importada, o cartão conta como completo.
  - *Quanto dá para gastar por dia*: o que resta em cada categoria do dia a dia, dividido pelos dias até o fim do mês.
- **Parcelas e repetições**: ao lançar, escolha "Parcelado" (divide o total ou repete o valor da parcela) ou
  "Todo mês" e por quantos meses. As parcelas futuras aparecem como agendadas, entram no orçamento de cada mês
  e no cartão "Já comprometido nos próximos meses". Editar ou excluir vale para uma parcela, "esta e as próximas" ou "todas as agendadas"; o que já aconteceu não muda.
  Na nuvem, rode o `schema.sql` atualizado uma vez (pode repetir, não apaga nada).
- **Categorias de entrada próprias**: ao escolher Entrada, o lançamento mostra Salário, Rendimentos, Décimo terceiro e
  Férias (mais Transferências e Outros). Em Ajustes você cria categorias novas de saída ou de entrada.
- **Forma de pagamento**: cada saída pode ser marcada como cartão de crédito ou dinheiro. O app lembra a última
  escolha, sugere crédito em compras parceladas e reconhece no texto lido da foto ou print (crédito/cartão ou
  débito/Pix). Aparece na lista, nos filtros, no Resumo e na planilha. Na nuvem, rode o `schema.sql` atualizado uma vez.
- **Conta Corrente**: o saldo de cada conta corrente num cartão com a cor do banco, o total, a fatia de cada uma e o saldo mês a
  mês. É o mesmo cadastro do Patrimônio (Contas e dinheiro › Conta corrente): o que muda numa aba muda na outra. A conta entra à
  mão ou pelo extrato (PDF, OFX ou CSV), que só é aceito quando traz agência (ou cooperativa, como no Sicredi e no Sicoob), número da conta e saldo; o app mostra o que leu e
  só grava depois da confirmação. O saldo só muda sozinho com o que é confirmado (ou automático) em Contas a pagar e Recebimentos: os outros lançamentos feitos depois dele viram um saldo estimado, que não
  inclui pagamento de fatura nem transferência entre contas próprias. Aceita saldo negativo (cheque especial).
- **Contas a pagar** (no celular, dentro de Contas): contas fixas, variáveis, de uma vez e parceladas. Ao pagar, o app pergunta valor, data e
  **de qual conta saiu**, mostra como fica o saldo, avisa se ele não cobre e só então cria a despesa. Com **débito automático**, a conta
  entra sozinha no vencimento. A fatura do cartão aparece com o total dos lançamentos (o dia do vencimento é informado uma vez; as compras de um mês vencem no mês seguinte, ou no mesmo, à escolha) e, ao
  ser paga, só desconta da conta: as compras já são despesa. Tudo dá para desfazer. Editar ou excluir uma conta que se repete
  vale do mês em aberto em diante: os meses anteriores e o que já foi pago ficam como estavam (o mesmo vale em Recebimentos).
- **Recebimentos**: o **fixo** entra sozinho no dia, em Lançamentos e no saldo da conta, e conta nas projeções; **Não caiu** desfaz. O
  **variável** só conta depois de confirmado. Mostra os próximos 6 meses: recebimentos fixos menos contas a pagar.
  Reajuste vale do mês em diante. O que já veio do extrato é ligado, não lançado de novo, e o extrato importado depois reconhece o que o
  app lançou. O Consultor usa esses valores e datas. Em Lançamentos, o que está ligado a uma conta ou
  recebimento traz a etiqueta fixa ou variável. O app só registra: não paga nada, e os avisos aparecem ao abrir.
- **Patrimônio e investimentos**: cadastre contas, investimentos (renda fixa, Tesouro, ações, FIIs, previdência, cripto…),
  bens e dívidas, e atualize os saldos uma vez por mês. Mostra o patrimônio líquido e sua evolução, a divisão dos
  investimentos por classe, o rendimento estimado (descontando as aplicações lançadas na categoria Investimentos)
  e quantos meses de gastos a reserva de emergência cobre. Fica salvo junto das preferências: na nuvem, não precisa
  rodar nada novo no Supabase.
- **Investimentos vencidos**: no dia seguinte ao vencimento, o app avisa ao abrir e pergunta quanto foi recebido e para onde foi o
  dinheiro (uma conta cadastrada, uma nova ou outro investimento). O valor entra no saldo do destino, sem virar receita; quando o
  saldo informado é do dia do vencimento ou de depois, a soma vem desmarcada (o banco já incluiu). O investimento vai para o
  **Histórico de investimentos**, só para consulta: não soma em nenhum total do mês do vencimento em diante, e os meses anteriores
  não mudam. Na ficha dá para informar o valor final, ver o ganho, corrigir o vencimento (data futura traz de volta) ou excluir.
- **Aportes e resgates**: ao registrar um num investimento, o app soma ou desconta do saldo e mostra a conta; a rentabilidade passa
  a contar aquele dinheiro a partir da data dele. O que é de antes do dia do saldo informado vem desmarcado (o banco já incluiu).
  Apagar ou corrigir um aporte somado acerta o saldo; informar um saldo novo encerra a soma.
  No resgate, o app pergunta **para qual conta foi** (uma cadastrada, uma nova ou nenhuma sua) e soma no saldo dela, sem criar
  lançamento de receita. Se o saldo da conta é do dia do resgate ou de depois, a soma vem desmarcada. Corrigir, trocar a conta ou
  apagar o resgate acerta a conta também, até a pessoa informar um saldo novo.
- **Consultor de investimentos** (aba Patrimônio, botão **Consultor**, que mostra quantas sugestões há): compara cada investimento com o CDI, a poupança e a inflação do mesmo
  período, dá sugestões por regras fixas e projeta CDB, LCI/LCA, Tesouro e poupança já com imposto. Para comparar, informe
  em cada investimento o valor inicial, a data de início, os aportes e resgates e o saldo.
  - **Saldo bruto é a referência**, porque o CDI também é bruto e o imposto diminui com o tempo. Quem só tem o líquido marca
    "Saldo líquido" e o app calcula o bruto pela tabela do imposto, aporte por aporte.
  - As taxas ficam em `taxas.json`, gravado todo dia útil pelo GitHub (`.github/workflows/taxas.yml` roda
    `atualizar-taxas.mjs`) com dados públicos do Banco Central e do Tesouro Nacional. Para rodar na hora: aba Actions →
    Atualizar taxas → Run workflow. Nenhum dado seu é enviado.
  - Contas em `investidor.js`, com testes em `investidor.test.mjs`. As sugestões não são recomendação de profissional certificado.
- Regras de categoria que aprendem com você, exportação para planilha (CSV) e backup. Restaurar o backup traz de volta
  lançamentos, orçamento, patrimônio, regras, categorias, nome, o registro das importações (para a conferência com a
  fatura) e o que foi marcado como "não é duplicidade".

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

Neste ponto o app já funciona no modo **Neste aparelho** (dados só no iPhone). Para ter cópia na nuvem e usar
em mais de um aparelho, siga o passo 3.

### 3. Banco de dados na nuvem (Supabase, gratuito)

1. Crie uma conta e um projeto em [supabase.com](https://supabase.com).
2. No projeto: **SQL Editor** → **New query** → cole o conteúdo de [`schema.sql`](schema.sql) → **Run**.
3. **Authentication → URL Configuration**: em **Site URL**, coloque o endereço do GitHub Pages
   (assim o link de confirmação do e-mail volta para o app). Se preferir, desligue a confirmação de e-mail
   em **Authentication → Sign In / Providers → Email → Confirm email**.
4. **Project Settings → API** (ou **API Keys**): copie a **Project URL** e a chave **anon public** (ou **publishable**).
5. No app: **Ajustes** → **Nuvem (Supabase)** → cole URL e chave → **Salvar conexão** → **Criar conta** → **Entrar**.
6. Se já usava o app no modo local, use **Enviar lançamentos e os ajustes deste aparelho para a nuvem**: vão junto o
   orçamento, o patrimônio, as regras e as categorias. O nome digitado nas boas-vindas vai sozinho no primeiro acesso.

## Como funciona o lançamento por foto ou print

```
Foto do cupom / print da notificação
        │  ocr.js: prepara a imagem (cinza, contraste, inverte o modo escuro) e lê o texto no aparelho
        ▼
parser.js → interpretarImagem: aviso de banco ou comprovante (total, loja, data, quem recebeu)
        ▼
Campos do formulário preenchidos → a pessoa confere e salva
```

Na primeira leitura o app baixa o leitor de texto (cerca de 5 MB). Depois ele fica em cache e funciona sem internet.
A captura automática por SMS, e-mail e Apple Pay (Atalhos do iPhone), a opção de colar avisos e a aba Capturas foram
removidas. Avisos que ainda chegarem por um Atalho antigo ficam guardados como ignorados, sem virar lançamento.

## Estrutura

| Caminho | O que é |
|---|---|
| `index.html`, `app.css` | Interface |
| `app.js` | Telas, formulário, ações |
| `duplicados.js` | Regras de duplicidade (valor, data, semelhança da descrição e parcelas) e grupos de repetidos |
| `importar.js` | Leitura de extratos OFX e CSV, datas e valores em vários formatos, chaves contra duplicidade |
| `parser.js` | Interpretador de avisos de banco e de comprovantes lidos de foto ou print |
| `ocr.js`, `vendor/tesseract/` | Leitura de texto de imagens no aparelho (tesseract.js, Apache-2.0) |
| `categorias.js` | Categorias e regras prontas |
| `agenda.js` | Contas a pagar e recebimentos: quando caem, o que é automático e o que entra nas projeções |
| `historico.js` | Histórico do Voltar: o que cada ação mudou, guardado no aparelho |
| `processamento.js` | Histórico de capturas e regras de pagamento |
| `store.js` | Armazenamento local (localStorage) e nuvem (Supabase via REST, sem bibliotecas) |
| `grafico.js` | Gráfico de saldo acumulado (SVG) |
| `schema.sql` | Tabelas e segurança por usuário (RLS) |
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
