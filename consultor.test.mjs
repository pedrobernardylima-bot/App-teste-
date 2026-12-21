import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalPorCategoria, recorrentes, preverMes, diaQueAperta, listaCorte, excesso, parcelasAbertas, proximosMeses, afericao, mesesFechados, chaveDesc } from './consultor.js';

// seis meses fechados (jun–nov) e dezembro em curso (hoje = dia 15)
const tx = [];
let n = 0;
const T = (data, descricao, valor, categoria, pagamento = 'dinheiro', extra = {}) => tx.push({ id: `t${++n}`, data, descricao, valor, categoria, pagamento, ...extra });
const MESES = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
MESES.forEach((m, i) => {
  T(`${m}-05`, 'Salário', 10000, 'Salário', null);
  T(`${m}-10`, 'Aluguel', -3000, 'Moradia');
  T(`${m}-${i % 2 ? '12' : '09'}`, 'Netflix', -50, 'Assinaturas', 'credito');
  T(`${m}-20`, 'Seguro auto', -200, 'Seguros');
  T(`${m}-${['02', '08', '14', '21', '27', '03'][i]}`, 'Feira', -(600 + i * 100), 'Mercado'); // 600..1100 → mediana 850; dias espalhados: não é recorrente
  T(`${m}-18`, 'Mercado cartão', -1000, 'Mercado', 'credito', { origem: 'importado' });
  T(`${m}-25`, 'Aplicação', -2000, 'Investimentos');
  T(`${m}-07`, 'WELLHUB FULANO', -99.9, 'Outros', 'credito'); // assinatura reconhecida pela descrição
});
T('2026-11-28', 'Cinema', -9000, 'Lazer'); // mês atípico: não mexe na mediana
// dezembro: salário caiu, aluguel ainda não; feira até o dia 15; fatura importada; uma parcela agendada
T('2026-12-05', 'Salário', 10000, 'Salário', null);
T('2026-12-03', 'Feira', -500, 'Mercado');
T('2026-12-12', 'Feira', -1000, 'Mercado');
T('2026-12-18', 'Mercado cartão', -1200, 'Mercado', 'credito', { origem: 'importado' });
T('2026-12-02', 'Estorno loja', 100, 'Outros', null, { conta: 'cartao' });
T('2026-12-22', 'TV 2/10', -300, 'Compras', 'dinheiro', { serie_id: 's1', parcela: 2, parcelas: 10 });
T('2027-01-22', 'TV 3/10', -300, 'Compras', 'dinheiro', { serie_id: 's1', parcela: 3, parcelas: 10 });
T('2027-02-22', 'TV 4/10', -300, 'Compras', 'dinheiro', { serie_id: 's1', parcela: 4, parcelas: 10 });
const HOJE = '2026-12-15';
const op = { ehEstornoCartao: t => t.conta === 'cartao' };

