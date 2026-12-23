// Consultor de investimentos: compara cada investimento com o CDI, a poupança e a inflação do mesmo período,
// projeta produtos com imposto e dá sugestões por regras fixas. Funções puras (sem tela), testadas em investidor.test.mjs.
// As taxas vêm de taxas.json, gravado todo dia útil por atualizar-taxas.mjs.

import { arred } from './format.js';
import { valorNoMes, diaDoSaldo, impostoPadrao, RENDA_VARIAVEL, CLASSE_RESERVA } from './patrimonio.js';

const dia = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
const isoDe = d => new Date(d * 864e5).toISOString().slice(0, 10);
const ANO = 365.25;

/** Abre o taxas.json: monta a lista de dias úteis do CDI. Lança erro se o arquivo estiver incompleto. */
export function abrirTaxas(t) {
  if (!t?.cdi?.ini || !t.cdi.taxas?.length || !t.ipca?.v?.length || !t.poup?.v?.length || !(t.cdiAno > 0)) throw new Error('taxas incompletas');
  const dias = [dia(t.cdi.ini)];
  for (const s of t.cdi.saltos) dias.push(dias.at(-1) + Number(s));
  const taxa = t.cdi.taxas.flatMap(([n, x]) => Array(n).fill(x));
  if (taxa.length !== dias.length) throw new Error('taxas incompletas');
  return { ...t, dias, taxa, ini: t.cdi.ini };
}

/** Dias úteis de a (inclusive) até b (exclusive) por taxa diária: [[n, taxa]]. O dinheiro rende do dia em que entra à véspera do saldo. */
function contarCDI(tx, a, b) {
  const por = new Map(), da = dia(a), db = dia(b);
  for (let i = 0; i < tx.dias.length; i++) if (tx.dias[i] >= da && tx.dias[i] < db) por.set(tx.taxa[i], (por.get(tx.taxa[i]) || 0) + 1);
  return [...por].map(([x, n]) => [n, x]);
}
const crescer = (cont, p = 1) => cont.reduce((f, [n, x]) => f * (1 + x / 100 * p) ** n, 1);
/** Quanto R$ 1 vira de a até b a p × CDI. */
export const fatorCDI = (tx, a, b, p = 1) => crescer(contarCDI(tx, a, b), p);

const mesMais = (m, n) => { const t = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const difMes = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5, 7) - +a.slice(5, 7);

/** Poupança: só rende nos meses completos, no aniversário do depósito. */
export function fatorPoupanca(tx, a, b) {
  let ini = a;
  if (+a.slice(8, 10) > 28) ini = `${mesMais(a.slice(0, 7), 1)}-01`; // depósito nos dias 29 a 31 aniversaria no dia 1º
  let n = difMes(ini, b) - (b.slice(8, 10) < ini.slice(8, 10) ? 1 : 0), f = 1;
  for (let i = 0; i < n; i++) { const k = difMes(tx.poup.ini, mesMais(ini.slice(0, 7), i)); f *= 1 + (tx.poup.v[k] ?? tx.poup.hoje) / 100; }
  return f;
}

/** Inflação de a até b, com o mês quebrado proporcional; mês ainda não divulgado usa a média dos últimos 12. */
export function fatorIPCA(tx, a, b) {
  const v = tx.ipca.v, media = v.slice(-12).reduce((s, x) => s + x, 0) / Math.min(12, v.length);
  const da = dia(a), db = dia(b);
  let f = 1;
  for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = mesMais(m, 1)) {
    const i0 = dia(`${m}-01`), i1 = dia(`${mesMais(m, 1)}-01`), parte = Math.max(0, Math.min(db, i1) - Math.max(da, i0)) / (i1 - i0);
    f *= (1 + (v[difMes(tx.ipca.ini, m)] ?? media) / 100) ** parte;
  }
  return f;
}
export const ipca12 = tx => tx.ipca.v.slice(-12).reduce((f, x) => f * (1 + x / 100), 1) * 100 - 100;

/** Alíquota da tabela regressiva pelos dias corridos. */
export const aliquotaIR = d => d <= 180 ? 0.225 : d <= 360 ? 0.2 : d <= 720 ? 0.175 : 0.15;
// IOF sobre o ganho nos primeiros 30 dias
const IOF = [100, 96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3];
/** Quanto do ganho fica depois do imposto. */
export function parteLiquida(imposto, dias) {
  if (imposto !== 'regressivo') return imposto === 'r5' ? 0.95 : 1;
  return (1 - (IOF[Math.max(0, Math.floor(dias))] || 0) / 100) * (1 - aliquotaIR(dias));
}

