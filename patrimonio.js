// Patrimônio e investimentos: contas, investimentos, bens e dívidas, com o valor de cada mês.
// Funções puras (sem tela), testadas em patrimonio.test.mjs.
//
// Item: { id, nome, grupo, classe, instituicao, valores: { 'AAAA-MM': número } }
// Investimentos também têm: aplicado e inicio (primeira aplicação), aportes: [{ data, valor }] (valor negativo = resgate),
// ref ('bruto' | 'liquido': o que o saldo informado representa), dias (dia em que cada saldo foi informado),
// imposto e indexador + taxa (o rendimento contratado). As contas com o CDI ficam em investidor.js.
// O valor de um mês é o informado naquele mês ou, se faltar, o último informado antes dele.

import { arred, somarMes, hojeISO } from './format.js';

export const GRUPOS = {
  investimento: { nome: 'Investimentos', item: 'Investimento' },
  conta: { nome: 'Contas e dinheiro', item: 'Conta' },
  bem: { nome: 'Bens', item: 'Bem' },
  divida: { nome: 'Dívidas', item: 'Dívida' },
};
export const ORDEM_GRUPOS = ['investimento', 'conta', 'bem', 'divida'];

export const CLASSES = {
  investimento: ['Reserva de emergência', 'Renda fixa', 'Tesouro Direto', 'Ações', 'Fundos imobiliários', 'Fundos', 'Previdência', 'Cripto', 'Exterior', 'Outros investimentos'],
  conta: ['Conta corrente', 'Poupança', 'Dinheiro'],
  bem: ['Imóvel', 'Veículo', 'Outros bens'],
  divida: ['Financiamento imobiliário', 'Financiamento de veículo', 'Empréstimo', 'Cartão de crédito', 'Outras dívidas'],
};

export const CLASSE_CORRENTE = 'Conta corrente';
/** Conta corrente: aparece na aba Conta Corrente e em Contas e dinheiro. É a única que pode ter saldo negativo (cheque especial). */
export const ehContaCorrente = i => i?.grupo === 'conta' && i.classe === CLASSE_CORRENTE;

export const CLASSE_RESERVA = 'Reserva de emergência';

/** Em quanto tempo o dinheiro de um investimento volta para a conta. */
export const LIQUIDEZ = {
  diaria: 'Diária (D+0)',
  d1: 'D+1',
  d2: 'D+2 a D+5',
  d30: 'Até 30 dias',
  mais30: 'Mais de 30 dias',
  vencimento: 'Só no vencimento',
};
/** Faixas para o resumo: o que dá para resgatar rápido e o que fica preso. */
export const FAIXAS_LIQUIDEZ = [
  { id: 'rapida', nome: 'Em até 1 dia', inclui: ['diaria', 'd1'] },
  { id: 'curta', nome: 'Em até 30 dias', inclui: ['d2', 'd30'] },
  { id: 'longa', nome: 'Mais de 30 dias', inclui: ['mais30', 'vencimento'] },
  { id: 'sem', nome: 'Liquidez não informada', inclui: [''] },
];
/** Sugestão de liquidez pela classe (a pessoa pode trocar). */
export function liquidezPadrao(classe) {
  return { 'Reserva de emergência': 'diaria', 'Tesouro Direto': 'd1', 'Ações': 'd2', 'Fundos imobiliários': 'd2', 'Exterior': 'd2',
    'Cripto': 'diaria', 'Fundos': 'd30', 'Previdência': 'mais30', 'Renda fixa': 'vencimento' }[classe] || '';
}
const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** O que o saldo informado representa. O bruto é a referência: o CDI também é bruto, e o imposto cai com o tempo. */
export const REFERENCIAS = { bruto: 'Bruto', liquido: 'Líquido' };
export const IMPOSTOS = {
  regressivo: 'Tabela regressiva: 22,5% a 15% (CDB, Tesouro)',
  isento: 'Isento (LCI, LCA, CRI, CRA)',
  r5: '5% (LCI ou LCA emitida com imposto)',
  nao: 'Não estimar (fundos, ações, FIIs, previdência)',
};
export const INDEXADORES = { cdi: '% do CDI', cdimais: 'CDI + (% ao ano)', selic: 'Selic +', pre: 'Prefixado (% ao ano)', ipca: 'IPCA +' };
/** Classes que oscilam: comparar com o CDI vale como referência, não como cobrança. */
export const RENDA_VARIAVEL = new Set(['Ações', 'Fundos imobiliários', 'Previdência', 'Cripto', 'Exterior', 'Outros investimentos']);

/** Imposto mais provável pela classe e pelo nome (a pessoa pode trocar). */
export function impostoPadrao(classe, nome = '') {
  if (RENDA_VARIAVEL.has(classe) || classe === 'Fundos') return 'nao';
  if (/\b(lci|lca|cri|cra|lig)\b|incentivad|isent/i.test(nome)) return 'isento';
  return 'regressivo';
}

