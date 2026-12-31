// Contas a pagar e recebimentos: o que está programado, em que mês cai, o que já foi pago e o que entra nas projeções.
// Sem DOM, testável no Node. Fica nas preferências (prefs.agenda): na nuvem, não precisa de tabela nova.
//
// item = { id, tipo: 'pagar' | 'receber', nome, categoria, varia, auto, rep: 'mes' | 'uma' | 'parc', inicio: 'AAAA-MM', dia, fim,
//          antes: [{ ate: 'AAAA-MM', nome, categoria, varia, dia, contaId }] (como era até esse mês: uma alteração só vale para frente),
//          parcela, parcelas, contaId, criado, precos: [{ de: 'AAAA-MM', valor }], oc: { 'AAAA-MM': ocorrência } }
// ocorrência = { st: 'ok', tx, criou, valor, data, contaId } (paga ou recebida) | { st: 'pulada' } | { st: 'nao' } (automática que não aconteceu)
// cartoes = { chave do cartão: { dia, contaId, mesmo, desde, oc } }: o vencimento da fatura e quando foi paga. O mês da fatura (e de oc) é
// o das compras; ela vence no mês seguinte, ou no mesmo mês com mesmo: true

import { arred, somarMes, diasNoMes, semAcento, hojeISO } from './format.js';

const DATA = /^\d{4}-\d{2}-\d{2}$/, MES = /^\d{4}-\d{2}$/;
const objeto = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const positivo = v => Number.isFinite(Number(v)) && Number(v) > 0;
const diaValido = d => Number.isInteger(Number(d)) && Number(d) >= 1 && Number(d) <= 31;
export const dataNoMes = (m, dia) => `${m}-${String(Math.min(dia, diasNoMes(m))).padStart(2, '0')}`;
const mesNum = m => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));

function ocValidas(oc) {
  const out = {};
  for (const [m, o] of Object.entries(objeto(oc))) {
    if (!MES.test(m) || !o) continue;
    if (o.st === 'pulada' || o.st === 'nao') out[m] = { st: o.st };
    else if (o.st === 'ok' && positivo(o.valor) && DATA.test(o.data || '')) out[m] = { st: 'ok', tx: String(o.tx || ''), criou: !!o.criou, valor: arred(Number(o.valor)), data: o.data, contaId: String(o.contaId || '') };
  }
  return out;
}
export function normalizarAgenda(a) {
  const itens = (Array.isArray(a?.itens) ? a.itens : []).filter(i => i && i.id && ['pagar', 'receber'].includes(i.tipo) && MES.test(i.inicio || '') && diaValido(i.dia)).map(i => {
    const rep = ['mes', 'uma', 'parc'].includes(i.rep) ? i.rep : 'uma', varia = !!i.varia;
    const precos = (Array.isArray(i.precos) ? i.precos : []).filter(p => p && MES.test(p.de || '') && positivo(p.valor)).map(p => ({ de: p.de, valor: arred(Number(p.valor)) })).sort((x, y) => x.de.localeCompare(y.de));
    const parcelas = rep === 'parc' ? Math.max(1, Math.min(480, Number(i.parcelas) || 1)) : 0;
    const antes = (Array.isArray(i.antes) ? i.antes : []).filter(a => a && MES.test(a.ate || '') && diaValido(a.dia)).map(a => ({ ate: a.ate, nome: String(a.nome || '').slice(0, 80), categoria: String(a.categoria || 'Outros'), varia: !!a.varia, dia: Number(a.dia), contaId: String(a.contaId || '') })).sort((x, y) => x.ate.localeCompare(y.ate));
    return { id: String(i.id), tipo: i.tipo, nome: String(i.nome || '').slice(0, 80), categoria: String(i.categoria || 'Outros'), varia,
      // recebimento fixo entra sozinho; conta a pagar, só com débito automático e valor fixo
      auto: !varia && (i.tipo === 'receber' || !!i.auto), rep, inicio: i.inicio, dia: Number(i.dia), fim: rep === 'mes' && MES.test(i.fim || '') ? i.fim : '',
      ...(rep === 'parc' ? { parcelas, parcela: Math.max(1, Math.min(parcelas, Number(i.parcela) || 1)) } : {}),
      ...(antes.length ? { antes } : {}),
      contaId: String(i.contaId || ''), criado: DATA.test(i.criado || '') ? i.criado : `${i.inicio}-01`, precos, oc: ocValidas(i.oc) };
  }).filter(i => i.precos.length);
  const cartoes = {};
  for (const [k, c] of Object.entries(objeto(a?.cartoes))) if (c && diaValido(c.dia) && DATA.test(c.desde || '')) cartoes[k] = { dia: Number(c.dia), contaId: String(c.contaId || ''), ...(c.mesmo ? { mesmo: true } : {}), desde: c.desde, oc: ocValidas(c.oc) };
  return { itens, cartoes };
}

