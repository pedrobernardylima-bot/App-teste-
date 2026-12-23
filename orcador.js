// Orçamento a partir dos gastos anteriores: valor sugerido por categoria, como cada uma deve fechar o mês e quanto
// ainda dá para gastar por dia. Sem DOM, testável no Node. As regras estão no README.
//
// - Gasto do dia a dia = o que não é parcela nem conta que se repete (mesma descrição, valor parecido, uma vez por mês).
// - Normal = mediana dos 6 meses fechados anteriores: um mês fora do comum não puxa o valor.
// - Deve fechar em = o que já saiu + o agendado + contas que se repetem e ainda não vieram + o normal do dia a dia
//   proporcional aos dias que faltam (hoje já conta como vivido).
// - Com a fatura do mês já importada, o cartão está completo: só dinheiro, débito e Pix entram no que falta.
// - Investimentos e Transferências não são gasto do dia a dia: contam no orçamento, mas não são previstos.

import { arred, diasNoMes } from './format.js';
import { contaNasSaidas } from './painel.js';
import { recorrentes, mesesFechados, chaveDesc, NAO_CONSUMO } from './consultor.js';

const mediana = xs => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y), k = a.length >> 1;
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};
const dia = iso => Number(iso.slice(8, 10));
const cat = t => t.categoria || 'Outros';
const credito = t => t.pagamento === 'credito';
const ehParcela = t => Number(t.parcelas) > 1 && t.recorrencia !== 'mensal';
const daConta = (t, r) => t.valor < 0 && chaveDesc(t.descricao) === r.chave.split('|')[1] && Math.abs(dia(t.data) - r.dia) <= 4;

/** Contas que se repetem de verdade: uma vez por mês e com valor parecido (o mercado de sempre não é conta fixa). */
export function contasFixas(tx, m, op = {}) {
  const ult = mesesFechados(tx, m, 3);
  return recorrentes(tx, m, op).filter(r => {
    if (r.entrada) return false;
    const ts = tx.filter(t => ult.includes(t.data.slice(0, 7)) && !ehParcela(t) && daConta(t, r));
    if (ts.length > new Set(ts.map(t => t.data.slice(0, 7))).size) return false;
    return ts.every(t => Math.abs(t.valor - r.valor) <= Math.max(5, Math.abs(r.valor) * 0.25));
  });
}

/** Total por categoria e mês: {tudo, dia (dia a dia), diaCaixa (dia a dia fora do cartão), parc}. */
function historico(tx, meses, fixas) {
  const h = new Map();
  for (const t of tx) {
    const mm = t.data.slice(0, 7);
    if (!meses.includes(mm) || !contaNasSaidas(t)) continue;
    if (!h.has(cat(t))) h.set(cat(t), new Map());
    const g = h.get(cat(t)), x = g.get(mm) || { tudo: 0, dia: 0, diaCaixa: 0, parc: 0 };
    x.tudo -= t.valor;
    if (ehParcela(t)) x.parc -= t.valor;
    else if (t.recorrencia !== 'mensal' && !fixas.some(r => daConta(t, r))) { x.dia -= t.valor; if (!credito(t)) x.diaCaixa -= t.valor; }
    g.set(mm, x);
  }
  return h;
}

/**
 * Como cada categoria com orçamento deve fechar no mês corrente e quanto ainda dá para gastar por dia.
 * @param {Object<string, number>} orc orçamento do mês
 * @param {{ehEstornoCartao?: Function, faturaImportada?: (m:string)=>boolean}} op
 * @returns {{meses:string[], dias:number, soCaixa:boolean, linhas:{c, orc, usado, falta, previsto, fixa:boolean, normalDia, livre, porDia}[], livre:number, porDia:number}}
 */
