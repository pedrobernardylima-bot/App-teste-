// Consultor financeiro: previsão de caixa do mês, o dia que aperta, o que dá para cortar, os próximos 3 meses e a
// aferição da própria previsão. Sem DOM, testável no Node. As regras (de onde vem cada número) estão no README.
//
// Regras principais:
// - Normal = mediana (não média) dos 6 meses fechados anteriores, por categoria. Menos de 6: usa os que houver.
// - Previsto do mês, por item: o que já caiu (real) + o que está agendado (parcelas, repetições, datas futuras) +
//   contas recorrentes que ainda não apareceram (valor normal, no dia delas) + o variável em dinheiro/débito/Pix
//   esticado pelo ritmo até hoje. O cartão entra pela fatura do mês (no app, as compras ficam no mês da fatura).
// - Transferências e Investimentos não são consumo; Rendimentos e Transferências não são receita do mês.
// - Contas a pagar e recebimentos fixos programados (op.programados, op.cobertos, op.fixos) entram com o valor e a data deles, e o
//   que se repete nos lançamentos e já está programado não é previsto de novo.
// - Recorrente: mesma descrição em 2 dos 3 últimos meses fechados, com até 4 dias de diferença.

import { arred, somarMes, diasNoMes, semAcento } from './format.js';
import { descobertos } from './agenda.js';

export const NAO_CONSUMO = new Set(['Transferências', 'Investimentos']);
export const NAO_RECEITA = new Set(['Transferências', 'Rendimentos']);
/** Categorias que se resolvem cancelando (lista de corte). Seguro vem desmarcado. */
export const RE_CORTE = /assinatura|lazer|seguro|streaming/;
export const RE_SEGURO = /seguro/;
/** Assinaturas reconhecidas pela descrição, mesmo lançadas em outra categoria. */
export const RE_ASSINATURA_DESC = /netflix|spotify|deezer|disney|hbo|\bmax\b|globoplay|paramount|prime ?video|amazonprime|primebr|youtube|apple ?com ?bill|icloud|google ?one|google ?storage|wellhub|gympass|totalpass|melimais|mercado ?livre ?plus|xbox|playstation|psn|crunchyroll|canva|chatgpt|openai|adobe|dropbox|microsoft ?365|uber ?one|ifood ?club/;
export const RE_SEGURO_DESC = /seguro|seg\b|yelumseg|porto ?seg|tokio ?marine|azul ?seg|mapfre|sulamerica seg/;
/** Dia em que a fatura do cartão sai do caixa, quando não se sabe o vencimento. */
export const VENC_PADRAO = 10;

const mediana = xs => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y), k = a.length >> 1;
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};
const dia = iso => Number(iso.slice(8, 10));
const diaISO = (m, d) => `${m}-${String(Math.min(d, diasNoMes(m))).padStart(2, '0')}`;
/** Descrição sem número, acento e pontuação: "TIM*4399852" e "Tim 123" viram "tim". */
export const chaveDesc = d => semAcento(String(d || '')).toLowerCase().replace(/\d+\s*\/\s*\d+/g, ' ').replace(/[^a-z]+/g, ' ').trim();

const ehParcela = t => Number(t.parcelas) > 1 && t.recorrencia !== 'mensal';
const ehConsumo = t => t.valor < 0 && !NAO_CONSUMO.has(t.categoria);
const ehCredito = t => t.pagamento === 'credito';

/**
 * Prepara a análise: separa o que é cartão, o que é caixa e o que é receita.
 * @param {object[]} tx todos os lançamentos
 * @param {{ehEstornoCartao?: (t) => boolean}} op estorno/crédito lançado num cartão (abate a fatura)
 */
function classificador(op = {}) {
  const estorno = op.ehEstornoCartao || (() => false);
  return {
    receita: t => t.valor > 0 && !estorno(t) && (!NAO_RECEITA.has(t.categoria) || (t.categoria !== 'Transferências' && !!op.fixos?.has(t.id))),
    estorno: t => t.valor > 0 && estorno(t),
    // consumo por categoria: gastos e, abatendo, os estornos de cartão
    porCategoria: t => ehConsumo(t) || (t.valor > 0 && estorno(t) && !NAO_CONSUMO.has(t.categoria)),
    consumoCaixa: t => ehConsumo(t) && !ehCredito(t),
    consumoCartao: t => ehConsumo(t) && ehCredito(t),
  };
}