/** Entradas e saídas de um investimento até o dia do saldo: [{ dia, valor }] do mais antigo ao mais novo. */
function fluxos(item, ate) {
  return [{ dia: item.inicio, valor: item.aplicado }, ...(item.aportes || []).map(a => ({ dia: a.data, valor: a.valor }))]
    .filter(x => x.dia <= ate).sort((a, b) => a.dia.localeCompare(b.dia));
}

/** Aplica cada valor à taxa anual t, tirando os resgates dos aportes mais antigos: [{ custo, valor, dias }]. */
function lotes(fx, t, ate) {
  const g = (de, a) => (1 + t) ** ((dia(a) - dia(de)) / ANO);
  let ls = [];
  for (const x of fx) {
    if (x.valor > 0) { ls.push({ dia: x.dia, custo: x.valor }); continue; }
    let tirar = -x.valor;
    for (const l of ls) {
      const vale = l.custo * g(l.dia, x.dia), sai = Math.min(vale, tirar);
      if (vale > 0) l.custo *= 1 - sai / vale;
      tirar -= sai;
    }
    ls = ls.filter(l => l.custo > 1e-9);
  }
  return ls.map(l => ({ custo: l.custo, valor: l.custo * g(l.dia, ate), dias: dia(ate) - dia(l.dia) }));
}
const somaLotes = (ls, imposto) => ls.reduce((s, l) => { const g = l.valor - l.custo; return s + l.custo + (g > 0 ? g * parteLiquida(imposto, l.dias) : g); }, 0);

/** Acha x em [lo, hi] para f(x) = alvo, com f crescente. */
function resolver(f, alvo, lo, hi) {
  for (let i = 0; i < 70; i++) { const x = (lo + hi) / 2; if (f(x) < alvo) lo = x; else hi = x; }
  return (lo + hi) / 2;
}
/** % do CDI que leva as entradas e saídas até o saldo (partes: [{ valor, cont }]). null com prejuízo. */
function pctDoCDI(partes, bruto) {
  const f = p => partes.reduce((s, x) => s + x.valor * crescer(x.cont, p), 0);
  return bruto <= f(0) ? null : resolver(f, bruto, 0, 30);
}

/** O que falta preencher para a comparação sair. */
export function dadosQueFaltam(item, m) {
  const v = valorNoMes(item, m), falta = [];
  if (!(item.aplicado > 0)) falta.push('valor inicial');
  if (!item.inicio) falta.push('data de início');
  if (v && v.mesRef < m) falta.push('saldo deste mês');
  if (!item.ref && (item.imposto || impostoPadrao(item.classe, item.nome)) === 'regressivo') falta.push('se o saldo é bruto ou líquido');
  return falta;
}

/**
 * Um investimento contra o CDI, a poupança e a inflação do mesmo período.
 * O saldo líquido vira bruto (e o bruto vira líquido) pela tabela do imposto, aporte por aporte.
 * @returns null sem saldo; { item, motivo } quando não dá para comparar; senão os números.
 */
export function analisar(item, m, hoje, tx) {
  const v = item.grupo === 'investimento' ? valorNoMes(item, m) : null;
  if (!v || v.valor <= 0) return null;
  const imposto = item.imposto || impostoPadrao(item.classe, item.nome);
  const base = { item, valor: v.valor, imposto, variavel: RENDA_VARIAVEL.has(item.classe), falta: dadosQueFaltam(item, m) };
  if (!(item.aplicado > 0) || !item.inicio) return { ...base, motivo: 'dados' };
  const ate = diaDoSaldo(item, v.mesRef, hoje), dias = dia(ate) - dia(item.inicio);
  if (dias < 15) return { ...base, motivo: 'recente' };
  if (item.inicio < tx.ini) return { ...base, motivo: 'antigo' };
  const fx = fluxos(item, ate);
  const aplicado = arred(fx.reduce((s, x) => s + Math.max(0, x.valor), 0)), resgatado = arred(-fx.reduce((s, x) => s + Math.min(0, x.valor), 0));
  const temIR = imposto === 'regressivo' || imposto === 'r5', liquidoInformado = item.ref === 'liquido' && temIR;
  const taxa = resolver(t => somaLotes(lotes(fx, t, ate), liquidoInformado ? imposto : 'isento'), v.valor, -0.9999, 20);
  const ls = lotes(fx, taxa, ate);
  const bruto = liquidoInformado ? arred(somaLotes(ls, 'isento')) : v.valor;
  const liquido = liquidoInformado ? v.valor : temIR ? arred(somaLotes(ls, imposto)) : imposto === 'isento' ? v.valor : null;
  const partes = fx.map(x => ({ valor: x.valor, cont: contarCDI(tx, x.dia, ate) }));
  const levar = f => arred(fx.reduce((s, x) => s + x.valor * f(x.dia), 0));
  const noCDI = arred(partes.reduce((s, x) => s + x.valor * crescer(x.cont), 0));
  const pct = pctDoCDI(partes, bruto);
  // isento: quanto um CDB teria de pagar para deixar o mesmo líquido, pela faixa do imposto de hoje
  const equivale = pct !== null && (imposto === 'isento' || imposto === 'r5') ? pct * (imposto === 'r5' ? 0.95 : 1) / (1 - aliquotaIR(dias)) : null;
  // próximo degrau da tabela para o maior aporte ainda em faixa alta
  const degraus = imposto === 'regressivo' ? ls.filter(l => l.dias <= 720).sort((a, b) => b.custo - a.custo) : [];
  const prox = degraus[0] ? [181, 361, 721].find(d => d > degraus[0].dias) : null;
  return { ...base, motivo: null, ate, dias, aplicado, resgatado, bruto, liquido, liquidoInformado, ganho: arred(bruto + resgatado - aplicado),
    pct, equivale, taxaAno: taxa, noCDI, naPoupanca: levar(d => fatorPoupanca(tx, d, ate)), naInflacao: levar(d => fatorIPCA(tx, d, ate)), partes,
    degrau: prox ? { data: isoDe(dia(ate) + prox - degraus[0].dias), de: aliquotaIR(degraus[0].dias), para: aliquotaIR(prox), dias: prox - degraus[0].dias } : null };
}

