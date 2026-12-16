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
