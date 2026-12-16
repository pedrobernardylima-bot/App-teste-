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

test('liquidez e datas só em investimentos, com validação', async () => {
  const { normalizarPatrimonio, liquidezPadrao } = await import('./patrimonio.js');
  const n = normalizarPatrimonio({ itens: [
    { id: 'a', nome: 'CDB', grupo: 'investimento', classe: 'Renda fixa', liquidez: 'vencimento', inicio: '2026-01-10', fim: '2028-01-10', valores: {} },
    { id: 'b', nome: 'X', grupo: 'investimento', classe: 'Ações', liquidez: 'qualquer', inicio: 'ontem', fim: '2025-01-01', valores: {} },
    { id: 'c', nome: 'Carro', grupo: 'bem', classe: 'Veículo', liquidez: 'd1', fim: '2030-01-01', valores: {} },
    { id: 'd', nome: 'Y', grupo: 'investimento', classe: 'Renda fixa', inicio: '2026-05-01', fim: '2026-04-01', valores: {} },
  ] }).itens;
  assert.deepEqual([n[0].liquidez, n[0].inicio, n[0].fim], ['vencimento', '2026-01-10', '2028-01-10']);
  assert.deepEqual([n[1].liquidez, n[1].inicio, n[1].fim], ['', '', '2025-01-01']);
  assert.deepEqual([n[2].liquidez, n[2].fim], ['', '']);
  assert.equal(n[3].fim, ''); // vencimento antes do início é descartado
  assert.equal(liquidezPadrao('Tesouro Direto'), 'd1');
  assert.equal(liquidezPadrao('Imóvel'), '');
});

test('resumo de liquidez e vencimentos', async () => {
  const { normalizarPatrimonio, resumoLiquidez, vencimentos } = await import('./patrimonio.js');
  const it = normalizarPatrimonio({ itens: [
    { id: 'a', nome: 'Selic', grupo: 'investimento', classe: 'Tesouro Direto', liquidez: 'd1', valores: { '2026-12': 6000 } },
    { id: 'b', nome: 'CDB', grupo: 'investimento', classe: 'Renda fixa', liquidez: 'vencimento', fim: '2027-03-01', valores: { '2026-12': 3000 } },
    { id: 'c', nome: 'LCI', grupo: 'investimento', classe: 'Renda fixa', fim: '2026-12-01', valores: { '2026-12': 1000 } },
    { id: 'd', nome: 'Longo', grupo: 'investimento', classe: 'Renda fixa', liquidez: 'vencimento', fim: '2030-01-01', valores: { '2026-12': 500 } },
    { id: 'e', nome: 'Zerado', grupo: 'investimento', classe: 'Renda fixa', fim: '2027-01-01', valores: { '2026-12': 0 } },
  ] }).itens;
  assert.deepEqual(resumoLiquidez(it, '2026-12').map(f => [f.id, f.valor]), [['rapida', 6000], ['longa', 3500], ['sem', 1000]]);
  const v = vencimentos(it, '2026-12-16');
  assert.deepEqual(v.map(x => [x.item.nome, x.dias, x.vencido]), [['LCI', -15, true], ['CDB', 75, false]]);
});

test('valor inicial investido: normaliza, ganho e resumo', async () => {
  const { normalizarPatrimonio, ganhoDesdeAplicacao, resumoAplicado } = await import('./patrimonio.js');
  const p = normalizarPatrimonio({ itens: [
    { id: 'a', nome: 'CDB', grupo: 'investimento', classe: 'Renda fixa', aplicado: '10000', valores: { '2026-01': 10500 } },
    { id: 'b', nome: 'Ações', grupo: 'investimento', classe: 'Ações', aplicado: 5000, valores: { '2026-01': 4000 } },
    { id: 'c', nome: 'Carro', grupo: 'bem', classe: 'Veículo', aplicado: 999, valores: { '2026-01': 1 } },
    { id: 'd', nome: 'Zerado', grupo: 'investimento', classe: 'Ações', aplicado: 100, valores: { '2026-01': 0 } },
    { id: 'e', nome: 'Sem', grupo: 'investimento', classe: 'Ações', aplicado: -5, valores: { '2026-01': 50 } },
  ] });
  assert.equal(p.itens[0].aplicado, 10000);
  assert.equal(p.itens[2].aplicado, 0);
  assert.equal(p.itens[4].aplicado, 0);
  assert.deepEqual(ganhoDesdeAplicacao(p.itens[0], 10500), { aplicado: 10000, ganho: 500, pct: 0.05, mensal: null });
  assert.equal(ganhoDesdeAplicacao(p.itens[4], 50), null);
  const r = resumoAplicado(p.itens, '2026-01');
  assert.equal(r.aplicado, 15000); assert.equal(r.atual, 14500); assert.equal(r.ganho, -500); assert.equal(r.n, 2);
  assert.equal(resumoAplicado(p.itens, '2025-12'), null);
});

test('rentabilidade mensal desde o início', async () => {
  const { normalizarPatrimonio, ganhoDesdeAplicacao, rentabilidadeMensal } = await import('./patrimonio.js');
  const [i] = normalizarPatrimonio({ itens: [{ id: 'a', nome: 'CDB', grupo: 'investimento', classe: 'Renda fixa', aplicado: 10000, inicio: '2025-12-31', valores: { '2026-12': 11200 } }] }).itens;
  // 12% em 1 ano = ~0,949% ao mês
  const r = rentabilidadeMensal(i, 11200, '2026-12', '2026-12-31');
  assert.ok(Math.abs(r - (Math.pow(1.12, 1 / 12) - 1)) < 1e-4, String(r));
  // limitado a hoje
  assert.ok(rentabilidadeMensal(i, 11200, '2026-12', '2026-06-30') > r);
  // sem início usa o primeiro mês com valor; menos de 15 dias não calcula
  const sem = { ...i, inicio: '' };
  assert.equal(rentabilidadeMensal(sem, 11200, '2026-12', '2026-12-10'), null);
  assert.ok(rentabilidadeMensal(sem, 11200, '2026-12', '2026-12-31') > 0.1);
  assert.equal(ganhoDesdeAplicacao(i, 11200).mensal, null);
  assert.ok(ganhoDesdeAplicacao(i, 9000, '2026-12', '2026-12-31').mensal < 0);
});