/** Número de agência ou de conta: só dígitos, hífen e o X do verificador. */
export const numeroConta = s => String(s || '').toUpperCase().replace(/[^\dX-]/g, '').slice(0, 20);
const diasValidos = dias => Object.fromEntries(Object.entries(dias || {}).filter(([m, d]) => DATA.test(d || '') && d.startsWith(m)));
function extrasInvestimento(i) {
  const taxa = Number(i.taxa);
  const indexador = INDEXADORES[i.indexador] && Number.isFinite(taxa) && taxa >= 0 && taxa <= 1000 ? i.indexador : '';
  return {
    ref: REFERENCIAS[i.ref] ? i.ref : '',
    imposto: IMPOSTOS[i.imposto] ? i.imposto : '',
    indexador, taxa: indexador ? taxa : 0,
    aportes: (Array.isArray(i.aportes) ? i.aportes : [])
      .filter(a => a && DATA.test(a.data || '') && Number.isFinite(Number(a.valor)) && Number(a.valor) !== 0)
      .map(a => ({ data: a.data, valor: arred(Number(a.valor)), ...(/^\d{4}-\d{2}$/.test(a.somado || '') ? { somado: a.somado } : {}), ...destinoResgate(a) })).sort((a, b) => a.data.localeCompare(b.data)),
    dias: diasValidos(i.dias),
  };
}

/** Quanto entrou e saiu de um investimento até uma data (ou no total): a primeira aplicação, os aportes e os resgates. */
export function movimentosItem(item, ate = '9999') {
  let aplicado = item.aplicado || 0, resgatado = 0;
  for (const a of item.aportes || []) if (a.data <= ate) { if (a.valor > 0) aplicado += a.valor; else resgatado -= a.valor; }
  return { aplicado: arred(aplicado), resgatado: arred(resgatado) };
}

/** Dia a que o saldo do mês se refere: o dia em que foi informado ou, sem registro, o último dia do mês (no máximo hoje). */
export function diaDoSaldo(item, mesRef, hoje = null) {
  if (item.desde?.[mesRef]) return item.desde[mesRef]; // mês aberto por um pagamento: o saldo do banco é de antes
  if (item.dias?.[mesRef]) return item.dias[mesRef];
  const [a, m] = mesRef.split('-').map(Number);
  const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return hoje && hoje < fim ? hoje : fim;
}

/** Conta que recebeu um resgate: { para: nome, paraId }, ou nada. */
export const destinoResgate = a => (Number(a?.valor) < 0 && a.paraId ? { para: String(a.para || '').slice(0, 80), paraId: String(a.paraId) } : {});

/** Resgates que o app somou ao saldo de uma conta: { de: id do investimento, data, valor, mes, criado, diaAntes }. Permitem desfazer. */
const creditosValidos = l => (Array.isArray(l) ? l : []).filter(c => c && c.de && DATA.test(c.data || '') && Number(c.valor) > 0 && /^\d{4}-\d{2}$/.test(c.mes || ''))
  .map(c => ({ de: String(c.de), data: c.data, valor: arred(Number(c.valor)), mes: c.mes, criado: !!c.criado, diaAntes: DATA.test(c.diaAntes || '') ? c.diaAntes : '' }));

/**
 * Pagamentos e recebimentos do app já somados ao saldo de uma conta: { ref, tx, data, valor (com sinal), mes, criado }.
 * O dia do saldo não muda: ele continua sendo o do banco, e os outros lançamentos depois dele seguem no saldo estimado.
 */
const pagosValidos = l => (Array.isArray(l) ? l : []).filter(c => c && c.ref && DATA.test(c.data || '') && Number(c.valor) && /^\d{4}-\d{2}$/.test(c.mes || ''))
  .map(c => ({ ref: String(c.ref), tx: String(c.tx || ''), data: c.data, valor: arred(Number(c.valor)), mes: c.mes, criado: !!c.criado }));
const desdeValidos = d => Object.fromEntries(Object.entries(d && typeof d === 'object' ? d : {}).filter(([m, v]) => /^\d{4}-\d{2}$/.test(m) && DATA.test(v || '')));

/** O que se recebeu num investimento vencido: { valor, para, paraId } (para = nome da conta ou do investimento que recebeu). */
function finalValido(f) {
  const valor = Number(f?.valor);
  if (!f || f.valor === null || !Number.isFinite(valor) || valor < 0) return null;
  return { valor: arred(valor), para: String(f.para || '').slice(0, 80), paraId: String(f.paraId || '') };
}

