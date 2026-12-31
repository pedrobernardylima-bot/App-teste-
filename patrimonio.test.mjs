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
    { id: 'c', nome: 'LCI', grupo: 'investimento', classe: 'Renda fixa', fim: '2020-12-01', valores: { '2026-12': 1000 } },
    { id: 'd', nome: 'Longo', grupo: 'investimento', classe: 'Renda fixa', liquidez: 'vencimento', fim: '2030-01-01', valores: { '2026-12': 500 } },
    { id: 'e', nome: 'Zerado', grupo: 'investimento', classe: 'Renda fixa', fim: '2027-01-01', valores: { '2026-12': 0 } },
  ] }).itens;
  assert.deepEqual(resumoLiquidez(it, '2026-12').map(f => [f.id, f.valor]), [['rapida', 6000], ['longa', 3500]]);
  const v = vencimentos(it, '2026-12-16');
  assert.deepEqual(v.map(x => [x.item.nome, x.dias]), [['CDB', 75]]); // a LCI, já vencida, está no histórico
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

test('aporte entra no saldo: do dia do saldo em diante; antes, o banco já incluiu', async () => {
  const { entraNoSaldo } = await import('./patrimonio.js');
  assert.ok(entraNoSaldo('2026-12-20', '2026-12-20', '2026-12')); assert.ok(entraNoSaldo('2026-12-21', '2026-12-20', '2026-12'));
  assert.ok(!entraNoSaldo('2026-12-19', '2026-12-20', '2026-12'));
  assert.ok(entraNoSaldo('2026-12-01', '', '2026-12')); assert.ok(!entraNoSaldo('2026-11-30', '', '2026-12')); assert.ok(entraNoSaldo('2026-01-01', '', ''));
});
test('movimentos do mês: aporte registrado e lançamento iguais contam uma vez', async () => {
  const { movimentosDoMes } = await import('./patrimonio.js');
  const i = (aportes, x = {}) => ({ id: 'a', grupo: 'investimento', valores: { '2026-12': 100 }, dias: { '2026-12': '2026-12-20' }, aportes, ...x });
  const a = (data, valor) => ({ data, valor });
  assert.deepEqual(movimentosDoMes([i([a('2026-12-10', 500)])], '2026-12', []), { aportes: 500, resgates: 0 });
  assert.deepEqual(movimentosDoMes([i([a('2026-12-10', 500), a('2026-12-11', -80)])], '2026-12', [-500, 80]), { aportes: 500, resgates: 80 });
  assert.deepEqual(movimentosDoMes([i([a('2026-12-10', 300), a('2026-12-10', 200)])], '2026-12', [-500]), { aportes: 500, resgates: 0 });
  // depois do dia do saldo, ou em item sem saldo no mês: ainda não mexeu no total
  assert.deepEqual(movimentosDoMes([i([a('2026-12-25', 500)]), i([a('2026-12-05', 70)], { valores: { '2026-11': 9 } })], '2026-12', []), { aportes: 0, resgates: 0 });
});
test('saldo novo informado pela pessoa tira a marca de somado; normalizar guarda a marca', () => {
  const it = normalizarPatrimonio({ itens: [{ id: 'a', nome: 'X', grupo: 'investimento', classe: 'Renda fixa', valores: { '2026-12': 10 }, aportes: [{ data: '2026-12-10', valor: 5, somado: '2026-12' }] }] }).itens[0];
  assert.equal(it.aportes[0].somado, '2026-12');
  assert.deepEqual(definirValor(it, '2026-12', 20, '2026-12-20').aportes, [{ data: '2026-12-10', valor: 5 }]);
});