/** Meses fechados (anteriores a m) que têm algum lançamento, do mais recente ao mais antigo. */
export function mesesFechados(tx, m, n = 6) {
  const tem = new Set(tx.map(t => t.data.slice(0, 7)));
  const out = [];
  for (let k = 1; k <= 36 && out.length < n; k++) { const x = somarMes(m, -k); if (tem.has(x)) out.push(x); }
  return out;
}

/** Normal por categoria (consumo, todas as formas de pagamento): mediana dos meses fechados anteriores. */
export function normalPorCategoria(tx, m, op = {}) {
  const C = classificador(op);
  const meses = mesesFechados(tx, m);
  const por = new Map();
  for (const t of tx) {
    const mm = t.data.slice(0, 7);
    if (!meses.includes(mm) || !C.porCategoria(t)) continue;
    const c = t.categoria || 'Outros';
    if (!por.has(c)) por.set(c, new Map());
    por.get(c).set(mm, (por.get(c).get(mm) || 0) - t.valor);
  }
  const normal = new Map();
  for (const [c, pm] of por) normal.set(c, arred(mediana(meses.map(x => pm.get(x) || 0))));
  return { normal, meses };
}

/**
 * Compromissos que se repetem: mesma descrição em 2 dos 3 últimos meses fechados, até 4 dias de diferença.
 * O mesmo Pix no dia 6 e no dia 26 são dois compromissos. Parcelas ficam de fora (vão em Comprometido).
 * @returns {{chave, descricao, categoria, valor, dia, meses, credito, entrada}[]}
 */
export function recorrentes(tx, m, op = {}) {
  const ult = mesesFechados(tx, m, 3);
  const C = classificador(op);
  const grupos = new Map();
  for (const t of tx) {
    const mm = t.data.slice(0, 7);
    if (!ult.includes(mm) || ehParcela(t) || !t.valor) continue;
    if (t.valor < 0 ? NAO_CONSUMO.has(t.categoria) : !C.receita(t)) continue; // aplicação, transferência, rendimento, estorno de cartão
    const k = `${t.valor > 0 ? 'e' : 's'}|${chaveDesc(t.descricao)}`;
    if (!k.split('|')[1]) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(t);
  }
  const out = [];
  for (const [k, ts] of grupos) {
    // agrupa por dia: cada ocorrência entra no grupo com dia até 4 de distância
    const porDia = [];
    for (const t of [...ts].sort((a, b) => dia(a.data) - dia(b.data))) {
      const g = porDia.find(x => Math.abs(x.dia - dia(t.data)) <= 4);
      if (g) { g.ts.push(t); g.dia = Math.round(mediana(g.ts.map(x => dia(x.data)))); } else porDia.push({ dia: dia(t.data), ts: [t] });
    }
    for (const g of porDia) {
      const meses = new Set(g.ts.map(t => t.data.slice(0, 7)));
      if (meses.size < 2) continue;
      const ult0 = g.ts.at(-1);
      out.push({
        chave: `${k}|${g.dia}`, descricao: ult0.descricao, categoria: ult0.categoria || 'Outros',
        valor: arred(mediana(g.ts.map(t => t.valor))), dia: g.dia, meses: meses.size,
        credito: g.ts.some(ehCredito), entrada: ult0.valor > 0,
      });
    }
  }
  return out;
}

/** Programados do mês que contam como consumo ou receita, e os recorrentes que nenhum deles cobre. */
const progDoMes = (op, m) => (op.programados?.(m) || []).filter(p => (p.valor < 0 ? !NAO_CONSUMO.has(p.categoria) : p.categoria !== 'Transferências'));
const semCobertos = (recs, op, m) => descobertos(recs, op.cobertos?.(m) || []);

/** O lançamento t é uma ocorrência do recorrente r? (mesma descrição, tipo e dia com até 4 de diferença) */
const daRecorrencia = (t, r) => (t.valor > 0) === r.entrada && chaveDesc(t.descricao) === r.chave.split('|')[1] && Math.abs(dia(t.data) - r.dia) <= 4;

/**
 * Previsão do mês m com corte no dia `corte` (lançamentos até esse dia são fato; depois, previsão).
 * Mês passado: corte = último dia (nada a prever). Mês futuro: corte = 0.
 */
