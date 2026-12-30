import { test } from 'node:test';
import assert from 'node:assert/strict';
import { palavras, semelhanca, compararDuplicidade, acharDuplicado, gruposDuplicados, chavePar , difCentavos, folgaParcela } from './duplicados.js';

const tx = (id, data, valor, descricao, extra = {}) => ({ id, data, valor, descricao, ...extra });

test('palavras e semelhança', () => {
  assert.deepEqual(palavras('COMPRA CARTAO - IFOOD *RESTAURANTE 2/6'), ['ifood', 'restaurante']);
  assert.equal(semelhanca('iFood', 'IFOOD *RESTAURANTE XYZ'), 1);
  assert.equal(semelhanca('SUPERMERC EXTRA', 'Supermercado Extra'), 1);
  assert.equal(semelhanca('Padaria', 'Posto Shell'), 0);
  assert.equal(semelhanca('PIX ENVIADO', 'Mercado'), null);
});

test('compra repetida sem parcela', () => {
  assert.equal(compararDuplicidade(tx('a', '2026-12-06', -45.9, 'iFood'), tx('b', '2026-12-06', -45.9, 'IFOOD RESTAURANTE')).nivel, 'alta');
  assert.equal(compararDuplicidade(tx('a', '2026-12-05', -45.9, 'iFood'), tx('b', '2026-12-07', -45.9, 'IFOOD')).nivel, 'media');
  assert.equal(compararDuplicidade(tx('a', '2026-12-01', -45.9, 'iFood'), tx('b', '2026-12-07', -45.9, 'IFOOD')), null, 'longe demais');
  assert.equal(compararDuplicidade(tx('a', '2026-12-06', -45.9, 'iFood'), tx('b', '2026-12-06', -45.91, 'IFOOD')), null, 'valor diferente');
  assert.equal(compararDuplicidade(tx('a', '2026-12-06', -45.9, 'Padaria'), tx('b', '2026-12-06', -45.9, 'Posto')), null, 'lugares diferentes');
  assert.equal(compararDuplicidade(tx('a', '2026-12-06', -45.9, ''), tx('b', '2026-12-06', -45.9, 'Posto')).nivel, 'media', 'sem descrição no mesmo dia');
  assert.equal(compararDuplicidade(tx('a', '2026-12-06', 45.9, 'iFood'), tx('b', '2026-12-06', -45.9, 'iFood')), null, 'sinais diferentes');
});

test('parcelas', () => {
  // parcela 2/6 lançada no app (série) e a mesma parcela vinda da fatura um mês depois
  const app = tx('a', '2026-11-10', -100, 'TV', { serie_id: 's1', parcela: 2, parcelas: 6 });
  const fat = tx('b', '2026-12-02', -100, 'MAGAZINE LUIZA TV - Parcela 2/6');
  assert.equal(compararDuplicidade(app, fat).nivel, 'alta');
  // parcela seguinte não é duplicidade
  assert.equal(compararDuplicidade(app, tx('c', '2026-12-10', -100, 'TV - Parcela 3/6')), null);
  // mesma parcela em duas faturas importadas
  assert.ok(compararDuplicidade(tx('d', '2026-12-01', -350, 'MAGALU PARC 02/06'), tx('e', '2026-12-03', -350, 'Magalu - Parcela 2/6')));
  // arredondamento de centavos
  assert.ok(compararDuplicidade(tx('f', '2026-12-01', -85.71, 'Loja 3/7'), tx('g', '2026-12-01', -85.72, 'LOJA PARC 3/7')));
  // parcelas da mesma série nunca se duplicam
  assert.equal(compararDuplicidade(tx('h', '2026-12-01', -50, 'Academia', { serie_id: 's2' }), tx('i', '2026-12-02', -50, 'Academia', { serie_id: 's2' })), null);
  // mesma parcela lançada à mão com outro nome, poucos dias depois: aviso de menor certeza; um mês depois, não
  assert.equal(compararDuplicidade(tx('l', '2026-12-05', -100, 'TV sala', { serie_id: 's3', parcela: 3, parcelas: 6 }), tx('m', '2026-12-10', -100, 'MAGALU', { serie_id: 's4', parcela: 3, parcelas: 6 })).nivel, 'media');
  assert.equal(compararDuplicidade(tx('l', '2026-11-05', -100, 'TV sala', { serie_id: 's3', parcela: 3, parcelas: 6 }), tx('m', '2026-12-10', -100, 'MAGALU', { serie_id: 's4', parcela: 3, parcelas: 6 })), null);
  // à vista × parcela de outro lugar
  assert.equal(compararDuplicidade(tx('j', '2026-12-01', -100, 'Padaria'), tx('k', '2026-12-01', -100, 'Loja 2/6')), null);
});

