import { semAcento } from './format.js';

export const CATEGORIAS_PADRAO = [
  'Alimentação', 'Mercado', 'Transporte', 'Moradia', 'Contas', 'Saúde', 'Lazer',
  'Compras', 'Assinaturas', 'Educação', 'Transferências', 'Salário', 'Investimentos', 'Outros',
];

/** Termo (sem acento, minúsculo) contido na descrição -> categoria. Regras do usuário vêm antes. */
export const REGRAS_PADRAO = [
  ['ifood', 'Alimentação'], ['rappi', 'Alimentação'], ['restaurante', 'Alimentação'],
  ['lanchonete', 'Alimentação'], ['padaria', 'Alimentação'], ['pizzaria', 'Alimentação'],
  ['burger', 'Alimentação'], ['mcdonald', 'Alimentação'], ['starbucks', 'Alimentação'],
  ['cafe', 'Alimentação'], ['bar ', 'Alimentação'], ['ze delivery', 'Alimentação'],
  ['supermercado', 'Mercado'], ['mercado', 'Mercado'], ['atacad', 'Mercado'], ['assai', 'Mercado'],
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
  ['salario', 'Salário'], ['pagamento de salario', 'Salário'], ['folha', 'Salário'],
  ['rendimento', 'Investimentos'], ['tesouro', 'Investimentos'], ['cdb', 'Investimentos'], ['corretora', 'Investimentos'],
].map(([termo, categoria]) => ({ termo, categoria }))
  // termo mais longo primeiro: "mercado livre" vence "mercado"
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
  for (const r of REGRAS_PADRAO) if (d.includes(r.termo)) return r.categoria;
  const t = alvos[1];
  if (/\b(pix|transferencia|ted|doc)\b/.test(t)) return 'Transferências';
  if (tipo === 'entrada' && /\bestorn|reembols|cashback/.test(t)) return 'Outros';
  return 'Outros';
}