/** Soma dos investimentos comparáveis. */
export function analisarCarteira(as) {
  const l = as.filter(a => a && !a.motivo);
  if (!l.length) return null;
  const s = k => arred(l.reduce((t, a) => t + a[k], 0));
  const aplicado = s('aplicado'), ganho = s('ganho'), bruto = s('bruto');
  return { n: l.length, aplicado, bruto, ganho, pctGanho: ganho / aplicado, pct: pctDoCDI(l.flatMap(a => a.partes), bruto),
    difCDI: arred(bruto - s('noCDI')), difPoupanca: arred(bruto - s('naPoupanca')), difInflacao: arred(bruto - s('naInflacao')) };
}

/** CDI anual equivalente a p% do CDI (a regra é aplicada dia a dia). */
export const cdiNoAno = (tx, p) => (1 + ((1 + tx.cdiAno / 100) ** (1 / 252) - 1) * p / 100) ** 252 - 1;

/** Título que vence logo depois do prazo (ou o mais longo à venda). */
function tituloPara(tx, tipo, ate) {
  const l = (tx.tesouro?.titulos || []).filter(x => x.t === tipo).sort((a, b) => a.venc.localeCompare(b.venc));
  return l.find(x => x.venc >= ate) || l.at(-1) || null;
}

/** Quanto sobra em cada produto, já com imposto e a taxa da B3 no Tesouro, do que rende mais ao que rende menos. */
export function comparar(tx, { valor, meses, cdb = 100, lci = 90, lciIR = false }, hoje) {
  const anos = meses / 12, dias = Math.round(anos * ANO), ate = isoDe(dia(hoje) + dias);
  const conta = (id, nome, aa, { imposto = 'regressivo', b3 = false, livre = 0, ...resto } = {}) => {
    const bruto = valor * (1 + aa) ** anos;
    const custo = b3 ? Math.max(0, (valor + bruto) / 2 - livre) * 0.002 * anos : 0;
    const liquido = arred(valor + (bruto - valor) * parteLiquida(imposto, dias) - custo);
    return { id, nome, aa, liquido, ganho: arred(liquido - valor), liqAno: (liquido / valor) ** (1 / anos) - 1, ...resto };
  };
  const l = [];
  if (cdb > 0 && cdb !== 100) l.push(conta('cdb', 'CDB', cdiNoAno(tx, cdb), { pct: cdb }));
  l.push(conta('cdb100', 'CDB', cdiNoAno(tx, 100), { pct: 100 }));
  if (lci > 0) l.push(conta('lci', 'LCI ou LCA', cdiNoAno(tx, lci), { pct: lci, imposto: lciIR ? 'r5' : 'isento' }));
  for (const [tipo, nome] of [['selic', 'Tesouro Selic'], ['pre', 'Tesouro Prefixado'], ['ipca', 'Tesouro IPCA+']]) {
    const t = tituloPara(tx, tipo, ate);
    if (!t || (tipo === 'ipca' && !tx.focus)) continue;
    const indice = tipo === 'selic' ? tx.cdiAno : tipo === 'ipca' ? tx.focus.ipca12 : 0;
    l.push(conta(tipo, `${nome} ${t.venc.slice(0, 4)}`, (1 + indice / 100) * (1 + t.taxa / 100) - 1, { b3: true, livre: tipo === 'selic' ? 10000 : 0, titulo: t, antes: t.venc > ate }));
  }
  l.push(conta('poupanca', 'Poupança', (1 + tx.poup.hoje / 100) ** 12 - 1, { imposto: 'isento' }));
  return l.sort((a, b) => b.liquido - a.liquido);
}