export function preverOrcamento(tx, m, hoje, orc, op = {}) {
  const dm = diasNoMes(m), d = dia(hoje), dias = dm - d + 1;
  const meses = mesesFechados(tx, m), fixas = contasFixas(tx, m, op), h = historico(tx, meses, fixas);
  const doMes = tx.filter(t => t.data.startsWith(m) && contaNasSaidas(t));
  const soCaixa = !!op.faturaImportada?.(m);
  const linhas = Object.entries(orc).filter(([, v]) => v > 0).map(([c, v]) => {
    const ts = doMes.filter(t => cat(t) === c), usado = arred(-ts.reduce((s, t) => s + t.valor, 0));
    const doDia = t => !ehParcela(t) && t.recorrencia !== 'mensal' && !fixas.some(r => daConta(t, r));
    const g = h.get(c), med = k => mediana(meses.map(x => g?.get(x)?.[k] || 0));
    const nDia = Math.max(0, med('dia')), nTudo = Math.max(0, med('tudo'));
    const contas = -fixas.filter(r => r.categoria === c && !(soCaixa && r.credito) && !doMes.some(t => daConta(t, r))).reduce((s, r) => s + r.valor, 0);
    const diaReal = -ts.filter(doDia).reduce((s, t) => s + t.valor, 0);
    const base = Math.max(nTudo, usado);
    const fixa = NAO_CONSUMO.has(c) || (base > 0 && nDia <= base * 0.15 && diaReal <= base * 0.15);
    const nPrev = NAO_CONSUMO.has(c) || fixa ? 0 : soCaixa ? Math.max(0, med('diaCaixa')) : nDia;
    const falta = arred(contas + nPrev * (dm - d) / dm), livre = arred(v - usado - contas);
    return { c, orc: v, usado, contas: arred(contas), falta, previsto: arred(usado + falta), fixa, normalDia: arred(nPrev / dm), livre, porDia: arred(livre / dias) };
  });
  const livre = arred(linhas.filter(l => !l.fixa).reduce((s, l) => s + l.livre, 0));
  return { meses, dias, soCaixa, linhas, livre, porDia: arred(Math.max(0, livre) / dias) };
}

/**
 * Valor sugerido por categoria para o mês m, com o motivo. Só olha meses já fechados.
 * tipo: 'fixa' | 'normal' | 'parcela' (normal + parcelas do mês) | 'rara' (menos da metade dos meses: sem valor)
 * @returns {{meses:string[], itens:{c, valor, tipo, base, min, max, nCom, parcelas, ate, fora:{m, valor}|null}[]}}
 */
export function sugerirOrcamento(tx, m, hoje, op = {}) {
  const atual = hoje.slice(0, 7), ref = m > atual ? atual : m;
  const meses = mesesFechados(tx, ref), fixas = contasFixas(tx, ref, op), h = historico(tx, meses, fixas);
  const parc = new Map();
  for (const t of tx) if (ehParcela(t) && t.valor < 0) {
    if (!parc.has(cat(t))) parc.set(cat(t), { v: 0, ate: '' });
    const p = parc.get(cat(t)), mm = t.data.slice(0, 7);
    if (mm === m) p.v -= t.valor;
    if (mm >= m && mm > p.ate) p.ate = mm;
  }
  const itens = [];
  for (const c of new Set([...h.keys(), ...[...parc].filter(([, p]) => p.v > 0).map(([k]) => k)])) {
    if (c === 'Transferências') continue;
    const vals = meses.map(x => { const z = h.get(c)?.get(x); return { m: x, valor: z ? Math.max(0, arred(z.tudo - z.parc)) : 0 }; });
    const com = vals.filter(v => v.valor > 0), xs = com.map(v => v.valor);
    const rara = meses.length >= 3 ? com.length * 2 <= meses.length : !com.length;
    const base = rara ? 0 : mediana(vals.map(v => v.valor)), p = parc.get(c), parcelas = arred(p?.v || 0);
    if (!com.length && !parcelas) continue;
    const nDia = mediana(meses.map(x => h.get(c)?.get(x)?.dia || 0));
    const fixa = !rara && nDia <= base * 0.15;
    const pior = com.reduce((a, v) => (!a || v.valor > a.valor ? v : a), null);
    const bruto = base + parcelas, passo = fixa && !parcelas ? 1 : bruto >= 100 ? 10 : 5;
    itens.push({
      c, valor: bruto > 0 ? Math.ceil(arred(bruto) / passo) * passo : 0, tipo: rara && !parcelas ? 'rara' : parcelas ? 'parcela' : fixa ? 'fixa' : 'normal',
      base: arred(base), min: xs.length ? Math.min(...xs) : 0, max: xs.length ? Math.max(...xs) : 0, nCom: com.length, parcelas, ate: p?.ate || '',
      fora: !rara && pior && pior.valor > base * 2 && pior.valor - base > 200 ? pior : null,
    });
  }
  return { meses, itens: itens.sort((a, b) => b.valor - a.valor || b.nCom - a.nCom || a.c.localeCompare(b.c)) };
}
