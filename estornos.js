// De qual compra é o estorno: para ele ficar na mesma categoria e abater do lugar certo. Sem DOM, testável no Node.
//
// Em ordem de confiança:
//  1. 'arquivo': o banco usa o mesmo identificador (FITID) na compra e no estorno;
//  2. 'valor':   mesmo lugar e mesmo valor (ou o valor de uma ou mais parcelas da compra);
//  3. 'lugar':   mesmo lugar e valor menor (estorno parcial), quando todas as compras de lá têm a mesma categoria;
//  4. 'so-valor': a descrição não diz o lugar, e as compras com esse valor nos últimos 60 dias têm uma categoria só.

import { semAcento } from './format.js';
import { palavras, semelhanca } from './duplicados.js';

const DIA = 86400000;
const EXATOS = new Set(['arquivo', 'valor']);

/** Descrição do estorno sem as palavras de estorno: 'Estorno de "Loja X" (Loja)' → 'loja x loja'. */
export function lugarDoEstorno(desc) {
  return semAcento(desc).toLowerCase().replace(/\b(estorno|estornado|devolucao|devolvido|reembolso|cancelamento|cancelad[ao]|ajuste|volta|credito|compra|valor)\b/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** A compra que o crédito devolve, com o motivo; null quando não dá para dizer. `usadas`: compras já ligadas a outro estorno. */
export function compraDoEstorno(credito, compras, usadas = new Set()) {
  const v = Math.abs(credito.valor), lugar = lugarDoEstorno(credito.descricao), temLugar = palavras(lugar).length > 0;
  const cand = [];
  for (const c of compras) {
    if (!(c.valor < 0)) continue;
    const dias = (Date.parse(credito.data) - Date.parse(c.data)) / DIA; // a data pode ter ido para o mês da fatura: folga para trás
    if (dias > 200 || dias < -35) continue;
    const vc = -c.valor, n = Math.max(1, c.parcelas || c.parc?.parcelas || 1), j = Math.round(v / vc);
    cand.push({ c, dias: Math.abs(dias), sem: temLugar ? semelhanca(lugar, c.descricao) ?? 0 : 0,
      exato: j >= 1 && j <= n && Math.abs(v - j * vc) <= 0.02 * j + 0.001, cabe: vc * n >= v - 0.005 });
  }
  const melhor = l => l.sort((a, b) => b.sem - a.sem || a.dias - b.dias)[0];
  const umaCategoria = l => new Set(l.map(x => x.c.categoria)).size === 1;
  const livre = x => !usadas.has(x.c.id);
  const id = credito.fitid ? melhor(cand.filter(x => x.c.fitid === credito.fitid && x.cabe)) : null;
  if (id) return { compra: id.c, motivo: 'arquivo' };
  const val = melhor(cand.filter(x => x.exato && x.sem >= 0.5 && livre(x)));
  if (val) return { compra: val.c, motivo: 'valor' };
  const lug = cand.filter(x => x.sem >= 0.5);
  if (lug.some(x => x.cabe) && umaCategoria(lug)) return { compra: melhor(lug.filter(x => x.cabe)).c, motivo: 'lugar' };
  const sv = temLugar ? [] : cand.filter(x => x.exato && x.dias <= 60 && livre(x));
  if (sv.length && umaCategoria(sv)) return { compra: melhor(sv).c, motivo: 'so-valor' };
  return null;
}

/**
 * Estornos que estão numa categoria diferente da compra. Só os reconhecidos com certeza (mesmo lugar e valor).
 * @param {object[]} estornos lançamentos a conferir
 * @param {(t) => object[]} comprasDe compras do mesmo cartão
 * @returns {{t, compra}[]}
 */
export function estornosForaDaCategoria(estornos, comprasDe, ignorar = new Set()) {
  const usadas = new Set(), out = [];
  for (const t of [...estornos].sort((a, b) => a.data.localeCompare(b.data))) {
    const r = compraDoEstorno(t, comprasDe(t), usadas);
    if (!r || !EXATOS.has(r.motivo)) continue;
    usadas.add(r.compra.id);
    if (!ignorar.has(t.id) && r.compra.categoria && r.compra.categoria !== t.categoria) out.push({ t, compra: r.compra });
  }
  return out;
}
