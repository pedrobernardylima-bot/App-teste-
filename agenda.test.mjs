import test from 'node:test';
import assert from 'node:assert/strict';
import { corteEm, mudarDe, encerrarEm, normalizarAgenda, valorEm, reajustar, ocorrencia, doMes, acharLancamento, programados, automaticas, marcarOc, juntarAgendas, cobertosNoMes, descobertos } from './agenda.js';
import { aplicarPago, desfazerPago, definirValor, diaDoSaldo, normalizarPatrimonio, ajustarResgates, contasCorrentes } from './patrimonio.js';
import { preverMes, proximosMeses, recorrentes } from './consultor.js';

const H = '2026-01-12';
const it = (x = {}) => ({ id: 'a', tipo: 'pagar', nome: 'Aluguel', categoria: 'Moradia', rep: 'mes', inicio: '2026-01', dia: 10, contaId: 'c', criado: '2026-01-01', precos: [{ de: '2026-01', valor: 1000 }], oc: {}, ...x });
const ag = (...l) => normalizarAgenda({ itens: l.map((x, k) => it({ id: `i${k}`, ...x })) });
const ok = (x = {}) => ({ st: 'ok', tx: 't', criou: true, valor: 1000, data: '2026-01-10', contaId: 'c', ...x });

test('quando cai: todo mês, uma vez, parcelada, com fim e dia 31', () => {
  const cai = (x, l) => l.map(m => ocorrencia(ag(x).itens[0], m)?.venc ?? null);
  assert.deepEqual(cai({ dia: 31 }, ['2025-12', '2026-01', '2026-02', '2026-04']), [null, '2026-01-31', '2026-02-28', '2026-04-30']);
  assert.deepEqual(cai({ rep: 'uma' }, ['2026-01', '2026-02']), ['2026-01-10', null]);
  assert.deepEqual(cai({ fim: '2026-02' }, ['2026-02', '2026-03']), ['2026-02-10', null]);
  const p = ag({ rep: 'parc', parcela: 3, parcelas: 4 }).itens[0];
  assert.deepEqual(['2026-01', '2026-02', '2026-03'].map(m => ocorrencia(p, m)?.parcela ?? null), [3, 4, null]);
});
test('reajuste vale do mês em diante', () => {
  const i = reajustar(reajustar(ag({}).itens[0], '2026-03', 1100), '2026-05', 1200);
  assert.deepEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'].map(m => valorEm(i, m)), [1000, 1000, 1100, 1100, 1200]);
  assert.equal(valorEm(reajustar(i, '2026-02', 900), '2026-06'), 900);
});
test('mês atual traz o que ficou em aberto antes; os outros meses, não', () => {
  const a = ag({ inicio: '2025-11', oc: { '2025-11': ok() } });
  assert.deepEqual(doMes(a, 'pagar', '2026-01', H).map(o => o.m), ['2025-12', '2026-01']);
  assert.deepEqual(doMes(a, 'pagar', '2025-12', H).map(o => o.m), ['2025-12']);
  assert.deepEqual(doMes(a, 'pagar', '2026-02', H).map(o => o.m), ['2026-02']);
});
test('automáticas: só fixas, vencidas, depois do cadastro e uma vez', () => {
  const v = (x, h = H) => automaticas(ag(x), h).map(o => o.venc);
  assert.deepEqual(v({ tipo: 'receber' }), ['2026-01-10']);
  assert.deepEqual(v({ tipo: 'receber', criado: '2026-01-11' }), []); // já tinha passado quando foi cadastrado
  assert.deepEqual(v({ tipo: 'receber', criado: '2026-01-11' }, '2026-03-15'), ['2026-02-10', '2026-03-10']);
  assert.deepEqual(v({ tipo: 'receber', varia: true }), []);
  assert.deepEqual([v({}), v({ auto: true }), v({ auto: true, varia: true })], [[], ['2026-01-10'], []]);
  for (const st of [ok(), { st: 'nao' }, { st: 'pulada' }]) assert.deepEqual(v({ tipo: 'receber', oc: { '2026-01': st } }), []);
});
test('lançamento que já existe', () => {
  const o = (x, m = '2026-01') => ocorrencia(ag(x).itens[0], m), t = (x = {}) => ({ id: 'x', data: '2026-01-12', valor: -1000, descricao: 'PIX JOAO', pagamento: 'dinheiro', ...x });
  assert.equal(acharLancamento(o({}), [t()])?.id, 'x');
  for (const x of [{ valor: 1000 }, { data: '2026-01-15' }, { pagamento: 'credito' }, { valor: -990 }]) assert.equal(acharLancamento(o({}), [t(x)]), null);
  assert.equal(acharLancamento(o({}), [t()], new Set(['x'])), null);
  assert.equal(acharLancamento(o({ varia: true, nome: 'Energia' }), [t({ valor: -870, descricao: 'ENERGIA SUL' })])?.id, 'x');
  assert.equal(acharLancamento(o({ varia: true, nome: 'Energia' }), [t({ valor: -870, descricao: 'MERCADO' })]), null);
});
test('projeções: contas abertas e recebimentos fixos; variável a receber e o já lançado ficam fora', () => {
  const a = ag({}, { nome: 'Energia', varia: true, precos: [{ de: '2026-01', valor: 200 }] }, { tipo: 'receber', nome: 'Salário', dia: 20, precos: [{ de: '2026-01', valor: 5000 }] }, { tipo: 'receber', nome: 'Comissão', varia: true }, { nome: 'Paga', oc: { '2026-01': ok() } }, { nome: 'Pulada', oc: { '2026-01': { st: 'pulada' } } });
  assert.deepEqual(programados(a, '2026-01', H, []).map(p => p.valor), [-1000, -200, 5000]);
  assert.deepEqual(programados(a, '2026-01', H, [{ id: 'z', data: '2026-01-10', valor: -1000, descricao: 'x', pagamento: 'dinheiro' }]).map(p => p.valor), [-200, 5000]);
  assert.deepEqual(programados(a, '2025-12', H, []), []);
});

