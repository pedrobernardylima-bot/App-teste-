// Importação de extratos: OFX (padrão dos bancos) e CSV (faturas e planilhas). Sem DOM, testável no Node.

import { semAcento } from './format.js';

/** Texto do arquivo: UTF-8 quando válido; senão Windows-1252, que é o que muitos bancos brasileiros usam. */
export function decodificar(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function ehOFX(texto) {
  return /<OFX>|OFXHEADER|<STMTTRN>/i.test(texto.slice(0, 4000)) || /<STMTTRN>/i.test(texto);
}

// ------------------------------------------------------------ OFX

const tag = (bloco, nome) => {
  // SGML (sem fechamento) e XML: <NOME>valor</NOME> ou <NOME>valor\n
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i'));
  return m ? desfazerEntidades(m[1].trim()) : '';
};
const desfazerEntidades = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

function dataOFX(s) {
  const m = String(s).match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

/**
 * Lê um extrato OFX.
 * @returns {{banco:string, conta:string, cartao:boolean, itens:{data, valor, descricao, fitid}[], ignorados:number}}
 */
export function lerOFX(texto) {
  const cartao = /<CCSTMTRS>|<CREDITCARDMSGSRSV1>/i.test(texto);
  const banco = tag(texto, 'ORG') || tag(texto, 'BANKID');
  const conta = tag(texto, 'ACCTID');
  const itens = [];
  let ignorados = 0;
  const blocos = texto.split(/<STMTTRN>/i).slice(1).map(b => b.split(/<\/STMTTRN>/i)[0]);
  for (const b of blocos) {
    const data = dataOFX(tag(b, 'DTPOSTED') || tag(b, 'DTUSER'));
    const valor = numeroLivre(tag(b, 'TRNAMT'));
    if (!data || !Number.isFinite(valor) || valor === 0) { ignorados++; continue; }
    const memo = tag(b, 'MEMO'), nome = tag(b, 'NAME');
    const descricao = limparDescricao(memo && nome && !memo.includes(nome) ? `${nome} ${memo}` : memo || nome || tag(b, 'TRNTYPE'));
    itens.push({ data, valor: Math.round(valor * 100) / 100, descricao, fitid: tag(b, 'FITID') });
  }
  return { banco, conta, cartao, itens, ignorados };
}

// ------------------------------------------------------------ CSV

/** Separador mais provável na primeira linha com conteúdo: ; , ou tab. */
export function separador(texto) {
  const linha = texto.split(/\r?\n/).find(l => l.trim()) || '';
  let melhor = ',', max = -1;
  for (const s of [';', ',', '\t']) {
    let n = 0, aspas = false;
    for (const c of linha) { if (c === '"') aspas = !aspas; else if (c === s && !aspas) n++; }
    if (n > max) { max = n; melhor = s; }
  }
  return melhor;
}

/** CSV em linhas de células (aspas, aspas duplas e quebras dentro de aspas). */
export function lerCSV(texto, sep = separador(texto)) {
  const linhas = [];
  let linha = [], cel = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') { if (texto[i + 1] === '"') { cel += '"'; i++; } else aspas = false; }
      else cel += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(cel.trim()); cel = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(cel.trim()); cel = '';
      if (linha.some(x => x !== '')) linhas.push(linha);
      linha = [];
    } else cel += c;
  }
  linha.push(cel.trim());
  if (linha.some(x => x !== '')) linhas.push(linha);
  return linhas;
}

/** Índice da linha de cabeçalho: a primeira, entre as 15 iniciais, que tem uma coluna de data e uma de valor. */
export function linhaCabecalho(linhas) {
  for (let i = 0; i < Math.min(15, linhas.length); i++) {
    const m = adivinharMapa(linhas[i]);
    if (m.data >= 0 && (m.valor >= 0 || m.entrada >= 0 || m.saida >= 0)) return i;
  }
  return 0;
}

const N = s => semAcento(String(s || '')).toLowerCase().trim();

/**
 * Colunas prováveis pelo nome do cabeçalho. -1 quando não achou.
 * inverter: valores positivos são gastos (faturas de cartão, como a do Nubank: date,title,amount).
 */
