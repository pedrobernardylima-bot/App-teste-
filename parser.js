// Interpreta o texto de um aviso de banco (SMS, e-mail, Apple Pay) e devolve um lançamento.
// Funciona no navegador e no Node (testes em parser.test.mjs).

import { parseValorBR, semAcento, isoLocal, arred } from './format.js';

const BANCOS = [
  ['nubank', 'Nubank'], ['nu pagamentos', 'Nubank'], ['itau', 'Itaú'], ['personnalite', 'Itaú'],
  ['inter', 'Inter'], ['c6', 'C6 Bank'], ['bradesco', 'Bradesco'], ['santander', 'Santander'],
  ['caixa', 'Caixa'], ['banco do brasil', 'Banco do Brasil'], ['bb', 'Banco do Brasil'],
  ['picpay', 'PicPay'], ['mercado pago', 'Mercado Pago'], ['neon', 'Neon'], ['next', 'Next'],
  ['sicoob', 'Sicoob'], ['sicredi', 'Sicredi'], ['btg', 'BTG'], ['will bank', 'Will Bank'],
  ['pagbank', 'PagBank'], ['pagseguro', 'PagBank'], ['original', 'Original'], ['apple pay', 'Apple Pay'],
].map(([k, nome]) => ({ re: new RegExp(`(^|[^a-z0-9])${k}([^a-z0-9]|$)`), nome }));

// Sempre ignorados: não são dinheiro que entrou ou saiu.
const IGNORAR_SEMPRE = [
  [/\b(recusad|negad|nao (foi )?autorizad|nao aprovad|nao realizad|bloquead|saldo insuficiente)/, 'Transação recusada ou bloqueada'],
  [/\b(codigo|token|senha) (de )?(seguranca|verificacao|acesso|confirmacao)\b/, 'Código de segurança'],
  [/\b(agendad|programad)/, 'Agendamento: ainda não aconteceu'],
  [/\bcancelad/, 'Transação cancelada'],
];
// Ignorados só quando o texto não descreve uma transação.
const IGNORAR_SEM_TRANSACAO = [
  [/\bfatura\b/, 'Aviso de fatura'],
  [/\blimite\b/, 'Aviso de limite'],
  [/\bsaldo\b/, 'Aviso de saldo'],
];

const ENTRADA = /\b(recebeu|recebid[ao]s?|recebimento|estorn\w*|reembols\w*|deposit\w*|salario|cashback|rendimento|creditad[ao]|caiu na sua conta|entrou na sua conta)/;
const SAIDA = /\b(compras?|comprou|pagamentos?|pagou|pag[ao]|enviad[ao]|enviou|transferiu|transferencia (realizada|efetuada|enviada|feita)|saque|sacou|debit\w*|pix (realizado|efetuado|feito)|assinatura|cobranc\w*|cobrad[ao])\b/;
// Pagar a fatura do cartão é mover dinheiro entre contas suas; as compras já foram lançadas.
const PAGAMENTO_FATURA = /\b(pagamento (da|de) (sua )?fatura|fatura (foi )?paga|pagamento recebido.{0,30}fatura)/;

