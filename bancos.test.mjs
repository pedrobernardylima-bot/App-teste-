import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANCOS, bancoDe, contraste, estiloBanco, tomDe } from './bancos.js';

test('reconhece o banco pelo nome do cartão ou da conta', () => {
  const casos = { 'Nubank': 'nu', 'NU PAGAMENTOS S.A. final 3356': 'nu', 'Mercado Pago final 4321': 'mp', 'SICREDI AGROEMPRESA': 'si', 'Cartão XP': 'xp',
    'Itaú conta corrente': 'itau', 'Banco do Brasil': 'bb', 'BB Visa': 'bb', 'Caixa': 'caixa', 'Caixa Econômica Federal': 'caixa', 'Conta Caixa': 'caixa',
    'Inter Black': 'inter', 'C6 Bank': 'c6', 'PagSeguro': 'pagbank', 'BTG Pactual': 'btg', 'Sicoob': 'sicoob', 'Santander': 'santander' };
  for (const [n, id] of Object.entries(casos)) assert.equal(bancoDe(n)?.id, id, n);
});
test('sem paleta: não inventa banco e o tom é sempre o mesmo', () => {
  for (const n of ['Vale Alimentação', 'Carteira', 'Banco Pan', 'Caixa da loja', 'Internet', 'Menu', '', null]) assert.equal(bancoDe(n), null, String(n));
  assert.equal(tomDe('Banco Pan'), tomDe('Banco Pan')); assert.ok(tomDe('x') >= 0 && tomDe('x') < 4);
});
test('todo banco tem texto legível nas duas cores', () => {
  for (const b of BANCOS) {
    const v = Object.fromEntries(estiloBanco(b).split(';').map(x => x.split(':')));
    assert.ok(contraste(v['--bk'], v['--bk-t']) >= 4.5, b.nome); assert.ok(contraste(v['--bk2'], v['--bk2-t']) >= 4.5, b.nome); assert.ok(contraste(v['--bk'], v['--bk-e']) >= 4.5, b.nome);
  }
});
