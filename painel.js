// Cálculos da aba Painel: visão geral da vida financeira (sem DOM, testável no Node).

import { arred, somarMes, diasNoMes } from './format.js';
import { ehEntreContas } from './titular.js';

/** Categoria que é dinheiro guardado, não gasto de consumo. */
export const CAT_INVEST = 'Investimentos';

// Estorno ou crédito numa fatura de cartão: não é renda, é compra devolvida. Desconta das saídas em todo o app.
// Quem conhece os cartões é o app.js, que registra aqui como reconhecer um estorno.
let reconhece = () => false;
export function definirEstorno(fn) { reconhece = fn || (() => false); }
export const ehEstorno = t => t.valor > 0 && reconhece(t);
/** Conta nas saídas: gasto ou estorno de cartão (que entra negativo, abatendo). */
export const contaNasSaidas = t => t.valor < 0 || ehEstorno(t);

/**
 * Totais de uma lista de lançamentos.
 * Transferências entre contas da própria pessoa (titular.js) ficam de fora e vão para entreContas.
 * consumo = saídas sem as aplicações em investimentos; poupanca = entradas − consumo (o que foi aplicado conta como guardado).
 * Estorno de cartão abate as saídas (e o crédito), não soma nas entradas.
 */
export function totais(txs) {
  let ent = 0, sai = 0, aportes = 0, cred = 0, din = 0, entreEnt = 0, entreSai = 0;
  for (const t of txs) {
    // Pix entre contas da mesma pessoa: o dinheiro só muda de conta, não é receita nem despesa
    if (ehEntreContas(t)) { if (t.valor > 0) entreEnt += t.valor; else entreSai -= t.valor; continue; }
    const est = ehEstorno(t);
    if (t.valor > 0 && !est) { ent += t.valor; continue; }
    sai -= t.valor;
    if (t.categoria === CAT_INVEST) aportes -= t.valor;
    if (est || t.pagamento === 'credito') cred -= t.valor;
    else if (t.pagamento === 'dinheiro') din -= t.valor;
  }
  ent = arred(ent); sai = arred(sai); aportes = arred(aportes);
  const consumo = arred(sai - aportes);
  const poupanca = arred(ent - consumo);
  return {
    ent, sai, saldo: arred(ent - sai), aportes, consumo, poupanca,
    taxaPoupanca: ent > 0 ? poupanca / ent : null,
    cred: arred(cred), din: arred(din), semForma: arred(sai - cred - din), n: txs.length,
    entreContas: { ent: arred(entreEnt), sai: arred(entreSai) },
  };
}

/** Lançamentos do mês; no mês corrente, só até hoje (o resto é agendado). */
export function doMes(tx, m, hoje) {
  const corte = m === hoje.slice(0, 7) ? hoje : null;
  return tx.filter(t => t.data.startsWith(m) && (!corte || t.data <= corte));
}

/**
 * Série dos últimos n meses até m (inclusive). Meses depois do corrente ficam de fora.
 * parcial: mês corrente (só até hoje). vazio: mês sem lançamentos.
 */
export function serieMensal(tx, m, hoje, n = 12) {
  const atual = hoje.slice(0, 7);
  const fim = m > atual ? atual : m;
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const k = somarMes(fim, -i);
    const ts = doMes(tx, k, hoje);
    out.push({ m: k, ...totais(ts), parcial: k === atual, vazio: !ts.length });
  }
  // corta os meses vazios do começo (antes de começar a usar o app)
  while (out.length > 1 && out[0].vazio) out.shift();
  return out;
}

/**
 * Calendário do mês com o saldo ao fim de cada dia.
 * Dias depois de hoje somam o que está agendado (previsto).
 * @returns {{offset:number, dias:{iso, dia, ent, sai, mov, saldo, n, previsto, hoje}[], saldoInicial:number, saldoFinal:number}}
 */
