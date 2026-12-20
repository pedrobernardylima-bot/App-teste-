// Identificação de compras em duplicidade (no app e na importação), inclusive parcelas. Sem DOM, testável no Node.

import { semAcento } from './format.js';
import { detectarParcela } from './importar.js';

/** Palavras que não ajudam a reconhecer o estabelecimento. */
const VAZIAS = new Set(['compra', 'compras', 'pag', 'pagto', 'pagamento', 'parcela', 'parc', 'cartao', 'credito', 'debito',
  'pix', 'enviado', 'recebido', 'transferencia', 'ted', 'doc', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'com',
  'e', 'a', 'o', 'br', 'sa', 'ltda', 'me', 'eireli', 'com.br', 'www', 'online', 'loja', 'mp', 'ec', 'pg', 'int', 'nacional']);

/** Palavras úteis da descrição: sem acento, sem números, sem as genéricas. "IFOOD *RESTAURANTE 2/6" → ["ifood","restaurante"]. */
export function palavras(desc) {
  return semAcento(desc).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter(p => p.length >= 3 && !/\d/.test(p) && !VAZIAS.has(p));
}

/**
 * Quanto duas descrições parecem o mesmo lugar, de 0 a 1. null quando uma delas não diz nada.
 * Usa a parte comum sobre a menor (para "IFOOD" × "IFOOD *RESTAURANTE XYZ") e aceita prefixos ("SUPERMERC" × "SUPERMERCADO").
 */
export function semelhanca(a, b) {
  const pa = [...new Set(palavras(a))], pb = [...new Set(palavras(b))];
  if (!pa.length || !pb.length) return null;
  const casa = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)));
  const comuns = pa.filter(x => pb.some(y => casa(x, y))).length;
  return comuns / Math.min(pa.length, pb.length);
}

/** Parcela de um lançamento: da série criada no app ou escrita na descrição. */
export function parcelaDe(t) {
  if (t.parcela && t.parcelas && t.parcelas > 1) return { parcela: t.parcela, parcelas: t.parcelas };
  return t.parc || detectarParcela(t.descricao || '');
}

const DIA = 86400000;
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DIA;

/**
 * a e b parecem a mesma compra lançada duas vezes?
 * Regras:
 *  - mesmo sinal e mesmo valor (exato; até 2 centavos em parcelas, por arredondamento);
 *  - parcelas: se as duas dizem a parcela e os números diferem (2/6 × 3/6), não é duplicidade, é a parcela seguinte.
 *    Mesma parcela e mesmo total de parcelas: até 45 dias de diferença (data da compra × data da fatura);
 *  - sem parcela: até 3 dias de diferença (compra × lançamento no banco) e descrições parecidas
 *    (ou alguma descrição vazia/genérica com a mesma data);
 *  - lançamentos da mesma série (repetição ou parcelamento criado no app) nunca são duplicados entre si.
 * @returns {{nivel:'alta'|'media', motivo:string}|null}
 */
export function compararDuplicidade(a, b, { janela = 3, janelaParcela = 45 } = {}) {
  if (a === b || (a.id && a.id === b.id)) return null;
  if (Math.sign(a.valor) !== Math.sign(b.valor)) return null;
  if (a.serie_id && a.serie_id === b.serie_id) return null;
  const pa = parcelaDe(a), pb = parcelaDe(b);
  const dif = Math.abs(Math.abs(a.valor) - Math.abs(b.valor));
  const d = dias(a.data, b.data);
  const sem = semelhanca(a.descricao, b.descricao);
  if (pa && pb) {
    if (pa.parcela !== pb.parcela || pa.parcelas !== pb.parcelas) return null;
    if (difCentavos(a.valor, b.valor) > folgaParcela(pa.parcelas) || d > janelaParcela) return null;
    // descrições diferentes ("TV" lançada à mão × "MAGALU" da fatura): só em datas bem próximas, e com menos certeza
    if (sem === 0 && d > 10) return null;
    return { nivel: sem === null || sem >= 0.5 ? 'alta' : 'media', motivo: `mesma parcela ${pa.parcela}/${pa.parcelas} e ${difCentavos(a.valor, b.valor) ? `valor quase igual (${difCentavos(a.valor, b.valor)} centavos de diferença)` : 'mesmo valor'}` };
  }
  if (dif > 0.005 || d > janela) return null;
  if (pa || pb) {
    // só um diz a parcela: precisa ser o mesmo lugar
    if (!(sem >= 0.5)) return null;
    return { nivel: 'media', motivo: 'mesmo valor e mesmo lugar, em datas próximas' };
  }
  if (sem === null) return d === 0 ? { nivel: 'media', motivo: 'mesmo valor no mesmo dia' } : null;
  if (sem >= 0.5) return { nivel: d === 0 ? 'alta' : 'media', motivo: d === 0 ? 'mesmo valor, lugar e dia' : `mesmo valor e lugar, com ${Math.round(d)} ${Math.round(d) === 1 ? 'dia' : 'dias'} de diferença` };
  return null;
}

