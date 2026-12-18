import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, ehOFX, lerOFX, lerCSV, separador, linhaCabecalho, adivinharMapa, numeroLivre, dataLivre, converterLinhas, ehPagamentoFatura, chaves, uuidDe, pareceRepetido } from './importar.js';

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
