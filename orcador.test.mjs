import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preverOrcamento, sugerirOrcamento, contasFixas } from './orcador.js';

const HOJE = '2026-12-17', MESES = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const g = (data, valor, categoria, descricao, x = {}) => ({ id: data + descricao, data, valor: -valor, categoria, descricao, pagamento: 'dinheiro', ...x });
const base = MESES.flatMap((m, i) => [
  g(`${m}-05`, 2000, 'Moradia', 'Aluguel'), g(`${m}-20`, 60, 'Assinaturas', 'Streaming'),
  g(`${m}-03`, 300 + i * 10, 'Mercado', `Mercado Azul`), g(`${m}-13`, 310, 'Mercado', 'Feira'), g(`${m}-24`, 300, 'Mercado', 'Mercado Azul'),
  g(`${m}-09`, i === 2 ? 1900 : 200, 'Saúde', `Consulta ${'abcdef'[i]}${'xyzwvu'[i]}`),
]);
const orc = { Moradia: 2000, Assinaturas: 60, Mercado: 900, Investimentos: 500 };

test('contas fixas: aluguel e assinatura entram; valor muito diferente não', () => {
  const c = contasFixas([...base, g('2026-10-28', 50, 'Lazer', 'Bar'), g('2026-11-28', 200, 'Lazer', 'Bar')], '2026-12').map(r => r.descricao);
  assert.ok(c.includes('Aluguel') && c.includes('Streaming') && !c.includes('Bar'));
});

test('sugestão: mês fora do comum não pesa, conta fixa exata, rara sem valor e parcela somada', () => {
  const parc = ['2026-12', '2027-01'].map((m, i) => g(`${m}-10`, 90, 'Lazer', 'Curso', { parcelas: 4, parcela: 3 + i }));
  const s = sugerirOrcamento([...base, ...parc, g('2026-08-08', 400, 'Presente', 'Flores')], '2026-12', HOJE);
  const v = c => s.itens.find(i => i.c === c);
  assert.equal(s.meses.length, 6);
  assert.equal(v('Moradia').valor, 2000); assert.equal(v('Moradia').tipo, 'fixa');
  assert.equal(v('Saúde').valor, 200); assert.equal(v('Saúde').fora.m, '2026-08');
  assert.equal(v('Presente').tipo, 'rara'); assert.equal(v('Presente').valor, 0);
  assert.equal(v('Lazer').valor, 90); assert.equal(v('Lazer').ate, '2027-01');
  assert.ok(Math.abs(v('Mercado').valor - 940) <= 10);
});

test('previsão: conta fixa que falta entra uma vez; a que já veio não repete', () => {
  const p = preverOrcamento([...base, g('2026-12-05', 2000, 'Moradia', 'Aluguel')], '2026-12', HOJE, orc);
  const l = c => p.linhas.find(x => x.c === c);
  assert.equal(p.dias, 15);
  assert.equal(l('Moradia').previsto, 2000); assert.ok(l('Moradia').fixa);
  assert.equal(l('Assinaturas').previsto, 60); assert.ok(l('Assinaturas').fixa);
  assert.equal(l('Investimentos').previsto, 0); assert.ok(l('Investimentos').fixa);
});

test('previsão: dia a dia proporcional aos dias que faltam e limite por dia', () => {
  const tx = MESES.map((m, i) => g(`${m}-1${i}`, 620, 'Lazer', `Passeio ${'abcdef'[i]}`)).concat(g('2026-12-02', 200, 'Lazer', 'Cinema'));
  const p = preverOrcamento(tx, '2026-12', HOJE, { Lazer: 500 }), l = p.linhas[0];
  assert.ok(!l.fixa); assert.equal(l.normalDia, 20); assert.equal(l.previsto, 480); // 200 + 620 × 14/31
  assert.equal(l.livre, 300); assert.equal(l.porDia, 20); assert.equal(p.porDia, 20);
  assert.equal(preverOrcamento(tx, '2026-12', '2026-12-31', { Lazer: 500 }).linhas[0].previsto, 200); // último dia: nada a prever
});

test('fatura do mês importada: o cartão não entra no que falta', () => {
  const tx = MESES.map((m, i) => g(`${m}-1${i}`, 310, 'Lazer', `Passeio ${'abcdef'[i]}`, { pagamento: 'credito' }));
  const f = x => preverOrcamento(tx, '2026-12', HOJE, { Lazer: 500 }, { faturaImportada: () => x }).linhas[0].previsto;
  assert.equal(f(true), 0); assert.equal(f(false), 140);
});

test('sem histórico: sem previsão nem sugestão, mas com limite por dia', () => {
  const p = preverOrcamento([g('2026-12-02', 50, 'Lazer', 'Cinema')], '2026-12', HOJE, { Lazer: 500 });
  assert.equal(p.meses.length, 0); assert.equal(p.linhas[0].previsto, 50); assert.equal(p.porDia, 30);
  assert.equal(sugerirOrcamento([], '2026-12', HOJE).itens.length, 0);
});