test('meses fechados: os 6 anteriores com lançamento', () => {
  assert.deepEqual(mesesFechados(tx, '2026-12'), ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06']);
});

test('normal é a mediana: um mês atípico não distorce', () => {
  const { normal, meses } = normalPorCategoria(tx, '2026-12');
  assert.equal(meses.length, 6);
  assert.equal(normal.get('Mercado'), 1850); // feira 850 + cartão 1000
  assert.equal(normal.get('Lazer'), 0); // 9000 em um mês só
  assert.equal(normal.has('Investimentos'), false); // aplicação não é consumo
});

test('recorrentes: 2 de 3 meses, até 4 dias de diferença; parcelas fora', () => {
  const r = recorrentes(tx, '2026-12');
  const nomes = r.map(x => x.descricao).sort();
  assert.ok(nomes.includes('Aluguel') && nomes.includes('Netflix') && nomes.includes('Salário'));
  assert.equal(r.find(x => x.descricao === 'Netflix').meses, 3); // dia 9 e 12: mesmo compromisso
  assert.equal(r.find(x => x.descricao === 'Aluguel').dia, 10);
  assert.ok(!r.some(x => /TV/.test(x.descricao)));
  assert.equal(chaveDesc('TIM*11900000000'), 'tim');
});

test('realizado conta o cartão até hoje', () => {
  const p = preverMes(tx, '2026-12', HOJE, op);
  assert.equal(p.cartao.real, -100); // compra do dia 18 ainda não; estorno do dia 2 sim
  assert.equal(p.saidas.real, 1400); // feira 1500 + cartão −100
});

test('previsão por item: real + agendado + recorrente que falta + ritmo; cartão pela fatura', () => {
  const p = preverMes(tx, '2026-12', HOJE, op);
  assert.equal(p.corte, 15);
  assert.equal(p.cartao.importada, true);
  assert.equal(p.cartao.previsto, 1100); // 1200 − estorno 100
  const alug = p.faltando.find(i => i.descricao === 'Aluguel');
  assert.ok(alug && alug.atrasada && alug.data === '2026-12-16'); // dia 10 passou: entra amanhã
  assert.ok(p.faltando.some(i => i.descricao === 'Seguro auto' && i.data === '2026-12-20'));
  assert.equal(p.saidas.ritmo, 1600); // feira 1500 até o dia 15 → 1500 × (31/15 − 1)
  // caixa: feira 1500 + ritmo 1550 + aluguel 3000 + seguro 200 + parcela 300 (+ aplicação não entra)
  assert.equal(p.saidas.caixaPrev, 6600);
  assert.equal(p.saidas.previsto, 7700);
  assert.equal(p.entradas.previsto, 10000); // estorno de cartão não é receita
  assert.equal(p.resultado, 2300);
  assert.equal(p.saidas.comprometido, 300);
  const merc = p.porCategoria.find(c => c.categoria === 'Mercado');
  assert.equal(merc.normal, 1850); assert.equal(merc.previsto, 4300);
});

test('parcela agendada por fatura anterior não conta como fatura do mês importada', () => {
  const x = tx.filter(t => !(t.data.startsWith('2026-12') && t.pagamento === 'credito'));
  x.push({ id: 'pz', data: '2026-12-09', descricao: 'Sofá 3/6', valor: -400, categoria: 'Casa', pagamento: 'credito', origem: 'importado', serie_id: 'sf', parcela: 3, parcelas: 6 });
  const p = preverMes(x, '2026-12', HOJE, op);
  assert.equal(p.cartao.importada, false);
  assert.equal(p.cartao.estimado, true);
  assert.equal(p.cartao.previsto, p.cartao.normal); // fatura ainda não veio: usa o normal do cartão
  const q = preverMes(x, '2026-12', HOJE, { ...op, faturaImportada: () => true });
  assert.equal(q.cartao.importada, true); assert.equal(q.cartao.previsto, 300); // 400 − estorno de 100
});

test('mês passado não tem previsão; mês futuro usa agendado + normal', () => {
  const nov = preverMes(tx, '2026-11', HOJE, op);
  assert.equal(nov.saidas.ritmo, 0); assert.equal(nov.saidas.previsto, nov.saidas.real);
  const jan = preverMes(tx, '2027-01', HOJE, op);
  assert.equal(jan.corte, 0);
  assert.ok(jan.saidas.ritmo > 0); // variável normal
  assert.ok(jan.itens.some(i => /TV/.test(i.descricao) && i.tipo === 'agendado'));
});

test('dia que aperta: cartão no vencimento, faixa de 3 dias, sem saldo não fala em saldo', () => {
  const p = preverMes(tx, '2026-12', HOJE, op);
  const d = diaQueAperta(p);
  assert.equal(d.temSaldo, false);
  assert.equal(d.pontos.length, 31);
  assert.equal(d.final, p.resultado);
  assert.equal(d.faixa[1] - d.faixa[0], 2);
  assert.ok(d.pior.dia >= 1 && d.pior.dia <= 31);
  const comSaldo = diaQueAperta(p, { saldoInicial: 100 });
  assert.equal(comSaldo.pior.valor, -400); // dia 3: feira de 500 antes do salário do dia 5
  assert.equal(comSaldo.pior.dia, 3);
  assert.equal(comSaldo.estado, 'negativo');
});

test('lista de corte: só canceláveis repetidos; seguro marcado como seguro', () => {
  const p = preverMes(tx, '2026-12', HOJE, op);
  const c = listaCorte(p);
  assert.deepEqual(c.map(x => x.descricao).sort(), ['Netflix', 'Seguro auto', 'WELLHUB FULANO']);
  assert.equal(c.find(x => x.descricao === 'Seguro auto').seguro, true);
  assert.ok(!c.some(x => /Aluguel|Cinema/.test(x.descricao)));
  const e = excesso(p, c);
  assert.equal(e.total, 2450); // Mercado 4300 − 1850
  assert.equal(e.cancelavel, 349.9);
  assert.equal(Math.round(e.vezes * 100) / 100, 7);
});

test('parcelas em aberto e próximos 3 meses', () => {
  const pa = parcelasAbertas(tx, HOJE);
  assert.equal(pa.length, 1); assert.equal(pa[0].restam, 3); assert.equal(pa[0].total, 900); assert.equal(pa[0].ate, '2027-02-22');
  const p = preverMes(tx, '2026-12', HOJE, op);
  const pm = proximosMeses(tx, '2026-12', p, { cortados: 50, ...op });
  assert.equal(pm.length, 3);
  assert.equal(pm[0].m, '2027-01'); assert.equal(pm[0].entrada, 10000);
  assert.equal(pm[0].comprometido, 300); assert.equal(pm[2].comprometido, 0);
  assert.ok(pm[0].fixo >= 3200); // aluguel + seguro (Netflix é cartão, mas recorrente)
  assert.equal(pm[0].comCorte - pm[0].resultado, 50);
  assert.equal(pm[2].confianca, 'baixa');
});

test('aferição: 3 meses, erro em reais e por cento', () => {
  const a = afericao(tx, '2026-12', 15, op);
  assert.equal(a.length, 3);
  assert.deepEqual(a.map(x => x.m), ['2026-11', '2026-10', '2026-09']);
  for (const x of a) { assert.equal(typeof x.erro, 'number'); assert.ok(x.real > 0); }
  const nov = a[0];
  assert.ok(nov.erro < 0); // o cinema de 9.000 no dia 28 não tinha como ser previsto
});