export function preverMes(tx, m, hoje, op = {}) {
  const C = classificador(op);
  const dm = diasNoMes(m);
  const corte = m < hoje.slice(0, 7) ? dm : m > hoje.slice(0, 7) ? 0 : dia(hoje);
  const corteISO = diaISO(m, Math.max(corte, 0));
  const doMes = tx.filter(t => t.data.startsWith(m));
  const ate = t => corte > 0 && t.data <= corteISO;
  const { normal, meses } = normalPorCategoria(tx, m, op);
  const recs = recorrentes(tx, m, op);

  // ---- cartão: a fatura do mês (compras menos estornos lançados no cartão)
  const comprasCartao = doMes.filter(C.consumoCartao);
  const estornos = arred(doMes.filter(C.estorno).reduce((s, t) => s + t.valor, 0));
  const cartaoLancado = arred(-comprasCartao.reduce((s, t) => s + t.valor, 0) - estornos);
  // fatura do mês importada: pelo registro da importação (op.faturaImportada) ou, sem ele, por uma compra importada
  // que não seja parcela agendada por uma fatura anterior (essas existem antes de a fatura do mês chegar)
  const faturaImportada = op.faturaImportada ? !!op.faturaImportada(m) : comprasCartao.some(t => t.origem === 'importado' && !(ehParcela(t) && Number(t.parcela) > 1));
  // normal do cartão: mediana do líquido mensal no cartão
  const cartaoMes = new Map();
  for (const t of tx) {
    const mm = t.data.slice(0, 7);
    if (!meses.includes(mm)) continue;
    if (C.consumoCartao(t)) cartaoMes.set(mm, (cartaoMes.get(mm) || 0) - t.valor);
    else if (C.estorno(t)) cartaoMes.set(mm, (cartaoMes.get(mm) || 0) - t.valor);
  }
  const normalCartao = arred(mediana(meses.map(x => cartaoMes.get(x) || 0)));
  const cartaoPrev = faturaImportada || corte === dm ? cartaoLancado : Math.max(cartaoLancado, normalCartao);
  const cartao = { lancado: cartaoLancado, previsto: arred(cartaoPrev), normal: normalCartao, importada: faturaImportada, estimado: !faturaImportada && corte < dm && cartaoPrev > cartaoLancado };

  // ---- caixa: itens do mês
  const itens = []; // {descricao, categoria, valor (com sinal), data, tipo: real|agendado|recorrente|ritmo, natureza}
  const natureza = t => (ehParcela(t) ? 'Comprometido' : op.fixos?.has(t.id) || t.recorrencia === 'mensal' || recs.some(r => !r.credito && daRecorrencia(t, r)) ? 'Fixo' : 'Variavel');
  for (const t of doMes) {
    if (ehCredito(t) || C.estorno(t)) continue;
    if (!(C.consumoCaixa(t) || C.receita(t))) continue;
    itens.push({ descricao: t.descricao, categoria: t.categoria || 'Outros', valor: t.valor, data: t.data, tipo: ate(t) ? 'real' : 'agendado', natureza: natureza(t), id: t.id });
  }
  // recorrentes de caixa que ainda não apareceram neste mês: valor normal, no dia deles (ou amanhã, se o dia passou)
  const faltando = [];
  for (const r of semCobertos(recs, op, m)) {
    if (r.credito) continue;
    if (doMes.some(t => daRecorrencia(t, r))) continue;
    if (corte === dm) continue;
    const d = Math.max(r.dia, corte + 1);
    if (d > dm) continue;
    const it = { descricao: r.descricao, categoria: r.categoria, valor: r.valor, data: diaISO(m, d), tipo: 'recorrente', natureza: 'Fixo', atrasada: r.dia <= corte };
    itens.push(it); faltando.push(it);
  }
  // contas a pagar e recebimentos fixos em aberto: no vencimento (ou amanhã, se já passou)
  if (m >= hoje.slice(0, 7)) for (const p of progDoMes(op, m)) {
    const venc = p.data.slice(0, 7) < m ? 0 : dia(p.data);
    const it = { descricao: p.descricao, categoria: p.categoria, valor: p.valor, data: diaISO(m, Math.min(dm, Math.max(venc, corte + 1))), tipo: 'agendado', natureza: p.parcelada ? 'Comprometido' : 'Fixo', atrasada: venc <= corte, programada: true };
    itens.push(it); faltando.push(it);
  }
  // variável de caixa: ritmo até o corte esticado para o mês (mês futuro: o normal do variável)
  const varReal = itens.filter(i => i.tipo === 'real' && i.valor < 0 && i.natureza === 'Variavel');
  const varRealTot = -varReal.reduce((s, i) => s + i.valor, 0);
  let ritmoTot = 0; const ritmoCat = new Map();
  if (corte > 0 && corte < dm) {
    const fator = dm / corte - 1;
    for (const i of varReal) ritmoCat.set(i.categoria, (ritmoCat.get(i.categoria) || 0) + (-i.valor) * fator);
    ritmoTot = varRealTot * fator;
  } else if (corte === 0) {
    // sem nada realizado: o variável de caixa normal (mediana dos meses fechados)
    const vm = new Map();
    for (const t of tx) {
      const mm = t.data.slice(0, 7);
      if (!meses.includes(mm) || !C.consumoCaixa(t) || ehParcela(t) || t.recorrencia === 'mensal') continue;
      if (recs.some(r => !r.credito && daRecorrencia(t, r))) continue;
      vm.set(mm, (vm.get(mm) || 0) - t.valor);
    }
    ritmoTot = mediana(meses.map(x => vm.get(x) || 0));
  }
  ritmoTot = arred(ritmoTot);

  // ---- totais
  const soma = f => arred(itens.filter(f).reduce((s, i) => s + i.valor, 0));
  const entradasReal = soma(i => i.valor > 0 && i.tipo === 'real');
  const entradasPrev = soma(i => i.valor > 0);
  const caixaReal = -soma(i => i.valor < 0 && i.tipo === 'real');
  const caixaPrev = arred(-soma(i => i.valor < 0) + ritmoTot);
  const cartaoReal = corte >= dm ? cartao.lancado : corte > 0
    ? arred(-comprasCartao.filter(ate).reduce((s, t) => s + t.valor, 0) - doMes.filter(t => C.estorno(t) && ate(t)).reduce((s, t) => s + t.valor, 0)) : 0;
  cartao.real = cartaoReal;
  const saidasReal = arred(caixaReal + cartaoReal);
  const saidasPrev = arred(caixaPrev + cartao.previsto);
  const comprometido = arred(-soma(i => i.valor < 0 && i.natureza === 'Comprometido') - comprasCartao.filter(ehParcela).reduce((s, t) => s + t.valor, 0));

  // ---- por categoria: normal × realizado × previsto
  const cats = new Map();
  const cat = c => { if (!cats.has(c)) cats.set(c, { categoria: c, normal: normal.get(c) || 0, real: 0, previsto: 0 }); return cats.get(c); };
  for (const t of doMes) {
    if (!C.porCategoria(t)) continue;
    const x = cat(t.categoria || 'Outros');
    if (ehCredito(t)) { x.previsto -= t.valor; if (corte >= dm || ate(t)) x.real -= t.valor; continue; }
    x.previsto -= t.valor;
    if (ate(t)) x.real -= t.valor;
  }
  for (const i of faltando) if (i.valor < 0) cat(i.categoria).previsto -= i.valor;
  for (const [c, v] of ritmoCat) cat(c).previsto += v;
  for (const c of normal.keys()) cat(c);
  const porCategoria = [...cats.values()].map(x => ({ ...x, real: arred(x.real), previsto: arred(x.previsto), desvio: arred(x.previsto - x.normal) }))
    .filter(x => x.normal || x.previsto).sort((a, b) => b.previsto - a.previsto || b.normal - a.normal);

  return {
    m, corte, dm, corteISO, meses, itens, faltando, recorrentes: recs, cartao,
    entradas: { real: entradasReal, previsto: entradasPrev },
    saidas: { real: saidasReal, previsto: saidasPrev, caixaReal, caixaPrev, ritmo: ritmoTot, comprometido },
    resultado: arred(entradasPrev - saidasPrev),
    normalTotal: arred([...normal.values()].reduce((s, v) => s + v, 0)),
    porCategoria,
  };
}