/** Patrimônio vazio / normaliza o que veio das preferências. */
export function normalizarPatrimonio(p) {
  const itens = Array.isArray(p?.itens) ? p.itens.filter(i => i && i.id && GRUPOS[i.grupo]).map(i => ({
    id: String(i.id), nome: String(i.nome || ''), grupo: i.grupo,
    classe: CLASSES[i.grupo].includes(i.classe) ? i.classe : CLASSES[i.grupo].at(-1),
    instituicao: String(i.instituicao || ''),
    // só investimentos têm liquidez e datas
    liquidez: i.grupo === 'investimento' && LIQUIDEZ[i.liquidez] ? i.liquidez : '',
    inicio: i.grupo === 'investimento' && DATA.test(i.inicio || '') ? i.inicio : '',
    fim: i.grupo === 'investimento' && DATA.test(i.fim || '') && !(DATA.test(i.inicio || '') && i.fim < i.inicio) ? i.fim : '',
    // quanto foi aplicado no início (0 = não informado)
    aplicado: i.grupo === 'investimento' && Number.isFinite(Number(i.aplicado)) && Number(i.aplicado) > 0 ? arred(Number(i.aplicado)) : 0,
    ...(i.grupo === 'investimento' ? extrasInvestimento(i) : {}),
    ...(i.grupo === 'investimento' && DATA.test(i.fim || '') && finalValido(i.final) ? { final: finalValido(i.final) } : {}),
    ...(i.grupo === 'conta' && creditosValidos(i.creditos).length ? { creditos: creditosValidos(i.creditos) } : {}),
    ...(i.grupo === 'conta' && pagosValidos(i.pagos).length ? { pagos: pagosValidos(i.pagos) } : {}),
    ...(i.grupo === 'conta' && Object.keys(desdeValidos(i.desde)).length ? { desde: desdeValidos(i.desde) } : {}),
    ...(ehContaCorrente(i) ? { dias: diasValidos(i.dias), agencia: numeroConta(i.agencia), numero: numeroConta(i.numero) } : {}),
    valores: Object.fromEntries(Object.entries(i.valores || {})
      .filter(([m, v]) => /^\d{4}-\d{2}$/.test(m) && Number.isFinite(Number(v)) && (Number(v) >= 0 || ehContaCorrente(i)))
      .map(([m, v]) => [m, arred(Number(v))])),
  })) : [];
  const metaMeses = [3, 6, 12].includes(Number(p?.metaMeses)) ? Number(p.metaMeses) : 6;
  return { itens, metaMeses };
}

/** Investimento já vencido (desde o dia seguinte ao vencimento), visto do mês do vencimento em diante. Antes dele, continua contando. */
export const vencidoEm = (item, m, hoje = hojeISO()) => item.grupo === 'investimento' && !!item.fim && item.fim < hoje && m >= item.fim.slice(0, 7);

/**
 * Valor do item no mês: { valor, mesRef } (mesRef < m quando repetido do último informado) ou null se ainda não existia
 * ou se já venceu (fica só no histórico). Todos os totais passam por aqui.
 */
export const valorNoMes = (item, m, hoje) => (item.fim && vencidoEm(item, m, hoje) ? null : ultimoValor(item, m));

/** Último valor informado até o mês, mesmo de investimento vencido. */
export function ultimoValor(item, m) {
  let ref = null;
  for (const k of Object.keys(item.valores)) if (k <= m && (!ref || k > ref)) ref = k;
  return ref ? { valor: item.valores[ref], mesRef: ref } : null;
}

/** Primeiro mês com algum valor informado. */
export function primeiroMes(itens) {
  let p = null;
  for (const i of itens) for (const k of Object.keys(i.valores)) if (!p || k < p) p = k;
  return p;
}

/**
 * Fotografia do mês.
 * @returns {{linhas:{item, valor, mesRef, repetido}[], grupos:Object<string, number>, ativos:number, dividas:number, liquido:number, nRepetidos:number, temDados:boolean}}
 */
export function resumoMes(itens, m) {
  const grupos = { investimento: 0, conta: 0, bem: 0, divida: 0 };
  const linhas = [];
  for (const item of itens) {
    const v = valorNoMes(item, m);
    if (!v) continue;
    linhas.push({ item, valor: v.valor, mesRef: v.mesRef, repetido: v.mesRef !== m });
    grupos[item.grupo] = arred(grupos[item.grupo] + v.valor);
  }
  const ativos = arred(grupos.investimento + grupos.conta + grupos.bem);
  return {
    linhas, grupos, ativos, dividas: grupos.divida, liquido: arred(ativos - grupos.divida),
    nRepetidos: linhas.filter(l => l.repetido && l.valor > 0).length, temDados: linhas.length > 0,
  };
}

