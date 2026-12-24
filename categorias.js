import { semAcento } from './format.js';

/** Categorias de saída (gastos). */
export const CATEGORIAS_PADRAO = [
  'Alimentação', 'Mercado', 'Transporte', 'Moradia', 'Contas', 'Saúde', 'Lazer',
  'Compras', 'Assinaturas', 'Educação', 'Transferências', 'Investimentos', 'Outros',
];

/** Categorias que só aparecem quando o lançamento é uma entrada. */
export const CATEGORIAS_ENTRADA_PADRAO = ['Salário', 'Rendimentos', 'Décimo terceiro', 'Férias'];

/** Valem para os dois tipos: um Pix recebido é Transferências; um reembolso, Outros. */
export const CATEGORIAS_COMUNS = ['Transferências', 'Outros'];

/** Lista do seletor de categoria para o tipo do lançamento. */
export function categoriasDoTipo(prefs, tipo) {
  if (tipo !== 'entrada') return [...prefs.categorias];
  return [...new Set([...(prefs.categoriasEntrada || CATEGORIAS_ENTRADA_PADRAO), ...CATEGORIAS_COMUNS])];
}

/**
 * Preferências antigas tinham uma lista só, com "Salário" no meio dos gastos.
 * Cria a lista de entradas e tira dela os nomes que passaram para lá.
 */
export function migrarCategorias(prefs) {
  const saida = prefs.categorias?.length ? prefs.categorias : [...CATEGORIAS_PADRAO];
  if (Array.isArray(prefs.categoriasEntrada)) return { categorias: saida, categoriasEntrada: prefs.categoriasEntrada };
  const ent = [...CATEGORIAS_ENTRADA_PADRAO];
  return { categorias: saida.filter(c => !ent.includes(c)), categoriasEntrada: ent };
}

