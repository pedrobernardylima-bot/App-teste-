// Cálculos da aba Dashboard: o ano inteiro em números (sem DOM, testável no Node).
//
// - Mês corrente conta só até hoje (o resto é agendado); meses futuros do ano não entram nos totais.
// - Médias por mês usam os meses decorridos desde o primeiro mês com lançamento no ano.
// - Gasto médio por dia: saídas sem investimentos, pelos dias decorridos (do 1º dia do primeiro mês com lançamento).
// - Orçamento usado: saídas do ano ÷ soma dos orçamentos dos meses decorridos (como no Painel, mês a mês).
// - Burn rate: saídas acumuladas mês a mês; no ano corrente, o resto do ano é previsto pela média mensal.
// - Análise vertical: cada categoria em % das despesas e da renda, e a regra 50/30/20 sobre a renda do ano:
//   Necessidades, Desejos e Objetivos financeiros (investimentos + o que sobrou). Transferências ficam fora.

import { arred, somarMes, diasNoMes, semAcento } from './format.js';
import { totais, doMes, CAT_INVEST, contaNasSaidas } from './painel.js';

export const BALDES = { nec: 'Necessidades', des: 'Desejos', obj: 'Objetivos financeiros' };
export const PCT_PADRAO = { nec: 50, des: 30, obj: 20 };
/** Onde cada categoria padrão cai na regra 50/30/20 (dá para trocar na própria tela). */
export const BALDE_PADRAO = {
  Moradia: 'nec', Contas: 'nec', Mercado: 'nec', 'Saúde': 'nec', Transporte: 'nec', 'Educação': 'nec', Seguros: 'nec', Impostos: 'nec',
  'Alimentação': 'des', Lazer: 'des', Compras: 'des', Assinaturas: 'des', Outros: 'des',
  [CAT_INVEST]: 'obj',
};
const FORA = new Set(['Transferências']);
const RE_NEC = /irrf|inss|\bir\b|tribut|darf|fgts|taxa|aluguel|condom|moradia|luz|agua|energia|gas\b|internet|telefon|celular|saude|farmac|medic|escola|educa|mercado|supermerc|transporte|combust|seguro|imposto|iptu|ipva|pensao|creche/;
const RE_OBJ = /invest|poupan|reserva|previd|aposent|divida|emprestimo|financiamento|consorcio/;

/** Regra salva nas preferências, conferida: percentuais inteiros que somam 100 e categorias em baldes válidos. */
export function normalizarRegra(r) {
  const pct = { ...PCT_PADRAO };
  if (r && r.pct && typeof r.pct === 'object') {
    const p = { nec: Math.round(Number(r.pct.nec)), des: Math.round(Number(r.pct.des)), obj: Math.round(Number(r.pct.obj)) };
    if (Object.values(p).every(v => Number.isFinite(v) && v >= 0 && v <= 100) && p.nec + p.des + p.obj === 100) Object.assign(pct, p);
  }
  const cats = {};
  if (r && r.cats && typeof r.cats === 'object') for (const [c, b] of Object.entries(r.cats)) if ((BALDES[b] || b === 'fora') && typeof c === 'string' && c.length <= 60) cats[c] = b;
  return { pct, cats };
}

/** Balde da categoria: o que a pessoa escolheu, o padrão, um palpite pelo nome; '' para Transferências. */
export function baldeDe(categoria, regra = { cats: {} }) {
  const c = categoria || 'Outros';
  if (regra.cats?.[c]) return regra.cats[c] === 'fora' ? '' : regra.cats[c];
  if (FORA.has(c)) return '';
  if (BALDE_PADRAO[c]) return BALDE_PADRAO[c];
  const n = semAcento(c).toLowerCase();
  return RE_OBJ.test(n) ? 'obj' : RE_NEC.test(n) ? 'nec' : 'des';
}

/** Anos com lançamento (até o ano corrente) e o ano corrente, do mais novo ao mais antigo. */
export function anosDisponiveis(tx, hoje) {
  const atual = Number(hoje.slice(0, 4));
  const s = new Set([atual]);
  for (const t of tx) { const a = Number(t.data.slice(0, 4)); if (a <= atual) s.add(a); }
  return [...s].sort((a, b) => b - a);
}

/**
 * O ano em números.
 * @param {object} o orcamentoDoMes(m) → {categoria: valor}; saldo: {contas, investimentos, liquido, temDados} (Patrimônio)
 */
