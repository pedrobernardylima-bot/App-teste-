import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totais, doMes, serieMensal, calendario, compromissos, rendaMedia, projecaoMes, estadoPoupanca, estadoEndividamento, normalizarMetaPoupanca, porCategoria, definirEstorno, gastosPorDia } from './painel.js';

const tx = [
  { data: '2026-11-05', valor: 5000, categoria: 'Salário' },
  { data: '2026-11-10', valor: -3000, categoria: 'Moradia', pagamento: 'dinheiro' },
  { data: '2026-12-05', valor: 6000, categoria: 'Salário' },
  { data: '2026-12-06', valor: -1000, categoria: 'Mercado', pagamento: 'credito' },
  { data: '2026-12-07', valor: -1500, categoria: 'Investimentos', pagamento: 'dinheiro' },
  { data: '2026-12-20', valor: -400, categoria: 'Assinaturas', pagamento: 'credito' },
  { data: '2027-01-20', valor: -400, categoria: 'Assinaturas' },
  { data: '2027-02-20', valor: -400, categoria: 'Assinaturas' },
];
const HOJE = '2026-12-16';

test('totais: poupança conta o que foi investido', () => {
  const t = totais(doMes(tx, '2026-12', HOJE));
  assert.equal(t.ent, 6000); assert.equal(t.sai, 2500); assert.equal(t.aportes, 1500);
  assert.equal(t.consumo, 1000); assert.equal(t.poupanca, 5000); assert.equal(t.saldo, 3500);
  assert.ok(Math.abs(t.taxaPoupanca - 5000 / 6000) < 1e-9);
  assert.equal(t.cred, 1000); assert.equal(t.din, 1500); assert.equal(t.semForma, 0);
  assert.equal(totais([]).taxaPoupanca, null);
});

test('doMes corta o mês corrente em hoje', () => {
  assert.equal(doMes(tx, '2026-12', HOJE).length, 3);
  assert.equal(doMes(tx, '2026-11', HOJE).length, 2);
});

test('série mensal: corta meses vazios do começo e marca o parcial', () => {
  const s = serieMensal(tx, '2026-12', HOJE, 12);
  assert.deepEqual(s.map(x => x.m), ['2026-11', '2026-12']);
  assert.equal(s[1].parcial, true); assert.equal(s[0].parcial, false);
  // mês futuro escolhido: série vai só até o atual
  assert.equal(serieMensal(tx, '2027-02', HOJE, 12).at(-1).m, '2026-12');
});

test('calendário: saldo dia a dia com previsto depois de hoje', () => {
  const c = calendario(tx, '2026-12', HOJE, 1000);
  assert.equal(c.offset, 2); // 1/12/2026 é terça
  assert.equal(c.dias.length, 31);
  assert.equal(c.dias[4].saldo, 7000);           // dia 5: 1000 + 6000
  assert.equal(c.dias[6].saldo, 4500);           // dia 7
  assert.equal(c.dias[15].hoje, true);
  assert.equal(c.dias[19].previsto, true); assert.equal(c.dias[19].mov, -400);
  assert.equal(c.saldoFinal, 4100);
});

test('compromissos, renda média e projeção', () => {
  assert.deepEqual(compromissos(tx, '2026-12', 3).map(x => x.tot), [400, 400, 0]);
  assert.deepEqual(rendaMedia(tx, '2026-12'), { valor: 5000, n: 1 });
  assert.equal(projecaoMes(1000, '2026-12', HOJE), 1937.5);
  assert.equal(projecaoMes(1000, '2026-12', '2026-12-03'), null);
  assert.equal(projecaoMes(1000, '2026-11', HOJE), null);
});

test('estados', () => {
  assert.equal(estadoPoupanca(0.25), 'ok'); assert.equal(estadoPoupanca(0.1), 'lim'); assert.equal(estadoPoupanca(-0.1), 'crit'); assert.equal(estadoPoupanca(null), 'neutro');
  assert.equal(estadoEndividamento(0.2), 'ok'); assert.equal(estadoEndividamento(0.4), 'lim'); assert.equal(estadoEndividamento(0.7), 'crit');
});