/** Patrimônio líquido mês a mês, do primeiro mês com dados (no máximo n meses) até m. */
export function evolucao(itens, m, n = 12) {
  const ini = primeiroMes(itens);
  if (!ini || ini > m) return [];
  const out = [];
  for (let k = m, i = 0; k >= ini && i < n; k = somarMes(k, -1), i++) {
    const r = resumoMes(itens, k);
    out.unshift({ m: k, liquido: r.liquido, investido: r.grupos.investimento, dividas: r.dividas });
  }
  return out;
}

/** Investimentos do mês por classe, do maior para o menor, com a fatia de cada um. */
export function alocacao(itens, m) {
  const por = new Map();
  for (const item of itens) {
    if (item.grupo !== 'investimento') continue;
    const v = valorNoMes(item, m);
    if (v?.valor > 0) por.set(item.classe, arred((por.get(item.classe) || 0) + v.valor));
  }
  const total = arred([...por.values()].reduce((s, v) => s + v, 0));
  return [...por].map(([classe, valor]) => ({ classe, valor, pct: total ? valor / total : 0 }))
    .sort((a, b) => b.valor - a.valor);
}

/**
 * Rendimento estimado dos investimentos no mês: o quanto o saldo mudou menos o dinheiro que entrou e saiu.
 * aportes: saídas da categoria Investimentos (dinheiro aplicado); resgates: entradas dessa categoria.
 * Só dá para calcular quando o mês e o anterior têm valor informado (não repetido) em ao menos um investimento.
 */
export function rendimentoEstimado(itens, m, aportes, resgates) {
  const ant = somarMes(m, -1);
  // o que venceu neste mês sai dos dois lados: a saída do dinheiro não é prejuízo
  const inv = itens.filter(i => i.grupo === 'investimento' && !vencidoEm(i, m));
  const atualizados = inv.filter(i => i.valores[m] !== undefined);
  if (!atualizados.length) return null;
  const tot = k => arred(inv.reduce((s, i) => s + (valorNoMes(i, k)?.valor || 0), 0));
  const antes = tot(ant), agora = tot(m);
  if (!antes) return null;
  const rend = arred(agora - antes - aportes + resgates);
  return { antes, agora, rend, pct: rend / antes };
}

/** Ganho de um investimento desde a aplicação: { aplicado, ganho, pct } ou null se não informado. */
export function ganhoDesdeAplicacao(item, valor, mesRef = null, hoje = null) {
  if (item.grupo !== 'investimento' || !(item.aplicado > 0) || !Number.isFinite(valor)) return null;
  const { aplicado, resgatado } = movimentosItem(item, mesRef ? diaDoSaldo(item, mesRef, hoje) : undefined);
  const ganho = arred(valor + resgatado - aplicado);
  const pct = ganho / aplicado;
  return { aplicado, ganho, pct, mensal: mesRef ? rentabilidadeMensal(item, valor, mesRef, hoje) : null };
}

const DIAS_MES = 365.25 / 12;

/**
 * Rentabilidade média ao mês (juros compostos) desde o início até a data do valor informado.
 * Início: a data de início, ou o 1º dia do primeiro mês com valor. Fim: o último dia de mesRef (no máximo hoje).
 * null quando não dá para calcular ou o período tem menos de 15 dias (a taxa ficaria distorcida).
 */
export function rentabilidadeMensal(item, valor, mesRef, hoje) {
  if (!(item.aplicado > 0) || !(valor > 0)) return null;
  const primeiro = Object.keys(item.valores).sort()[0];
  const inicio = item.inicio || (primeiro ? `${primeiro}-01` : '');
  if (!inicio) return null;
  const fim = new Date(`${diaDoSaldo(item, mesRef, hoje)}T00:00:00Z`);
  const dias = (fim - new Date(`${inicio}T00:00:00Z`)) / 864e5;
  if (!(dias >= 15)) return null;
  // com aportes ou resgates: a taxa que leva cada valor, da sua data, até o saldo de hoje
  const movs = (item.aportes || []).map(x => [(fim - new Date(`${x.data}T00:00:00Z`)) / 864e5, x.valor]).filter(([d]) => d >= 0 && d <= dias);
  if (movs.length) {
    const final = t => item.aplicado * (1 + t) ** (dias / DIAS_MES) + movs.reduce((s, [d, v]) => s + v * (1 + t) ** (d / DIAS_MES), 0);
    let lo = -0.99, hi = 1;
    for (let i = 0; i < 60; i++) { const t = (lo + hi) / 2; if (final(t) < valor) lo = t; else hi = t; }
    return (lo + hi) / 2;
  }
  return Math.pow(valor / item.aplicado, DIAS_MES / dias) - 1;
}

/**
 * Soma dos investimentos com valor inicial informado, no mês: quanto foi aplicado, quanto vale e o ganho.
 * Itens zerados (resgatados ou vencidos) ficam de fora: o ganho deles já não está na carteira.
 */