/**
 * O dia em que aperta: caixa dia a dia (o cartão entra pela fatura, no vencimento). Sem saldo inicial, é a variação
 * desde o início do mês. Faixa de três dias em volta do pior dia e três estados.
 */
export function diaQueAperta(prev, { saldoInicial = null, vencimento = VENC_PADRAO } = {}) {
  const { m, dm } = prev;
  const mov = new Array(dm + 1).fill(0);
  for (const i of prev.itens) mov[dia(i.data)] += i.valor;
  // variável diluído nos dias depois do corte
  const resto = dm - Math.max(prev.corte, 0);
  if (resto > 0 && prev.saidas.ritmo) for (let d = prev.corte + 1; d <= dm; d++) mov[d] -= prev.saidas.ritmo / resto;
  mov[Math.min(vencimento, dm)] -= prev.cartao.previsto;
  const base = saldoInicial ?? 0;
  let acum = base, pior = { dia: 1, valor: Infinity };
  const pontos = [];
  for (let d = 1; d <= dm; d++) {
    acum += mov[d];
    pontos.push({ iso: diaISO(m, d), saldo: arred(acum), previsto: d > prev.corte });
    if (acum < pior.valor - 0.005) pior = { dia: d, valor: arred(acum) };
  }
  const final = arred(acum);
  const saida = prev.saidas.previsto;
  let estado;
  if (saldoInicial !== null) estado = pior.valor < 0 ? 'negativo' : pior.valor < saida * 0.08 ? 'pouca' : 'folgado';
  else estado = final < 0 ? 'negativo' : pior.valor < 0 || pior.valor - base < saida * 0.08 ? 'pouca' : 'folgado';
  return { pontos, pior, faixa: [Math.max(1, pior.dia - 1), Math.min(dm, pior.dia + 1)], final, estado, temSaldo: saldoInicial !== null, vencimento: Math.min(vencimento, dm) };
}

