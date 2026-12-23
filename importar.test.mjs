import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, ehOFX, lerOFX, lerCSV, separador, linhaCabecalho, adivinharMapa, numeroLivre, dataLivre, converterLinhas, ehPagamentoFatura, chaves, uuidDe, pareceRepetido, descBase, chavesParcelas } from './importar.js';

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX>
<SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Teste</ORG></FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>0341<ACCTID>12345-6</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261203120000[-3:BRT]
<TRNAMT>-45.90
<FITID>A1
<MEMO>COMPRA CARTAO - IFOOD *RESTAURANTE
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261205
<TRNAMT>7200.00
<FITID>A2
<NAME>EMPRESA LTDA
<MEMO>SALARIO
</STMTTRN>
<STMTTRN>
<TRNTYPE>OTHER
<DTPOSTED>20261206
<TRNAMT>0.00
<FITID>A3
<MEMO>SALDO
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('OFX em SGML', () => {
  assert.ok(ehOFX(OFX_SGML));
  const r = lerOFX(OFX_SGML);
  assert.equal(r.banco, 'Banco Teste'); assert.equal(r.conta, '12345-6'); assert.equal(r.cartao, false);
  assert.equal(r.itens.length, 2); assert.equal(r.ignorados, 1);
  assert.deepEqual(r.itens[0], { data: '2026-12-03', valor: -45.9, descricao: 'COMPRA CARTAO - IFOOD *RESTAURANTE', fitid: 'A1' });
  assert.equal(r.itens[1].descricao, 'EMPRESA LTDA SALARIO');
});

test('OFX em XML de cartão, com vírgula decimal', () => {
  const x = '<?xml version="1.0"?><OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CCACCTFROM><ACCTID>9999</ACCTID></CCACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261110</DTPOSTED><TRNAMT>-1200,50</TRNAMT><FITID>X9</FITID><MEMO>Loja &amp; Cia</MEMO></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>';
  const r = lerOFX(x);
  assert.equal(r.cartao, true);
  assert.deepEqual(r.itens, [{ data: '2026-11-10', valor: -1200.5, descricao: 'Loja & Cia', fitid: 'X9' }]);
});

test('decodifica Windows-1252', () => {
  const b = new Uint8Array([0x41, 0xe7, 0xe3, 0x6f]); // Açãoo sem ó: "Açã" + o
  assert.equal(decodificar(b), 'Ação');
  assert.equal(decodificar(new TextEncoder().encode('\uFEFFAção')), 'Ação');
});

test('números e datas', () => {
  assert.equal(numeroLivre('1.234,56'), 1234.56);
  assert.equal(numeroLivre('1,234.56'), 1234.56);
  assert.equal(numeroLivre('-R$ 45,90'), -45.9);
  assert.equal(numeroLivre('(45,90)'), -45.9);
  assert.equal(numeroLivre('45,90 D'), -45.9);
  assert.equal(numeroLivre('12.5'), 12.5);
  assert.equal(numeroLivre('1.200'), 1200);
  assert.ok(Number.isNaN(numeroLivre('abc')));
  assert.equal(dataLivre('03/12/2026'), '2026-12-03');
  assert.equal(dataLivre('3/1/26'), '2026-01-03');
  assert.equal(dataLivre('2026-12-03'), '2026-12-03');
  assert.equal(dataLivre('31/13/2026'), '');
});

test('CSV da fatura (positivos são gastos)', () => {
  const t = 'date,title,amount\n2026-12-01,Mercado Livre,"1,200.00"\n2026-12-02,Pagamento recebido,-3000.00\n2026-12-03,"Padaria ""Pão""",12.5\n';
  assert.equal(separador(t), ',');
  const l = lerCSV(t);
  const i = linhaCabecalho(l);
  const m = adivinharMapa(l[i]);
  assert.deepEqual([m.data, m.descricao, m.valor, m.inverter], [0, 1, 2, true]);
  const { itens } = converterLinhas(l.slice(i + 1), m);
  assert.deepEqual(itens.map(x => x.valor), [-1200, 3000, -12.5]);
  assert.equal(itens[2].descricao, 'Padaria "Pão"');
  assert.ok(ehPagamentoFatura(itens[1].descricao));
  assert.ok(!ehPagamentoFatura('Pagamento de boleto luz'));
});