export function resumoAplicado(itens, m) {
  let aplicado = 0, resgatado = 0, atual = 0, n = 0;
  for (const i of itens) {
    if (i.grupo !== 'investimento' || !(i.aplicado > 0)) continue;
    const v = valorNoMes(i, m);
    if (!v || v.valor <= 0) continue;
    const mov = movimentosItem(i, diaDoSaldo(i, v.mesRef));
    aplicado += mov.aplicado; resgatado += mov.resgatado; atual += v.valor; n++;
  }
  if (!n) return null;
  aplicado = arred(aplicado); atual = arred(atual);
  const ganho = arred(atual + resgatado - aplicado);
  return { aplicado, atual, ganho, pct: ganho / aplicado, n };
}

/** Grava o valor do mês num item (devolve um item novo); dia = quando o saldo foi consultado. */
export function definirValor(item, m, valor, dia = null) {
  const novo = { ...item, valores: { ...item.valores, [m]: arred(ehContaCorrente(item) ? valor : Math.max(0, valor)) } };
  if (dia && (item.grupo === 'investimento' || ehContaCorrente(item))) {
    novo.dias = { ...item.dias };
    if (dia.startsWith(m)) novo.dias[m] = dia; else delete novo.dias[m];
  }
  // saldo novo, informado pela pessoa: já inclui os aportes, então nenhum fica marcado como somado pelo app
  if (item.aportes) novo.aportes = item.aportes.map(a => ({ data: a.data, valor: a.valor, ...destinoResgate(a) }));
  if (item.creditos) novo.creditos = item.creditos.filter(c => c.mes !== m);
  if (item.pagos) novo.pagos = item.pagos.filter(c => c.mes !== m);
  if (item.desde) { novo.desde = { ...item.desde }; delete novo.desde[m]; }
  return novo;
}

/** Reserva: quanto há na classe "Reserva de emergência" e quantos meses de gastos ela cobre. */
export function reserva(itens, m, gastoMensal, metaMeses) {
  const valor = arred(itens.filter(i => i.grupo === 'investimento' && i.classe === CLASSE_RESERVA)
    .reduce((s, i) => s + (valorNoMes(i, m)?.valor || 0), 0));
  const meta = arred(gastoMensal * metaMeses);
  return { valor, meta, meses: gastoMensal > 0 ? valor / gastoMensal : null, falta: arred(Math.max(0, meta - valor)) };
}

/** Investimentos do mês por faixa de liquidez (só faixas com valor). */
export function resumoLiquidez(itens, m) {
  const tot = new Map();
  for (const item of itens) {
    if (item.grupo !== 'investimento') continue;
    const v = valorNoMes(item, m)?.valor || 0;
    if (v <= 0) continue;
    const f = FAIXAS_LIQUIDEZ.find(x => x.inclui.includes(item.liquidez || '')) || FAIXAS_LIQUIDEZ.at(-1);
    tot.set(f.id, arred((tot.get(f.id) || 0) + v));
  }
  const total = arred([...tot.values()].reduce((a, b) => a + b, 0));
  return FAIXAS_LIQUIDEZ.filter(f => tot.get(f.id)).map(f => ({ ...f, valor: tot.get(f.id), pct: total ? tot.get(f.id) / total : 0 }));
}

/**
 * Investimentos que vencem de hoje até `dias` depois. Os já vencidos estão em arquivados().
 * @returns {{item, valor, fim, dias:number}[]} do mais próximo para o mais distante
 */
export function vencimentos(itens, hoje, dias = 180, m = hoje.slice(0, 7)) {
  return itens.filter(i => i.grupo === 'investimento' && i.fim)
    .map(i => ({ item: i, valor: valorNoMes(i, m, hoje)?.valor || 0, fim: i.fim, dias: (Date.parse(i.fim) - Date.parse(hoje)) / 864e5 }))
    .filter(x => x.valor > 0 && x.dias <= dias)
    .sort((a, b) => a.dias - b.dias);
}

/**
 * Histórico: investimentos já vencidos no mês visto, do mais recente ao mais antigo.
 * ultimo = último saldo acima de zero; pendente = ainda tem saldo no app e falta dizer quanto rendeu e para onde foi.
 */
export function arquivados(itens, m, hoje = hojeISO()) {
  return itens.filter(i => vencidoEm(i, m, hoje)).map(item => {
    const mesRef = Object.keys(item.valores).filter(k => item.valores[k] > 0).sort().at(-1);
    return { item, ultimo: mesRef ? { valor: item.valores[mesRef], mesRef } : null, final: item.final || null, ...ganhoFinal(item),
      pendente: !item.final && ultimoValor(item, '9999-12')?.valor > 0 };
  }).sort((a, b) => b.item.fim.localeCompare(a.item.fim) || a.item.nome.localeCompare(b.item.nome, 'pt-BR'));
}

