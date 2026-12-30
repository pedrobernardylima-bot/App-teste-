import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarPatrimonio, ganhoDesdeAplicacao, resumoAplicado, definirValor, impostoPadrao, diaDoSaldo } from './patrimonio.js';
import { abrirTaxas, fatorCDI, fatorPoupanca, fatorIPCA, parteLiquida, analisar, analisarCarteira, comparar, sugerir, cdiNoAno, dadosQueFaltam } from './investidor.js';
import { compactarCDI, lerTesouro } from './atualizar-taxas.mjs';

// CDI fixo de 0,05% ao dia útil, sem feriados, de jan/2024 a 22/12/2026
const dias = [];
for (let t = Date.UTC(2024, 0, 1); t <= Date.UTC(2026, 11, 22); t += 864e5) if (![0, 6].includes(new Date(t).getUTCDay())) dias.push({ data: new Date(t).toISOString().slice(0, 10), valor: 0.05 });
const tx = abrirTaxas({ data: '2026-12-22', selic: 13.75, cdiAno: 13.65, cdi: compactarCDI(dias), ipca: { ini: '2024-01', v: Array(35).fill(0.4) }, poup: { ini: '2024-01', v: Array(36).fill(0.6), hoje: 0.67 },
  focus: { ipca12: 5.52 }, tesouro: { data: '2026-12-22', titulos: [{ t: 'selic', venc: '2029-03-01', taxa: 0.05 }, { t: 'pre', venc: '2028-01-01', taxa: 13.56 }, { t: 'pre', venc: '2029-01-01', taxa: 13.55 }, { t: 'ipca', venc: '2029-05-15', taxa: 6.97 }] } });
const uteis = (a, b) => dias.filter(d => d.data >= a && d.data < b).length;
const inv = x => normalizarPatrimonio({ itens: [{ id: 'a', nome: 'CDB', grupo: 'investimento', classe: 'Renda fixa', ref: 'bruto', inicio: '2026-01-05', aplicado: 10000, dias: { '2026-12': '2026-12-22' }, ...x }] }).itens[0];
const perto = (a, b, tol = 0.011) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const H = '2026-12-23', M = '2026-12';

test('CDI, poupança e inflação do período', () => {
  perto(fatorCDI(tx, '2026-01-05', '2026-12-22'), 1.0005 ** uteis('2026-01-05', '2026-12-22'), 1e-9);
  assert.equal(fatorCDI(tx, '2026-12-19', '2026-12-21'), 1); // fim de semana não rende
  perto(fatorPoupanca(tx, '2026-01-10', '2026-04-09'), 1.006 ** 2, 1e-9); // só meses completos
  perto(fatorPoupanca(tx, '2026-01-31', '2026-03-01'), 1.006, 1e-9); // dia 31 conta do dia 1º seguinte
  perto(fatorIPCA(tx, '2026-01-01', '2026-04-01'), 1.004 ** 3, 1e-9);
  perto(fatorIPCA(tx, '2026-04-01', '2026-04-16'), 1.004 ** 0.5, 1e-9);
});

test('mede exatamente o % do CDI contratado, sem e com aportes e resgate', () => {
  const c = (de, p) => (1 + 0.0005 * p) ** uteis(de, '2026-12-22');
  let a = analisar(inv({ valores: { [M]: 10000 * c('2026-01-05', 1.1) } }), M, H, tx);
  perto(a.pct, 1.1, 1e-4);
  assert.equal(a.ate, '2026-12-22');
  const aportes = [{ data: '2026-05-04', valor: 3000 }, { data: '2026-09-01', valor: -2000 }];
  const saldo = 10000 * c('2026-01-05', 0.9) + 3000 * c('2026-05-04', 0.9) - 2000 * c('2026-09-01', 0.9);
  a = analisar(inv({ aportes, valores: { [M]: saldo } }), M, H, tx);
  perto(a.pct, 0.9, 1e-4);
  assert.deepEqual([a.aplicado, a.resgatado], [13000, 2000]);
  perto(a.ganho, saldo + 2000 - 13000);
  // sem informar os aportes o resultado sairia distorcido
  assert.ok(analisar(inv({ valores: { [M]: saldo } }), M, H, tx).pct > 1.5);
});

