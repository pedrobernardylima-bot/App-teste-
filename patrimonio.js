// Patrimônio e investimentos: contas, investimentos, bens e dívidas, com o valor de cada mês.
// Funções puras (sem tela), testadas em patrimonio.test.mjs.
//
// Item: { id, nome, grupo, classe, instituicao, valores: { 'AAAA-MM': número } }
// Investimentos também têm: aplicado e inicio (primeira aplicação), aportes: [{ data, valor }] (valor negativo = resgate),
// ref ('bruto' | 'liquido': o que o saldo informado representa), dias (dia em que cada saldo foi informado),
// imposto e indexador + taxa (o rendimento contratado). As contas com o CDI ficam em investidor.js.
// O valor de um mês é o informado naquele mês ou, se faltar, o último informado antes dele.

import { arred, somarMes } from './format.js';

export const GRUPOS = {
  investimento: { nome: 'Investimentos', item: 'Investimento' },
  conta: { nome: 'Contas e dinheiro', item: 'Conta' },
  bem: { nome: 'Bens', item: 'Bem' },
  divida: { nome: 'Dívidas', item: 'Dívida' },
};
export const ORDEM_GRUPOS = ['investimento', 'conta', 'bem', 'divida'];

export const CLASSES = {
  investimento: ['Reserva de emergência', 'Renda fixa', 'Tesouro Direto', 'Ações', 'Fundos imobiliários', 'Fundos', 'Previdência', 'Cripto', 'Exterior', 'Outros investimentos'],
  conta: ['Conta corrente', 'Poupança', 'Dinheiro'],
  bem: ['Imóvel', 'Veículo', 'Outros bens'],
  divida: ['Financiamento imobiliário', 'Financiamento de veículo', 'Empréstimo', 'Cartão de crédito', 'Outras dívidas'],
};

export const CLASSE_CORRENTE = 'Conta corrente';
/** Conta corrente: aparece na aba Conta Corrente e em Contas e dinheiro. É a única que pode ter saldo negativo (cheque especial). */
export const ehContaCorrente = i => i?.grupo === 'conta' && i.classe === CLASSE_CORRENTE;

export const CLASSE_RESERVA = 'Reserva de emergência';

/** Em quanto tempo o dinheiro de um investimento volta para a conta. */
export const LIQUIDEZ = {
  diaria: 'Diária (D+0)',
  d1: 'D+1',
  d2: 'D+2 a D+5',
  d30: 'Até 30 dias',
  mais30: 'Mais de 30 dias',
  vencimento: 'Só no vencimento',
};
/** Faixas para o resumo: o que dá para resgatar rápido e o que fica preso. */
export const FAIXAS_LIQUIDEZ = [
  { id: 'rapida', nome: 'Em até 1 dia', inclui: ['diaria', 'd1'] },
  { id: 'curta', nome: 'Em até 30 dias', inclui: ['d2', 'd30'] },
  { id: 'longa', nome: 'Mais de 30 dias', inclui: ['mais30', 'vencimento'] },
  { id: 'sem', nome: 'Liquidez não informada', inclui: [''] },
];
/** Sugestão de liquidez pela classe (a pessoa pode trocar). */
export function liquidezPadrao(classe) {
  return { 'Reserva de emergência': 'diaria', 'Tesouro Direto': 'd1', 'Ações': 'd2', 'Fundos imobiliários': 'd2', 'Exterior': 'd2',
    'Cripto': 'diaria', 'Fundos': 'd30', 'Previdência': 'mais30', 'Renda fixa': 'vencimento' }[classe] || '';
}
const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** O que o saldo informado representa. O bruto é a referência: o CDI também é bruto, e o imposto cai com o tempo. */
export const REFERENCIAS = { bruto: 'Bruto', liquido: 'Líquido' };
export const IMPOSTOS = {
  regressivo: 'Tabela regressiva: 22,5% a 15% (CDB, Tesouro)',
  isento: 'Isento (LCI, LCA, CRI, CRA)',
  r5: '5% (LCI ou LCA emitida com imposto)',
  nao: 'Não estimar (fundos, ações, FIIs, previdência)',
};
export const INDEXADORES = { cdi: '% do CDI', cdimais: 'CDI + (% ao ano)', selic: 'Selic +', pre: 'Prefixado (% ao ano)', ipca: 'IPCA +' };
/** Classes que oscilam: comparar com o CDI vale como referência, não como cobrança. */
export const RENDA_VARIAVEL = new Set(['Ações', 'Fundos imobiliários', 'Previdência', 'Cripto', 'Exterior', 'Outros investimentos']);