/** Ganho do investimento vencido, com o valor recebido: { aplicado, ganho, pct } (ganho null sem valor final ou inicial). */
export function ganhoFinal(item, valor = item.final?.valor) {
  if (!(item.aplicado > 0)) return { aplicado: 0, ganho: null, pct: null };
  const { aplicado, resgatado } = movimentosItem(item, item.fim);
  if (!Number.isFinite(valor)) return { aplicado, ganho: null, pct: null };
  const ganho = arred(valor + resgatado - aplicado);
  return { aplicado, ganho, pct: ganho / aplicado };
}

/**
 * O que acontece com o saldo de quem recebe o dinheiro de um investimento vencido em `fim`:
 * { saldo, dia, mesRef, somar, trava, aporte }. somar = sugestão: só quando o saldo informado é de antes do vencimento.
 * trava = por que o app não mexe no investimento escolhido ('comecou' depois, 'semInicio', 'registrado'); aporte = registrar como aporte.
 */
export function saldoDestino(dest, valor, fim, hoje = hojeISO()) {
  const v = valorNoMes(dest, hoje.slice(0, 7), hoje), dia = v ? dest.desde?.[v.mesRef] || dest.dias?.[v.mesRef] || '' : '';
  const base = { saldo: v?.valor || 0, dia, mesRef: v?.mesRef || '', trava: '', aporte: false,
    somar: !v || (dia ? dia < fim : v.mesRef <= fim.slice(0, 7)) };
  if (dest.grupo !== 'investimento') return base;
  if (!(dest.aplicado > 0 && dest.inicio)) return { ...base, somar: false, trava: 'semInicio' };
  if (dest.inicio >= fim) return { ...base, somar: false, trava: 'comecou' };
  if ((dest.aportes || []).some(a => Math.abs(a.valor - valor) < 0.005 && Math.abs(Date.parse(a.data) - Date.parse(fim)) <= 10 * 864e5)) return { ...base, somar: false, trava: 'registrado' };
  return { ...base, aporte: true };
}

// o dinheiro que chegou entra no saldo mais novo da conta: no mês dele, ou no mês em que chegou, se for depois
const mesDoCredito = (s, data) => (s.mesRef > data.slice(0, 7) ? s.mesRef : data.slice(0, 7));
function somarNoSaldo(d, valor, data, s) {
  const mes = mesDoCredito(s, data), dia = s.dia > data ? s.dia : data;
  const novo = definirValor(d, mes, s.saldo + valor, dia.startsWith(mes) ? dia : null);
  if (d.pagos) novo.pagos = d.pagos;
  if (d.desde?.[mes]) { novo.desde = d.desde; if (novo.dias) { novo.dias = { ...novo.dias }; delete novo.dias[mes]; } }
  if (d.creditos) novo.creditos = d.creditos; // não é saldo novo do banco: o que já foi somado continua podendo ser desfeito
  return novo;
}
function creditar(conta, de, { data, valor }, hoje) {
  const s = saldoDestino(conta, valor, data, hoje), mes = mesDoCredito(s, data);
  return { ...somarNoSaldo(conta, valor, data, s), creditos: [...(conta.creditos || []), { de, data, valor, mes, criado: conta.valores[mes] === undefined, diaAntes: conta.dias?.[mes] || '' }] };
}
function descreditar(conta, c) {
  const novo = { ...conta, valores: { ...conta.valores }, creditos: conta.creditos.filter(x => x !== c), ...(conta.dias ? { dias: { ...conta.dias } } : {}) };
  const i = novo.creditos.findIndex(x => x.mes === c.mes), v = arred((conta.valores[c.mes] ?? 0) - c.valor);
  novo.valores[c.mes] = ehContaCorrente(conta) ? v : Math.max(0, v);
  if (i >= 0) { if (conta.creditos.indexOf(c) < conta.creditos.indexOf(novo.creditos[i])) novo.creditos[i] = { ...novo.creditos[i], criado: c.criado, diaAntes: c.diaAntes }; return novo; }
  // era o único: a conta volta a ser como estava antes dele
  if (c.criado) { const p = (novo.pagos || []).findIndex(x => x.mes === c.mes); if (p >= 0) return herdarMes(novo, c.mes, p); delete novo.valores[c.mes]; if (novo.dias) delete novo.dias[c.mes]; }
  else if (novo.dias) { if (c.diaAntes) novo.dias[c.mes] = c.diaAntes; else delete novo.dias[c.mes]; }
  return novo;
}