/** Valor que vale no mês: um reajuste vale do mês dele em diante. */
export const valorEm = (item, m) => (item.precos.filter(p => p.de <= m).at(-1) || item.precos[0]).valor;
/** Muda o valor do mês m em diante; os meses anteriores ficam como estavam. */
export function reajustar(item, m, valor) {
  const de = m < item.inicio ? item.inicio : m;
  if (Math.abs(valorEm(item, de) - valor) < 0.005) return item;
  return { ...item, precos: [...item.precos.filter(p => p.de < de), { de, valor: arred(valor) }] };
}

/** A conta como era no mês: nome, categoria, tipo, dia e conta de antes de uma alteração continuam valendo para trás. */
export function itemEm(item, m) {
  const a = item.antes?.find(x => m <= x.ate);
  if (!a) return item;
  const { ate, ...era } = a;
  return { ...item, ...era };
}
/** Primeiro mês que uma alteração ou exclusão alcança: o mês pedido se estiver em aberto; senão, de hoje em diante, depois do último pago. */
export function corteEm(item, m, hoje = hojeISO()) {
  if (item.rep === 'uma') return item.inicio;
  const paga = Object.keys(item.oc).filter(x => item.oc[x].st === 'ok').sort().at(-1) || '';
  if (paga < m && ocorrencia(item, m)?.st === 'aberta') return m;
  const c = m > hoje.slice(0, 7) ? m : hoje.slice(0, 7);
  return paga >= c ? somarMes(paga, 1) : c; // o que já foi pago nunca muda
}
/** Muda a conta do mês `de` em diante; os meses anteriores guardam como era. */
export function mudarDe(item, de, novo) {
  const n = { ...item, ...novo }, campos = ['nome', 'categoria', 'varia', 'dia', 'contaId'];
  if (item.rep === 'uma' || de <= item.inicio) { delete n.antes; return n; }
  const antes = (item.antes || []).filter(a => a.ate < de);
  if ((item.antes || []).length !== antes.length || campos.some(k => item[k] !== n[k])) {
    const ate = somarMes(de, -1), era = itemEm(item, ate);
    if (antes.at(-1)?.ate !== ate) antes.push({ ate, ...Object.fromEntries(campos.map(k => [k, era[k]])) });
  }
  if (antes.length) n.antes = antes; else delete n.antes;
  return n;
}
/** Tira a conta do mês `de` em diante. Devolve a conta encerrada no mês anterior, ou null se não sobra nenhum mês. */
export function encerrarEm(item, de) {
  if (item.rep === 'uma' || de <= item.inicio) return null;
  const ult = somarMes(de, -1);
  return item.rep === 'parc' ? { ...item, parcelas: Math.min(item.parcelas, item.parcela + mesNum(ult) - mesNum(item.inicio)) } : { ...item, fim: item.fim && item.fim < ult ? item.fim : ult };
}

