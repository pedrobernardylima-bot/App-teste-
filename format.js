// Formatação pt-BR e utilitários pequenos. Todo número que aparece na tela passa por aqui.

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const NUM = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** R$ 1.234,56 / -R$ 1.234,56 (negativo sempre com sinal). */
export function moeda(v) {
  return BRL.format(arred(v)).replace(/ /g, ' ');
}

/** Com sinal também no positivo: +R$ 10,00 / -R$ 10,00. */
export function moedaSinal(v) {
  const r = arred(v);
  return (r > 0 ? '+' : '') + moeda(r);
}

/** Rótulo curto para eixo: "5 mil", "-1,2 mil", "800". */
export function compacto(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return NUM.format(v / 1e6) + ' mi';
  if (a >= 1e3) return NUM.format(v / 1e3) + ' mil';
  return NUM.format(Math.round(v));
}

export function numero(v, casas = 0) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas }).format(v);
}

export function arred(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

/**
 * Converte texto de valor brasileiro em número.
 * "1.234,56" -> 1234.56 · "45,9" -> 45.9 · "12.50" -> 12.5 · "1234" -> 1234
 */
export function parseValorBR(s) {
  if (s == null) return NaN;
  let t = String(s).replace(/[R$\sBRL ]/gi, '').trim();
  if (!t) return NaN;
  const neg = /^-|-$/.test(t);
  t = t.replace(/-/g, '');
  if (t.includes(',')) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (/\.\d{1,2}$/.test(t) && (t.match(/\./g) || []).length === 1) {
    // "12.50": ponto como decimal (formato de alguns Atalhos/Wallet)
  } else {
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

const pad = n => String(n).padStart(2, '0');

/** Data local (não UTC) em AAAA-MM-DD. */
export function isoLocal(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function hojeISO() { return isoLocal(new Date()); }

export function mesISO(d = new Date()) { return isoLocal(d).slice(0, 7); }

/** "2026-12" -> "dezembro de 2026" */
export function nomeMes(m) {
  const [a, mm] = m.split('-').map(Number);
  return `${MESES[mm - 1]} de ${a}`;
}

export function mesAbrev(mm) { return MESES[mm - 1].slice(0, 3); }

/** "2026-12-15" -> "15 dez" */
export function dataCurta(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${mesAbrev(m)}`;
}

/** "2026-12-15" -> "segunda, 15 de dezembro" (rótulo de grupo na lista). */
export function dataLonga(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  const dt = new Date(a, m - 1, d);
  const dia = dt.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  const hoje = hojeISO();
  const ontem = isoLocal(new Date(Date.now() - 864e5));
  if (iso === hoje) return `Hoje, ${d} de ${MESES[m - 1]}`;
  if (iso === ontem) return `Ontem, ${d} de ${MESES[m - 1]}`;
  return `${dia[0].toUpperCase()}${dia.slice(1)}, ${d} de ${MESES[m - 1]}`;
}

/** "há 5 min", "às 14:32", "15 dez, 14:32" */
export function momento(isoTs) {
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return '';
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (isoLocal(d) === hojeISO()) return `hoje, ${hm}`;
  return `${d.getDate()} ${mesAbrev(d.getMonth() + 1)}, ${hm}`;
}

export function diasNoMes(m) {
  const [a, mm] = m.split('-').map(Number);
  return new Date(a, mm, 0).getDate();
}

export function somarMes(m, delta) {
  const [a, mm] = m.split('-').map(Number);
  return mesISO(new Date(a, mm - 1 + delta, 1));
}

export function semAcento(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Escapa texto para HTML. Texto de SMS/e-mail vem de fora: sempre passa por aqui. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function gerarId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function gerarToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Máscara de valor enquanto a pessoa digita: põe os pontos de milhar e aceita uma vírgula
 * com até 2 casas. "1500" -> "1.500" · "1500,5" -> "1.500,5" · ",5" -> "0,5".
 */
export function mascararValor(texto) {
  const t = String(texto ?? '').replace(/[^\d,]/g, '');
  const temVirgula = t.includes(',');
  const [intBruto, ...resto] = t.split(',');
  let int = intBruto.replace(/^0+(?=\d)/, '').slice(0, 12);
  if (!int && temVirgula) int = '0';
  const dec = resto.join('').slice(0, 2);
  const intFmt = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return temVirgula ? `${intFmt},${dec}` : intFmt;
}

/** Valor pronto para o campo, sempre com centavos: 1234.5 -> "1.234,50". */
export function formatarValorCampo(n) {
  if (!Number.isFinite(n)) return '';
  const [i, d] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

/**
 * O lançamento combina com o que foi digitado na busca? Procura na descrição, categoria, conta e valor.
 * O valor vale escrito de qualquer jeito: 1000, 1.000, 1000,00, 1000.00, R$ 1.000,00 ou -1000.
 */
export function combinaBusca(t, busca) {
  const lisa = s => semAcento(s).replace(/\s+/g, ' ').trim();
  const q = lisa(busca);
  if (!q) return true;
  if (lisa(`${t.descricao || ''} ${t.categoria || ''} ${t.conta || ''} ${moeda(t.valor)}`).includes(q)) return true;
  let n = q.replace(/r\$|\s/g, '');
  if (/^-/.test(n) && t.valor >= 0 || /^\+/.test(n) && t.valor <= 0) return false;
  n = n.replace(/^[-+]/, '');
  if (!/^\d[\d.,]*$/.test(n)) return false;
  if (/^\d+\.\d{1,2}$/.test(n)) n = n.replace('.', ','); // 1000.5 e 1000.00: ponto decimal
  n = n.replace(/\./g, '');
  return Math.abs(arred(t.valor)).toFixed(2).replace('.', ',').startsWith(n);
}