const cc = (x = {}) => normalizarPatrimonio({ itens: [{ id: 'c', nome: 'Conta', grupo: 'conta', classe: 'Conta corrente', valores: { '2025-12': 500 }, dias: { '2025-12': '2025-12-20' }, ...x }] }).itens;
test('saldo da conta: desconta, abre o mês sem perder o dia do banco e desfaz como estava', () => {
  const antes = cc(), p = (l, ref, valor, data = '2026-01-10') => aplicarPago(l, 'c', { ref, tx: ref, data, valor }, H);
  let l = p(antes, 'a', -100);
  assert.deepEqual([l[0].valores, l[0].desde, diaDoSaldo(l[0], '2026-01')], [{ '2025-12': 500, '2026-01': 400 }, { '2026-01': '2025-12-20' }, '2025-12-20']);
  assert.ok(contasCorrentes(l, '2026-01').contas[0].repetido); // o saldo do banco continua sendo do mês anterior
  l = normalizarPatrimonio({ itens: p(l, 'b', 30) }).itens; assert.equal(l[0].valores['2026-01'], 430);
  // em qualquer ordem, volta ao começo
  for (const ordem of [['a', 'b'], ['b', 'a']]) { const f = ordem.reduce(desfazerPago, l)[0]; assert.deepEqual([f.valores, f.dias, f.desde, f.pagos], [antes[0].valores, antes[0].dias, {}, []]); }
  // conta corrente aceita ficar negativa; a poupança para no zero, e o desfazer devolve só o que tirou
  assert.equal(p(antes, 'a', -900)[0].valores['2026-01'], -400);
  const poup = cc({ classe: 'Poupança', valores: { '2026-01': 50 }, dias: {} }), z = p(poup, 'a', -80);
  assert.equal(z[0].valores['2026-01'], 0); assert.equal(desfazerPago(z, 'a')[0].valores['2026-01'], 50);
  assert.deepEqual(p(cc({ valores: {} }), 'a', -10), cc({ valores: {} }));
});
test('saldo novo do banco encerra a marca; resgate e pagamento no mesmo mês se desfazem separados', () => {
  const l = aplicarPago(cc(), 'c', { ref: 'a', data: '2026-01-10', valor: -100 }, H), n = definirValor(l[0], '2026-01', 480, '2026-01-11');
  assert.deepEqual([n.pagos, n.desde, n.dias['2026-01']], [[], {}, '2026-01-11']);
  assert.equal(desfazerPago([n], 'a')[0].valores['2026-01'], 480);
  const q = [{ data: '2026-01-11', valor: 50, paraId: 'c' }], quer = cc()[0].valores;
  const r1 = ajustarResgates(aplicarPago(cc(), 'c', { ref: 'a', data: '2026-01-10', valor: -100 }, H), 'inv', q, H);
  assert.equal(r1[0].valores['2026-01'], 450);
  assert.deepEqual(desfazerPago(ajustarResgates(r1, 'inv', [], H), 'a')[0].valores, quer);
  assert.deepEqual(ajustarResgates(desfazerPago(r1, 'a'), 'inv', [], H)[0].valores, quer);
  const r2 = aplicarPago(ajustarResgates(cc(), 'inv', q, H), 'c', { ref: 'a', data: '2026-01-12', valor: -100 }, H);
  assert.equal(r2[0].valores['2026-01'], 450);
  assert.deepEqual(desfazerPago(ajustarResgates(r2, 'inv', [], H), 'a')[0].valores, quer);
  assert.deepEqual(ajustarResgates(desfazerPago(r2, 'a'), 'inv', [], H)[0].valores, quer);
});
test('consultor: usa o programado, sem prever de novo o que se repete', () => {
  const tx = []; for (const m of ['2025-10', '2025-11', '2025-12']) tx.push({ id: `s${m}`, data: `${m}-20`, valor: 4000, descricao: 'PIX EMPRESA', categoria: 'Salário' }, { id: `a${m}`, data: `${m}-15`, valor: -950, descricao: 'PIX FULANO', categoria: 'Moradia', pagamento: 'dinheiro' });
  const a = ag({ dia: 15 }, { tipo: 'receber', nome: 'Salário', dia: 20, fim: '2026-02', precos: [{ de: '2026-01', valor: 4200 }] });
  const op = { programados: m => programados(a, m, H, tx), cobertos: m => cobertosNoMes(a, m), fixos: new Set(), temFixo: true };
  const p0 = preverMes(tx, '2026-01', H), p = preverMes(tx, '2026-01', H, op);
  assert.deepEqual([p0.entradas.previsto, p0.saidas.previsto], [4000, 950]);
  assert.deepEqual([p.entradas.previsto, p.saidas.previsto], [4200, 1000]);
  assert.deepEqual(p.porCategoria.map(c => c.previsto), [1000]);
  assert.deepEqual(proximosMeses(tx, '2026-01', p, op).map(x => [x.entrada, x.fixo]), [[4200, 1000], [4000, 1000], [4000, 1000]]);
  // pago: conta como fixo, não estica no ritmo
  const pago = [...tx, { id: 'n', data: '2026-01-11', valor: -1000, descricao: 'Condomínio', categoria: 'Moradia', pagamento: 'dinheiro' }];
  assert.equal(preverMes(pago, '2026-01', H, { fixos: new Set(['n']) }).saidas.ritmo, 0);
  assert.ok(preverMes(pago, '2026-01', H).saidas.ritmo > 0);
  assert.deepEqual(descobertos(recorrentes(tx, '2026-01'), cobertosNoMes(a, '2026-01')), []);
});
test('fatura: guarda se vence no mesmo mês', () => {
  const c = normalizarAgenda({ cartoes: { a: { dia: 5, desde: H, mesmo: true }, b: { dia: 5, desde: H } } }).cartoes;
  assert.deepEqual([c.a.mesmo, c.b.mesmo], [true, undefined]);
});
test('dados estranhos e backup', () => {
  assert.deepEqual(normalizarAgenda(null), { itens: [], cartoes: {} });
  assert.deepEqual(normalizarAgenda({ itens: [{}, it({ precos: [] }), it({ dia: 40 }), it({ tipo: 'x' })], cartoes: { k: { dia: 0 } } }), { itens: [], cartoes: {} });
  const a = marcarOc(ag({}), 'i0', '2026-01', ok()), j = juntarAgendas(a, { itens: [it({ id: 'i0', oc: { '2026-01': { st: 'pulada' }, '2026-02': { st: 'pulada' } } }), it({ id: 'n' })] });
  assert.deepEqual([j.itens.length, j.itens[0].oc['2026-01'].st, j.itens[0].oc['2026-02'].st], [2, 'ok', 'pulada']);
});
test('programado cobre só um dos que se repetem', () => {
  const r = (descricao, valor, dia, categoria = 'Salário') => ({ descricao, valor, dia, categoria }), c = (nome, valor, dia, categoria = 'Salário') => ({ nome, valor, dia, categoria, varia: false });
  const nomes = (recs, cs) => descobertos(recs, cs).map(x => x.descricao);
  assert.deepEqual(nomes([r('PIX EMPRESA', 4000, 5)], [c('Salário', 5000, 20)]), []); // outro dia e outro valor, mesma categoria
  assert.deepEqual(nomes([r('EMPRESA A', 5000, 5), r('EMPRESA B', 4600, 5)], [c('Salário', 5000, 5)]), ['EMPRESA B']); // dois salários em casa
  assert.deepEqual(nomes([r('CONDOMINIO', -900, 25, 'Moradia')], [c('Aluguel', -1000, 5, 'Moradia')]), ['CONDOMINIO']);
  assert.deepEqual(nomes([r('Freela', 500, 5)], [c('Salário', 5000, 5)]), ['Freela']);
});

