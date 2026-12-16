// Patrimônio e investimentos: contas, investimentos, bens e dívidas, com o valor de cada mês.
// Funções puras (sem tela), testadas em patrimonio.test.mjs.
//
// Item: { id, nome, grupo, classe, instituicao, valores: { 'AAAA-MM': número } }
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

export const CLASSE_RESERVA = 'Reserva de emergência';

/** Patrimônio vazio / normaliza o que veio das preferências. */
export function normalizarPatrimonio(p) {
  const itens = Array.isArray(p?.itens) ? p.itens.filter(i => i && i.id && GRUPOS[i.grupo]).map(i => ({
    id: String(i.id), nome: String(i.nome || ''), grupo: i.grupo,
    classe: CLASSES[i.grupo].includes(i.classe) ? i.classe : CLASSES[i.grupo].at(-1),
    instituicao: String(i.instituicao || ''),
    valores: Object.fromEntries(Object.entries(i.valores || {})
      .filter(([m, v]) => /^\d{4}-\d{2}$/.test(m) && Number.isFinite(Number(v)) && Number(v) >= 0)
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

/** Grava o valor do mês num item (devolve um item novo). */
export function definirValor(item, m, valor) {
  return { ...item, valores: { ...item.valores, [m]: arred(Math.max(0, valor)) } };
}

/** Reserva: quanto há na classe "Reserva de emergência" e quantos meses de gastos ela cobre. */
export function reserva(itens, m, gastoMensal, metaMeses) {
  const valor = arred(itens.filter(i => i.grupo === 'investimento' && i.classe === CLASSE_RESERVA)
    .reduce((s, i) => s + (valorNoMes(i, m)?.valor || 0), 0));
  const meta = arred(gastoMensal * metaMeses);
  return { valor, meta, meses: gastoMensal > 0 ? valor / gastoMensal : null, falta: arred(Math.max(0, meta - valor)) };
}