export function resumoAno(tx, ano, hoje, o = {}) {
  const atual = hoje.slice(0, 7);
  const ultimo = String(ano) === hoje.slice(0, 4) ? atual : `${ano}-12`;
  const meses = [];
  for (let k = 1; k <= 12; k++) meses.push(`${ano}-${String(k).padStart(2, '0')}`);
  const comDado = meses.filter(m => m <= ultimo && tx.some(t => t.data.startsWith(m)));
  const primeiro = comDado[0] || null;
  const decorridos = primeiro ? meses.filter(m => m >= primeiro && m <= ultimo) : [];
  const mensal = meses.map(m => {
    const ts = m <= ultimo ? doMes(tx, m, hoje) : [];
    return { m, ...totais(ts), parcial: m === atual, futuro: m > ultimo, decorrido: decorridos.includes(m) };
  });
  const doAno = decorridos.flatMap(m => doMes(tx, m, hoje));
  const T = totais(doAno);
  const n = decorridos.length;
  // dias decorridos: do 1º dia do primeiro mês com lançamento até hoje (ou 31/12)
  let dias = 0;
  for (const m of decorridos) dias += m === atual ? Number(hoje.slice(8, 10)) : diasNoMes(m);
  // orçamento
  let orcado = 0, temOrc = false;
  for (const m of decorridos) {
    const v = o.orcamentoDoMes ? o.orcamentoDoMes(m) : {};
    const s = Object.values(v || {}).reduce((a, x) => a + (Number(x) || 0), 0);
    if (s > 0) { orcado += s; temOrc = true; }
  }
  orcado = arred(orcado);
  // burn rate: saídas acumuladas; no ano corrente o resto é previsto pela média dos meses fechados (ou do atual)
  const fechados = mensal.filter(x => x.decorrido && !x.parcial);
  const mediaQueima = fechados.length ? fechados.reduce((s, x) => s + x.sai, 0) / fechados.length : n ? T.sai / n : 0;
  const mediaEnt = fechados.length ? fechados.reduce((s, x) => s + x.ent, 0) / fechados.length : n ? T.ent / n : 0;
  let acum = 0, acumEnt = 0;
  const burn = mensal.map(x => {
    if (x.futuro) {
      if (!primeiro || String(ano) !== hoje.slice(0, 4)) return { m: x.m, acum: null, acumEnt: null, previsto: true };
      acum += mediaQueima; acumEnt += mediaEnt;
      return { m: x.m, acum: arred(acum), acumEnt: arred(acumEnt), previsto: true };
    }
    if (!x.decorrido) return { m: x.m, acum: null, acumEnt: null, previsto: false };
    acum += x.sai; acumEnt += x.ent;
    return { m: x.m, acum: arred(acum), acumEnt: arred(acumEnt), previsto: false, parcial: x.parcial };
  });
  // a parcial do mês corrente não deve puxar a previsão para baixo: o mês corrente previsto fecha pela média
  return {
    ano, meses: mensal, decorridos, n, dias, primeiro, ultimo, T,
    medias: n ? { ent: arred(T.ent / n), sai: arred(T.sai / n), saldo: arred(T.saldo / n) } : null,
    gastoDia: dias ? arred(T.consumo / dias) : null,
    orcamento: temOrc ? { orcado, usado: T.sai, pct: T.sai / orcado } : null,
    credito: T.sai ? { valor: T.cred, pct: T.cred / T.sai } : null,
    saldo: o.saldo || null,
    burn, mediaQueima: arred(mediaQueima), mediaEnt: arred(mediaEnt),
    fimDoAno: burn.at(-1).acum, fimDoAnoEnt: burn.at(-1).acumEnt,
  };
}

/** Análise vertical das despesas do ano e a regra 50/30/20 sobre a renda. */
export function analiseVertical(R, tx, hoje, regraBruta) {
  const regra = normalizarRegra(regraBruta);
  const doAno = R.decorridos.flatMap(m => doMes(tx, m, hoje));
  const porCat = new Map();
  for (const t of doAno) if (contaNasSaidas(t)) porCat.set(t.categoria || 'Outros', (porCat.get(t.categoria || 'Outros') || 0) - t.valor);
  const desp = [...porCat.values()].reduce((s, v) => s + v, 0);
  const renda = R.T.ent;
  const cats = [...porCat.entries()].filter(([, v]) => arred(v)).map(([c, v]) => ({
    categoria: c, valor: arred(v), pctDesp: desp ? v / desp : 0, pctRenda: renda ? v / renda : null, balde: baldeDe(c, regra),
    escolhido: !!regra.cats[c],
  })).sort((a, b) => b.valor - a.valor);
  const soma = b => arred(cats.filter(c => c.balde === b).reduce((s, c) => s + c.valor, 0));
  const fora = soma('');
  const sobra = arred(Math.max(0, renda - desp));
  const val = { nec: soma('nec'), des: soma('des'), obj: arred(soma('obj') + sobra) };
  const base = renda > 0 ? renda : arred(desp - fora);
  const baldes = Object.keys(BALDES).map(b => {
    const v = val[b], pct = base ? v / base : 0, meta = regra.pct[b] / 100;
    const dif = pct - meta;
    // necessidades e desejos: acima da meta é ruim; objetivos: abaixo da meta é ruim
    const ruim = b === 'obj' ? -dif : dif;
    const est = !base ? 'neutro' : ruim > 0.05 ? 'crit' : ruim > 0 ? 'lim' : 'ok';
    return { b, nome: BALDES[b], valor: v, pct, meta, dif, est, ...(b === 'obj' ? { investido: soma('obj'), sobra } : {}) };
  });
  return { regra, cats, desp: arred(desp), renda, base, baseRenda: renda > 0, fora, sobra, baldes };
}