export function adivinharMapa(cab) {
  const h = cab.map(N);
  // a coluna de saldo nunca é o valor do lançamento
  const acha = (...res) => { for (const re of res) { const i = h.findIndex(x => !/\b(saldo|balance)\b/.test(x) && re.test(x)); if (i >= 0) return i; } return -1; };
  const data = acha(/^data( (do )?lancamento| da compra| mov)?$/, /^date$/, /\bdata\b/, /date/);
  const valor = acha(/^valor( \(r\$\))?( em r\$)?$/, /^amount$/, /^valor (da )?(transacao|compra|lancamento)/, /^valor\b(?!.*(usd|dolar|us\$))/, /amount|value/);
  const entrada = acha(/^(entradas?|creditos?)( \(r\$\))?$/);
  const saida = acha(/^(saidas?|debitos?)( \(r\$\))?$/);
  const descricao = acha(/^(descricao|historico|title|estabelecimento|lancamento|detalhe|memo)$/, /descri|histor|estabelec|title|lancamento|detalhe/);
  // fatura de cartão: compras vêm positivas (Nubank: date,title,amount; outros: estabelecimento, portador, parcela)
  const inverter = (h.includes('title') && h.includes('amount'))
    || (entrada < 0 && saida < 0 && h.some(x => /estabelecimento|portador|^cartao|final do cartao|parcela/.test(x)));
  const parcela = acha(/^(n(o|º|°|r)?\.? ?(de )?)?parcelas?$/, /parcela/, /^parc\b/, /installment/);
  return { data, descricao, valor, entrada, saida, inverter, parcela };
}

/** Assinatura do cabeçalho, para lembrar o mapeamento do mesmo banco da próxima vez. */
export const assinatura = cab => cab.map(N).join('|');