/** Imposto mais provável pela classe e pelo nome (a pessoa pode trocar). */
export function impostoPadrao(classe, nome = '') {
  if (RENDA_VARIAVEL.has(classe) || classe === 'Fundos') return 'nao';
  if (/\b(lci|lca|cri|cra|lig)\b|incentivad|isent/i.test(nome)) return 'isento';
  return 'regressivo';
}

/** Número de agência ou de conta: só dígitos, hífen e o X do verificador. */
export const numeroConta = s => String(s || '').toUpperCase().replace(/[^\dX-]/g, '').slice(0, 20);
const diasValidos = dias => Object.fromEntries(Object.entries(dias || {}).filter(([m, d]) => DATA.test(d || '') && d.startsWith(m)));
function extrasInvestimento(i) {
  const taxa = Number(i.taxa);
  const indexador = INDEXADORES[i.indexador] && Number.isFinite(taxa) && taxa >= 0 && taxa <= 1000 ? i.indexador : '';
  return {
    ref: REFERENCIAS[i.ref] ? i.ref : '',
    imposto: IMPOSTOS[i.imposto] ? i.imposto : '',
    indexador, taxa: indexador ? taxa : 0,
    aportes: (Array.isArray(i.aportes) ? i.aportes : [])
      .filter(a => a && DATA.test(a.data || '') && Number.isFinite(Number(a.valor)) && Number(a.valor) !== 0)
      .map(a => ({ data: a.data, valor: arred(Number(a.valor)) })).sort((a, b) => a.data.localeCompare(b.data)),
    dias: diasValidos(i.dias),
  };
}

/** Quanto entrou e saiu de um investimento até uma data (ou no total): a primeira aplicação, os aportes e os resgates. */
export function movimentosItem(item, ate = '9999') {
  let aplicado = item.aplicado || 0, resgatado = 0;
  for (const a of item.aportes || []) if (a.data <= ate) { if (a.valor > 0) aplicado += a.valor; else resgatado -= a.valor; }
  return { aplicado: arred(aplicado), resgatado: arred(resgatado) };
}

/** Dia a que o saldo do mês se refere: o dia em que foi informado ou, sem registro, o último dia do mês (no máximo hoje). */
export function diaDoSaldo(item, mesRef, hoje = null) {
  if (item.dias?.[mesRef]) return item.dias[mesRef];
  const [a, m] = mesRef.split('-').map(Number);
  const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return hoje && hoje < fim ? hoje : fim;
}