/** Lista de corte: o que se resolve cancelando, com pelo menos 2 meses de repetição, em todas as formas de pagamento. */
export function listaCorte(prev) {
  return prev.recorrentes
    .filter(r => !r.entrada && r.meses >= 2 && (RE_CORTE.test(semAcento(r.categoria).toLowerCase()) || RE_ASSINATURA_DESC.test(chaveDesc(r.descricao)) || RE_SEGURO_DESC.test(chaveDesc(r.descricao))))
    .map(r => ({ chave: r.chave, descricao: r.descricao, categoria: r.categoria, valor: arred(-r.valor), meses: r.meses, credito: r.credito,
      seguro: RE_SEGURO.test(semAcento(r.categoria).toLowerCase()) || RE_SEGURO_DESC.test(chaveDesc(r.descricao)) }))
    .sort((a, b) => b.valor - a.valor);
}

/** Variável acima do normal (por categoria), fora da lista de corte. */
export function excesso(prev, corte) {
  const cancelavel = arred(corte.reduce((s, c) => s + c.valor, 0));
  const itens = prev.porCategoria.filter(c => c.normal > 0 && c.desvio > 0 && !RE_CORTE.test(semAcento(c.categoria).toLowerCase()))
    .map(c => ({ categoria: c.categoria, valor: c.desvio, normal: c.normal, previsto: c.previsto }));
  const total = arred(itens.reduce((s, x) => s + x.valor, 0));
  return { itens, total, cancelavel, vezes: cancelavel > 0 ? total / cancelavel : null };
}

/** Parcelas em aberto (depois de hoje), por compra: quanto falta e até quando. */
export function parcelasAbertas(tx, hoje) {
  const por = new Map();
  for (const t of tx) {
    if (!ehParcela(t) || t.valor >= 0 || t.data <= hoje) continue;
    const k = t.serie_id || `${chaveDesc(t.descricao)}|${t.parcelas}|${t.valor}`;
    if (!por.has(k)) por.set(k, { descricao: t.descricao, categoria: t.categoria, valor: -t.valor, restam: 0, total: 0, ate: t.data, parcelas: Number(t.parcelas), credito: ehCredito(t) });
    const x = por.get(k); x.restam++; x.total -= t.valor; if (t.data > x.ate) x.ate = t.data;
  }
  return [...por.values()].map(x => ({ ...x, total: arred(x.total), valor: arred(x.valor) })).sort((a, b) => b.total - a.total);
}