/** Número em formato brasileiro ou americano: 1.234,56 · 1,234.56 · -45,90 · (45,90) · 45,90 D · R$ 10. */
export function numeroLivre(s) {
  let t = String(s ?? '').replace(/R\$|BRL|\s| /gi, '');
  if (!t) return NaN;
  let neg = /^-|-$|^\(.*\)$/.test(t);
  if (/[Dd]$/.test(t)) { neg = true; t = t.slice(0, -1); } else if (/[Cc]$/.test(t)) t = t.slice(0, -1);
  t = t.replace(/[-+()]/g, '');
  const ultVirg = t.lastIndexOf(','), ultPonto = t.lastIndexOf('.');
  if (ultVirg >= 0 && ultPonto >= 0) {
    t = ultVirg > ultPonto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (ultVirg >= 0) {
    t = /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
  } else if (ultPonto >= 0 && !/\.\d{1,2}$/.test(t)) {
    t = t.replace(/\./g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  const n = Number(t);
  return neg ? -n : n;
}

/** Data em dd/mm/aaaa, dd/mm/aa, aaaa-mm-dd, dd-mm-aaaa ou dd.mm.aaaa. '' se não reconhecer. */
export function dataLivre(s) {
  const t = String(s ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return valida(m[1], m[2], m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/);
  if (m) return valida(m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]);
  return '';
}
function valida(a, m, d) {
  const mm = Number(m), dd = Number(d);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  return `${a}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export const limparDescricao = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 140);

/**
 * Linhas do CSV (sem o cabeçalho) em lançamentos.
 * @returns {{itens:{data, valor, descricao, linha:number}[], ignoradas:number}}
 */
export function converterLinhas(linhas, mapa) {
  const itens = [];
  let ignoradas = 0;
  linhas.forEach((l, i) => {
    const data = dataLivre(l[mapa.data]);
    let valor = NaN;
    if (mapa.valor >= 0) valor = numeroLivre(l[mapa.valor]);
    else {
      const e = mapa.entrada >= 0 ? numeroLivre(l[mapa.entrada]) : NaN, s = mapa.saida >= 0 ? numeroLivre(l[mapa.saida]) : NaN;
      if (Number.isFinite(e) && e) valor = Math.abs(e);
      else if (Number.isFinite(s) && s) valor = -Math.abs(s);
    }
    if (!data || !Number.isFinite(valor) || valor === 0) { ignoradas++; return; }
    if (mapa.inverter) valor = -valor;
    const descricao = limparDescricao(mapa.descricao >= 0 ? l[mapa.descricao] : '');
    // parcela: coluna própria, a descrição ou qualquer outra coluna com a palavra "parcela"
    const usadas = new Set([mapa.data, mapa.valor, mapa.entrada, mapa.saida]);
    const parc = (mapa.parcela >= 0 ? parcelaDaCelula(l[mapa.parcela]) : null) || detectarParcela(descricao)
      || l.map((c, j) => (usadas.has(j) || j === mapa.descricao ? null : detectarParcela(c, false))).find(Boolean) || null;
    itens.push({ data, valor: Math.round(valor * 100) / 100, descricao, linha: i, parc });
  });
  return { itens, ignoradas };
}

// ------------------------------------------------------------ chaves e duplicados

/** Pagamento da própria fatura: no extrato da conta ou na fatura do cartão. Vem desmarcado para não contar duas vezes. */
export function ehPagamentoFatura(descricao) {
  const d = N(descricao);
  return /pagamentos? (recebido|efetuado|de fatura|fatura)|pagamentos? validos?|pagto\.? recebido|pagto\.? (de )?fatura|pag(amento)? fat\b|fatura (do )?cart|^pagamento$|pagamento cartao|deb(ito)? aut(omatico)?.*(cartao|fatura)/.test(d);
}

/**
 * Linha que só informa o saldo da conta (saldo anterior, do dia, "S A L D O" do BB, "SDO"): não é entrada nem saída.
 * Rendimento do saldo e pagamento de saldo devedor são dinheiro de verdade e continuam.
 */
export function ehLinhaDeSaldo(descricao) {
  const d = N(descricao);
  if (/^s a l d o\b/.test(d)) return true;
  if (/saldo (devedor|rotativo|em atraso|parcelado|financiado)/.test(d)) return false;
  if (/^(saldo|sdo)\b/.test(d)) return true;
  return /\b(saldo|sdo) (anterior|do dia|final|inicial|atual|disponivel|em conta)\b/.test(d)
    && !/\b(rend\w*|juros|remunera\w*|iof|tarifa|pix|ted|doc|transf\w*|pag\w*|resgate|aplic\w*)\b/.test(d);
}

/** Reversão de um crédito de benefício ("Reversao Disponibilizacao De Valores"): anula o crédito de mesmo valor. */
export const ehReversaoDeCredito = descricao => /^(reversao|estorno|cancelamento)\b.*\b(disponibiliza\w*|credito|beneficio)\b/.test(N(descricao));

/** Boleto ou conta paga a um banco ou emissor de cartão: pode ser a fatura, mas a descrição sozinha não garante. */
export function pagoAoBanco(descricao) {
  const d = N(descricao);
  return /^(pagamento|pagto|pgto|pag|boleto|deb(ito)?)\b/.test(d) && !/\b(qr|pix|divida|emprestimos?|financiamento|consorcio|seguro|tarifa)\b/.test(d)
    && /\b(nu pagamentos|nubank|banco|itau|itaucard|bradesco|santander|mercado pago|c6 bank|picpay|pagseguro|pagbank|xp s\.?a|caixa economica|cartoes|bradescard|credicard)\b/.test(d);
}

/**
 * Chave estável de cada lançamento, para não importar duas vezes o mesmo extrato.
 * OFX: o identificador do banco (FITID). CSV: data, valor, descrição e a ordem entre iguais.
 */
export function chaves(itens, { conta }) {
  const vistos = new Map();
  return itens.map(it => {
    if (it.fitid) return `ofx|${N(conta)}|${it.fitid}|${it.data}|${it.valor}`;
    const base = `csv|${N(conta)}|${it.data}|${it.valor}|${N(it.descricao)}`;
    const n = (vistos.get(base) || 0) + 1;
    vistos.set(base, n);
    return `${base}|${n}`;
  });
}

/** UUID determinístico a partir de uma chave (SHA-256), no formato que o banco aceita. */
export async function uuidDe(chave) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** Já existe um lançamento com a mesma data e o mesmo valor (lançado à mão, por exemplo)? */
export function pareceRepetido(item, existentes) {
  return existentes.some(t => t.data === item.data && Math.abs(t.valor - item.valor) < 0.005);
}

/**
 * Parcela escrita na descrição: "Parcela 2/6", "PARC 03/10", "parc. 2 de 6", "Loja 02/12" (no fim).
 * @returns {{parcela:number, parcelas:number}|null}
 */
export function detectarParcela(descricao, aceitaNoFim = true) {
  const d = N(descricao);
  const ok = (a, b) => (a >= 1 && b >= 2 && b <= 72 && a <= b ? { parcela: a, parcelas: b } : null);
  let m = d.match(/\bparc(?:ela|elas|el)?\.?\s*(\d{1,2})\s*(?:\/|de|-)\s*(\d{1,2})\b/);
  if (m) return ok(Number(m[1]), Number(m[2]));
  m = d.match(/\b(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*(?:parcelas?|parc\.?)\b/);
  if (m) return ok(Number(m[1]), Number(m[2]));
  if (!aceitaNoFim) return null;
  // sem a palavra: só no fim e só "nn/nn" (evita confundir com datas como 05/12/2026)
  m = d.match(/(?:^|\s|-)(\d{1,2})\/(\d{1,2})$/);
  if (m) return ok(Number(m[1]), Number(m[2]));
  return null;
}

/**
 * Descrição sem a marca de parcela, para guardar a compra uma vez só:
 * "MAGALU - Parcela 2/6" → "MAGALU", "LOJA PARC 03/10" → "LOJA", "Loja 2 de 6 parcelas" → "Loja", "Loja 02/12" → "Loja".
 */
export function descBase(descricao) {
  let d = String(descricao || '');
  d = d.replace(/[\s\-–(]*\bparc(?:ela|elas|el)?\.?\s*\d{1,2}\s*(?:\/|de|-)\s*\d{1,2}\)?/i, ' ');
  d = d.replace(/[\s\-–(]*\b\d{1,2}\s*(?:\/|de)\s*\d{1,2}\s*(?:parcelas?|parc\.?)\)?/i, ' ');
  d = d.replace(/[\s\-–]+\d{1,2}\/\d{1,2}\s*$/, '');
  d = d.replace(/\s+/g, ' ').replace(/[\s\-–:;,.]+$/, '').trim();
  return d || String(descricao || '').trim();
}

/**
 * Identidade de cada compra parcelada do arquivo, igual em qualquer fatura que traga a mesma compra:
 * conta + loja (sem a marca de parcela) + valor da parcela + número de parcelas + ordem entre compras idênticas.
 * Devolve, por item, null (não é parcela) ou { serie, parcela(k) } com as chaves de texto (passe por uuidDe).
 */
export function chavesParcelas(itens, { conta }) {
  const vistos = new Map();
  return itens.map(it => {
    const p = it.parc;
    if (!p) return null;
    const base = `${N(conta)}|${N(descBase(it.descricao))}|${Math.round(Math.abs(it.valor) * 100)}|${p.parcelas}`;
    const n = (vistos.get(`${base}|${p.parcela}`) || 0) + 1;
    vistos.set(`${base}|${p.parcela}`, n);
    return { serie: `serie|${base}|${n}`, parcela: k => `parc|${base}|${k}|${n}` };
  });
}

/** Célula de uma coluna "Parcela": "2/6", "02 de 06", "Parcela 2/6", "2 de 6x". "Única", "-" ou vazio: não é parcelada. */
export function parcelaDaCelula(c) {
  const d = N(c);
  if (!d || /^(unica|a vista|-|0|1\/1|01\/01|nao)$/.test(d)) return null;
  const m = d.match(/^(?:parc(?:ela)?\.?\s*)?(\d{1,3})\s*(?:\/|de|-)\s*(\d{1,3})\s*x?$/);
  if (m) { const a = Number(m[1]), b = Number(m[2]); return a >= 1 && b >= 2 && a <= b ? { parcela: a, parcelas: b } : null; }
  return detectarParcela(c);
}

/** Mês em que a maior parte das linhas cai (empate: o mais recente). Sugestão para "em qual mês estas despesas entram". */
export function mesSugerido(datas) {
  const n = new Map();
  for (const d of datas) n.set(d.slice(0, 7), (n.get(d.slice(0, 7)) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] || null;
}

/** Leva a data para o mês escolhido mantendo o dia (31 vira o último dia em meses menores). */
export function fixarNoMes(iso, mes) {
  if (!mes || iso.slice(0, 7) === mes) return iso;
  const [a, m] = mes.split('-').map(Number);
  const ult = new Date(a, m, 0).getDate();
  return `${mes}-${String(Math.min(Number(iso.slice(8, 10)), ult)).padStart(2, '0')}`;
}