test('CSV de conta com ; e colunas de crédito e débito, cabeçalho depois de linhas soltas', () => {
  const t = 'Extrato conta corrente\nPeríodo: 01/12/2026 a 15/12/2026\nData;Histórico;Crédito;Débito;Saldo\n05/12/2026;SALARIO;7.200,00;;9.000,00\n06/12/2026;PIX ENVIADO;;150,00;8.850,00\n';
  const l = lerCSV(t);
  const i = linhaCabecalho(l);
  assert.equal(i, 2);
  const m = adivinharMapa(l[i]);
  assert.deepEqual([m.data, m.descricao, m.valor, m.entrada, m.saida, m.inverter], [0, 1, -1, 2, 3, false]);
  const { itens, ignoradas } = converterLinhas(l.slice(i + 1), m);
  assert.deepEqual(itens.map(x => [x.data, x.valor]), [['2026-12-05', 7200], ['2026-12-06', -150]]);
  assert.equal(ignoradas, 0);
});

test('chaves estáveis e UUID determinístico', async () => {
  const it = [{ data: '2026-12-01', valor: -10, descricao: 'Café' }, { data: '2026-12-01', valor: -10, descricao: 'Café' }];
  const k = chaves(it, { conta: 'Nubank' });
  assert.notEqual(k[0], k[1]);
  assert.deepEqual(chaves(it, { conta: 'Nubank' }), k);
  const u = await uuidDe(k[0]);
  assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(await uuidDe(k[0]), u);
  assert.ok(pareceRepetido({ data: '2026-12-01', valor: -10 }, [{ data: '2026-12-01', valor: -10 }]));
});

test('detecta parcelas na descrição', async () => {
  const { detectarParcela } = await import('./importar.js');
  assert.deepEqual(detectarParcela('Magazine Luiza - Parcela 2/6'), { parcela: 2, parcelas: 6 });
  assert.deepEqual(detectarParcela('AMAZON PARC 03/10'), { parcela: 3, parcelas: 10 });
  assert.deepEqual(detectarParcela('Loja X parc. 1 de 12'), { parcela: 1, parcelas: 12 });
  assert.deepEqual(detectarParcela('SAMSUNG 04/12'), { parcela: 4, parcelas: 12 });
  assert.deepEqual(detectarParcela('Notebook 2 de 10 parcelas'), { parcela: 2, parcelas: 10 });
  assert.equal(detectarParcela('COMPRA 05/12/2026 PADARIA'), null);
  assert.equal(detectarParcela('IFOOD RESTAURANTE'), null);
  assert.equal(detectarParcela('Loja 13/12'), null);
  assert.equal(detectarParcela('Mercado 1/1'), null);
});

test('parcela em coluna própria ou em outra coluna', async () => {
  const { parcelaDaCelula } = await import('./importar.js');
  assert.deepEqual(parcelaDaCelula('2/6'), { parcela: 2, parcelas: 6 });
  assert.deepEqual(parcelaDaCelula('02 de 06'), { parcela: 2, parcelas: 6 });
  assert.deepEqual(parcelaDaCelula('Parcela 3/10'), { parcela: 3, parcelas: 10 });
  assert.equal(parcelaDaCelula('Única'), null);
  assert.equal(parcelaDaCelula('-'), null);
  assert.equal(parcelaDaCelula(''), null);
  const t = 'Data;Estabelecimento;Portador;Valor;Parcela\n01/12/2026;MAGALU;PEDRO;350,00;2/6\n02/12/2026;PADARIA;PEDRO;12,00;Única\n';
  const l = lerCSV(t); const m = adivinharMapa(l[0]);
  assert.equal(m.parcela, 4);
  const { itens } = converterLinhas(l.slice(1), { ...m, inverter: true });
  assert.deepEqual(itens[0].parc, { parcela: 2, parcelas: 6 });
  assert.equal(itens[1].parc, null);
  // sem coluna de parcela, mas com a palavra numa coluna de tipo
  const t2 = 'Data;Descrição;Tipo;Valor\n01/12/2026;LOJA X;Compra parcelada - parcela 1 de 4;-100,00\n';
  const l2 = lerCSV(t2); const m2 = adivinharMapa(l2[0]);
  assert.deepEqual(converterLinhas(l2.slice(1), m2).itens[0].parc, { parcela: 1, parcelas: 4 });
});