/** Primeiro lançamento de `lista` que parece duplicar `item` (o mais parecido: nível alto e data mais próxima). */
export function acharDuplicado(item, lista, opts) {
  let melhor = null;
  for (const t of lista) {
    const r = compararDuplicidade(item, t, opts);
    if (!r) continue;
    const pont = (r.nivel === 'alta' ? 0 : 100) + dias(item.data, t.data);
    if (!melhor || pont < melhor.pont) melhor = { t, ...r, pont };
  }
  return melhor;
}

/** Diferença entre dois valores em centavos inteiros (sem erro de ponto flutuante). */
export const difCentavos = (a, b) => Math.abs(Math.round(Math.abs(a) * 100) - Math.round(Math.abs(b) * 100));
/** Folga entre parcelas da mesma compra: a loja joga o resto da divisão numa parcela (até n−1 centavos); no mínimo 2. */
export const folgaParcela = n => Math.max(2, (Number(n) || 0) - 1);

export const chavePar = (a, b) => [a, b].sort().join('|');

/**
 * Grupos de possíveis duplicidades entre os lançamentos.
 * ignorar: Set de chavePar(idA, idB) que a pessoa marcou como "não é duplicidade".
 * @returns {{ids:string[], nivel:'alta'|'media', motivo:string}[]}
 */
export function gruposDuplicados(txs, ignorar = new Set(), opts) {
  // agrupa por valor (em centavos, com vizinhos para a tolerância das parcelas) para não comparar tudo com tudo
  const porValor = new Map();
  for (const t of txs) {
    const c = Math.round(t.valor * 100);
    if (!porValor.has(c)) porValor.set(c, []);
    porValor.get(c).push(t);
  }
  const pai = new Map(txs.map(t => [t.id, t.id]));
  const raiz = x => { while (pai.get(x) !== x) { pai.set(x, pai.get(pai.get(x))); x = pai.get(x); } return x; };
  const info = new Map();
  for (const t of txs) {
    const c = Math.round(t.valor * 100);
    for (const k of [c - 2, c - 1, c, c + 1, c + 2]) { // vizinhos: tolerância das parcelas
      for (const o of porValor.get(k) || []) {
        if (o.id <= t.id) continue;
        if (ignorar.has(chavePar(t.id, o.id))) continue;
        const r = compararDuplicidade(t, o, opts);
        if (!r) continue;
        const ra = raiz(t.id), rb = raiz(o.id);
        const ant = [info.get(ra), info.get(rb)].filter(Boolean);
        pai.set(ra, rb);
        const nivel = [r, ...ant].some(x => x.nivel === 'alta') ? 'alta' : 'media';
        info.set(rb, { nivel, motivo: ant[0]?.motivo || r.motivo });
      }
    }
  }
  const grupos = new Map();
  for (const t of txs) {
    const r = raiz(t.id);
    if (!info.has(r)) continue;
    if (!grupos.has(r)) grupos.set(r, { ids: [], ...info.get(r) });
    grupos.get(r).ids.push(t.id);
  }
  return [...grupos.values()].filter(g => g.ids.length > 1);
}