const PALAVRA_FIM = '(?=\\s+(?:para o|para a|para seu|para sua|no cart|na cart|com o cart|com cart|cart[aã]o\\b|cartao\\b|final \\d|no valor|de R\\$|R\\$|em \\d|no dia|dia \\d|as \\d|às \\d|via |\\d{1,2}\\/\\d{1,2})|[.;,!]\\s|[.;,!]?\\s*$|\\n)';
const NOME = '((?:[^\\n.;,!]|[.,](?=\\S))+?)';
const PADROES_DESCRICAO = [
  new RegExp(`\\blocal:\\s*${NOME}${PALAVRA_FIM}`, 'i'),
  new RegExp(`\\bestabelecimento:?\\s*${NOME}${PALAVRA_FIM}`, 'i'),
  new RegExp(`\\b(?:aprovad[ao]|realizad[ao]|efetuad[ao]|feit[ao])\\s+(?:em|no|na)\\s+(?!\\d)(?!(?:seu|sua|conta|cart)\\b)${NOME}${PALAVRA_FIM}`, 'i'),
  new RegExp(`\\bem\\s+(?!\\d)(?!(?:seu|sua|sua conta|conta|cart\\S*|nome|instantes|breve)\\b)${NOME}${PALAVRA_FIM}`, 'i'),
  // Itaú: "... em 15/12 as 14:32 SUPERMERCADO X."
  /\b\d{1,2}[:h]\d{2}h?\s*[-–]?\s*([A-ZÀ-Ú0-9*][^\n;]*?)(?=[.;!]\s|[.;!]?\s*$|\n)/,
  new RegExp(`\\bpara\\s+(?!(?:o|a|seu|sua|o seu|a sua)\\s)(?!voc)${NOME}${PALAVRA_FIM}`, 'i'),
  // "recebeu ... de Fulano de Tal" (nome começa com maiúscula)
  new RegExp(`\\b(?:de|do|da)\\s+(?!R\\$)(?!\\d)([A-ZÀ-Ú](?:[^\\n.;,!]|[.,](?=\\S))+?)${PALAVRA_FIM}`),
  // Último recurso: o que vem logo depois do valor. "VALOR DE R$ 120,00 MERCADO BOM PRECO"
  /R\$\s*-?[\d.,]+\s+(?:em\s+|-\s*)?([A-ZÀ-Ú][^\n;]*?)(?=[.;!]\s|[.;!]?\s*$|\n)/,
];

const DESCRICAO_RUIM = /^(r\$|valor|compra|pix|cart[aã]o|seu|sua|voc[eê]|sua conta|conta|debito|cr[eé]dito|aprovad|final|hoje|ontem)\b/i;