/** Próximos 3 meses: entrada pela mediana; comprometido pelas parcelas que restam; fixo pelo normal; variável pelo ritmo. */
export function proximosMeses(tx, m, prev, { cortados = 0, n = 3, ...op } = {}) {
  const C = classificador(op);
  const meses = prev.meses;
  const ent = new Map();
  for (const t of tx) { const mm = t.data.slice(0, 7); if (meses.includes(mm) && C.receita(t)) ent.set(mm, (ent.get(mm) || 0) + t.valor); }
  const mediaEnt = arred(mediana(meses.map(x => ent.get(x) || 0)));
  // com recebimentos fixos programados, valem eles e as entradas que se repetem e ainda não foram programadas
  const entradaEm = (mm, prog) => (!op.temFixo ? mediaEnt : arred(prog.filter(p => p.valor > 0).reduce((s, p) => s + p.valor, 0)
    + tx.filter(t => t.data.startsWith(mm) && C.receita(t)).reduce((s, t) => s + t.valor, 0)
    + semCobertos(prev.recorrentes.filter(r => r.entrada), op, mm).filter(r => !tx.some(t => t.data.startsWith(mm) && daRecorrencia(t, r))).reduce((s, r) => s + r.valor, 0)));
  // variável: o que o mês atual deve fechar de variável no caixa + o cartão fora das parcelas (normal)
  const cartaoSemParc = new Map();
  for (const t of tx) { const mm = t.data.slice(0, 7); if (meses.includes(mm) && (C.consumoCartao(t) || C.estorno(t)) && !ehParcela(t)) cartaoSemParc.set(mm, (cartaoSemParc.get(mm) || 0) - t.valor); }
  const varCaixa = arred(-prev.itens.filter(i => i.valor < 0 && i.natureza === 'Variavel').reduce((s, i) => s + i.valor, 0) + prev.saidas.ritmo);
  const variavel = arred(varCaixa + mediana(meses.map(x => cartaoSemParc.get(x) || 0)));
  const fixosRec = prev.recorrentes.filter(r => !r.entrada && !r.credito); // as do cartão já estão no variável do cartão
  const out = [];
  for (let k = 1; k <= n; k++) {
    const mm = somarMes(m, k), prog = progDoMes(op, mm), entrada = entradaEm(mm, prog), pagar = f => prog.filter(p => p.valor < 0 && f(p)).reduce((s, p) => s - p.valor, 0);
    const doMes = tx.filter(t => t.data.startsWith(mm) && t.valor < 0 && !NAO_CONSUMO.has(t.categoria));
    const comprometido = arred(-doMes.filter(ehParcela).reduce((s, t) => s + t.valor, 0) + pagar(p => p.parcelada));
    const agendFixo = doMes.filter(t => !ehParcela(t) && !ehCredito(t));
    const fixo = arred(-agendFixo.reduce((s, t) => s + t.valor, 0)
      + pagar(p => !p.parcelada) - semCobertos(fixosRec, op, mm).filter(r => !agendFixo.some(t => daRecorrencia(t, r))).reduce((s, r) => s + r.valor, 0));
    const saidas = arred(comprometido + fixo + variavel);
    out.push({ m: mm, entrada, comprometido, fixo, variavel, saidas, resultado: arred(entrada - saidas), comCorte: arred(entrada - saidas + cortados), confianca: ['alta', 'média', 'baixa'][k - 1] || 'baixa' });
  }
  return out;
}

/**
 * Aferição: esconde cada um dos 3 últimos meses fechados, projeta a partir do mesmo dia do corte atual e compara com o
 * que aconteceu. Agendados que existiam no mês (parcelas e repetições) contam como conhecidos.
 */
export function afericao(tx, m, corteDia, { programados, cobertos, ...op } = {}) { // o que está programado hoje não era sabido lá atrás
  const out = [];
  for (const p of mesesFechados(tx, m, 3)) {
    const d = Math.min(Math.max(corteDia, 1), diasNoMes(p));
    const hojeP = diaISO(p, d);
    // o que se sabia no dia: o realizado até o dia, o agendado (série) e o cartão importado; o resto do mês fica escondido
    const visivel = tx.filter(t => !t.data.startsWith(p) || t.data <= hojeP || t.serie_id || ehCredito(t) || (t.valor > 0 && op.ehEstornoCartao?.(t)));
    const prev = preverMes(visivel, p, hojeP, op);
    const real = preverMes(tx, p, diaISO(somarMes(p, 1), 1), op);
    const erro = arred(prev.saidas.previsto - real.saidas.real);
    out.push({ m: p, dia: d, previsto: prev.saidas.previsto, real: real.saidas.real, erro, pct: real.saidas.real ? erro / real.saidas.real : null });
  }
  return out;
}