test('alterar e excluir valem só para frente', () => {
  const i = { id: 'x', tipo: 'pagar', nome: 'Internet', categoria: 'Moradia', varia: false, auto: false, rep: 'mes', inicio: '2026-01', dia: 10, fim: '', contaId: 'k', criado: '2026-01-01', precos: [{ de: '2026-01', valor: 100 }], oc: { '2026-01': { st: 'ok', tx: 't', criou: true, valor: 100, data: '2026-01-10', contaId: 'k' }, '2026-03': { st: 'ok', tx: 'u', criou: true, valor: 100, data: '2026-03-10', contaId: 'k' } } };
  assert.equal(corteEm(i, '2026-03', '2026-03-20'), '2026-04'); // já paga: do próximo mês
  assert.equal(corteEm(i, '2026-01', '2026-03-20'), '2026-04');
  assert.equal(corteEm(i, '2026-02', '2026-03-20'), '2026-04'); // em aberto, mas há um mês pago depois
  assert.equal(corteEm(i, '2026-06', '2026-03-20'), '2026-06');
  const n = normalizarAgenda({ itens: [mudarDe(i, '2026-04', { nome: 'Fibra', dia: 20 })] }).itens[0];
  assert.deepEqual(['2026-03', '2026-04'].map(m => { const o = ocorrencia(n, m); return [o.item.nome, o.venc]; }), [['Internet', '2026-03-10'], ['Fibra', '2026-04-20']]);
  const n2 = mudarDe(n, '2026-06', { nome: 'Fibra 2' });
  assert.deepEqual(['2026-02', '2026-05', '2026-06'].map(m => ocorrencia(n2, m).item.nome), ['Internet', 'Fibra', 'Fibra 2']);
  assert.deepEqual(mudarDe(n2, '2026-05', { nome: 'Outra' }).antes.map(a => [a.ate, a.nome]), [['2026-03', 'Internet'], ['2026-04', 'Fibra']]);
  const e = encerrarEm(n, '2026-04');
  assert.ok(ocorrencia(e, '2026-03') && !ocorrencia(e, '2026-04'));
  assert.equal(encerrarEm(i, '2026-01'), null);
  const p = encerrarEm({ ...i, rep: 'parc', parcela: 3, parcelas: 10 }, '2026-04');
  assert.ok(p.parcelas === 5 && ocorrencia(p, '2026-03').parcela === 5 && !ocorrencia(p, '2026-04'));
});
