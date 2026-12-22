// Fatura de cartão em PDF → as mesmas linhas de um CSV de fatura (Data;Estabelecimento;Portador;Valor;Parcela).
// O PDF não tem um formato próprio de importação: vira a tabela que o CSV do banco teria e segue pelo mesmo caminho
// (mapeamento lembrado, cartão escolhido, parcelas, duplicados, agendamentos). Só funciona com PDF que tem texto
// (o que o banco gera); PDF escaneado (imagem) não tem o que ler.
import { semAcento } from './format.js';

/** Cabeçalho igual ao do CSV da fatura XP: o mesmo mapeamento e o mesmo cartão lembrado servem para os dois. */
export const CAB_PDF = ['Data', 'Estabelecimento', 'Portador', 'Valor', 'Parcela'];

/**
 * Linhas de texto de uma página a partir dos pedaços que o leitor de PDF devolve (texto + posição).
 * Junta os pedaços na mesma altura (tolerância de 2 pontos), da esquerda para a direita.
 * @param {{str:string, x:number, y:number, w:number}[]} itens
 * @returns {string[]}
 */
export function linhasDaPagina(itens) {
  const grupos = [];
  for (const it of itens.filter(i => i.str && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const g = grupos.find(x => Math.abs(x.y - it.y) <= 2);
    if (g) g.itens.push(it); else grupos.push({ y: it.y, itens: [it] });
  }
  return grupos.sort((a, b) => b.y - a.y).map(g => {
    let s = '', fim = null;
    for (const it of g.itens.sort((a, b) => a.x - b.x)) {
      if (fim !== null) s += it.x - fim > 12 ? '   ' : it.x - fim > 0.8 ? ' ' : '';
      s += it.str; fim = it.x + (it.w || 0);
    }
    return s.replace(/\s+$/, '');
  });
}

const N = s => semAcento(String(s || '')).toLowerCase();
const RE_VALOR = '-?\\s?(?:R\\$\\s?)?-?\\d{1,3}(?:\\.\\d{3})*,\\d{2}';
const RE_LINHA = new RegExp(`^\\s*(\\d{2}\\/\\d{2}(?:\\/\\d{2,4})?)\\s+(.+?)\\s+(${RE_VALOR})(?:\\s+(${RE_VALOR}))?\\s*$`);
const RE_PORTADOR = /^\s*([A-ZÀ-Ú][A-ZÀ-Ú .'-]{2,}?)\s+-\s+\d{4}[\s*•xX.]+\d{4}\s*$/;
const RE_PARCELA = /\s*-?\s*\bparc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i;

const dinheiro = s => {
  const t = String(s).replace(/R\$|\s/g, '');
  const neg = t.includes('-');
  return Number(t.replace(/-/g, '').replace(/\./g, '').replace(',', '.')) * (neg ? -1 : 1);
};
const fmtValor = v => `R$ ${v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Lê as linhas de texto de uma fatura de cartão.
 * Os lançamentos são as linhas que começam por uma data e terminam em valor, depois do cabeçalho da tabela
 * (Data … Descrição). O portador vem do título de cada bloco ("NOME - 4000********4417").
 * @param {string[]} texto linhas de todas as páginas, em ordem
 * @returns {{linhas:string[][], vencimento:string, total:number|null, banco:string, portadores:string[], ignoradas:number}}
 *   linhas: cabeçalho + uma linha por lançamento, no formato do CSV da fatura
 */
export function lerFaturaPDF(texto) {
  const tudo = texto.join('\n');
  const nTudo = N(tudo);
  // vencimento: a primeira data depois da palavra "vencimento"
  let vencimento = '';
  const mv = tudo.match(/vencimento[\s\S]{0,200}?(\d{2})\/(\d{2})\/(\d{4})/i);
  if (mv) vencimento = `${mv[3]}-${mv[2]}-${mv[1]}`;
  const banco = /\bxp\b/.test(nTudo) ? 'XP' : /nubank|nu pagamentos/.test(nTudo) ? 'Nubank' : /itau/.test(nTudo) ? 'Itaú'
    : /bradesco/.test(nTudo) ? 'Bradesco' : /santander/.test(nTudo) ? 'Santander' : /caixa/.test(nTudo) ? 'Caixa'
      : /banco do brasil|ourocard/.test(nTudo) ? 'Banco do Brasil' : /inter\b/.test(nTudo) ? 'Inter' : /c6/.test(nTudo) ? 'C6' : '';
  // total da fatura (para conferir): "Despesas até a emissão", "Valor total devido", "Total da fatura"
  let total = null;
  for (const re of [/despesas ate a emissao desta fatura\s+(-?[\d.]+,\d{2})/, /valor total devido\s+(-?[\d.]+,\d{2})/, /total (?:desta|da) fatura\s+(?:r\$\s*)?(-?[\d.]+,\d{2})/]) {
    const m = nTudo.match(re);
    if (m) { total = dinheiro(m[1]); break; }
  }
  const anoV = Number(vencimento.slice(0, 4)) || new Date().getFullYear(), mesV = Number(vencimento.slice(5, 7)) || 12;
  const dataCompleta = d => {
    const [dd, mm, aa] = d.split('/');
    let ano = aa ? (aa.length === 2 ? 2000 + Number(aa) : Number(aa)) : (Number(mm) > mesV ? anoV - 1 : anoV);
    return `${dd}/${mm}/${ano}`;
  };
  const linhas = [CAB_PDF.slice()];
  const portadores = new Set();
  let portador = '', naTabela = false, ignoradas = 0;
  for (const l of texto) {
    const mp = l.match(RE_PORTADOR);
    if (mp) { portador = mp[1].trim(); portadores.add(portador); continue; }
    const n = N(l);
    if (/^\s*data\b/.test(n) && /descri|estabelec|historico|lancamento/.test(n)) { naTabela = true; continue; }
    if (!naTabela) continue;
    if (/^\s*(sub)?total\b/.test(n)) continue;
    const m = l.match(RE_LINHA);
    if (!m) continue;
    let desc = m[2].trim();
    if (!/[a-zà-ú]/i.test(desc.replace(/r\$/gi, ''))) { ignoradas++; continue; }
    const v = dinheiro(m[3]);
    if (!Number.isFinite(v) || v === 0) { ignoradas++; continue; }
    let parcela = '-';
    const pp = desc.match(RE_PARCELA);
    if (pp && Number(pp[1]) >= 1 && Number(pp[1]) <= Number(pp[2])) { parcela = `${Number(pp[1])} de ${Number(pp[2])}`; desc = desc.slice(0, pp.index).trim(); }
    linhas.push([dataCompleta(m[1]), desc, portador, fmtValor(v), parcela]);
  }
  // finais do cartão impressos na fatura ("NOME - 5428 **** 4417", "cartão final 4417"): dizem de qual cartão ela é
  const finais = new Set();
  for (const l of texto) {
    const mp = l.match(RE_PORTADOR);
    if (mp) finais.add(l.trim().slice(-4));
    for (const m of N(l).matchAll(/\bfinal\s*(?:n[o.º°]?\s*)?(\d{4})\b/g)) finais.add(m[1]);
    for (const m of l.matchAll(/(?:[*•xX]{4}[\s.]*|\d{4}[\s.]+[*•xX]{2,}[\s*•xX.]*)(\d{4})\b/g)) finais.add(m[1]);
  }
  return { linhas, vencimento, total, banco, portadores: [...portadores], ignoradas, finais: [...finais].filter(x => /^\d{4}$/.test(x)) };
}

/** Soma das despesas e créditos lidos (sem os pagamentos da fatura anterior), para conferir com o total impresso. */
export function somaLida(linhas, ehPagamento) {
  let s = 0;
  for (const l of linhas.slice(1)) if (!ehPagamento(l[1])) s += dinheiro(l[3]);
  return Math.round(s * 100) / 100;
}
