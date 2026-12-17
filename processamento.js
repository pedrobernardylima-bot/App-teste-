// Transforma capturas pendentes em lançamentos.

import { interpretar } from './parser.js';
import { categorizar } from './categorias.js';
import { gerarId, moeda } from './format.js';

/** Monta um lançamento a partir do resultado do interpretador. */
/** Forma de pagamento: 'credito' | 'dinheiro' | null. Pelo texto do aviso; só para saídas. */
export const PAGAMENTOS = { credito: 'Cartão de crédito', dinheiro: 'Dinheiro' };
export function inferirPagamento(texto, tipo) {
  if (tipo !== 'saida') return null;
  const t = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\bdebito\b|\bpix\b|\bsaque\b|\bdinheiro\b|\btransferencia\b|\bted\b|\bboleto\b/.test(t)) return 'dinheiro';
  if (/\bcredito\b|\bcartao\b|apple pay|\bfatura\b|\bparcela/.test(t)) return 'credito';
  return null;
}

export function montarTransacao(r, prefs, capturaId, textoOriginal = '') {
  return {
    id: gerarId(),
    data: r.data,
    descricao: r.descricao,
    valor: r.tipo === 'saida' ? -Math.abs(r.valor) : Math.abs(r.valor),
    categoria: categorizar(r.descricao, r.tipo, prefs.regras || [], textoOriginal),
    conta: r.conta || '',
    pagamento: inferirPagamento(textoOriginal || r.descricao, r.tipo),
    origem: 'captura',
    captura_id: capturaId || null,
  };
}

/**
 * Procura lançamento capturado com mesmo valor e data, criado perto da hora da captura
 * (ex.: o mesmo Apple Pay chegou pelo Wallet e por SMS).
 */
function possivelDuplicado(t, captura, transacoes, horaCaptura) {
  const ts = new Date(captura.recebido_em).getTime();
  return transacoes.find(x =>
    x.origem === 'captura' && x.valor === t.valor && x.data === t.data &&
    Math.abs(horaCaptura(x) - ts) < 15 * 60 * 1000);
}

/**
 * Processa todas as capturas com status "pendente".
 * Confiança alta -> vira lançamento. Baixa ou possível duplicado -> "revisar". Não é transação -> "ignorada".
 * @returns {Promise<{lancadas:number, revisar:number, ignoradas:number}>}
 */
/** Capturas que a própria pessoa fez no app (texto colado). Foto ou print é tratado à parte. */
const ORIGENS_MANUAIS = new Set(['colado', 'manual']);

export async function processarPendentes(store, prefs, transacoes) {
  const res = { lancadas: 0, revisar: 0, ignoradas: 0 };
  const capturas = await store.listarCapturas();
  const pendentes = capturas.filter(c => c.status === 'pendente').reverse(); // mais antigas primeiro
  const conhecidas = [...transacoes];
  const recebidoPorId = new Map(capturas.map(c => [c.id, new Date(c.recebido_em).getTime()]));
  const horaCaptura = x => recebidoPorId.get(x.captura_id) ?? new Date(x.criado_em || 0).getTime();

  for (const c of pendentes) {
    // foto ou print: o próprio app liga a captura ao lançamento que a pessoa conferiu
    if (c.origem === 'foto') continue;
    // a captura por SMS, e-mail e Apple Pay (Atalhos do iPhone) foi desativada: o que ainda chegar fica guardado, sem lançar
    if (!ORIGENS_MANUAIS.has(c.origem)) {
      if (await store.atualizarCaptura(c.id, { status: 'ignorada', motivo: 'Captura por SMS, e-mail e Apple Pay desativada. Toque em "Lançar mesmo assim" se quiser.' }, 'pendente')) res.ignoradas++;
      continue;
    }
    if (c.origem === 'teste') {
      await store.atualizarCaptura(c.id, { status: 'ignorada', motivo: 'Teste de conexão: chegou certinho' }, 'pendente');
      continue;
    }
    const r = interpretar(c.texto, { recebidoEm: c.recebido_em, remetente: c.remetente || '' });
    if (r.ignorar) {
      if (await store.atualizarCaptura(c.id, { status: 'ignorada', motivo: r.motivo }, 'pendente')) res.ignoradas++;
      continue;
    }
    if (r.confianca !== 'alta') {
      if (await store.atualizarCaptura(c.id, { status: 'revisar', motivo: r.motivo || 'Confira os dados' }, 'pendente')) res.revisar++;
      continue;
    }
    const t = montarTransacao(r, prefs, c.id, c.texto);
    const dup = possivelDuplicado(t, c, conhecidas, horaCaptura);
    if (dup) {
      const motivo = `Possível repetição de "${dup.descricao}" (${moeda(dup.valor)})`;
      if (await store.atualizarCaptura(c.id, { status: 'revisar', motivo }, 'pendente')) res.revisar++;
      continue;
    }
    // Reserva a captura antes de lançar: se outro aparelho já pegou, não lança de novo.
    if (!(await store.atualizarCaptura(c.id, { status: 'lancada', transacao_id: t.id, motivo: null }, 'pendente'))) continue;
    try {
      await store.salvarTransacao(t);
      conhecidas.push({ ...t, criado_em: new Date().toISOString() });
      res.lancadas++;
    } catch (e) {
      await store.atualizarCaptura(c.id, { status: 'pendente', transacao_id: null }).catch(() => {});
      throw e;
    }
  }
  return res;
}