/** A conta cai neste mês? Devolve a parcela (ou 0 quando não é parcelada) ou null. */
function caiEm(item, m) {
  if (m < item.inicio) return null;
  if (item.rep === 'uma') return m === item.inicio ? 0 : null;
  if (item.rep === 'parc') { const p = item.parcela + mesNum(m) - mesNum(item.inicio); return p <= item.parcelas ? p : null; }
  return item.fim && m > item.fim ? null : 0;
}
export function ocorrencia(inteiro, m) {
  const parcela = caiEm(inteiro, m);
  if (parcela === null) return null;
  const item = itemEm(inteiro, m);
  const oc = item.oc[m] || null, ok = oc?.st === 'ok';
  return { item, m, parcela, venc: dataNoMes(m, item.dia), valor: ok ? oc.valor : valorEm(item, m), st: ok ? 'ok' : oc?.st === 'pulada' ? 'pulada' : 'aberta', oc };
}

const porVenc = (a, b) => a.venc.localeCompare(b.venc) || a.item.nome.localeCompare(b.item.nome, 'pt-BR');
/** Tudo do mês; no mês atual, também o que ficou em aberto nos meses anteriores. */
export function doMes(ag, tipo, m, hoje = hojeISO()) {
  const atual = hoje.slice(0, 7), out = [];
  for (const item of ag.itens) {
    if (item.tipo !== tipo) continue;
    if (m === atual) for (let x = item.inicio; x < m; x = somarMes(x, 1)) { const o = ocorrencia(item, x); if (o?.st === 'aberta') out.push(o); }
    const o = ocorrencia(item, m); if (o) out.push(o);
  }
  return out.sort(porVenc);
}

const chaveNome = s => semAcento(String(s || '')).toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const mesmoNome = (a, b) => { const x = chaveNome(a), y = chaveNome(b); return x.length > 2 && y.length > 2 && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)); };
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
/** Lançamentos já ligados a uma conta ou recebimento. */
export const ligados = ag => new Set(ag.itens.flatMap(i => Object.values(i.oc).map(o => o.tx).filter(Boolean)));

/**
 * Lançamento que já existe e parece ser esta conta (veio do extrato ou foi lançado à mão): mesmo sentido, até 4 dias do vencimento
 * e o mesmo valor; com nome igual, a que varia aceita valor diferente. Compra no cartão não serve.
 */
export function acharLancamento(o, tx, usados = new Set()) {
  const sinal = o.item.tipo === 'pagar' ? -1 : 1;
  let melhor = null, nota = Infinity;
  for (const t of tx) {
    if (Math.sign(t.valor) !== sinal || t.pagamento === 'credito' || usados.has(t.id) || Math.abs(dias(t.data, o.venc)) > 4) continue;
    const igual = Math.abs(Math.abs(t.valor) - o.valor) < 0.005, nome = mesmoNome(t.descricao, o.item.nome);
    if (!igual && !(o.item.varia && nome)) continue;
    const n = dias(t.data, o.venc) + (igual ? 0 : 10) + (nome ? 0 : 5);
    if (n < nota) { melhor = t; nota = n; }
  }
  return melhor;
}

/**
 * O que as projeções somam no mês: contas a pagar em aberto (fixas e variáveis) e recebimentos fixos em aberto.
 * O que já está nos lançamentos (pago, ou agendado à mão) fica de fora: já é contado lá.
 */
