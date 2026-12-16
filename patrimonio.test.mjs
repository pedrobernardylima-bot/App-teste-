import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarPatrimonio, valorNoMes, resumoMes, evolucao, alocacao, rendimentoEstimado, definirValor, reserva } from './patrimonio.js';

const itens = normalizarPatrimonio({ itens: [
  { id: 'a', nome: 'CDB Banco X', grupo: 'investimento', classe: 'Renda fixa', valores: { '2026-10': 10000, '2026-11': 10100, '2026-12': 11200 } },
  { id: 'b', nome: 'Reserva', grupo: 'investimento', classe: 'Reserva de emergência', valores: { '2026-10': 6000 } },
  { id: 'c', nome: 'Carro', grupo: 'bem', classe: 'Veículo', valores: { '2026-11': 40000 } },
  { id: 'd', nome: 'Financiamento', grupo: 'divida', classe: 'Financiamento de veículo', valores: { '2026-11': 25000, '2026-12': 24000 } },
  { id: 'x', nome: 'lixo', grupo: 'outro', valores: {} },
] }).itens;

test('valor do mês repete o último informado', () => {
  assert.deepEqual(valorNoMes(itens[1], '2026-12'), { valor: 6000, mesRef: '2026-10' });
  assert.equal(valorNoMes(itens[2], '2026-10'), null);
  assert.equal(itens.length, 4);
});

test('resumo do mês', () => {
  const r = resumoMes(itens, '2026-12');
  assert.deepEqual(r.grupos, { investimento: 17200, conta: 0, bem: 40000, divida: 24000 });
  assert.equal(r.liquido, 33200);
  assert.equal(r.nRepetidos, 2);
  assert.equal(resumoMes(itens, '2026-09').temDados, false);
});

test('evolução desde o primeiro mês', () => {
  assert.deepEqual(evolucao(itens, '2026-12').map(x => [x.m, x.liquido]), [['2026-10', 16000], ['2026-11', 31100], ['2026-12', 33200]]);
  assert.equal(evolucao(itens, '2026-12', 2).length, 2);
});

test('alocação por classe', () => {
  const a = alocacao(itens, '2026-12');
  assert.deepEqual(a.map(x => x.classe), ['Renda fixa', 'Reserva de emergência']);
  assert.equal(Math.round(a[0].pct * 1000), 651);
});

test('rendimento estimado desconta aportes', () => {
  // investimentos: nov 16.100 -> dez 17.200; aplicou 1.000 => rendeu 100
  const r = rendimentoEstimado(itens, '2026-12', 1000, 0);
  assert.equal(r.rend, 100);
  assert.equal(rendimentoEstimado(itens, '2027-01', 0, 0), null); // ninguém atualizou janeiro
});

test('definir valor e reserva', () => {
  const n = definirValor(itens[1], '2026-12', 6500.456);
  assert.equal(n.valores['2026-12'], 6500.46);
  assert.equal(itens[1].valores['2026-12'], undefined);
  const r = reserva(itens, '2026-12', 3000, 6);
  assert.deepEqual([r.valor, r.meta, r.meses, r.falta], [6000, 18000, 2, 12000]);
  assert.equal(normalizarPatrimonio(null).metaMeses, 6);
});