export function calendario(tx, m, hoje, saldoInicial = 0) {
  const [a, mm] = m.split('-').map(Number);
  const offset = new Date(Date.UTC(a, mm - 1, 1)).getUTCDay(); // 0 = domingo
  const porDia = new Map();
  for (const t of tx) if (t.data.startsWith(m)) {
    const d = porDia.get(t.data) || { ent: 0, sai: 0, n: 0 };
    if (!contaNasSaidas(t)) d.ent += t.valor; else d.sai -= t.valor;
    d.n++;
    porDia.set(t.data, d);
  }
  const dias = [];
  let saldo = arred(saldoInicial);
  for (let d = 1; d <= diasNoMes(m); d++) {
    const iso = `${m}-${String(d).padStart(2, '0')}`;
    const x = porDia.get(iso) || { ent: 0, sai: 0, n: 0 };
    const mov = arred(x.ent - x.sai);
    saldo = arred(saldo + mov);
    dias.push({ iso, dia: d, ent: arred(x.ent), sai: arred(x.sai), mov, saldo, n: x.n, previsto: iso > hoje, hoje: iso === hoje });
  }
  return { offset, dias, saldoInicial: arred(saldoInicial), saldoFinal: saldo };
}

/** Saídas já lançadas para os próximos n meses depois de m (parcelas, repetições, contas futuras). */
export function compromissos(tx, m, n = 6) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const k = somarMes(m, i);
    const ts = tx.filter(t => t.data.startsWith(k) && contaNasSaidas(t));
    out.push({ m: k, tot: arred(-ts.reduce((s, t) => s + t.valor, 0)), n: ts.length });
  }
  return out;
}

/** Média das entradas dos meses fechados antes de m que tiveram entrada (até 3). */
export function rendaMedia(tx, m) {
  const vals = [];
  for (let i = 1; i <= 6 && vals.length < 3; i++) {
    const k = somarMes(m, -i);
    const ent = tx.filter(t => t.data.startsWith(k) && !contaNasSaidas(t)).reduce((s, t) => s + t.valor, 0);
    if (ent > 0) vals.push(ent);
  }
  return vals.length ? { valor: arred(vals.reduce((s, v) => s + v, 0) / vals.length), n: vals.length } : { valor: 0, n: 0 };
}

/** Projeção das saídas de consumo até o fim do mês, no ritmo diário atual. null fora do mês corrente ou no começo dele. */
export function projecaoMes(consumo, m, hoje) {
  if (m !== hoje.slice(0, 7)) return null;
  const dia = Number(hoje.slice(8));
  if (dia < 5) return null; // poucos dias: o ritmo ainda engana
  return arred(consumo / dia * diasNoMes(m));
}

/** Meta de poupança (% das entradas) definida pela pessoa: inteiro de 1 a 100; sem valor válido, o padrão. */
export const META_POUPANCA_PADRAO = 20;
export const metaPoupancaValida = v => Number.isInteger(v) && v >= 1 && v <= 100;
export const normalizarMetaPoupanca = v => (metaPoupancaValida(v) ? v : META_POUPANCA_PADRAO);

/** Três estados: ok | lim | crit, ou neutro quando não há como avaliar. metaPct: a meta em % (ex.: 20). */
export function estadoPoupanca(taxa, metaPct = META_POUPANCA_PADRAO) {
  if (taxa === null) return 'neutro';
  return taxa >= metaPct / 100 ? 'ok' : taxa >= 0 ? 'lim' : 'crit';
}
export function estadoEndividamento(pct) {
  if (pct === null) return 'neutro';
  return pct < 0.3 ? 'ok' : pct < 0.5 ? 'lim' : 'crit';
}
export function estadoComprometido(pctRenda) {
  if (pctRenda === null) return 'neutro';
  return pctRenda < 0.3 ? 'ok' : pctRenda < 0.5 ? 'lim' : 'crit';
}