export function programados(ag, m, hoje, tx) {
  if (m < hoje.slice(0, 7)) return [];
  const usados = ligados(ag), out = [];
  for (const o of [...doMes(ag, 'pagar', m, hoje), ...doMes(ag, 'receber', m, hoje)]) {
    if (o.st !== 'aberta' || (o.item.tipo === 'receber' && o.item.varia)) continue;
    const t = acharLancamento(o, tx, usados);
    if (t) { usados.add(t.id); continue; }
    out.push({ descricao: o.item.nome, categoria: o.item.categoria, valor: o.item.tipo === 'pagar' ? -o.valor : o.valor, data: o.venc, parcelada: o.item.rep === 'parc' });
  }
  return out;
}
/** Contas e recebimentos que valem no mês, pagos ou não: o que se repete nos lançamentos e já está aqui não é previsto duas vezes. */
export const cobertosNoMes = (ag, m) => ag.itens.map(i => ocorrencia(i, m)).filter(Boolean).map(o => ({ nome: o.item.nome, categoria: o.item.categoria, valor: o.item.tipo === 'pagar' ? -o.valor : o.valor, dia: o.item.dia, varia: o.item.varia }));
/** O quanto um programado (c) parece ser o mesmo que se repete (r): menor é mais parecido; null = são coisas diferentes. */
function parecido(c, r) {
  if (Math.sign(c.valor) !== Math.sign(r.valor)) return null;
  const dv = Math.abs(c.valor - r.valor) / Math.abs(c.valor), perto = Math.abs(c.dia - r.dia) <= 4;
  if (mesmoNome(c.nome, r.descricao)) return dv;
  if (perto && dv <= (c.varia ? 0.4 : 0.1)) return 1 + dv;
  // salário no extrato vem com outro nome, e às vezes com outro dia e valor
  return c.valor > 0 && c.categoria === r.categoria && dv <= 0.25 ? 2 + dv : null;
}
/** Os que se repetem e nenhum programado cobre. Pelo nome, cobre todos os iguais; pelo valor e dia, cada programado cobre só o mais parecido. */
export function descobertos(recs, cobertos) {
  const fora = new Set();
  for (const c of cobertos) {
    const l = recs.filter(r => !fora.has(r) && !r.credito).map(r => ({ r, n: parecido(c, r) })).filter(x => x.n !== null).sort((a, b) => a.n - b.n);
    const nome = l.filter(x => mesmoNome(c.nome, x.r.descricao));
    for (const x of nome.length ? nome : l.slice(0, 1)) fora.add(x.r);
  }
  return recs.filter(r => !fora.has(r));
}

/** Contas que o app dá como pagas ou recebidas sozinho até hoje e ainda não deu: só do dia do cadastro em diante. */
export function automaticas(ag, hoje = hojeISO()) {
  const out = [];
  for (const item of ag.itens) {
    if (!item.auto) continue;
    for (let m = item.criado.slice(0, 7) > item.inicio ? item.criado.slice(0, 7) : item.inicio; m <= hoje.slice(0, 7); m = somarMes(m, 1)) {
      const o = ocorrencia(item, m);
      if (o && !o.oc && o.venc <= hoje && o.venc >= item.criado) out.push(o);
    }
  }
  return out.sort(porVenc);
}

/** Troca a ocorrência de um mês (null = volta a ficar em aberto). */
export function marcarOc(ag, id, m, oc) {
  return { ...ag, itens: ag.itens.map(i => { if (i.id !== id) return i; const n = { ...i.oc }; if (oc) n[m] = oc; else delete n[m]; return { ...i, oc: n }; }) };
}
export function marcarFatura(ag, k, m, oc) {
  const c = ag.cartoes[k], n = { ...c.oc };
  if (oc) n[m] = oc; else delete n[m];
  return { ...ag, cartoes: { ...ag.cartoes, [k]: { ...c, oc: n } } };
}
/** Junta com a de um backup: itens novos entram; nos que já existem, só os meses que faltam. */
export function juntarAgendas(atual, fora) {
  const f = normalizarAgenda(fora), por = new Map(atual.itens.map(i => [i.id, i]));
  for (const i of f.itens) por.set(i.id, por.has(i.id) ? { ...por.get(i.id), oc: { ...i.oc, ...por.get(i.id).oc } } : i);
  const cartoes = { ...f.cartoes };
  for (const [k, c] of Object.entries(atual.cartoes)) cartoes[k] = { ...c, oc: { ...cartoes[k]?.oc, ...c.oc } };
  return { itens: [...por.values()], cartoes };
}
