// Agência, conta e saldo de um extrato bancário (OFX, PDF ou CSV), para cadastrar ou atualizar uma conta corrente.
// Regra: só serve o arquivo que traz os três. Nada é deduzido: o que faltar volta em `faltam` e o arquivo é recusado.

import { semAcento } from './format.js';
import { numeroLivre, linhaCabecalho, converterLinhas, adivinharMapa, dataLivre } from './importar.js';
import { qualBanco, conferir } from './pdfextrato.js';

const N = s => semAcento(String(s || '')).toLowerCase();
/** Só os dígitos (e o X do verificador), sem zeros à esquerda: "0001" e "1" são a mesma agência. */
export const chaveNumero = s => String(s || '').toUpperCase().replace(/[^\dX]/g, '').replace(/^0+/, '');
const numeroValido = s => /^[\d.\-/ ]*\d[\d.\-/ ]*[xX]?$/.test(String(s || '').trim()) && !!chaveNumero(s).replace('X', '');
const limpar = s => String(s || '').trim().replace(/[.\s]/g, '').replace(/^-|-$/g, '').toUpperCase();
const dataBR = s => { const m = String(s).match(/(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})/); return m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}` : ''; };

/** Duas contas são a mesma: mesma agência e mesmo número, com o dígito verificador. */
export const mesmaConta = (a, b) => !!chaveNumero(a.agencia) && !!chaveNumero(a.numero) && chaveNumero(a.agencia) === chaveNumero(b.agencia) && chaveNumero(a.numero) === chaveNumero(b.numero);

function fechar(r, hoje) {
  const out = { banco: r.banco || '', agencia: numeroValido(r.agencia) ? limpar(r.agencia) : '', numero: numeroValido(r.numero) ? limpar(r.numero) : '',
    saldo: Number.isFinite(r.saldo) ? Math.round(r.saldo * 100) / 100 : null, dia: r.dia && r.dia > hoje ? hoje : r.dia || '', recusa: r.recusa || '' };
  out.faltam = [!out.agencia && 'agência', !out.numero && 'número da conta', out.saldo === null && 'saldo', out.saldo !== null && !out.dia && 'data do saldo'].filter(Boolean);
  return out;
}

/** OFX: BRANCHID, ACCTID e o saldo contábil (LEDGERBAL). Cartão de crédito e poupança não são conta corrente. */
export function contaDoOFX(texto, hoje) {
  const tag = (b, n) => b.match(new RegExp(`<${n}>([^<\\r\\n]*)`, 'i'))?.[1].trim() || '';
  const bloco = n => texto.match(new RegExp(`<${n}>([\\s\\S]*?)(?:</${n}>|<(?:BANKTRANLIST|AVAILBAL|STMTTRN)>|$)`, 'i'))?.[1] || '';
  if (/<CCSTMTRS>|<CREDITCARDMSGSRSV1>/i.test(texto)) return fechar({ recusa: 'cartao' }, hoje);
  const de = bloco('BANKACCTFROM'), sal = bloco('LEDGERBAL');
  if (/SAVINGS/i.test(tag(de, 'ACCTTYPE'))) return fechar({ recusa: 'poupanca' }, hoje);
  const data = s => { const m = s.match(/^(\d{4})(\d{2})(\d{2})/); return m && m[1] > '1990' ? `${m[1]}-${m[2]}-${m[3]}` : ''; };
  const org = tag(texto, 'ORG');
  return fechar({ banco: qualBanco(N(org)) || BANCO_NUM[chaveNumero(tag(de, 'BANKID'))] || org, agencia: tag(de, 'BRANCHID'), numero: tag(de, 'ACCTID'),
    saldo: tag(sal, 'BALAMT') ? numeroLivre(tag(sal, 'BALAMT')) : NaN, dia: data(tag(sal, 'DTASOF')) || data(tag(texto, 'DTEND')) }, hoje);
}
const BANCO_NUM = { 1: 'Banco do Brasil', 33: 'Santander', 77: 'Inter', 102: 'XP', 104: 'Caixa', 208: 'BTG', 237: 'Bradesco', 260: 'Nubank', 290: 'PagBank', 323: 'Mercado Pago', 336: 'C6', 341: 'Itaú', 348: 'XP', 380: 'PicPay', 748: 'Sicredi', 756: 'Sicoob' };

const NUM = '(\\d[\\d.]*(?:\\s?-\\s?[\\dxX]{1,2})?)';
// nas cooperativas de crédito (Sicredi, Sicoob), o número da cooperativa é a agência
const RE_JUNTAS = new RegExp(`\\b(?:ag(?:encia|\\.)?|coop(?:erativa|\\.)?)\\s*(?:/|e)\\s*(?:conta(?: corrente)?|cc|c/c)\\s*:?\\s*${NUM}\\s*(?:/|\\||\\s)\\s*${NUM}`);
const RE_AG = new RegExp(`\\bag(?:encia)?\\b\\.?\\s*(?:n[o.]*\\s*)?[:\\-]?\\s*${NUM}`);
const RE_COOP = new RegExp(`\\bcoop(?:erativa)?\\b\\.?(?:\\s*/\\s*(?:agencia|ag\\.?|pa|ua))?\\s*(?:n[o.]*\\s*)?[:\\-]?\\s*${NUM}`);
const RE_CONTA = new RegExp(`(?:\\bconta(?: corrente| digital| pagamento| de pagamento)?|\\bc/c|\\bcc)\\s*(?:n[o.]*\\s*)?[:\\-]?\\s*${NUM}`);
const DINHEIRO = '(-?\\s?(?:r\\$)?\\s?-?\\s?\\d{1,3}(?:\\.?\\d{3})*,\\d{2})\\s?([dc]\\b)?';
const MOVIMENTO = /^\s*\d{2}[/.-]\d{2}([/.-]\d{2,4})?\b.*\d,\d{2}/; // linha com data e valor: é um lançamento, não o cabeçalho

/** Agência, conta e saldo impressos nas linhas de texto. Lançamentos ficam de fora: "Pagamento de conta 1234" não é o número da conta. */
export function contaDoTexto(linhas, hoje, lido = null) {
  const norm = linhas.map(l => N(l).replace(/[;\t|]+/g, ' | ')), uteis = norm.filter(l => !MOVIMENTO.test(l));
  // cabeçalho: até o primeiro lançamento
  const prim = norm.findIndex(l => MOVIMENTO.test(l)), topo = (prim > 0 ? norm.slice(0, prim) : uteis).slice(0, 25), tudo = topo.join('\n');
  if (/\bfatura\b/.test(tudo) && !/\bextrato\b/.test(tudo) || /pagamento minimo|limite total do cartao/.test(tudo)) return fechar({ recusa: 'cartao' }, hoje);
  let agencia = '', numero = '', coop = '';
  for (const [i, l] of topo.entries()) {
    const j = l.match(RE_JUNTAS);
    if (j) { agencia ||= j[1]; numero ||= j[2]; continue; }
    // rótulos numa linha e números na de baixo
    if (/\b(?:agencia|cooperativa)\b.*\bconta\b/.test(l) && !/\d/.test(l)) { const n = (topo[i + 1] || '').match(new RegExp(`^\\D*${NUM}\\s+(?:\\|\\s*)?${NUM}`)); if (n) { agencia ||= n[1]; numero ||= n[2]; } continue; }
    const s = l.replace(/\s*\|\s*/g, ' ').replace(/ {2,}/g, ' ');
    agencia ||= s.match(RE_AG)?.[1] || ''; numero ||= s.match(RE_CONTA)?.[1] || '';
    coop ||= s.match(RE_COOP)?.[1] || '';
  }
  agencia ||= coop; // se o extrato traz as duas, vale a que se chama agência
  // saldo: o do fim do período impresso; senão o da última linha do extrato; por último o disponível (sem limite do cheque especial)
  const impresso = re => { for (const l of uteis) { const m = l.match(new RegExp(`${re}[^\\d\\n]{0,45}?${DINHEIRO}`)); if (m && !/limite|cheque especial/.test(m[0])) { const v = numeroLivre(m[1]); if (Number.isFinite(v)) return m[2] === 'd' ? -Math.abs(v) : v; } } return NaN; };
  let saldo = impresso('\\bsaldo (?:final|atual|em conta|(?:disponivel )?no final)');
  if (!Number.isFinite(saldo) && lido?.saldoFinal != null) saldo = lido.saldoFinal;
  if (!Number.isFinite(saldo)) saldo = impresso('\\bsaldo(?: total)? (?:disponivel|da conta)');
  if (!Number.isFinite(saldo)) saldo = impresso('\\bsaldo\\b(?! (?:anterior|inicial|bloqueado|total|devedor))');
  // dia do saldo: o fim do período; senão o último lançamento
  const D = '\\d{2}[/.-]\\d{2}[/.-]\\d{4}';
  const ate = tudo.match(new RegExp(`${D}\\s*(?:a|ate|al|-)\\s*:?\\s*(${D})`))?.[1] || tudo.match(new RegExp(`\\bate:?\\s*(${D})`))?.[1];
  return fechar({ banco: qualBanco(topo.slice(0, 12).join(' ')) || lido?.banco || qualBanco(uteis.slice(-14).join(' ')), agencia, numero, saldo, dia: dataBR(ate || '') || lido?.ultimo || '' }, hoje);
}

/** CSV: agência e conta no cabeçalho do arquivo; o saldo, no cabeçalho ou na coluna Saldo da última linha. */
export function contaDoCSV(linhas, hoje) {
  const texto = linhas.map(l => l.join(' | ')), i = linhaCabecalho(linhas), cab = (linhas[i] || []).map(N), iS = cab.findIndex(c => /\bsaldo\b/.test(c));
  let lido = null;
  try {
    const mapa = adivinharMapa(linhas[i] || []), iD = mapa.data;
    const movs = converterLinhas(linhas.slice(i + 1), mapa).itens;
    const ultimo = movs.map(x => x.data).sort().at(-1) || '';
    let saldoFinal = null;
    if (iS >= 0 && iD >= 0) {
      // a coluna Saldo só vale quando fecha com os valores: é assim que se sabe qual linha é a última
      const itens = linhas.slice(i + 1).map(l => ({ l, m: converterLinhas([l], mapa).itens[0], saldo: numeroLivre(l[iS]) })).filter(x => x.m && dataLivre(x.l[iD]))
        .map(x => ({ valor: x.m.valor, saldo: Number.isFinite(x.saldo) ? x.saldo : null }));
      const c = conferir(itens);
      if (itens.length === 1 || (c.linhasOk && !c.quebras)) saldoFinal = c.saldoFinal;
    }
    lido = { saldoFinal, ultimo };
  } catch { /* sem tabela legível: vale só o que está impresso */ }
  return contaDoTexto(texto.filter((l, k) => k !== i || iS < 0 && !/\bdata\b/.test(cab.join(' '))), hoje, lido);
}