test('descrição sem a marca de parcela e identidade da parcela', () => {
  assert.equal(descBase('MAGALU - Parcela 2/6'), 'MAGALU');
  assert.equal(descBase('LOJA PARC 03/10'), 'LOJA');
  assert.equal(descBase('Loja 2 de 6 parcelas'), 'Loja');
  assert.equal(descBase('Loja 02/12'), 'Loja');
  assert.equal(descBase('Padaria'), 'Padaria');
  const p = (d, v, a, b) => ({ descricao: d, valor: v, parc: { parcela: a, parcelas: b } });
  // a parcela 3/6 agendada a partir da 2/6 tem a mesma chave da 3/6 que chega na fatura seguinte, mesmo escrita de outro jeito
  const [a] = chavesParcelas([p('Magalu - Parcela 2/6', -100, 2, 6)], { conta: 'Nubank' });
  const [b] = chavesParcelas([p('MAGALU PARC 03/06', -100, 3, 6)], { conta: 'nubank' });
  assert.equal(a.parcela(3), b.parcela(3));
  assert.equal(a.serie, b.serie);
  // outra conta, outro valor ou outro parcelamento: outra compra
  assert.notEqual(chavesParcelas([p('Magalu 2/6', -100, 2, 6)], { conta: 'Itaú' })[0].serie, a.serie);
  assert.notEqual(chavesParcelas([p('Magalu 2/6', -101, 2, 6)], { conta: 'Nubank' })[0].serie, a.serie);
  // duas compras idênticas na mesma fatura viram duas séries
  const d = chavesParcelas([p('Magalu 2/6', -100, 2, 6), p('Magalu 2/6', -100, 2, 6), { descricao: 'Café', valor: -5 }], { conta: 'Nubank' });
  assert.notEqual(d[0].serie, d[1].serie);
  assert.equal(d[2], null);
});

test('mês das despesas: sugestão e datas fixadas', async () => {
  const { mesSugerido, fixarNoMes } = await import('./importar.js');
  assert.equal(mesSugerido(['2026-11-28', '2026-12-02', '2026-12-15', '2027-01-05']), '2026-12');
  assert.equal(mesSugerido(['2026-11-28', '2026-12-02']), '2026-12', 'empate: o mais recente');
  assert.equal(mesSugerido([]), null);
  assert.equal(fixarNoMes('2026-11-28', '2026-12'), '2026-12-28');
  assert.equal(fixarNoMes('2026-12-15', '2026-12'), '2026-12-15');
  assert.equal(fixarNoMes('2027-01-31', '2027-02'), '2027-02-28');
  assert.equal(fixarNoMes('2026-10-05', '2026-12'), '2026-12-05');
});

test('pagamento de fatura em outros formatos', async () => {
  const { ehPagamentoFatura } = await import('./importar.js');
  for (const d of ['Pagamentos Validos Normais', 'Pagamento recebido', 'PAGTO RECEBIDO', 'Pagamento de fatura']) assert.ok(ehPagamentoFatura(d), d);
  for (const d of ['Pagto Loja', 'LOCADORA*CENTRAL', 'Estorno de "Renner"']) assert.ok(!ehPagamentoFatura(d), d);
});

test('extrato: linha de saldo não é entrada nem saída; rendimento e dívida continuam', async () => {
  const { ehLinhaDeSaldo, pagoAoBanco } = await import('./importar.js');
  for (const d of ['SALDO ANTERIOR', 'Saldo do dia', 'S A L D O', 'SDO CTA/APL AUTOMATICAS', 'Saldo', 'SALDO TOTAL DISPONÍVEL DIA', 'Extrato - saldo final']) assert.ok(ehLinhaDeSaldo(d), d);
  for (const d of ['Rendimento do saldo em conta', 'REND PAGO SALDO ATUAL', 'Saldo devedor do cheque especial', 'Pix recebido Ana', 'Pagamento saldo final obra', 'Saldao de Moveis', 'Mercado Saldoso', '']) assert.ok(!ehLinhaDeSaldo(d), d);
  for (const d of ['Pagamento para NU PAGAMENTOS SA', 'PAGTO BOLETO ITAU UNIBANCO', 'Boleto BANCO FICTICIO']) assert.ok(pagoAoBanco(d), d);
  for (const d of ['Pagamento com QR Pix MERCADO PAGO', 'Pagamento de conta COPEL', 'Pix enviado NUBANK', 'Compra Banco do Livro', 'Débito por dívida Empréstimos Mercado Pago']) assert.ok(!pagoAoBanco(d), d);
});

test('CSV: a coluna de saldo nunca vira o valor; colunas "Entradas" e "Saídas" no plural', () => {
  let m = adivinharMapa(['Data', 'Histórico', 'Valor do Saldo', 'Entradas (R$)', 'Saídas (R$)']);
  assert.deepEqual([m.valor, m.entrada, m.saida], [-1, 3, 4]);
  m = adivinharMapa(['Data', 'Lançamento', 'Saldo (R$)', 'Valor (R$)']);
  assert.deepEqual([m.data, m.descricao, m.valor], [0, 1, 3]);
});
