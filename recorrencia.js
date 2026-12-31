// Lançamentos que se repetem: compras parceladas e despesas/entradas de todo mês.
// Funções puras (sem tela), testadas em recorrencia.test.mjs.

import { gerarId, arred, moeda, mesAbrev } from './format.js';

/** Soma k meses a uma data AAAA-MM-DD, mantendo o dia (31/jan + 1 = 28 ou 29/fev). */
export function somarMesesData(iso, k) {
  const [a, m, d] = iso.split('-').map(Number);
  const alvo = new Date(a, m - 1 + k, 1);
  const ultimo = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
  const dia = Math.min(d, ultimo);
  return `${alvo.getFullYear()}-${String(alvo.getMonth() + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/**
 * Divide um total em n parcelas em centavos. A diferença de arredondamento vai na primeira,
 * como fazem os cartões: 100 em 3x = 33,34 + 33,33 + 33,33.
 */
export function dividirEmParcelas(total, n) {
  const centavos = Math.round(Math.abs(total) * 100);
  const base = Math.floor(centavos / n);
  const resto = centavos - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < resto ? 1 : 0)) / 100);
}

/**
 * Gera os lançamentos de uma série.
 * @param {object} base  lançamento de referência: data (1ª ocorrência), descricao, valor (com sinal), categoria, conta
 * @param {{modo:'parcelada'|'mensal', n:number, valorEhTotal?:boolean}} rep
 *   parcelada: valorEhTotal=true divide o valor pelas parcelas; false usa o valor em cada parcela.
 *   mensal: o valor se repete todo mês.
 * @returns {object[]} n lançamentos com serie_id, parcela (1..n), parcelas (n) e recorrencia
 */
export function gerarSerie(base, rep) {
  const n = Math.round(rep.n);
  if (!(n >= 2 && n <= 120)) throw new Error('Escolha de 2 a 120 repetições.');
  const sinal = base.valor < 0 ? -1 : 1;
  const valores = rep.modo === 'parcelada' && rep.valorEhTotal
    ? dividirEmParcelas(base.valor, n)
    : Array(n).fill(Math.abs(arred(base.valor)));
  const serie = gerarId();
  return valores.map((v, i) => ({
    ...base,
    id: gerarId(),
    data: somarMesesData(base.data, i),
    valor: arred(sinal * v),
    serie_id: serie,
    parcela: i + 1,
    parcelas: n,
    recorrencia: rep.modo,
  }));
}

/** "3/10" para parcelas; "3/12" também para repetições mensais. Vazio se não for série. */
export function rotuloParcela(t) {
  return t?.serie_id && t.parcela && t.parcelas ? `${t.parcela}/${t.parcelas}` : '';
}

/** Este lançamento e os próximos da série que ainda não aconteceram (depois de hoje), em ordem. */
export function estaEProximas(t, todas, hoje = '') {
  if (!t?.serie_id) return [t];
  return todas.filter(x => x.serie_id === t.serie_id && (x.id === t.id || ((x.parcela || 0) > (t.parcela || 0) && x.data > hoje)))
    .sort((a, b) => (a.parcela || 0) - (b.parcela || 0));
}

/** Todos os lançamentos da série, em ordem (ou só o próprio, se não for série). */
export function serieInteira(t, todas) {
  if (!t?.serie_id) return [t];
  return todas.filter(x => x.serie_id === t.serie_id).sort((a, b) => (a.parcela || 0) - (b.parcela || 0));
}

/** Lançamentos da série com data depois de hoje (ainda não aconteceram), em ordem. */
export function agendadasDaSerie(t, todas, hoje) {
  return serieInteira(t, todas).filter(x => x.data > hoje);
}

const mesCurto = iso => `${mesAbrev(Number(iso.slice(5, 7)))}/${iso.slice(0, 4)}`;

/** Frase de prévia para o formulário: "10 parcelas de R$ 120,00 (total R$ 1.200,00), de dez/2026 a set/2027". */
export function descreverSerie(serie) {
  if (!serie.length) return '';
  const n = serie.length;
  const tot = arred(serie.reduce((s, t) => s + Math.abs(t.valor), 0));
  const iguais = serie.every(t => t.valor === serie[n - 1].valor);
  const v = iguais ? moeda(Math.abs(serie[0].valor)) : `${moeda(Math.abs(serie[0].valor))} (1ª) e ${moeda(Math.abs(serie[n - 1].valor))}`;
  const nome = serie[0].recorrencia === 'parcelada' ? 'parcelas' : 'meses';
  return `${n} ${nome} de ${v} (total ${moeda(tot)}), de ${mesCurto(serie[0].data)} a ${mesCurto(serie[n - 1].data)}.`;
}