/**
 * Ganhos acumulados ano a ano: soma de todos os meses de cada ano que tem lançamentos.
 * Usa só o que já aconteceu (até hoje); o agendado fica de fora.
 * @returns {{ano:number, ent:number, sai:number, saldo:number, aportes:number, consumo:number, poupanca:number,
 *   taxaPoupanca:number|null, meses:number, parcial:boolean, mensal:{m:string, ent:number, saldo:number, acumEnt:number, acumSaldo:number, parcial:boolean}[]}[]}
 */
export function ganhosPorAno(tx, hoje) {
  const atual = hoje.slice(0, 7);
  const passados = tx.filter(t => t.data <= hoje);
  const anos = [...new Set(passados.map(t => Number(t.data.slice(0, 4))))].sort((a, b) => a - b);
  return anos.map(ano => {
    const mensal = [];
    let acumEnt = 0, acumSaldo = 0, meses = 0;
    for (let i = 1; i <= 12; i++) {
      const m = `${ano}-${String(i).padStart(2, '0')}`;
      if (m > atual) break;
      const ts = doMes(passados, m, hoje);
      const T = totais(ts);
      if (ts.length) meses++;
      acumEnt = arred(acumEnt + T.ent); acumSaldo = arred(acumSaldo + T.saldo);
      mensal.push({ m, ent: T.ent, saldo: T.saldo, acumEnt, acumSaldo, parcial: m === atual, vazio: !ts.length });
    }
    while (mensal.length > 1 && mensal[0].vazio) mensal.shift();
    const T = totais(passados.filter(t => t.data.startsWith(`${ano}-`)));
    return { ano, ...T, meses, parcial: ano === Number(hoje.slice(0, 4)), mensal };
  });
}

/** Soma por categoria (entradas, ou saídas já sem os estornos de cartão), do maior para o menor. */
export function porCategoria(txs, sinal) {
  const m = new Map();
  for (const t of txs) {
    if (!t.valor || contaNasSaidas(t) !== (sinal < 0)) continue;
    const c = t.categoria || 'Outros';
    m.set(c, arred((m.get(c) || 0) + (sinal > 0 ? t.valor : -t.valor)));
  }
  return [...m].filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
}

/** Gasto de consumo: saídas (com estorno abatendo), sem investimentos nem transferências próprias. A soma bate com totais().consumo. */
export const ehConsumo = t => contaNasSaidas(t) && !ehEntreContas(t) && t.categoria !== CAT_INVEST;

/**
 * Gastos de consumo por dia do mês, para o calendário e o ritmo.
 * nivel 0 a 4: compara o dia com os outros dias já vividos do mês (por quartos), para um único dia muito caro não apagar os demais.
 * @returns {{offset:number, dias:{iso, dia, valor, n, acum, nivel, previsto, hoje}[], total:number}} previsto: depois de hoje (só o agendado)
 */
export function gastosPorDia(tx, m, hoje) {
  const [a, mm] = m.split('-').map(Number);
  const porDia = new Map();
  for (const t of tx) if (t.data.startsWith(m) && ehConsumo(t)) {
    const d = porDia.get(t.data) || { v: 0, n: 0 };
    d.v -= t.valor; d.n++;
    porDia.set(t.data, d);
  }
  const dias = [];
  let acum = 0;
  for (let d = 1; d <= diasNoMes(m); d++) {
    const iso = `${m}-${String(d).padStart(2, '0')}`, x = porDia.get(iso) || { v: 0, n: 0 };
    acum = arred(acum + x.v);
    dias.push({ iso, dia: d, valor: arred(x.v), n: x.n, acum, nivel: 0, previsto: iso > hoje, hoje: iso === hoje });
  }
  const vividos = dias.filter(d => !d.previsto);
  const ord = vividos.map(d => d.valor).filter(v => v > 0).sort((x, y) => x - y);
  for (const d of vividos) if (d.valor > 0) d.nivel = Math.min(4, 1 + Math.floor(ord.filter(v => v < d.valor).length / ord.length * 4));
  return { offset: new Date(Date.UTC(a, mm - 1, 1)).getUTCDay(), dias, total: vividos.at(-1)?.acum ?? 0 };
}