test('saldo bruto e líquido chegam ao mesmo resultado', () => {
  const aportes = [{ data: '2026-08-03', valor: 5000 }];
  const b = analisar(inv({ aportes, valores: { [M]: 16500 } }), M, H, tx);
  assert.ok(b.liquido < b.bruto);
  const l = analisar(inv({ aportes, ref: 'liquido', valores: { [M]: b.liquido } }), M, H, tx);
  perto(l.bruto, 16500, 0.05); perto(l.pct, b.pct, 1e-4);
  // um aporte só: 351 dias => 20% sobre o ganho
  const s = analisar(inv({ valores: { [M]: 11000 } }), M, H, tx);
  assert.equal(s.dias, 351); perto(s.liquido, 10800);
  assert.deepEqual([s.degrau.data, s.degrau.para], ['2027-01-01', 0.175]);
  // prejuízo não paga imposto; isento: líquido = bruto e equivalência com CDB
  const p = analisar(inv({ valores: { [M]: 9000 } }), M, H, tx);
  perto(p.liquido, 9000); assert.equal(p.pct, null);
  const i = analisar(inv({ nome: 'LCI Banco', valores: { [M]: 11000 } }), M, H, tx);
  assert.equal(i.imposto, 'isento'); assert.equal(i.liquido, 11000); perto(i.equivale, i.pct / 0.8, 1e-9);
  // fundos e ações: o imposto não é estimado
  assert.equal(analisar(inv({ classe: 'Fundos', valores: { [M]: 11000 } }), M, H, tx).liquido, null);
});

test('imposto e IOF por prazo', () => {
  assert.deepEqual([180, 181, 360, 361, 720, 721].map(d => Math.round(parteLiquida('regressivo', d) * 1000)), [775, 800, 800, 825, 825, 850]);
  perto(parteLiquida('regressivo', 10), 0.34 * 0.775, 1e-9);
  perto(parteLiquida('regressivo', 29), 0.97 * 0.775, 1e-9);
  assert.equal(parteLiquida('regressivo', 30), 0.775);
  assert.equal(parteLiquida('isento', 5), 1);
});

test('o que falta e quando não dá para comparar', () => {
  assert.deepEqual(dadosQueFaltam(inv({ aplicado: 0, inicio: '', ref: '', dias: {}, valores: { '2026-10': 100 } }), M), ['valor inicial', 'data de início', 'saldo deste mês', 'se o saldo é bruto ou líquido']);
  assert.deepEqual(dadosQueFaltam(inv({ classe: 'Ações', ref: '', valores: { [M]: 1 } }), M), []);
  assert.equal(analisar(inv({ aplicado: 0, valores: { [M]: 100 } }), M, H, tx).motivo, 'dados');
  assert.equal(analisar(inv({ inicio: '2026-12-15', valores: { [M]: 100 } }), M, H, tx).motivo, 'recente');
  assert.equal(analisar(inv({ inicio: '2015-01-05', valores: { [M]: 100 } }), M, H, tx).motivo, 'antigo');
  assert.equal(analisar(inv({ valores: { [M]: 0 } }), M, H, tx), null);
  assert.throws(() => abrirTaxas({})); assert.throws(() => abrirTaxas({ ...tx, cdi: { ini: '2024-01-01', saltos: '1', taxas: [[5, 0.05]] } }));
});

test('comparador com imposto', () => {
  const c = comparar(tx, { valor: 10000, meses: 24, cdb: 110, lci: 92 }, H), g = id => c.find(x => x.id === id);
  // conferido à parte: 13,65% ao ano por 2 anos, 15% de imposto
  perto(g('cdb100').liquido, 10000 + 10000 * (1.1365 ** 2 - 1) * 0.85);
  perto(g('cdb').liquido, 12763.38, 0.02); perto(g('lci').liquido, 12654.64, 0.02); perto(g('poupanca').liquido, 10000 * 1.0067 ** 24);
  assert.deepEqual(c.map(x => x.liquido), [...c.map(x => x.liquido)].sort((a, b) => b - a));
  assert.equal(g('pre').titulo.venc, '2029-01-01'); // o de 2028 vence antes do prazo
  const pre = 10000 * 1.1355 ** 2; perto(g('pre').liquido, 10000 + (pre - 10000) * 0.85 - (10000 + pre) / 2 * 0.004);
  assert.ok(comparar(tx, { valor: 10000, meses: 24, lci: 92, lciIR: true }, H).find(x => x.id === 'lci').liquido < g('lci').liquido);
  perto(cdiNoAno(tx, 100), 0.1365, 1e-9);
  assert.equal(comparar({ ...tx, tesouro: null, focus: null }, { valor: 1, meses: 6 }, H).length, 3);
});