/** Patrimônio vazio / normaliza o que veio das preferências. */
export function normalizarPatrimonio(p) {
  const itens = Array.isArray(p?.itens) ? p.itens.filter(i => i && i.id && GRUPOS[i.grupo]).map(i => ({
    id: String(i.id), nome: String(i.nome || ''), grupo: i.grupo,
    classe: CLASSES[i.grupo].includes(i.classe) ? i.classe : CLASSES[i.grupo].at(-1),
    instituicao: String(i.instituicao || ''),
    // só investimentos têm liquidez e datas
    liquidez: i.grupo === 'investimento' && LIQUIDEZ[i.liquidez] ? i.liquidez : '',
    inicio: i.grupo === 'investimento' && DATA.test(i.inicio || '') ? i.inicio : '',
    fim: i.grupo === 'investimento' && DATA.test(i.fim || '') && !(DATA.test(i.inicio || '') && i.fim < i.inicio) ? i.fim : '',
    // quanto foi aplicado no início (0 = não informado)
    aplicado: i.grupo === 'investimento' && Number.isFinite(Number(i.aplicado)) && Number(i.aplicado) > 0 ? arred(Number(i.aplicado)) : 0,
    ...(i.grupo === 'investimento' ? extrasInvestimento(i) : {}),
    ...(ehContaCorrente(i) ? { dias: diasValidos(i.dias), agencia: numeroConta(i.agencia), numero: numeroConta(i.numero) } : {}),
    valores: Object.fromEntries(Object.entries(i.valores || {})
      .filter(([m, v]) => /^\d{4}-\d{2}$/.test(m) && Number.isFinite(Number(v)) && (Number(v) >= 0 || ehContaCorrente(i)))
      .map(([m, v]) => [m, arred(Number(v))])),
  })) : [];
  const metaMeses = [3, 6, 12].includes(Number(p?.metaMeses)) ? Number(p.metaMeses) : 6;
  return { itens, metaMeses };
}

/** Valor do item no mês: { valor, mesRef } (mesRef < m quando repetido do último informado) ou null se ainda não existia. */
export function valorNoMes(item, m) {
  let ref = null;
  for (const k of Object.keys(item.valores)) if (k <= m && (!ref || k > ref)) ref = k;
  return ref ? { valor: item.valores[ref], mesRef: ref } : null;
}

/** Primeiro mês com algum valor informado. */
export function primeiroMes(itens) {
  let p = null;
  for (const i of itens) for (const k of Object.keys(i.valores)) if (!p || k < p) p = k;
  return p;
}

/**
 * Fotografia do mês.
 * @returns {{linhas:{item, valor, mesRef, repetido}[], grupos:Object<string, number>, ativos:number, dividas:number, liquido:number, nRepetidos:number, temDados:boolean}}
 */
export function resumoMes(itens, m) {
  const grupos = { investimento: 0, conta: 0, bem: 0, divida: 0 };
  const linhas = [];
  for (const item of itens) {
    const v = valorNoMes(item, m);
    if (!v) continue;
    linhas.push({ item, valor: v.valor, mesRef: v.mesRef, repetido: v.mesRef !== m });
    grupos[item.grupo] = arred(grupos[item.grupo] + v.valor);
  }
  const ativos = arred(grupos.investimento + grupos.conta + grupos.bem);
  return {
    linhas, grupos, ativos, dividas: grupos.divida, liquido: arred(ativos - grupos.divida),
    nRepetidos: linhas.filter(l => l.repetido && l.valor > 0).length, temDados: linhas.length > 0,
  };
}

/** Patrimônio líquido mês a mês, do primeiro mês com dados (no máximo n meses) até m. */
export function evolucao(itens, m, n = 12) {
  const ini = primeiroMes(itens);
  if (!ini || ini > m) return [];
  const out = [];
  for (let k = m, i = 0; k >= ini && i < n; k = somarMes(k, -1), i++) {
    const r = resumoMes(itens, k);
    out.unshift({ m: k, liquido: r.liquido, investido: r.grupos.investimento, dividas: r.dividas });
  }
  return out;
}

/** Investimentos do mês por classe, do maior para o menor, com a fatia de cada um. */
export function alocacao(itens, m) {
  const por = new Map();
  for (const item of itens) {
    if (item.grupo !== 'investimento') continue;
    const v = valorNoMes(item, m);
    if (v?.valor > 0) por.set(item.classe, arred((por.get(item.classe) || 0) + v.valor));
  }
  const total = arred([...por.values()].reduce((s, v) => s + v, 0));
  return [...por].map(([classe, valor]) => ({ classe, valor, pct: total ? valor / total : 0 }))
    .sort((a, b) => b.valor - a.valor);
}

/**
 * Rendimento estimado dos investimentos no mês: o quanto o saldo mudou menos o dinheiro que entrou e saiu.
 * aportes: saídas da categoria Investimentos (dinheiro aplicado); resgates: entradas dessa categoria.
 * Só dá para calcular quando o mês e o anterior têm valor informado (não repetido) em ao menos um investimento.
 */
