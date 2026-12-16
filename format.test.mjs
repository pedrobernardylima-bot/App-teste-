import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mascararValor, formatarValorCampo, parseValorBR } from './format.js';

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
