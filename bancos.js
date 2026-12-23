// Cores dos bancos nos cartões e nas contas (sem DOM, testável no Node).
//
// Cada banco tem a cor principal (fundo) e a de destaque (canto do cartão, etiqueta da conta).
// O banco é reconhecido pelo nome do cartão ou da conta. Sem paleta: um dos tons do app, sempre o mesmo para o mesmo nome.

import { semAcento } from './format.js';

export const BANCOS = [
  { id: 'nu', nome: 'Nubank', re: /\bnu\b|nubank/, p: '#820AD1', s: '#4C0677' },
  { id: 'mp', nome: 'Mercado Pago', re: /mercado ?pago/, p: '#00BCFF', s: '#0A0080' },
  { id: 'xp', nome: 'XP', re: /\bxp\b/, p: '#000000', s: '#FFC709' },
  { id: 'si', nome: 'Sicredi', re: /sicredi/, p: '#3FA110', s: '#145A32' },
  { id: 'itau', nome: 'Itaú', re: /\bitau\b/, p: '#EC7000', s: '#003399' },
  { id: 'bb', nome: 'Banco do Brasil', re: /banco do brasil|\bbb\b/, p: '#FCFC30', s: '#465EFF' },
  { id: 'bradesco', nome: 'Bradesco', re: /bradesco/, p: '#CC092F', s: '#A6192E' },
  // "Caixa" sozinha pode ser o caixa de uma loja: só vale o banco por extenso, a sigla ou o nome puro
  { id: 'caixa', nome: 'Caixa', re: /caixa economica|caixa tem\b|\bcef\b|^(cartao |conta )?caixa( visa| elo| mastercard)?$/, p: '#0066A1', s: '#F39200' },
  { id: 'santander', nome: 'Santander', re: /santander/, p: '#EC0000', s: '#FFFFFF' },
  { id: 'btg', nome: 'BTG Pactual', re: /\bbtg\b/, p: '#001E62', s: '#0072CE' },
  { id: 'inter', nome: 'Inter', re: /\binter\b/, p: '#FF7A00', s: '#FFFFFF' },
  { id: 'c6', nome: 'C6 Bank', re: /\bc6\b/, p: '#1A1A1A', s: '#FFD100' },
  { id: 'picpay', nome: 'PicPay', re: /picpay/, p: '#21C25E', s: '#0B5C2E' }, // o #11C76F da paleta some sobre o #21C25E: verde-escuro no lugar
  { id: 'pagbank', nome: 'PagBank', re: /pagbank|pagseguro/, p: '#00A859', s: '#FFCC00' },
  { id: 'neon', nome: 'Neon', re: /\bneon\b/, p: '#01C4E0', s: '#161C3E' },
  { id: 'sicoob', nome: 'Sicoob', re: /sicoob/, p: '#003641', s: '#7DB61C' },
  { id: 'banrisul', nome: 'Banrisul', re: /banrisul/, p: '#005CA9', s: '#009FE3' },
  { id: 'brb', nome: 'BRB', re: /\bbrb\b/, p: '#003E7E', s: '#00AEEF' },
];

const luz = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contraste entre duas cores (1 a 21). Texto pequeno pede 4,5. */
export const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** Cor do texto sobre um fundo: branco; se não der para ler, a outra cor do banco; senão, quase preto. */
export const textoSobre = (fundo, outra) => ['#FFFFFF', outra, '#0B0B0B'].find(c => contraste(c, fundo) >= 4.5) || '#0B0B0B';

/** Banco pelo nome do cartão ou da conta; null quando não há paleta. */
export function bancoDe(nome) {
  const n = semAcento(String(nome || '')).toLowerCase().replace(/\s+/g, ' ').trim();
  return BANCOS.find(b => b.re.test(n)) || null;
}
/** Variáveis de cor do banco para o atributo style. */
export function estiloBanco(b) {
  const t = textoSobre(b.p, b.s), claro = t === '#FFFFFF';
  // valor do estorno: verde-claro em fundo escuro; em fundo claro ou médio, a cor do texto
  const est = claro && contraste('#C3F2A6', b.p) >= 4.5 ? '#C3F2A6' : t;
  return `--bk:${b.p};--bk-t:${t};--bk2:${b.s};--bk2-t:${textoSobre(b.s, b.p)};--bk-e:${est}`;
}
/** Tom do app (0 a 3) para quem não tem paleta: depende só do nome, então não muda de um mês para o outro. */
export const tomDe = nome => [...String(nome)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 4;
