import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumoAno, analiseVertical, anosDisponiveis, normalizarRegra, baldeDe } from './dashboard.js';

const tx = [];
const T = (data, valor, categoria, pagamento = 'dinheiro') => tx.push({ id: String(tx.length), data, descricao: categoria, valor, categoria, pagamento });
// 2025: um mês só (dezembro)
T('2025-12-05', 5000, 'Salário'); T('2025-12-10', -1000, 'Moradia');
// 2026: março a dezembro (hoje = 15/12/2026), 10 meses
for (let k = 3; k <= 12; k++) {
  const m = `2026-${String(k).padStart(2, '0')}`;
  T(`${m}-05`, 10000, 'Salário');
  T(`${m}-10`, -4000, 'Moradia');
  T(`${m}-12`, -2000, 'Lazer', 'credito');
  T(`${m}-14`, -1000, 'Investimentos');
  T(`${m}-15`, -500, 'Transferências');
}
T('2026-12-20', -3000, 'Moradia'); // agendado: depois de hoje, não entra
T('2027-01-10', -999, 'Moradia');
const HOJE = '2026-12-15';

test('anos disponíveis: do mais novo ao mais antigo, sem anos futuros', () => {
  assert.deepEqual(anosDisponiveis(tx, HOJE), [2026, 2025]);
});

test('resumo do ano: totais, médias pelos meses decorridos, dias e crédito', () => {
  const R = resumoAno(tx, 2026, HOJE, { orcamentoDoMes: m => (m >= '2026-06' ? { Moradia: 4000, Lazer: 1500 } : {}) });
  assert.equal(R.n, 10); assert.equal(R.primeiro, '2026-03');
  assert.equal(R.T.ent, 100000); assert.equal(R.T.sai, 75000);
  assert.deepEqual(R.medias, { ent: 10000, sai: 7500, saldo: 2500 });
  assert.equal(R.T.taxaPoupanca, 0.35); // poupança = 100000 − (75000 − 10000 investidos)
  assert.equal(R.dias, 31 + 30 + 31 + 30 + 31 + 31 + 30 + 31 + 30 + 15); // 290
  assert.equal(R.gastoDia, Math.round(65000 / 290 * 100) / 100);
  assert.equal(R.credito.pct, 20000 / 75000);
  assert.equal(R.orcamento.orcado, 7 * 5500); assert.equal(R.orcamento.usado, 75000);
});

test('burn rate: acumulado mês a mês; ano corrente completa dezembro? não: dezembro é parcial e não há mês futuro', () => {
  const R = resumoAno(tx, 2026, HOJE);
  assert.equal(R.burn[0].acum, null); // janeiro sem dado
  assert.equal(R.burn[2].acum, 7500); // março
  assert.equal(R.burn[11].acum, 75000);
  assert.equal(R.burn[11].parcial, true);
  assert.equal(R.mediaQueima, 7500);
});

test('burn rate no meio do ano: resto do ano previsto pela média dos meses fechados', () => {
  const R = resumoAno(tx, 2026, '2026-06-10');
  assert.equal(R.burn[5].parcial, true); // junho até o dia 10
  assert.equal(R.burn[6].previsto, true);
  assert.equal(R.burn[6].acum, arredonda(R.burn[5].acum + 7500));
  assert.equal(R.fimDoAno, arredonda(R.burn[5].acum + 6 * 7500));
  // entradas também seguem a média dos meses fechados
  assert.equal(R.burn[6].acumEnt, arredonda(R.burn[5].acumEnt + R.mediaEnt));
  assert.equal(R.fimDoAnoEnt, arredonda(R.burn[5].acumEnt + 6 * R.mediaEnt));
});

test('impostos e contribuições (IRRF, INSS) caem em Necessidades', () => {
  assert.equal(baldeDe('IRRF'), 'nec');
  assert.equal(baldeDe('INSS'), 'nec');
  assert.equal(baldeDe('Lazer'), 'des');
});
const arredonda = v => Math.round(v * 100) / 100;

test('ano passado: 12 meses, sem previsão', () => {
  const R = resumoAno(tx, 2025, HOJE);
  assert.equal(R.n, 1); assert.equal(R.decorridos[0], '2025-12');
  assert.ok(R.burn.every(b => !b.previsto));
});

test('análise vertical e 50/30/20 sobre a renda; objetivos = investimentos + sobra', () => {
  const R = resumoAno(tx, 2026, HOJE);
  const V = analiseVertical(R, tx, HOJE, null);
  assert.equal(V.renda, 100000); assert.equal(V.desp, 75000);
  const b = Object.fromEntries(V.baldes.map(x => [x.b, x]));
  assert.equal(b.nec.valor, 40000); assert.equal(b.nec.pct, 0.4); assert.equal(b.nec.est, 'ok');
  assert.equal(b.des.valor, 20000); assert.equal(b.des.est, 'ok');
  assert.equal(b.obj.investido, 10000); assert.equal(b.obj.sobra, 25000); assert.equal(b.obj.valor, 35000); assert.equal(b.obj.est, 'ok');
  assert.equal(V.fora, 5000); // transferências fora
  const mor = V.cats.find(c => c.categoria === 'Moradia');
  assert.equal(mor.pctDesp, 40000 / 75000); assert.equal(mor.pctRenda, 0.4);
});

test('regra editável: percentuais e categoria trocada de balde', () => {
  const R = resumoAno(tx, 2026, HOJE);
  const V = analiseVertical(R, tx, HOJE, { pct: { nec: 30, des: 50, obj: 20 }, cats: { Lazer: 'nec' } });
  const b = Object.fromEntries(V.baldes.map(x => [x.b, x]));
  assert.equal(b.nec.valor, 60000); assert.equal(b.nec.meta, 0.3); assert.equal(b.nec.est, 'crit'); // 60% contra 30%
  assert.equal(b.des.valor, 0);
  assert.equal(V.cats.find(c => c.categoria === 'Lazer').escolhido, true);
});

test('normalizar regra: soma diferente de 100 volta ao padrão; balde inválido some', () => {
  assert.deepEqual(normalizarRegra({ pct: { nec: 60, des: 30, obj: 20 }, cats: { Lazer: 'x', Moradia: 'des' } }), { pct: { nec: 50, des: 30, obj: 20 }, cats: { Moradia: 'des' } });
  assert.equal(baldeDe('Farmácia'), 'nec'); assert.equal(baldeDe('Reserva de emergência'), 'obj'); assert.equal(baldeDe('Viagens'), 'des'); assert.equal(baldeDe('Transferências'), '');
});

test('regra: "fora" escolhido à mão tira a categoria da regra', () => {
  const r = normalizarRegra({ cats: { Lazer: 'fora', Mercado: 'xx' } });
  assert.deepEqual(r.cats, { Lazer: 'fora' });
  assert.equal(baldeDe('Lazer', r), '');
  assert.equal(baldeDe('Mercado', r), 'nec');
});
