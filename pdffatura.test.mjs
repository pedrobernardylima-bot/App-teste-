import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linhasDaPagina, lerFaturaPDF, somaLida, CAB_PDF } from './pdffatura.js';
import { ehPagamentoFatura, adivinharMapa, converterLinhas } from './importar.js';

// fatura fictícia no layout da XP (nomes e valores inventados)
const TEXTO = [
  'Olá, FULANO! Chegou sua fatura',
  'Vencimento   Pagamento total   Pagamento mínimo',
  '10/01/2026   R$ 1.000,00   R$ 150,00',
  'Resumo da sua fatura Cartão XP Visa Infinite R$',
  'Despesas até a emissão desta fatura   1.000,00',
  'BELTRANA SOUZA - 4000********0001',
  'Data   Descrição   R$   US$',
  '03/06/25   ACADEMIA EXEMPLO - Parcela 7/10   270,00   0,00',
  'Subtotal   270,00',
  'FULANO TAL - 4000********0002',
  'Data   Descrição   R$   US$',
  '10/12/25   Pagamentos Validos Normais   -900,00',
  '12/12/25   MERCADO CENTRAL   1.234,56   0,00',
  '13/12/25   ESTORNO LOJA   -504,56   0,00',
  '28/12   PADARIA SEM ANO   0,00   0,00',
  'Subtotal   730,00',
];

test('lê lançamentos, portador de cada bloco e parcela, no formato do CSV da fatura', () => {
  const r = lerFaturaPDF(TEXTO);
  assert.equal(r.vencimento, '2026-01-10');
  assert.equal(r.banco, 'XP');
  assert.equal(r.total, 1000);
  assert.deepEqual(r.linhas[0], CAB_PDF);
  assert.deepEqual(r.linhas[1], ['03/06/2025', 'ACADEMIA EXEMPLO', 'BELTRANA SOUZA', 'R$ 270,00', '7 de 10']);
  assert.deepEqual(r.linhas[2], ['10/12/2025', 'Pagamentos Validos Normais', 'FULANO TAL', 'R$ -900,00', '-']);
  assert.deepEqual(r.linhas[3], ['12/12/2025', 'MERCADO CENTRAL', 'FULANO TAL', 'R$ 1.234,56', '-']);
  assert.equal(r.linhas.length, 5); // a linha de valor zero fica fora
  assert.deepEqual(r.portadores, ['BELTRANA SOUZA', 'FULANO TAL']);
});

test('linhas do vencimento e do boleto (antes da tabela) não viram lançamento', () => {
  const r = lerFaturaPDF(TEXTO);
  assert.ok(!r.linhas.some(l => /R\$ 1\.000,00/.test(l[1])));
});

test('soma lida sem o pagamento da fatura anterior confere com o total impresso', () => {
  const r = lerFaturaPDF(TEXTO);
  assert.equal(somaLida(r.linhas, ehPagamentoFatura), 1000);
});

test('data sem ano: dezembro numa fatura que vence em janeiro é do ano anterior', () => {
  const r = lerFaturaPDF(['Vencimento 10/01/2026', 'Data Descrição Valor', '28/12 LOJA A 10,00', '05/01 LOJA B 20,00']);
  assert.equal(r.linhas[1][0], '28/12/2025');
  assert.equal(r.linhas[2][0], '05/01/2026');
});

test('as linhas seguem o caminho do CSV: o mapeamento é o da fatura (compras viram saídas, parcela lida)', () => {
  const r = lerFaturaPDF(TEXTO);
  const mapa = adivinharMapa(r.linhas[0]);
  assert.equal(mapa.inverter, true);
  const { itens } = converterLinhas(r.linhas.slice(1), mapa);
  assert.equal(itens[0].valor, -270);
  assert.deepEqual([itens[0].parc.parcela, itens[0].parc.parcelas], [7, 10]);
  assert.equal(itens[1].valor, 900); // pagamento entra como crédito (e vem desmarcado, como no CSV)
  assert.equal(itens[3].valor, 504.56); // estorno
});

test('junta os pedaços de texto do PDF em linhas, da esquerda para a direita', () => {
  const itens = [
    { str: '270,00', x: 400, y: 500, w: 30 }, { str: '03/06/25', x: 20, y: 500.6, w: 40 },
    { str: 'ACADEMIA', x: 90, y: 500, w: 50 }, { str: 'EXEMPLO', x: 143, y: 500, w: 45 },
    { str: 'Data', x: 20, y: 520, w: 20 }, { str: 'Descrição', x: 90, y: 520, w: 40 },
  ];
  assert.deepEqual(linhasDaPagina(itens), ['Data   Descrição', '03/06/25   ACADEMIA EXEMPLO   270,00']);
});

test('finais do cartão impressos na fatura', () => {
  assert.deepEqual(lerFaturaPDF(TEXTO).finais.sort(), ['0001', '0002']);
  assert.deepEqual(lerFaturaPDF(['Cartão Visa final 4417', 'Vencimento 10/01/2026', 'Data Descrição Valor', '28/12 LOJA A 10,00']).finais, ['4417']);
  assert.deepEqual(lerFaturaPDF(['Cartão 5428 **** **** 7741', 'Data Descrição Valor', '28/12 LOJA A 10,00']).finais, ['7741']);
  assert.deepEqual(lerFaturaPDF(['Vencimento 10/01/2026', 'Data Descrição Valor', '28/12 LOJA 1234 10,00']).finais, []);
});