export function rendimentoEstimado(itens, m, aportes, resgates) {
  const ant = somarMes(m, -1);
  const inv = itens.filter(i => i.grupo === 'investimento');
  const atualizados = inv.filter(i => i.valores[m] !== undefined);
  if (!atualizados.length) return null;
  const tot = k => arred(inv.reduce((s, i) => s + (valorNoMes(i, k)?.valor || 0), 0));
  const antes = tot(ant), agora = tot(m);
  if (!antes) return null;
  const rend = arred(agora - antes - aportes + resgates);
  return { antes, agora, rend, pct: rend / antes };
}

/** Ganho de um investimento desde a aplicação: { aplicado, ganho, pct } ou null se não informado. */
export function ganhoDesdeAplicacao(item, valor, mesRef = null, hoje = null) {
  if (item.grupo !== 'investimento' || !(item.aplicado > 0) || !Number.isFinite(valor)) return null;
  const { aplicado, resgatado } = movimentosItem(item, mesRef ? diaDoSaldo(item, mesRef, hoje) : undefined);
  const ganho = arred(valor + resgatado - aplicado);
  const pct = ganho / aplicado;
  return { aplicado, ganho, pct, mensal: mesRef ? rentabilidadeMensal(item, valor, mesRef, hoje) : null };
}

const DIAS_MES = 365.25 / 12;

/**
 * Rentabilidade média ao mês (juros compostos) desde o início até a data do valor informado.
 * Início: a data de início, ou o 1º dia do primeiro mês com valor. Fim: o último dia de mesRef (no máximo hoje).
 * null quando não dá para calcular ou o período tem menos de 15 dias (a taxa ficaria distorcida).
 */
export function rentabilidadeMensal(item, valor, mesRef, hoje) {
  if (!(item.aplicado > 0) || !(valor > 0)) return null;
  const primeiro = Object.keys(item.valores).sort()[0];
  const inicio = item.inicio || (primeiro ? `${primeiro}-01` : '');
  if (!inicio) return null;
  const fim = new Date(`${diaDoSaldo(item, mesRef, hoje)}T00:00:00Z`);
  const dias = (fim - new Date(`${inicio}T00:00:00Z`)) / 864e5;
  if (!(dias >= 15)) return null;
  // com aportes ou resgates: a taxa que leva cada valor, da sua data, até o saldo de hoje
  const movs = (item.aportes || []).map(x => [(fim - new Date(`${x.data}T00:00:00Z`)) / 864e5, x.valor]).filter(([d]) => d >= 0 && d <= dias);
  if (movs.length) {
    const final = t => item.aplicado * (1 + t) ** (dias / DIAS_MES) + movs.reduce((s, [d, v]) => s + v * (1 + t) ** (d / DIAS_MES), 0);
    let lo = -0.99, hi = 1;
    for (let i = 0; i < 60; i++) { const t = (lo + hi) / 2; if (final(t) < valor) lo = t; else hi = t; }
    return (lo + hi) / 2;
  }
  return Math.pow(valor / item.aplicado, DIAS_MES / dias) - 1;
}

/**
 * Soma dos investimentos com valor inicial informado, no mês: quanto foi aplicado, quanto vale e o ganho.
 * Itens zerados (resgatados ou vencidos) ficam de fora: o ganho deles já não está na carteira.
 */
export function resumoAplicado(itens, m) {
  let aplicado = 0, resgatado = 0, atual = 0, n = 0;
  for (const i of itens) {
    if (i.grupo !== 'investimento' || !(i.aplicado > 0)) continue;
    const v = valorNoMes(i, m);
    if (!v || v.valor <= 0) continue;
    const mov = movimentosItem(i, diaDoSaldo(i, v.mesRef));
    aplicado += mov.aplicado; resgatado += mov.resgatado; atual += v.valor; n++;
  }
  if (!n) return null;
  aplicado = arred(aplicado); atual = arred(atual);
  const ganho = arred(atual + resgatado - aplicado);
  return { aplicado, atual, ganho, pct: ganho / aplicado, n };
}