function limparDescricao(s) {
  let d = String(s).replace(/\s+/g, ' ').trim()
    .replace(/^(?:o|a|os|as)\s+/i, '')
    .replace(/\s+(?:para o|no|na|com o|com)\s+cart.*$/i, '')
    .replace(/\s+(?:cart[aã]o|cartao)\b.*$/i, '')
    .replace(/\s+final\s+\d{3,4}\b.*$/i, '')
    .replace(/\s+(?:em|no dia|dia)\s+\d.*$/i, '')
    .replace(/[\s*\-–:]+$/, '')
    .trim();
  if (d.length > 60) d = d.slice(0, 60).trim() + '…';
  // TUDO MAIÚSCULO vira Primeira Maiúscula
  if (d.length > 3 && d === d.toUpperCase() && /[A-ZÀ-Ú]{3}/.test(d)) {
    d = d.toLowerCase().replace(/(^|[\s*/(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  }
  return d;
}

function acharValor(texto) {
  const re = /(?:R\$|BRL)\s*(-?\s*\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|-?\s*\d+(?:[.,]\d{1,2})?)/gi;
  let m;
  while ((m = re.exec(texto))) {
    const antes = semAcento(texto.slice(Math.max(0, m.index - 32), m.index));
    if (/(limite|saldo|disponivel|total da fatura)[^.]*$/.test(antes)) continue;
    const v = parseValorBR(m[1]);
    if (Number.isFinite(v) && v !== 0) return { valor: Math.abs(v), negativo: v < 0, indice: m.index };
  }
  return null;
}

function acharData(texto, recebido) {
  const m = texto.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (!m) return null;
  const d = +m[1], mes = +m[2];
  if (d < 1 || d > 31 || mes < 1 || mes > 12) return null;
  let ano = m[3] ? +m[3] : recebido.getFullYear();
  if (ano < 100) ano += 2000;
  let dt = new Date(ano, mes - 1, d);
  if (dt.getDate() !== d) return null;
  // "15/12" recebido em janeiro é do ano anterior
  if (!m[3] && dt - recebido > 2 * 864e5) dt = new Date(ano - 1, mes - 1, d);
  const dias = Math.abs(recebido - dt) / 864e5;
  return dias <= 45 ? isoLocal(dt) : null;
}

function acharBanco(norm, remetente) {
  for (const fonte of [semAcento(remetente), norm]) {
    if (!fonte) continue;
    for (const b of BANCOS) if (b.re.test(fonte)) return b.nome;
  }
  return '';
}

function descricaoPadrao(norm, tipo) {
  if (/\bpix\b/.test(norm)) return tipo === 'entrada' ? 'Pix recebido' : 'Pix enviado';
  if (/\b(transferencia|ted|doc)\b/.test(norm)) return tipo === 'entrada' ? 'Transferência recebida' : 'Transferência enviada';
  if (/\bsaque|sacou/.test(norm)) return 'Saque';
  if (/\bboleto\b/.test(norm)) return 'Pagamento de boleto';
  if (/\bestorn/.test(norm)) return 'Estorno';
  if (/\bsalario\b/.test(norm)) return 'Salário';
  return tipo === 'entrada' ? 'Entrada' : 'Compra';
}

/**
 * @param {string} texto  texto do SMS / e-mail / Apple Pay
 * @param {{recebidoEm?: string|Date, remetente?: string}} [ctx]
 * @returns {{ignorar:true, motivo:string} |
 *           {ignorar:false, confianca:'alta'|'baixa', motivo?:string, tipo:'entrada'|'saida',
 *            valor:number, descricao:string, data:string, conta:string}}
 */
export function interpretar(texto, ctx = {}) {
  const original = String(texto ?? '').slice(0, 2000);
  const norm = semAcento(original).replace(/\s+/g, ' ');
  const recebido = ctx.recebidoEm ? new Date(ctx.recebidoEm) : new Date();
  const dataPadrao = isoLocal(Number.isNaN(recebido.getTime()) ? new Date() : recebido);

  if (!norm.trim()) return { ignorar: true, motivo: 'Texto vazio' };
  for (const [re, motivo] of IGNORAR_SEMPRE) if (re.test(norm)) return { ignorar: true, motivo };
  if (PAGAMENTO_FATURA.test(norm)) return { ignorar: true, motivo: 'Pagamento de fatura (as compras já foram lançadas)' };

  const ehEntrada = ENTRADA.test(norm);
  const ehSaida = SAIDA.test(norm);
  if (!ehEntrada && !ehSaida) {
    for (const [re, motivo] of IGNORAR_SEM_TRANSACAO) if (re.test(norm)) return { ignorar: true, motivo };
  }

  const v = acharValor(original);
  if (!v) return { ignorar: true, motivo: 'Sem valor em R$: não dá para lançar' };

  let tipo, confianca = 'alta', motivo;
  if (ehEntrada) tipo = 'entrada';
  else if (ehSaida) tipo = 'saida';
  else { tipo = 'saida'; confianca = 'baixa'; motivo = 'Não sei se entrou ou saiu'; }

  let descricao = '';
  for (const re of PADROES_DESCRICAO) {
    const m = original.match(re);
    if (!m) continue;
    const d = limparDescricao(m[1]);
    if (d.length >= 2 && !DESCRICAO_RUIM.test(d) && !/^R\$/.test(d) && !/^\d+([.,]\d+)?$/.test(d)) { descricao = d; break; }
  }
  if (!descricao) descricao = descricaoPadrao(norm, tipo);

  const banco = acharBanco(norm, ctx.remetente);
  const final = norm.match(/\bfinal\s*:?\s*(\d{4})\b/);
  const conta = [banco, final ? `final ${final[1]}` : ''].filter(Boolean).join(' ');

  return {
    ignorar: false, confianca, ...(motivo ? { motivo } : {}), tipo,
    valor: arred(v.valor), descricao, data: acharData(original, recebido) || dataPadrao, conta,
  };
}

// ------------------------------------------------------------ foto ou print

/** Corrige trocas comuns do leitor de texto (OCR) antes de interpretar. */
export function limparOCR(texto) {
  return String(texto ?? '')
    .replace(/\r/g, '')
    .replace(/\bR\s?[S5$]\s?(?=-?\s?\d)/g, 'R$ ')     // "RS 45,90", "R5 45,90" → "R$ 45,90"
    .replace(/(\d)\s+,\s*(\d{2})\b/g, '$1,$2')        // "45 ,90" → "45,90"
    .replace(/(\d),\s+(\d{2})\b/g, '$1,$2')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const COMPROVANTE = /\b(cupom|nfc-?e|nota fiscal|cnpj|subtotal|valor a pagar|total a pagar|valor total|qtd|quantidade|itens?|troco|documento auxiliar|comprovante|recibo)\b/;
// do mais confiável para o menos: "valor a pagar" vence "total"
const ROTULOS_TOTAL = [
  /\b(valor|total) a pagar\b/, /\bvalor pago\b/, /\btotal pago\b/, /\bvalor total\b/, /\btotal (geral|r\$)\b/,
  /\bvalor da (compra|transferencia|transacao)\b/, /^\s*valor\b/, /\btotal\b/,
];
const NAO_TOTAL = /\b(subtotal|sub total|total de itens|qtd|quantidade|tributos|impostos|lei 12\.?741|desconto|troco|acrescimo)\b/;
const NUM_BR = /-?\d{1,3}(?:\.\d{3})+,\d{2}|-?\d+,\d{2}/g;
const LINHA_RUIM = /\b(cnpj|cpf|ie|im|cupom|nfc|nota|documento|auxiliar|extrato|consumidor|data|hora|emiss|rua|r\.|av\.?|avenida|rod\.?|cep|bairro|tel|fone|www|http|via|comprovante|recibo|protocolo|autentica|chave|serie|codigo|sat|pdv|caixa|operador|qtd|total|valor)\b|\d{2}[./]\d{3}[./]\d{3}/;

function linhas(texto) { return texto.split('\n').map(l => l.trim()).filter(Boolean); }

function valorDaLinha(l, prox) {
  const nums = (l.match(NUM_BR) || []).concat(!(l.match(NUM_BR)) && prox ? (prox.match(NUM_BR) || []) : []);
  const vals = nums.map(n => parseValorBR(n)).filter(v => Number.isFinite(v) && v > 0);
  return vals.length ? vals[vals.length - 1] : null; // o valor fica no fim da linha
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ROTULOS_RECEBEDOR = /^(para|destino|destinatario|favorecido|recebedor|quem recebeu|estabelecimento|beneficiario|pago a)\b\s*:?/;
const ROTULOS_PAGADOR = /^(de|origem|pagador|quem pagou|remetente)\b\s*:?/;
// rótulos que não são o nome: dentro do bloco "Destino" vêm "Nome", "CPF", "Instituição"…
const ROTULO_CAMPO = /^(nome|cpf|cnpj|institui\w*|banco|ag[eê]ncia|conta|chave|tipo|valor|data|id|autentica\w*|origem|destino)\b\s*:?\s*/i;

/** Nome no bloco de um comprovante: depois de "Para"/"Destino" (ou "De"/"Origem" quando é entrada). */
function nomeDoBloco(ls, rotulos) {
  for (let i = 0; i < ls.length; i++) {
    const n = semAcento(ls[i]);
    if (!rotulos.test(n)) continue;
    // "Para: Maria" na mesma linha
    const resto = ls[i].replace(/^[^:]*:\s*/, '');
    const candidatos = (resto !== ls[i] && resto ? [resto] : []).concat(ls.slice(i + 1, i + 6));
    for (const c of candidatos) {
      const semRot = /^nome\b\s*:?\s*/i.test(c) ? c.replace(/^nome\b\s*:?\s*/i, '') : c;
      if (!semRot || ROTULO_CAMPO.test(semRot) || ROTULO_CAMPO.test(semAcento(semRot))) continue;
      const letras = (semRot.match(/\p{L}/gu) || []).length;
      if (letras >= 3 && letras / semRot.length > 0.6 && !/\d{3}/.test(semRot)) return semRot.trim().slice(0, 40);
    }
  }
  return '';
}

/** Nome do estabelecimento: a primeira linha com cara de nome no topo do cupom. */
function nomeDoTopo(ls) {
  for (const l of ls.slice(0, 8)) {
    const n = semAcento(l);
    const letras = (l.match(/\p{L}/gu) || []).length;
    if (letras < 3 || letras / l.length < 0.5 || LINHA_RUIM.test(n) || /\d{4,}/.test(l)) continue;
    let d = l.replace(/[^\p{L}\p{N}&'. -]/gu, ' ').replace(/\s+/g, ' ').trim();
    d = d.replace(/\s+(ltda|eireli|me|epp|s\.?\s?a\.?)\.?$/i, '').trim();
    if (d.length > 40) d = d.slice(0, 40).trim();
    if (d === d.toUpperCase()) d = d.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
    if (d.length >= 3) return d;
  }
  return '';
}

/**
 * Interpreta o texto lido de uma foto (cupom, comprovante) ou de um print de notificação.
 * Sempre devolve algo para conferir: quem lança é a pessoa, no formulário.
 * @returns {{ok:boolean, tipo:'entrada'|'saida', valor:number|null, descricao:string, data:string, conta:string, fonte:'aviso'|'comprovante', motivo?:string}}
 */
export function interpretarImagem(textoBruto, ctx = {}) {
  const texto = limparOCR(textoBruto);
  const norm = semAcento(texto);
  const hoje = ctx.recebidoEm ? new Date(ctx.recebidoEm) : new Date();
  const dataPadrao = isoLocal(hoje);
  if (!texto) return { ok: false, motivo: 'Não consegui ler texto nesta imagem.', tipo: 'saida', valor: null, descricao: '', data: dataPadrao, conta: '', fonte: 'aviso' };

  const pareceComprovante = COMPROVANTE.test(norm);
  const aviso = interpretar(texto, ctx);
  if (!pareceComprovante && !aviso.ignorar) {
    return { ok: true, tipo: aviso.tipo, valor: aviso.valor, descricao: aviso.descricao, data: aviso.data, conta: aviso.conta, fonte: 'aviso', ...(aviso.confianca !== 'alta' ? { motivo: aviso.motivo } : {}) };
  }

  // cupom ou comprovante: procura a linha do total
  const ls = linhas(texto);
  const lsNorm = ls.map(l => semAcento(l));
  let valor = null;
  for (const rot of ROTULOS_TOTAL) {
    for (let i = 0; i < ls.length && valor === null; i++) {
      if (!rot.test(lsNorm[i]) || NAO_TOTAL.test(lsNorm[i])) continue;
      valor = valorDaLinha(ls[i], ls[i + 1]);
    }
    if (valor !== null) break;
  }
  if (valor === null && !aviso.ignorar) valor = aviso.valor;
  if (valor === null) {
    // último recurso: o maior valor com centavos (num cupom, o total é o maior número)
    const todos = (texto.match(NUM_BR) || []).map(n => parseValorBR(n)).filter(v => Number.isFinite(v) && v > 0 && v < 1e6);
    if (todos.length) valor = Math.max(...todos);
  }
  const entrada = /\b(recebid[ao]|recebeu|recebimento|deposito|credito em conta|estorno|reembolso)\b/.test(norm) && !/\b(pagamento|pago|compra)\b/.test(norm.slice(0, 80));
  // cupom fiscal: o nome da loja está no topo; comprovante de Pix/transferência: depois de "Para", "Destino"…
  const cupom = /\b(cnpj|cupom|nfc-?e|nota fiscal|documento auxiliar|sat)\b/.test(norm);
  let descricao = cupom ? nomeDoTopo(ls) : '';
  if (!descricao) descricao = nomeDoBloco(ls, entrada ? ROTULOS_PAGADOR : ROTULOS_RECEBEDOR);
  if (!descricao && !aviso.ignorar && aviso.descricao && !/^(pix|transferencia|compra|pagamento)/i.test(semAcento(aviso.descricao))) descricao = aviso.descricao;
  if (!descricao) descricao = nomeDoTopo(ls);
  if (!descricao) descricao = aviso.ignorar ? (entrada ? 'Entrada' : 'Compra') : aviso.descricao;
  let data = dataPadrao;
  const m = texto.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  const mt = norm.match(/\b(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s+(?:de\s+)?(\d{4})\b/);
  const partes = m ? [+m[1], +m[2], +m[3] < 100 ? 2000 + +m[3] : +m[3]] : mt ? [+mt[1], MESES_CURTOS.indexOf(mt[2]) + 1, +mt[3]] : null;
  if (partes) {
    const dt = new Date(partes[2], partes[1] - 1, partes[0]);
    if (dt.getDate() === partes[0] && dt.getMonth() === partes[1] - 1 && Math.abs(hoje - dt) / 864e5 <= 400) data = isoLocal(dt);
  }
  return {
    ok: valor !== null, tipo: entrada ? 'entrada' : 'saida', valor: valor === null ? null : arred(valor),
    descricao: limparDescricao(descricao), data, conta: aviso.ignorar ? acharBanco(norm, '') : aviso.conta, fonte: 'comprovante',
    ...(valor === null ? { motivo: 'Não achei o valor: digite no formulário.' } : {}),
  };
}