// ---------- investimentos vencidos (datas passadas: não dependem do relógio)
const vInv = (x = {}) => ({ id: 'v', nome: 'CDB Teste', grupo: 'investimento', classe: 'Renda fixa', instituicao: 'Banco Exemplo', inicio: '2023-01-10', fim: '2025-01-15', aplicado: 1000, aportes: [], dias: {}, valores: { '2024-12': 1200, '2025-01': 1210 }, ...x });
const vCta = (x = {}) => ({ id: 'c', nome: 'Conta Teste', grupo: 'conta', classe: 'Conta corrente', dias: { '2025-01': '2025-01-10' }, valores: { '2024-12': 300, '2025-01': 400 }, ...x });
test('vencido: conta até o mês anterior e sai do mês do vencimento em diante', async () => {
  const { vencidoEm, ultimoValor } = await import('./patrimonio.js');
  assert.equal(vencidoEm(vInv(), '2025-01', '2025-01-15'), false); // no dia, ainda não
  assert.equal(vencidoEm(vInv(), '2025-01', '2025-01-16'), true);
  assert.equal(vencidoEm(vInv(), '2024-12', '2025-01-16'), false);
  assert.equal(resumoMes([vInv(), vCta()], '2024-12').liquido, 1500);
  assert.equal(resumoMes([vInv(), vCta()], '2025-01').liquido, 400);
  assert.equal(resumoMes([vInv(), vCta()], '2025-06').liquido, 400);
  assert.deepEqual(alocacao([vInv()], '2025-01'), []);
  assert.deepEqual(evolucao([vInv(), vCta()], '2025-01').map(x => x.investido), [1200, 0]);
  assert.equal(ultimoValor(vInv(), '2025-03').valor, 1210);
});
test('vencer não vira prejuízo no rendimento do mês, nem resgate ou lucro dos outros', async () => {
  const { movimentosDoMes } = await import('./patrimonio.js');
  const o = vInv({ id: 'o', fim: '', valores: { '2024-12': 500, '2025-01': 505 } });
  assert.equal(rendimentoEstimado([vInv(), o], '2025-01', 0, 0).rend, 5);
  // o lançamento que devolveu o dinheiro (sem valor final, perto do último saldo) não conta; outro resgate, sim
  assert.deepEqual(movimentosDoMes([vInv(), o], '2025-01', [1195, 50], '2025-02-01'), { aportes: 0, resgates: 50 });
  // reaplicado num investimento novo: é aporte, não rendimento
  const novo = vInv({ id: 'n', inicio: '2025-01-15', fim: '', aplicado: 1190, valores: { '2025-01': 1190 } });
  const its = [vInv({ final: { valor: 1190, para: 'N', paraId: 'n' } }), o, novo], mv = movimentosDoMes(its, '2025-01', [1190, -1190], '2025-02-01');
  assert.deepEqual(mv, { aportes: 1190, resgates: 0 });
  assert.equal(rendimentoEstimado(its, '2025-01', mv.aportes, mv.resgates).rend, 5);
});
test('histórico: último saldo, ganho e o que falta informar', async () => {
  const { arquivados } = await import('./patrimonio.js');
  const [a, b, c] = arquivados([vInv({ id: '1', fim: '2025-01-13', valores: { '2024-12': 1200, '2025-01': 0 } }), vInv({ id: '2', fim: '2025-01-14', final: { valor: 1190, para: 'X', paraId: 'x' }, aportes: [{ data: '2024-05-01', valor: 100 }] }), vInv({ id: '3' }), vInv({ id: '4', fim: '2025-09-01' })], '2025-01', '2025-01-20');
  assert.deepEqual([a.item.id, a.pendente, a.ultimo.valor, a.ganho], ['3', true, 1210, null]);
  assert.deepEqual([b.item.id, b.pendente, b.ganho], ['2', false, 90]);
  assert.deepEqual([c.item.id, c.pendente, c.ultimo.valor], ['1', false, 1200]); // já zerado: sem aviso
});
test('encerrar: soma na conta, no dia do vencimento, sem somar duas vezes', async () => {
  const { encerrarVencido, saldoDestino } = await import('./patrimonio.js');
  const hoje = '2025-02-03', de = (its, id) => its.find(i => i.id === id);
  assert.equal(saldoDestino(vCta(), 1190, '2025-01-15', hoje).somar, true);
  assert.equal(saldoDestino(vCta({ dias: { '2025-01': '2025-01-15' } }), 1190, '2025-01-15', hoje).somar, false);
  assert.equal(saldoDestino(vCta({ valores: { '2025-02': 9 }, dias: {} }), 1190, '2025-01-15', hoje).somar, false);
  let r = encerrarVencido([vInv(), vCta()], 'v', 1190, { tipo: 'item', id: 'c', somar: true }, hoje);
  assert.equal(de(r, 'c').valores['2025-01'], 1590); assert.equal(de(r, 'c').dias['2025-01'], '2025-01-15'); assert.equal(de(r, 'c').valores['2024-12'], 300);
  assert.deepEqual(de(r, 'v').final, { valor: 1190, para: 'Conta Teste', paraId: 'c' });
  r = encerrarVencido([vInv(), vCta()], 'v', 1190, { tipo: 'item', id: 'c', somar: false }, hoje);
  assert.equal(de(r, 'c').valores['2025-01'], 400);
  // saldo de um mês mais novo, marcado pela pessoa: soma nele e mantém o dia
  r = encerrarVencido([vInv(), vCta({ valores: { '2025-02': 50 }, dias: { '2025-02': '2025-02-02' } })], 'v', 1190, { tipo: 'item', id: 'c', somar: true }, hoje);
  assert.equal(de(r, 'c').valores['2025-02'], 1240); assert.equal(de(r, 'c').dias['2025-02'], '2025-02-02');
});
test('encerrar: reaplicação vira aporte uma vez só; conta e investimento novos', async () => {
  const { encerrarVencido, saldoDestino } = await import('./patrimonio.js');
  const hoje = '2025-02-03', o = vInv({ id: 'o', fim: '', valores: { '2024-12': 500 }, aportes: [{ data: '2024-12-05', valor: 10, somado: '2024-12' }] }), de = (its, id) => its.find(i => i.id === id);
  let r = encerrarVencido([vInv(), o], 'v', 1190, { tipo: 'item', id: 'o', somar: true }, hoje);
  assert.equal(de(r, 'o').valores['2025-01'], 1690);
  assert.deepEqual(de(r, 'o').aportes, [{ data: '2024-12-05', valor: 10, somado: '2024-12' }, { data: '2025-01-15', valor: 1190, somado: '2025-01' }]);
  assert.equal(saldoDestino(de(r, 'o'), 1190, '2025-01-15', hoje).trava, 'registrado');
  assert.equal(saldoDestino(vInv({ id: 'o', fim: '', inicio: '2025-01-16' }), 1, '2025-01-15', hoje).trava, 'comecou');
  assert.equal(saldoDestino(vInv({ id: 'o', fim: '', aplicado: 0 }), 1, '2025-01-15', hoje).trava, 'semInicio');
  r = normalizarPatrimonio({ itens: encerrarVencido([vInv()], 'v', 1190, { tipo: 'investimento', nome: 'Novo', id: 'n' }, hoje) }).itens;
  assert.deepEqual([de(r, 'n').inicio, de(r, 'n').aplicado, de(r, 'n').valores], ['2025-01-15', 1190, { '2025-01': 1190 }]);
  assert.deepEqual(de(r, 'v').final, { valor: 1190, para: 'Novo', paraId: 'n' }); // o valor final sobrevive à leitura
  r = normalizarPatrimonio({ itens: encerrarVencido([vInv()], 'v', 1190, { tipo: 'conta', nome: 'Nova', id: 'k' }, hoje) }).itens;
  assert.deepEqual([de(r, 'k').classe, de(r, 'k').valores], ['Conta corrente', { '2025-01': 1190 }]);
  assert.equal(normalizarPatrimonio({ itens: [vInv({ final: { valor: null } })] }).itens[0].final, undefined);
});