// o mês tinha sido aberto por outro movimento: quem fica passa a responder por ele, com o dia do saldo anterior
function herdarMes(conta, mes, i) {
  const ant = ultimoValor(conta, somarMes(mes, -1)), novo = { ...conta, pagos: conta.pagos.map((x, j) => (j === i ? { ...x, criado: true } : x)) };
  if (novo.dias) { novo.dias = { ...novo.dias }; delete novo.dias[mes]; }
  if (ant) novo.desde = { ...novo.desde, [mes]: diaDoSaldo(conta, ant.mesRef) };
  return novo;
}
/** Soma (ou desconta, com valor negativo) um pagamento do app no saldo da conta. */
export function aplicarPago(itens, contaId, { ref, tx = '', data, valor }, hoje = hojeISO()) {
  return itens.map(i => {
    if (i.id !== contaId || i.grupo !== 'conta') return i;
    const v = ultimoValor(i, hoje.slice(0, 7));
    if (!v) return i; // conta sem saldo informado: nada para descontar
    const mes = v.mesRef > data.slice(0, 7) ? v.mesRef : data.slice(0, 7), criado = i.valores[mes] === undefined;
    const base = i.valores[mes] ?? v.valor, soma = arred(base + valor), novo = ehContaCorrente(i) ? soma : Math.max(0, soma);
    const delta = arred(novo - base);
    if (!delta) return i;
    return { ...i, valores: { ...i.valores, [mes]: novo }, pagos: [...(i.pagos || []), { ref, tx, data, valor: delta, mes, criado }],
      ...(criado ? { desde: { ...i.desde, [mes]: diaDoSaldo(i, v.mesRef) } } : {}) };
  });
}
/** Desfaz o que aplicarPago somou. Saldo informado depois já encerrou a marca: não há o que desfazer. */
export function desfazerPago(itens, ref) {
  return itens.map(i => {
    const c = (i.pagos || []).find(x => x.ref === ref);
    if (!c) return i;
    const novo = { ...i, valores: { ...i.valores, [c.mes]: arred((i.valores[c.mes] ?? 0) - c.valor) }, pagos: i.pagos.filter(x => x !== c) };
    if (!c.criado) return novo;
    const p = novo.pagos.findIndex(x => x.mes === c.mes);
    if (p >= 0) { novo.pagos[p] = { ...novo.pagos[p], criado: true }; return novo; }
    if ((i.creditos || []).some(x => x.mes === c.mes)) { novo.creditos = i.creditos.map((x, k, l) => (k === l.findIndex(y => y.mes === c.mes) ? { ...x, criado: true, diaAntes: '' } : x)); return novo; }
    delete novo.valores[c.mes];
    novo.desde = { ...i.desde }; delete novo.desde[c.mes];
    return novo;
  });
}
/** Este pagamento está somado no saldo de alguma conta? */
export const pagoSomado = (itens, ref) => itens.find(i => (i.pagos || []).some(p => p.ref === ref)) || null;

/**
 * Leva os resgates de um investimento às contas. querem: [{ data, valor (positivo), paraId }], os que devem estar somados.
 * Soma os que faltam e desfaz os que foram apagados, mudados ou desmarcados. Saldo informado depois encerra a soma (não é mais desfeita).
 */
export function ajustarResgates(itens, de, querem, hoje = hojeISO()) {
  const falta = querem.slice();
  return itens.map(i => {
    let conta = i;
    for (const c of i.creditos || []) {
      if (c.de !== de) continue;
      const k = falta.findIndex(q => q.paraId === i.id && q.data === c.data && Math.abs(q.valor - c.valor) < 0.005);
      if (k >= 0) falta.splice(k, 1); else conta = descreditar(conta, conta.creditos.find(x => x === c || (x.de === c.de && x.data === c.data && x.valor === c.valor && x.mes === c.mes)));
    }
    return conta;
  }).map(i => falta.filter(q => q.paraId === i.id).reduce((conta, q) => creditar(conta, de, q, hoje), i));
}

/**
 * Encerra um investimento vencido: guarda o valor recebido e leva o dinheiro ao destino. Não cria lançamento: não é receita.
 * destino: { tipo: 'item', id, somar } | { tipo: 'conta' | 'investimento', nome, id (do item novo) }
 */
export function encerrarVencido(itens, id, valor, destino, hoje = hojeISO()) {
  const item = itens.find(i => i.id === id), v = arred(valor), fim = item.fim, mFim = fim.slice(0, 7);
  let out = itens, para = '', paraId = '';
  if (destino?.tipo === 'item') {
    const d = itens.find(i => i.id === destino.id), s = saldoDestino(d, v, fim, hoje);
    para = d.nome; paraId = d.id;
    let novo = d;
    const somar = destino.somar && !s.trava && v > 0, mes = mesDoCredito(s, fim);
    if (somar) novo = somarNoSaldo(d, v, fim, s);
    if (s.aporte && v > 0) novo = { ...novo, aportes: [...(d.aportes || []), { data: fim, valor: v, ...(somar ? { somado: mes } : {}) }].sort((a, b) => a.data.localeCompare(b.data)) };
    out = out.map(i => (i.id === d.id ? novo : i));
  } else if (destino) {
    para = destino.nome; paraId = destino.id;
    const comum = { id: destino.id, nome: destino.nome, valores: { [mFim]: v }, dias: { [mFim]: fim } };
    out = [...out, destino.tipo === 'conta' ? { ...comum, grupo: 'conta', classe: CLASSE_CORRENTE, instituicao: '', liquidez: '', inicio: '', fim: '', aplicado: 0, agencia: '', numero: '' }
      : { ...comum, grupo: 'investimento', classe: item.classe, instituicao: item.instituicao, liquidez: '', inicio: fim, fim: '', aplicado: v, ref: 'bruto', imposto: '', indexador: '', taxa: 0, aportes: [] }];
  }
  return out.map(i => (i.id === id ? { ...i, final: { valor: v, para, paraId } } : i));
}