test('sugestões', () => {
  const c = (p, de = '2026-01-05') => 10000 * (1 + 0.0005 * p) ** uteis(de, '2026-12-22');
  const lista = normalizarPatrimonio({ itens: [
    inv({ id: 'ruim', nome: 'Fundo DI', classe: 'Fundos', liquidez: 'd1', valores: { [M]: c(0.7) } }),
    inv({ id: 'preso', nome: 'CDB preso', liquidez: 'vencimento', valores: { [M]: c(0.85) } }),
    inv({ id: 'lci', nome: 'LCI boa', valores: { [M]: c(0.85) } }),
    inv({ id: 'errado', nome: 'CDB sem aportes', indexador: 'cdi', taxa: 110, valores: { [M]: c(0.5) } }),
    inv({ id: 'venceu', nome: 'CDB vencido', fim: '2026-12-01', valores: { [M]: 5000 } }),
    inv({ id: 'grande', nome: 'CDB grande', instituicao: 'Banco Z', valores: { [M]: 260000 }, aplicado: 235000 }),
    inv({ id: 'pre', nome: 'Prefixado', indexador: 'pre', taxa: 12, valores: { [M]: 10100 } }),
    { id: 'p', nome: 'Poupança', grupo: 'conta', classe: 'Poupança', valores: { [M]: 10000 } },
  ] }).itens;
  const as = lista.map(i => analisar(i, M, H, tx));
  const s = sugerir(as, tx, { hoje: H, m: M, itens: lista, reserva: { valor: 0, meta: 18000, meses: 0 }, gasto: 3000 });
  const de = id => s.filter(x => x.itemId === id).map(x => `${x.id}:${x.nivel}`);
  assert.deepEqual(de('ruim'), ['rendePouco:crit']); assert.deepEqual(de('preso'), ['rendePouco:lim']);
  assert.deepEqual(de('lci'), []); // isenta: 85% equivale a mais de 100% com imposto
  assert.deepEqual(de('errado'), ['conferir:lim']); assert.deepEqual(de('venceu'), []); /* vencido fica só no histórico */ assert.deepEqual(de('pre'), []);
  assert.ok(s.find(x => x.id === 'fgc').nome === 'Banco Z' && s.find(x => x.id === 'poupanca').dif > 200 && s.find(x => x.id === 'reservaFalta').nivel === 'crit');
  assert.ok(s.some(x => x.id === 'lciPrazo'));
  assert.ok(!sugerir(as, tx, { hoje: '2027-01-02', m: M, itens: lista }).some(x => x.id === 'lciPrazo'));
  assert.deepEqual(s.map(x => x.nivel), [...s].map(x => x.nivel).sort((a, b) => ['crit', 'lim', 'ok'].indexOf(a) - ['crit', 'lim', 'ok'].indexOf(b)));
  assert.equal(analisarCarteira(as).n, 6);
});

test('aportes nos números que já existiam e campos novos preservados', () => {
  const i = inv({ aportes: [{ data: '2026-06-01', valor: '2000' }, { data: 'x', valor: 1 }, { data: '2026-07-01', valor: -500 }], valores: { [M]: 12500 }, imposto: 'inventado', indexador: 'cdi', taxa: '105' });
  assert.equal(i.aportes.length, 2); assert.equal(i.imposto, ''); assert.equal(i.taxa, 105);
  const g = ganhoDesdeAplicacao(i, 12500, M, H);
  assert.deepEqual([g.aplicado, g.ganho], [12000, 1000]); assert.ok(g.mensal > 0.006 && g.mensal < 0.008, String(g.mensal));
  assert.equal(resumoAplicado([i], M).ganho, 1000);
  assert.equal(definirValor(i, M, 1, H).dias[M], H);
  assert.equal(definirValor(i, '2026-11', 1, H).dias['2026-11'], undefined);
  assert.equal(diaDoSaldo({ valores: {} }, '2026-11', H), '2026-11-30');
  assert.deepEqual([impostoPadrao('Renda fixa', 'LCA Rural'), impostoPadrao('Tesouro Direto'), impostoPadrao('Ações')], ['isento', 'regressivo', 'nao']);
});

test('arquivo do Tesouro: último dia, só os títulos simples', () => {
  const t = lerTesouro('Tipo;Venc;Base;Compra;Venda\nTesouro Selic;01/03/2029;21/12/2026;0,04;0\nTesouro Selic;01/03/2029;22/12/2026;0,05;0\nTesouro Prefixado com Juros Semestrais;01/01/2035;22/12/2026;13,9;0\nTesouro IPCA+;15/05/2029;22/12/2026;6,97;0\nTesouro Prefixado;01/01/2027;22/12/2026;0;0\n');
  assert.deepEqual(t, { data: '2026-12-22', titulos: [{ t: 'ipca', venc: '2029-05-15', taxa: 6.97 }, { t: 'selic', venc: '2029-03-01', taxa: 0.05 }] });
});