test('resgate vai para a conta: soma, repete sem somar de novo e desfaz como estava', async () => {
  const { ajustarResgates } = await import('./patrimonio.js');
  const hoje = '2025-02-03', c = vCta(), q = (valor, data = '2025-01-20', paraId = 'c') => ({ valor, data, paraId });
  const inv = vInv({ fim: '' }), de = (l, id = 'c') => l.find(i => i.id === id);
  let l = ajustarResgates([inv, c], 'v', [q(100)], hoje);
  assert.deepEqual([de(l).valores['2025-01'], de(l).dias['2025-01']], [500, '2025-01-20']);
  l = normalizarPatrimonio({ itens: l }).itens; // as marcas sobrevivem à leitura
  assert.equal(de(ajustarResgates(l, 'v', [q(100)], hoje)).valores['2025-01'], 500);
  assert.equal(de(ajustarResgates(l, 'v', [q(150)], hoje)).valores['2025-01'], 550); // valor corrigido
  const v = de(ajustarResgates(l, 'v', [], hoje));
  assert.deepEqual([v.valores, v.dias, v.creditos], [c.valores, c.dias, []]);
  // dois resgates iguais no mesmo dia são dois; tirar o primeiro ou o segundo volta ao começo
  const d = ajustarResgates([inv, c], 'v', [q(100), q(100)], hoje);
  assert.equal(de(d).valores['2025-01'], 600);
  const um = ajustarResgates(d, 'v', [q(100)], hoje); assert.equal(de(um).valores['2025-01'], 500);
  assert.deepEqual(de(ajustarResgates(um, 'v', [], hoje)).dias, c.dias);
  // primeiro saldo do mês criado pelo resgate: some junto com ele
  const f = ajustarResgates([inv, c], 'v', [q(100, '2025-02-01'), q(30, '2025-02-02')], hoje); assert.equal(de(f).valores['2025-02'], 530);
  const f1 = ajustarResgates(f, 'v', [q(30, '2025-02-02')], hoje); assert.equal(de(f1).valores['2025-02'], 430);
  assert.deepEqual(de(ajustarResgates(f1, 'v', [], hoje)).valores, c.valores);
  // troca de conta e resgates de outro investimento
  const t = ajustarResgates([l[0], de(l), vCta({ id: 'k' })], 'v', [q(100, '2025-01-20', 'k')], hoje);
  assert.deepEqual([de(t).valores['2025-01'], de(t, 'k').valores['2025-01']], [400, 500]);
  assert.equal(de(ajustarResgates(l, 'outro', [], hoje)).valores['2025-01'], 500);
});
test('resgate: saldo novo do banco encerra a soma; o vencimento não apaga as marcas', async () => {
  const { ajustarResgates, encerrarVencido } = await import('./patrimonio.js');
  const hoje = '2025-02-03', de = (l, id = 'c') => l.find(i => i.id === id), q = [{ valor: 100, data: '2025-01-12', paraId: 'c' }];
  let l = ajustarResgates([vInv(), vCta()], 'v', q, hoje);
  const novo = l.map(i => (i.id === 'c' ? definirValor(i, '2025-01', 480, '2025-01-25') : i));
  assert.equal(de(ajustarResgates(novo, 'v', [], hoje)).valores['2025-01'], 480);
  l = encerrarVencido(l, 'v', 1000, { tipo: 'item', id: 'c', somar: true }, hoje);
  assert.equal(de(l).valores['2025-01'], 1500); assert.equal(de(l).creditos.length, 1);
  const p = normalizarPatrimonio({ itens: [vInv({ aportes: [{ data: '2024-05-01', valor: -10, para: 'Conta', paraId: 'c' }, { data: '2024-05-02', valor: 10, para: 'X', paraId: 'x' }] })] }).itens[0];
  assert.deepEqual(p.aportes, [{ data: '2024-05-01', valor: -10, para: 'Conta', paraId: 'c' }, { data: '2024-05-02', valor: 10 }]);
  assert.equal(definirValor(p, '2025-01', 5).aportes[0].paraId, 'c');
});
