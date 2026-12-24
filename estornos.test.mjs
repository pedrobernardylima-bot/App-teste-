import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compraDoEstorno, estornosForaDaCategoria, lugarDoEstorno } from './estornos.js';

let k = 0;
const c = (data, valor, descricao, categoria, x = {}) => ({ id: `c${k++}`, data, valor: -valor, descricao, categoria, ...x });
const e = (data, valor, descricao, x = {}) => ({ id: `e${k++}`, data, valor, descricao, ...x });

test('lugar do estorno: tira as palavras de estorno', () => {
  assert.equal(lugarDoEstorno('Estorno de "Loja Azul" (Azul)').replace(/\bde\b/g, '').trim(), 'loja azul azul');
});
test('mesmo identificador do banco vence o valor e o lugar', () => {
  const a = c('2026-12-04', 80, 'Mercadinho Sol', 'Mercado', { fitid: 'x1' }), b = c('2026-12-04', 80, 'Loja Azul', 'Compras');
  const r = compraDoEstorno(e('2026-12-10', 80, 'Estorno de compra (Loja Azul)', { fitid: 'x1' }), [a, b]);
  assert.equal(r.compra, a); assert.equal(r.motivo, 'arquivo');
});
test('mesmo lugar e valor: escolhe a compra do valor, não a mais recente', () => {
  const a = c('2026-12-02', 80, 'Shop *Brinquedos', 'Lazer'), b = c('2026-12-08', 35, 'Shop *Remedios', 'Saúde');
  assert.equal(compraDoEstorno(e('2026-12-10', 80, 'Estorno de compra (Shop)'), [a, b]).compra, a);
});
test('estorno do total de uma compra parcelada', () => {
  const a = c('2026-12-03', 49.99, 'Lojas Modelo', 'Vestuário', { parcelas: 2 });
  assert.equal(compraDoEstorno(e('2026-12-19', 99.99, 'Estorno de compra (Modelo)'), [a]).motivo, 'valor');
});
test('estorno parcial: só quando as compras do lugar têm uma categoria', () => {
  const a = c('2026-12-02', 80, 'Shop *Um', 'Lazer'), b = c('2026-12-03', 90, 'Shop *Dois', 'Lazer'), d = c('2026-12-04', 70, 'Shop *Tres', 'Saúde');
  const x = e('2026-12-10', 20, 'Estorno de compra (Shop)');
  assert.equal(compraDoEstorno(x, [a, b]).motivo, 'lugar'); assert.equal(compraDoEstorno(x, [a, b, d]), null);
});
test('sem lugar na descrição: pelo valor, se não houver dúvida', () => {
  const a = c('2026-12-02', 80, 'Loja Azul', 'Lazer'), b = c('2026-12-03', 80, 'Loja Verde', 'Saúde');
  assert.equal(compraDoEstorno(e('2026-12-10', 80, 'Estorno'), [a]).motivo, 'so-valor'); assert.equal(compraDoEstorno(e('2026-12-10', 80, 'Estorno'), [a, b]), null);
});
test('outro lugar, antigo demais ou maior que a compra: não liga', () => {
  assert.equal(compraDoEstorno(e('2026-12-10', 80, 'Estorno (Loja Verde)'), [c('2026-12-02', 80, 'Loja Azul', 'Lazer')]), null);
  assert.equal(compraDoEstorno(e('2026-12-10', 80, 'Estorno (Azul)'), [c('2026-03-02', 80, 'Azul', 'Lazer')]), null);
  assert.equal(compraDoEstorno(e('2026-12-10', 200, 'Estorno (Azul)'), [c('2026-12-02', 80, 'Azul', 'Lazer')]), null);
});
test('fora da categoria: dois estornos iguais usam compras diferentes; ignorados não voltam', () => {
  const cs = [c('2026-12-02', 80, 'Azul', 'Lazer'), c('2026-12-03', 80, 'Azul', 'Saúde')];
  const es = [e('2026-12-10', 80, 'Estorno (Azul)', { categoria: 'Outros' }), e('2026-12-11', 80, 'Estorno (Azul)', { categoria: 'Outros' })];
  const r = estornosForaDaCategoria(es, () => cs);
  assert.deepEqual(r.map(x => x.compra.categoria).sort(), ['Lazer', 'Saúde']);
  assert.equal(estornosForaDaCategoria(es, () => cs, new Set([es[0].id])).length, 1);
});