test('ganhosPorAno: soma os meses de cada ano, só até hoje', async () => {
  const { ganhosPorAno } = await import('./painel.js');
  const tx = [
    { data: '2025-11-05', valor: 5000 }, { data: '2025-11-10', valor: -3000, categoria: 'Moradia' },
    { data: '2025-12-05', valor: 5000 }, { data: '2025-12-12', valor: -1000, categoria: 'Investimentos' },
    { data: '2026-01-05', valor: 6000 }, { data: '2026-02-05', valor: 6000 }, { data: '2026-02-20', valor: -500 },
    { data: '2026-03-01', valor: 9999 }, // depois de hoje: agendado, não conta
  ];
  const a = ganhosPorAno(tx, '2026-02-25');
  assert.deepEqual(a.map(x => x.ano), [2025, 2026]);
  assert.equal(a[0].ent, 10000); assert.equal(a[0].saldo, 6000); assert.equal(a[0].aportes, 1000); assert.equal(a[0].meses, 2);
  assert.equal(a[0].mensal.length, 2); assert.equal(a[0].mensal[1].acumEnt, 10000);
  assert.equal(a[1].ent, 12000); assert.equal(a[1].saldo, 11500); assert.equal(a[1].parcial, true);
  assert.deepEqual(a[1].mensal.map(x => x.acumEnt), [6000, 12000]);
});

test('porCategoria separa entradas e saídas', async () => {
  const { porCategoria } = await import('./painel.js');
  const tx = [{ valor: 100, categoria: 'Salário' }, { valor: 50, categoria: 'Extra' }, { valor: 30, categoria: 'Extra' }, { valor: -20, categoria: 'Mercado' }];
  assert.deepEqual(porCategoria(tx, 1), [['Salário', 100], ['Extra', 80]]);
  assert.deepEqual(porCategoria(tx, -1), [['Mercado', 20]]);
});

test('meta de poupança: definida pela pessoa, muda o estado; inválida volta ao padrão', () => {
  assert.equal(estadoPoupanca(0.25, 30), 'lim'); assert.equal(estadoPoupanca(0.3, 30), 'ok'); assert.equal(estadoPoupanca(0.15, 10), 'ok');
  assert.equal(normalizarMetaPoupanca(35), 35);
  for (const v of [undefined, null, 0, 101, 12.5, '30', NaN]) assert.equal(normalizarMetaPoupanca(v), 20);
});

test('estorno de cartão abate as saídas e a categoria, não vira entrada', () => {
  const l = [
    { data: '2026-12-01', valor: 1000, categoria: 'Salário' },
    { data: '2026-12-02', valor: -300, categoria: 'Compras', pagamento: 'credito', conta: 'X' },
    { data: '2026-12-03', valor: 100, categoria: 'Compras', conta: 'X' },
    { data: '2026-12-04', valor: -50, categoria: 'Lazer', pagamento: 'credito', conta: 'X' },
    { data: '2026-12-05', valor: 50, categoria: 'Lazer', conta: 'X' },
  ];
  const antes = totais(l);
  try {
    definirEstorno(t => t.conta === 'X');
    const T = totais(l);
    assert.equal(T.ent, 1000); assert.equal(T.sai, 200); assert.equal(T.cred, 200);
    assert.equal(T.saldo, antes.saldo); // o saldo não muda
    assert.deepEqual(porCategoria(l, 1), [['Salário', 1000]]);
    assert.deepEqual(porCategoria(l, -1), [['Compras', 200]]); // Lazer: compra e estorno se anulam
    assert.equal(rendaMedia(l, '2027-01').valor, 1000);
    assert.equal(calendario(l, '2026-12', '2026-12-31').saldoFinal, 800);
  } finally { definirEstorno(null); }
});

test('gastosPorDia: sem investimento, soma bate com o consumo, agendado à parte e níveis por quartos', () => {
  const g = gastosPorDia(tx, '2026-12', HOJE);
  assert.equal(g.offset, 2); assert.equal(g.dias.length, 31); // 1/12/2026 é terça
  assert.equal(g.total, totais(doMes(tx, '2026-12', HOJE)).consumo);
  assert.equal(g.dias[6].n, 0); // dia 7 só teve investimento
  assert.ok(g.dias[19].previsto && g.dias[19].valor === 400 && g.dias[19].nivel === 0);
  assert.ok(g.dias[15].hoje);
  const v = [10, 20, 30, 9000].map((x, i) => ({ data: `2026-11-0${i + 1}`, valor: -x, categoria: 'Mercado' }));
  assert.deepEqual(gastosPorDia(v, '2026-11', HOJE).dias.slice(0, 5).map(d => d.nivel), [1, 2, 3, 4, 0]);
  assert.equal(gastosPorDia([], '2027-01', HOJE).total, 0);
});

test('gastosPorDia: estorno abate no dia', () => {
  definirEstorno(t => t.estorno);
  const l = [{ data: '2026-11-03', valor: -100, categoria: 'Lazer' }, { data: '2026-11-03', valor: 40, categoria: 'Lazer', estorno: true }];
  const d = gastosPorDia(l, '2026-11', HOJE).dias[2];
  definirEstorno(null);
  assert.equal(d.valor, 60); assert.equal(d.nivel, 4 - 3);
});