/** Grava o valor do mês num item (devolve um item novo); dia = quando o saldo foi consultado. */
export function definirValor(item, m, valor, dia = null) {
  const novo = { ...item, valores: { ...item.valores, [m]: arred(ehContaCorrente(item) ? valor : Math.max(0, valor)) } };
  if (dia && (item.grupo === 'investimento' || ehContaCorrente(item))) {
    novo.dias = { ...item.dias };
    if (dia.startsWith(m)) novo.dias[m] = dia; else delete novo.dias[m];
  }
  return novo;
}

/** Reserva: quanto há na classe "Reserva de emergência" e quantos meses de gastos ela cobre. */
export function reserva(itens, m, gastoMensal, metaMeses) {
  const valor = arred(itens.filter(i => i.grupo === 'investimento' && i.classe === CLASSE_RESERVA)
    .reduce((s, i) => s + (valorNoMes(i, m)?.valor || 0), 0));
  const meta = arred(gastoMensal * metaMeses);
  return { valor, meta, meses: gastoMensal > 0 ? valor / gastoMensal : null, falta: arred(Math.max(0, meta - valor)) };
}

/** Investimentos do mês por faixa de liquidez (só faixas com valor). */
export function resumoLiquidez(itens, m) {
  const tot = new Map();
  for (const item of itens) {
    if (item.grupo !== 'investimento') continue;
    const v = valorNoMes(item, m)?.valor || 0;
    if (v <= 0) continue;
    const f = FAIXAS_LIQUIDEZ.find(x => x.inclui.includes(item.liquidez || '')) || FAIXAS_LIQUIDEZ.at(-1);
    tot.set(f.id, arred((tot.get(f.id) || 0) + v));
  }
  const total = arred([...tot.values()].reduce((a, b) => a + b, 0));
  return FAIXAS_LIQUIDEZ.filter(f => tot.get(f.id)).map(f => ({ ...f, valor: tot.get(f.id), pct: total ? tot.get(f.id) / total : 0 }));
}

/**
 * Investimentos com vencimento: os já vencidos (ainda com saldo) e os que vencem até `dias` depois de hoje.
 * @returns {{item, valor, fim, dias:number, vencido:boolean}[]} do mais próximo para o mais distante
 */
export function vencimentos(itens, hoje, dias = 180, m = hoje.slice(0, 7)) {
  const dia = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
  return itens.filter(i => i.grupo === 'investimento' && i.fim)
    .map(i => ({ item: i, valor: valorNoMes(i, m)?.valor || 0, fim: i.fim, dias: dia(i.fim) - dia(hoje) }))
    .filter(x => x.valor > 0 && x.dias <= dias)
    .map(x => ({ ...x, vencido: x.dias < 0 }))
    .sort((a, b) => a.dias - b.dias);
}

/** Contas correntes com saldo no mês, da maior para a menor: { item, valor, mesRef, repetido, antes } o total e a variação. */
export function contasCorrentes(itens, m) {
  const ant = somarMes(m, -1);
  const contas = itens.filter(ehContaCorrente).map(item => ({ item, v: valorNoMes(item, m), antes: valorNoMes(item, ant)?.valor ?? null }))
    .filter(x => x.v).map(({ item, v, antes }) => ({ item, valor: v.valor, mesRef: v.mesRef, repetido: v.mesRef !== m, antes }))
    .sort((a, b) => b.valor - a.valor || a.item.nome.localeCompare(b.item.nome, 'pt-BR'));
  const comAntes = contas.filter(c => c.antes !== null);
  return { contas, total: arred(contas.reduce((s, c) => s + c.valor, 0)), 
    // só as contas que já existiam: cadastrar uma conta nova não é dinheiro que entrou
    dif: comAntes.length ? arred(comAntes.reduce((s, c) => s + c.valor - c.antes, 0)) : null, novas: contas.length - comAntes.length };
}
