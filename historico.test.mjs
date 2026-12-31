import test from 'node:test';
import assert from 'node:assert/strict';
import { canon, anotarPrefs, prefsDiferentes, mudouDepois, voltarPrefs, marcaTx, guardar, abrir, MAX_PASSOS } from './historico.js';

const novo = () => ({ tx: new Map(), dep: new Map() });
const P = (itens, x = {}) => ({ regras: [], patrimonio: { itens }, ...x });

test('canon: ordem dos campos não importa; solto ignora vazios', () => {
  assert.equal(canon({ b: 1, a: [{ d: 2, c: 3 }] }), canon({ a: [{ c: 3, d: 2 }], b: 1 }));
  assert.notEqual(canon({ a: 0 }), canon({}));
  assert.equal(canon({ a: 0, b: '', c: {}, d: false, e: null, f: { g: '' } }, true), '{}');
});
test('desfaz só o item mexido e mantém o que mudou em outro', () => {
  const p = novo(), a = P([{ id: 'x', v: 1 }, { id: 'y', v: 1 }]), b = P([{ id: 'x', v: 2 }, { id: 'y', v: 1 }]);
  anotarPrefs(p, a, b);
  const agora = P([{ id: 'x', v: 2 }, { id: 'y', v: 9 }], { regras: ['nova'] });
  assert.deepEqual(mudouDepois(p, () => null, agora), { tx: [], prefs: [] });
  assert.deepEqual(voltarPrefs(p, agora), P([{ id: 'x', v: 1 }, { id: 'y', v: 9 }], { regras: ['nova'] }));
  assert.deepEqual(mudouDepois(p, () => null, P([{ id: 'x', v: 3 }])).prefs, ['patrimonio.x']);
});
test('itens excluídos voltam ao lugar; criados saem', () => {
  const p = novo(), a = P([{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }]), b = P([{ id: '2' }, { id: '5' }]);
  anotarPrefs(p, a, b);
  assert.deepEqual(voltarPrefs(p, b).patrimonio.itens.map(i => i.id), ['1', '2', '3', '4']);
  assert.deepEqual(prefsDiferentes(p, voltarPrefs(p, b)), []);
});
test('duas gravações na mesma ação: volta à primeira versão', () => {
  const p = novo(); anotarPrefs(p, { nome: 'a' }, { nome: 'b' }); anotarPrefs(p, { nome: 'b' }, { nome: 'c', meta: 1 });
  assert.deepEqual(mudouDepois(p, () => null, { nome: 'c', meta: 1 }).prefs, []);
  assert.deepEqual(voltarPrefs(p, { nome: 'c', meta: 1 }), { nome: 'a' });
});
test('lançamento da nuvem e do aparelho têm a mesma marca', () => {
  assert.equal(marcaTx({ id: 'a', valor: -1, conta: '', pagamento: null, criado_em: 'z', origem: 'manual' }), marcaTx({ valor: -1, id: 'a' }));
  assert.notEqual(marcaTx({ id: 'a', valor: -1 }), marcaTx({ id: 'a', valor: -2 }));
});
test('refazer: o contrário do passo leva de volta ao depois', () => {
  const p = novo(), a = P([{ id: '1' }, { id: '2', v: 1 }], { meta: 1 }), b = P([{ id: '2', v: 5 }, { id: '3' }], { nome: 'x' });
  anotarPrefs(p, a, b);
  const q = novo(), antes = voltarPrefs(p, b); anotarPrefs(q, b, antes);
  assert.deepEqual(mudouDepois(q, () => null, antes).prefs, []);
  assert.deepEqual(voltarPrefs(q, antes), b);
});
test('guardar e abrir', () => {
  const p = novo(); p.tx.set('a', null); p.dep.set('a', 'm'); anotarPrefs(p, {}, { x: 1 });
  assert.deepEqual(abrir(JSON.parse(JSON.stringify(guardar([p])))).map(x => [...x.tx, ...x.dep, ...x.prefs.keys()]), [[['a', null], ['a', 'm'], 'x']]);
  assert.equal(abrir(guardar(Array.from({ length: 20 }, novo))).length, MAX_PASSOS);
  assert.deepEqual([abrir(null), abrir([{ tx: 3 }])], [[], []]);
});