/** Termo (sem acento, minúsculo) contido na descrição -> categoria. Regras do usuário vêm antes. */
export const REGRAS_PADRAO = [
  ['ifood', 'Alimentação'], ['rappi', 'Alimentação'], ['restaurante', 'Alimentação'],
  ['lanchonete', 'Alimentação'], ['padaria', 'Alimentação'], ['pizzaria', 'Alimentação'],
  ['burger', 'Alimentação'], ['mcdonald', 'Alimentação'], ['starbucks', 'Alimentação'],
  ['cafe', 'Alimentação'], ['bar ', 'Alimentação'], ['ze delivery', 'Alimentação'],
  ['supermercado', 'Mercado'], ['superm.', 'Mercado'], ['mercado', 'Mercado'], ['atacad', 'Mercado'], ['assai', 'Mercado'],
  ['carrefour', 'Mercado'], ['pao de acucar', 'Mercado'], ['hortifruti', 'Mercado'], ['sacolao', 'Mercado'],
  ['uber', 'Transporte'], ['99 ', 'Transporte'], ['99app', 'Transporte'], ['posto', 'Transporte'],
  ['shell', 'Transporte'], ['ipiranga', 'Transporte'], ['petrobras', 'Transporte'], ['combustivel', 'Transporte'],
  ['estacionamento', 'Transporte'], ['sem parar', 'Transporte'], ['metro', 'Transporte'], ['onibus', 'Transporte'],
  ['aluguel', 'Moradia'], ['condominio', 'Moradia'],
  ['enel', 'Contas'], ['light', 'Contas'], ['cemig', 'Contas'], ['copel', 'Contas'], ['sabesp', 'Contas'],
  ['vivo', 'Contas'], ['claro', 'Contas'], ['tim ', 'Contas'], ['internet', 'Contas'], ['boleto', 'Contas'],
  ['farmacia', 'Saúde'], ['drogaria', 'Saúde'], ['droga raia', 'Saúde'], ['drogasil', 'Saúde'],
  ['pague menos', 'Saúde'], ['hospital', 'Saúde'], ['clinica', 'Saúde'], ['laboratorio', 'Saúde'],
  ['cinema', 'Lazer'], ['ingresso', 'Lazer'], ['steam', 'Lazer'], ['playstation', 'Lazer'],
  ['netflix', 'Assinaturas'], ['spotify', 'Assinaturas'], ['disney', 'Assinaturas'], ['hbo', 'Assinaturas'],
  ['max.com', 'Assinaturas'], ['prime video', 'Assinaturas'], ['youtube', 'Assinaturas'], ['apple.com', 'Assinaturas'],
  ['icloud', 'Assinaturas'], ['google', 'Assinaturas'], ['globoplay', 'Assinaturas'], ['academia', 'Assinaturas'],
  ['smartfit', 'Assinaturas'],
  ['amazon', 'Compras'], ['mercadolivre', 'Compras'], ['mercado livre', 'Compras'], ['shopee', 'Compras'],
  ['magalu', 'Compras'], ['magazine', 'Compras'], ['americanas', 'Compras'], ['shein', 'Compras'],
  ['aliexpress', 'Compras'], ['renner', 'Compras'], ['riachuelo', 'Compras'], ['c&a', 'Compras'],
  ['escola', 'Educação'], ['faculdade', 'Educação'], ['curso', 'Educação'], ['udemy', 'Educação'], ['livraria', 'Educação'],
  ['tesouro', 'Investimentos'], ['cdb', 'Investimentos'], ['corretora', 'Investimentos'],
].map(([termo, categoria]) => ({ termo, categoria }))
  .concat([
    // só para entradas: "juros" numa saída é tarifa, "férias" numa saída é viagem
    ['salario', 'Salário'], ['pagamento de salario', 'Salário'], ['folha', 'Salário'], ['proventos', 'Salário'],
    ['decimo terceiro', 'Décimo terceiro'], ['13o salario', 'Décimo terceiro'], ['13º salario', 'Décimo terceiro'],
    ['13 salario', 'Décimo terceiro'], ['gratificacao natalina', 'Décimo terceiro'],
    ['ferias', 'Férias'], ['terco de ferias', 'Férias'],
    ['rendimento', 'Rendimentos'], ['juros', 'Rendimentos'], ['dividendo', 'Rendimentos'], ['jcp', 'Rendimentos'],
  ].map(([termo, categoria]) => ({ termo, categoria, so: 'entrada' })))
  // termo mais longo primeiro: "mercado livre" vence "mercado", "decimo terceiro" vence "salario"
  .sort((a, b) => b.termo.length - a.termo.length);

/**
 * Escolhe a categoria de um lançamento.
 * @param {string} descricao
 * @param {'entrada'|'saida'} tipo
 * @param {{termo:string,categoria:string}[]} regrasUsuario
 * @param {string} [textoOriginal] texto completo da notificação, usado como segunda tentativa
 */
export function categorizar(descricao, tipo, regrasUsuario = [], textoOriginal = '') {
  const alvos = [semAcento(descricao) + ' ', semAcento(textoOriginal) + ' '];
  for (const alvo of alvos) {
    if (!alvo.trim()) continue;
    for (const r of regrasUsuario) {
      if (r.termo && alvo.includes(semAcento(r.termo))) return r.categoria;
    }
  }
  const d = alvos[0];
  for (const r of REGRAS_PADRAO) if ((!r.so || r.so === tipo) && d.includes(r.termo)) return r.categoria;
  const t = alvos[1];
  if (tipo === 'entrada') {
    // a descrição de uma entrada costuma ser só o nome de quem pagou; o texto do aviso diz o que é
    for (const r of REGRAS_PADRAO) if (r.so === 'entrada' && t.includes(r.termo)) return r.categoria;
  }
  if (/\b(pix|transferencia|ted|doc)\b/.test(t)) return 'Transferências';
  if (tipo === 'entrada' && /\bestorn|reembols|cashback/.test(t)) return 'Outros';
  return 'Outros';
}