test('acharDuplicado e grupos', () => {
  const l = [tx('1', '2026-12-06', -45.9, 'iFood'), tx('2', '2026-12-06', -45.9, 'IFOOD *REST'), tx('3', '2026-12-07', -45.9, 'Ifood'),
    tx('4', '2026-12-06', -10, 'Café'), tx('5', '2026-12-06', -10, 'Café'), tx('6', '2026-12-06', -99, 'Outro')];
  assert.equal(acharDuplicado(tx('x', '2026-12-06', -45.9, 'ifood'), l).t.id, '1');
  const g = gruposDuplicados(l);
  assert.deepEqual(g.map(x => x.ids.sort()), [['1', '2', '3'], ['4', '5']]);
  const g2 = gruposDuplicados(l, new Set([chavePar('4', '5')]));
  assert.equal(g2.length, 1);
});

test('parcela com centavos de diferença (resto da divisão na 1ª parcela) ainda é a mesma parcela', () => {
  assert.equal(difCentavos(-246.68, -246.66), 2);
  const a = { id: 'a', data: '2026-01-20', descricao: 'LOJA MODELO CENTRO 2/3', valor: -246.68 };
  const b = { id: 'b', data: '2026-01-20', descricao: 'LOJA MODELO CENTRO 2/3', valor: -246.66 };
  assert.ok(compararDuplicidade(a, b), '246,68 × 246,66 na parcela 2/3');
  assert.equal(folgaParcela(3), 2); assert.equal(folgaParcela(12), 11);
  assert.equal(compararDuplicidade(a, { ...b, valor: -186.60 }), null, '8 centavos em 3 parcelas não é resto de divisão');
});

test('lançado à mão × fatura: nome diferente, dias, centavos e parcelada pelo total', async () => {
  const { compararManualFatura, paresManualFatura } = await import('./duplicados.js');
  const m = (data, v, descricao, x = {}) => ({ id: `m${data}${descricao}`, data, valor: -v, descricao, categoria: 'Lazer', origem: 'manual', ...x });
  const fa = (data, v, descricao, x = {}) => ({ id: `f${data}${descricao}`, data, valor: -v, descricao, categoria: 'Outros', origem: 'importado', ...x });
  assert.match(compararManualFatura(m('2026-12-10', 87, 'Jantar'), fa('2026-12-10', 87, 'MP*CANTINA LUA')).motivo, /nomes diferentes, no mesmo dia/);
  assert.equal(compararManualFatura(m('2026-12-10', 87, 'Jantar'), fa('2026-12-15', 87, 'MP*CANTINA LUA')), null);
  assert.ok(compararManualFatura(m('2026-12-10', 87, 'Cantina'), fa('2026-12-17', 87, 'MP*CANTINA LUA')));
  assert.ok(compararManualFatura(m('2026-12-10', 87, 'Cantina'), fa('2026-12-11', 86.9, 'MP*CANTINA LUA')));
  assert.equal(compararManualFatura(m('2026-12-10', 87, 'Jantar'), fa('2026-12-10', 86.9, 'MP*CANTINA LUA')), null);
  assert.equal(compararManualFatura(m('2026-12-10', 300, 'Loja Sol'), fa('2026-12-10', 100, 'LOJA SOL', { parcela: 1, parcelas: 3 })).total, true);
  // compra de novembro que a fatura levou para dezembro
  assert.ok(compararManualFatura(m('2026-11-28', 87, 'Cantina'), fa('2026-12-28', 87, 'MP*CANTINA LUA')));
  assert.equal(compararManualFatura(m('2026-11-28', 87, 'Jantar'), fa('2026-12-28', 87, 'MP*CANTINA LUA')), null);
  // um lançado à mão liga a uma linha só, a mais parecida
  const ps = paresManualFatura([m('2026-12-10', 20, 'Cantina')], [fa('2026-12-10', 20, 'POSTO AZUL'), fa('2026-12-11', 20, 'CANTINA LUA')]);
  assert.equal(ps.length, 1); assert.equal(ps[0].f.descricao, 'CANTINA LUA');
});

test('grupos: só junta lançado à mão com fatura no mesmo cartão, e respeita "não é duplicidade"', async () => {
  const { gruposDuplicados, chavePar } = await import('./duplicados.js');
  const a = { id: 'a', data: '2026-12-10', valor: -87, descricao: 'Jantar', conta: 'X', origem: 'manual' }, b = { id: 'b', data: '2026-12-10', valor: -87, descricao: 'CANTINA LUA', conta: 'X', origem: 'importado' };
  const o = { cartaoDe: t => t.conta };
  assert.equal(gruposDuplicados([a, b], new Set(), o).length, 1);
  assert.equal(gruposDuplicados([a, b]).length, 0);
  assert.equal(gruposDuplicados([a, { ...b, conta: 'Y' }], new Set(), o).length, 0);
  assert.equal(gruposDuplicados([{ ...a, origem: 'importado' }, b], new Set(), o).length, 0);
  assert.equal(gruposDuplicados([a, b], new Set([chavePar('a', 'b')]), o).length, 0);
});
