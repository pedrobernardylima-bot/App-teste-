import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarCSV, gerarOFX, dataBanco, valorBanco, emOrdem } from './exportar.js';
import { lerOFX, lerCSV } from './importar.js';

const txs = [
  { id: 'a', data: '2027-01-05', valor: -150.37, descricao: 'Posto Ipiranga', categoria: 'Transporte', conta: 'Nubank', pagamento: 'credito', origem: 'importado' },
  { id: 'b', data: '2026-11-28', valor: -89.9, descricao: 'Livraria', categoria: 'Educação', conta: '', pagamento: 'dinheiro', origem: 'manual' },
  { id: 'c', data: '2026-12-15', valor: 5000, descricao: 'Salário', categoria: 'Salário', conta: '', pagamento: null, origem: 'manual' },
  { id: 'd', data: '2026-12-01', valor: -350, descricao: 'Magalu', categoria: 'Compras', conta: '', pagamento: 'credito', origem: 'importado', serie_id: 's', parcela: 2, parcelas: 6 },
];

test('formatos do banco', () => {
  assert.equal(dataBanco('2026-11-28'), '28/11/2026');
  assert.equal(valorBanco(-89.9), '-89,90');
  assert.equal(valorBanco(5000), '5000,00');
  assert.deepEqual(emOrdem(txs).map(t => t.id), ['b', 'd', 'c', 'a']);
});

test('CSV: todos os meses, em ordem, com data e valor do banco', () => {
  const l = lerCSV(gerarCSV(txs).replace(/^\ufeff/, ''));
  assert.deepEqual(l[0].slice(0, 3), ['Data', 'Descrição', 'Valor']);
  assert.deepEqual(l.slice(1).map(r => [r[0], r[2], r[7]]), [['28/11/2026', '-89,90', ''], ['01/12/2026', '-350,00', '2/6'], ['15/12/2026', '5000,00', ''], ['05/01/2027', '-150,37', '']]);
});

test('OFX: lido de volta igual, com o id como FITID', () => {
  const r = lerOFX(gerarOFX(txs, { conta: 'Teste' }));
  assert.equal(r.conta, 'Teste');
  assert.deepEqual(r.itens.map(i => [i.data, i.valor, i.fitid]), [['2026-11-28', -89.9, 'b'], ['2026-12-01', -350, 'd'], ['2026-12-15', 5000, 'c'], ['2027-01-05', -150.37, 'a']]);
  assert.match(r.itens[1].descricao, /Parcela 2\/6/);
});
