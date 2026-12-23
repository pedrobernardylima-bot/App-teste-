import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mascararValor, formatarValorCampo, parseValorBR, combinaBusca } from './format.js';

test('máscara põe pontos de milhar e mantém a vírgula', () => {
  const casos = [['1', '1'], ['1500', '1.500'], ['1.5000', '15.000'], ['1234567', '1.234.567'], ['1500,', '1.500,'],
    ['1500,5', '1.500,5'], ['1500,567', '1.500,56'], [',5', '0,5'], ['0005', '5'], ['12,3,4', '12,34'], ['R$ 45,90', '45,90'], ['', '']];
  for (const [de, para] of casos) assert.equal(mascararValor(de), para, de);
});

test('valor do campo sempre com centavos', () => {
  assert.equal(formatarValorCampo(1234.5), '1.234,50');
  assert.equal(formatarValorCampo(45.9), '45,90');
  assert.equal(formatarValorCampo(1000000), '1.000.000,00');
  assert.equal(formatarValorCampo(0), '0,00');
  assert.equal(formatarValorCampo(NaN), '');
});

test('o que a máscara produz é lido de volta certo', () => {
  for (const s of ['1.500', '1.500,5', '1.234.567,89', '0,5', '45,90']) {
    assert.equal(formatarValorCampo(parseValorBR(mascararValor(s))), formatarValorCampo(parseValorBR(s)), s);
  }
});

test('busca acha o valor escrito de qualquer jeito', () => {
  const t = { descricao: 'Aluguel João', categoria: 'Moradia', conta: 'Itaú', valor: -1000 };
  for (const q of ['1000', '1.000', '1000,00', '1.000,00', '1000.00', 'R$ 1000', 'R$ 1.000,00', '-1000', '100', 'joao', 'MORADIA', 'itau', '', ' ']) assert.ok(combinaBusca(t, q), q);
  for (const q of ['1001', '2000', '+1000', '000,1', 'padaria', '10000']) assert.ok(!combinaBusca(t, q), q);
  assert.ok(combinaBusca({ valor: -1234.5 }, '1234,5'));
  assert.ok(combinaBusca({ valor: -1234.5 }, '1234.50'));
  assert.ok(!combinaBusca({ valor: -21000 }, '1000'), 'não é o meio de outro valor');
});