/** Contas correntes com saldo no mês, da maior para a menor: { item, valor, mesRef, repetido, antes } o total e a variação. */
export function contasCorrentes(itens, m) {
  const ant = somarMes(m, -1);
  const contas = itens.filter(ehContaCorrente).map(item => ({ item, v: valorNoMes(item, m), antes: valorNoMes(item, ant)?.valor ?? null }))
    .filter(x => x.v).map(({ item, v, antes }) => ({ item, valor: v.valor, mesRef: v.mesRef, repetido: v.mesRef !== m || !!item.desde?.[m], antes }))
    .sort((a, b) => b.valor - a.valor || a.item.nome.localeCompare(b.item.nome, 'pt-BR'));
  const comAntes = contas.filter(c => c.antes !== null);
  return { contas, total: arred(contas.reduce((s, c) => s + c.valor, 0)), 
    // só as contas que já existiam: cadastrar uma conta nova não é dinheiro que entrou
    dif: comAntes.length ? arred(comAntes.reduce((s, c) => s + c.valor - c.antes, 0)) : null, novas: contas.length - comAntes.length };
}

/**
 * Um aporte ou resgate novo entra no saldo? Sim quando é do dia do saldo informado ou de depois; antes dele, o saldo do banco já o traz.
 * @param {string} dia dia do saldo informado ('' = não se sabe: vale o mês dele)
 */
export const entraNoSaldo = (data, dia, mesRef) => (!mesRef ? true : dia ? data >= dia : data.slice(0, 7) >= mesRef);

/**
 * Dinheiro aplicado e resgatado no mês: os lançamentos da categoria Investimentos e os aportes e resgates registrados nos investimentos.
 * O mesmo dinheiro costuma estar nos dois lugares: valores iguais contam uma vez e, do que sobra, vale o lado maior.
 */
export function movimentosDoMes(itens, m, lanc, hoje = null) {
  const lado = (a, b) => {
    const resto = b.slice(); let iguais = 0; const soltos = [];
    for (const v of a) { const i = resto.findIndex(x => Math.abs(x - v) < 0.005); if (i >= 0) { resto.splice(i, 1); iguais += v; } else soltos.push(v); }
    const soma = l => l.reduce((s, v) => s + v, 0);
    return arred(iguais + Math.max(soma(soltos), soma(resto)));
  };
  // o que venceu no mês já saiu da conta: o lançamento que devolveu o dinheiro dele não é resgate dos outros
  lanc = lanc.slice();
  const reaplicado = [];
  for (const { item, final, ultimo } of arquivados(itens, m, hoje || undefined).filter(x => x.item.fim.startsWith(m))) {
    const ref = final?.valor || ultimo?.valor || 0, perto = lanc.map((v, i) => ({ i, d: Math.abs(v - ref) })).filter(x => lanc[x.i] > 0 && x.d <= ref * (final ? 0.0001 : 0.25)).sort((a, b) => a.d - b.d)[0];
    if (perto) lanc.splice(perto.i, 1);
    // reaplicado num investimento novo: o valor inicial dele é dinheiro que entrou, não rendimento
    if (final?.valor && itens.some(i => i.id === final.paraId && i.grupo === 'investimento' && i.inicio === item.fim && i.valores[m] !== undefined)) reaplicado.push(final.valor);
  }
  // só o que o saldo do mês já reflete: o aporte de um item sem saldo atualizado ainda não mexeu no total
  const reg = itens.filter(i => i.grupo === 'investimento' && i.valores[m] !== undefined && !vencidoEm(i, m, hoje || undefined))
    .flatMap(i => (i.aportes || []).filter(a => a.data.startsWith(m) && a.data <= diaDoSaldo(i, m, hoje)).map(a => a.valor)).concat(reaplicado);
  return { aportes: lado(reg.filter(v => v > 0), lanc.filter(v => v < 0).map(v => -v)), resgates: lado(reg.filter(v => v < 0).map(v => -v), lanc.filter(v => v > 0)) };
}