const LIMITE_FGC = 250000;
const RAPIDA = new Set(['diaria', 'd1', 'd2', 'd30']);

/**
 * Sugestões por regras, da mais urgente à mais tranquila: { id, nivel: 'crit'|'lim'|'ok', itemId?, ...números }.
 * O texto é montado na tela. ctx: { hoje, m, itens, reserva: { valor, meta, meses }, metaMeses, gasto }
 */
export function sugerir(as, tx, ctx) {
  const l = as.filter(Boolean), out = [], add = (id, nivel, x = {}) => out.push({ id, nivel, ...x });
  const { hoje, m, itens, reserva, gasto = 0 } = ctx;
  for (const a of l) {
    const { item } = a, x = { itemId: item.id, nome: item.nome };
    const ateFim = item.fim ? dia(item.fim) - dia(hoje) : null;
    if (ateFim !== null && ateFim < 0) { add('vencido', 'crit', { ...x, valor: a.valor, data: item.fim }); continue; }
    if (ateFim !== null && ateFim <= 60) add('vence', 'lim', { ...x, valor: a.valor, data: item.fim, dias: ateFim });
    if (a.motivo || a.variavel || a.dias < 60) continue;
    // saldo e contrato não batem: melhor conferir os dados do que tirar conclusão
    if (item.indexador === 'cdi' && a.dias >= 90 && Math.abs((a.pct || 0) * 100 - item.taxa) > Math.max(10, item.taxa * 0.12)) { add('conferir', 'lim', { ...x, medido: a.pct, contratado: item.taxa }); continue; }
    if (item.indexador === 'pre' || item.indexador === 'ipca') continue; // oscilam até o vencimento
    const pct = a.equivale ?? a.pct ?? 0;
    if (pct < 0.9) {
      const livre = RAPIDA.has(item.liquidez);
      add('rendePouco', livre && pct < 0.8 ? 'crit' : 'lim', { ...x, pct: a.pct, perda: arred(a.noCDI - a.bruto), livre, degrau: livre && a.degrau?.dias <= 60 ? a.degrau : null, fundo: item.classe === 'Fundos' });
    }
  }
  // dinheiro na poupança: quanto um CDB de 100% do CDI deixaria a mais em 1 ano
  const soma = classe => arred(itens.filter(i => i.grupo === 'conta' && i.classe === classe).reduce((s, i) => s + (valorNoMes(i, m)?.valor || 0), 0));
  const poup = soma('Poupança');
  if (poup >= 500) {
    const c = comparar(tx, { valor: poup, meses: 12 }, hoje), g = id => c.find(x => x.id === id).ganho;
    if (g('cdb100') > g('poupanca')) add('poupanca', 'lim', { valor: poup, dif: arred(g('cdb100') - g('poupanca')) });
  }
  const parado = soma('Conta corrente');
  if (gasto > 0 && parado > gasto * 2) add('parado', 'lim', { valor: parado, meses: parado / gasto });
  // reserva de emergência
  const res = l.filter(a => a.item.classe === CLASSE_RESERVA), presa = res.filter(a => ['d30', 'mais30', 'vencimento'].includes(a.item.liquidez));
  if (presa.length) add('reservaPresa', 'crit', { itemId: presa[0].item.id, nome: presa[0].item.nome });
  if (reserva?.meta > 0 && reserva.valor < reserva.meta) add('reservaFalta', reserva.meses < 1 ? 'crit' : 'lim', { falta: arred(reserva.meta - reserva.valor), meses: reserva.meses });
  else if (reserva?.meta > 0 && !presa.length) add('reservaOk', 'ok', { meses: reserva.meses });
  // garantia do FGC por instituição (fundos e Tesouro não entram)
  const inst = new Map();
  for (const a of l) if (a.item.instituicao && (a.item.classe === 'Renda fixa' || a.item.classe === CLASSE_RESERVA)) { const k = a.item.instituicao.trim(); inst.set(k, (inst.get(k) || 0) + a.valor); }
  for (const [nome, v] of inst) if (v > LIMITE_FGC) add('fgc', 'crit', { nome, valor: arred(v), limite: LIMITE_FGC });
  const total = l.reduce((s, a) => s + a.valor, 0);
  for (const a of l) if (a.variavel && total > 0 && a.valor / total > 0.25) add('concentrado', 'lim', { itemId: a.item.id, nome: a.item.nome, parte: a.valor / total });
  if (hoje <= '2026-12-31') add('lciPrazo', 'lim');
  const cart = analisarCarteira(l);
  if (cart?.pct >= 1) add('carteiraOk', 'ok', { pct: cart.pct });
  const ordem = { crit: 0, lim: 1, ok: 2 };
  return out.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}
