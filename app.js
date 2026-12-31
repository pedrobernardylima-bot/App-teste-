import {
  moeda, moedaSinal, numero, arred, parseValorBR, hojeISO, mesISO, nomeMes, dataLonga, dataCurta, momento,
  diasNoMes, somarMes, semAcento, esc, gerarId, mesAbrev, mascararValor, formatarValorCampo, compacto, combinaBusca,
} from './format.js';
import { CATEGORIAS_PADRAO, CATEGORIAS_ENTRADA_PADRAO, categorizar, categoriasDoTipo, migrarCategorias } from './categorias.js';
import { interpretarImagem } from './parser.js';
import { lerConf, salvarConf, criarStore, LocalStore, NuvemStore } from './store.js';
import { processarPendentes, inferirPagamento, PAGAMENTOS } from './processamento.js';
import { acharDuplicado, gruposDuplicados, chavePar, semelhanca, difCentavos, folgaParcela, paresManualFatura } from './duplicados.js';
import { lerFaturaPDF, somaLida } from './pdffatura.js';
import { lerExtratoPDF } from './pdfextrato.js';
import { contaDoOFX, contaDoTexto, contaDoCSV, mesmaConta } from './saldoextrato.js';
import { bancoDe, estiloBanco, tomDe } from './bancos.js';
import { CAT_TRANSF, ehMesmaTitularidade, juntarTitulares, definirTitulares, ehEntreContas } from './titular.js';
import { decodificar, ehOFX, lerOFX, lerCSV, linhaCabecalho, adivinharMapa, assinatura, converterLinhas, ehPagamentoFatura, ehLinhaDeSaldo, ehReversaoDeCredito, pagoAoBanco, chaves, uuidDe, detectarParcela, descBase, chavesParcelas, mesSugerido, fixarNoMes, numeroLivre, dataLivre } from './importar.js';
import { gerarSerie, rotuloParcela, estaEProximas, agendadasDaSerie, descreverSerie, somarMesesData, serieInteira } from './recorrencia.js';
import {
  aplicarPago, desfazerPago, pagoSomado, ajustarResgates, destinoResgate, ultimoValor, vencidoEm, arquivados, ganhoFinal, saldoDestino, encerrarVencido, movimentosDoMes, entraNoSaldo, numeroConta, ehContaCorrente, contasCorrentes, CLASSE_CORRENTE, GRUPOS, ORDEM_GRUPOS, CLASSES, normalizarPatrimonio, valorNoMes, primeiroMes, resumoMes, evolucao, alocacao,
  rendimentoEstimado, definirValor, reserva, LIQUIDEZ, liquidezPadrao, resumoLiquidez, vencimentos, ganhoDesdeAplicacao, resumoAplicado,
  REFERENCIAS, impostoPadrao, movimentosItem, diaDoSaldo,
} from './patrimonio.js';
import { abrirTaxas, analisar, analisarCarteira, comparar, sugerir, ipca12, dadosQueFaltam } from './investidor.js';
import { totais, doMes as doMesP, serieMensal, calendario, compromissos, rendaMedia, projecaoMes, estadoPoupanca, META_POUPANCA_PADRAO, metaPoupancaValida, normalizarMetaPoupanca, estadoEndividamento, estadoComprometido, ganhosPorAno, porCategoria, definirEstorno, ehEstorno, contaNasSaidas, ehConsumo, gastosPorDia } from './painel.js';
import { compraDoEstorno, estornosForaDaCategoria } from './estornos.js';
import { preverOrcamento, sugerirOrcamento } from './orcador.js';
import { desenharBarras, desenharLinha, desenharLinhas, desenharRitmo } from './grafpainel.js';
import { corteEm, mudarDe, encerrarEm, itemEm, normalizarAgenda, valorEm, reajustar, ocorrencia, doMes as doMesAg, acharLancamento, ligados, programados, cobertosNoMes, automaticas, marcarOc, marcarFatura, juntarAgendas, dataNoMes } from './agenda.js';
import { MAX_PASSOS, marcaTx, anotarPrefs, prefsDiferentes, mudouDepois, voltarPrefs, chaveDe, lerPassos, gravarPassos } from './historico.js';
import { resumoAno, analiseVertical, anosDisponiveis, normalizarRegra, BALDES } from './dashboard.js';
import { preverMes, diaQueAperta, parcelasAbertas, proximosMeses, afericao, VENC_PADRAO } from './consultor.js';

const VERSAO = '2.62.0';
const ABAS = ['dashboard', 'painel', 'resumo', 'lancamentos', 'orcamento', 'contas', 'pagar', 'receber', 'patrimonio', 'ajustes'];
const $ = s => document.querySelector(s);
const movimento = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

let conf = lerConf();

/*
 * Voltar: cada ação da pessoa (um toque, uma escolha, um envio) abre um passo. O que essa ação grava guarda,
 * antes, a versão anterior de cada lançamento e dos ajustes; "Voltar" regrava essas versões e apaga o que ela criou.
 * Gravações automáticas (avisos processados ao abrir o app) não entram. As últimas 15 ações ficam guardadas no aparelho
 * (historico.js) e continuam valendo depois de fechar o app. "Avançar" refaz o que o Voltar desfez, até a pessoa
 * fazer uma ação nova.
 */
const hist = { passos: [], refazer: [], chave: null, fila: Promise.resolve(), lendo: null, aberto: null, ate: 0, pausa: 0, tx: new Map(), prefs: '{}' };
const abrirPasso = () => { hist.aberto = null; hist.ate = Date.now() + 30000; };
function passoAtual() {
  if (hist.pausa || Date.now() > hist.ate) return null;
  if (!hist.aberto) {
    hist.aberto = { tx: new Map(), dep: new Map() };
    hist.passos.push(hist.aberto);
    if (hist.passos.length > MAX_PASSOS) hist.passos.shift();
  }
  return hist.aberto;
}
/** Lugar dos dados: o histórico de uma conta nunca é usado em outra. */
const chaveHist = () => (store instanceof NuvemStore ? `nuvem|${conf.url}|${store.userId}` : 'local');
let histAgendado = false;
function guardarHist() {
  if (histAgendado || !hist.chave || hist.lendo) return; // ainda lendo o que estava guardado: grava tudo junto no fim
  histAgendado = true;
  queueMicrotask(() => { histAgendado = false; if (hist.chave) gravarPassos(hist.chave, hist.passos, hist.refazer); });
}
function esquecerHist() { hist.passos = []; hist.refazer = []; hist.aberto = null; hist.chave = null; hist.lendo = null; gravarPassos('', [], []); }
/** Ao abrir o app (ou entrar em outra conta): traz as últimas ações deste lugar de dados, sem segurar a abertura. */
function abrirHist() {
  const k = chaveHist();
  if (hist.chave === k) return;
  if (hist.chave) { hist.passos = []; hist.refazer = []; }
  hist.chave = k;
  const lendo = hist.lendo = lerPassos(k).then(l => {
    if (hist.lendo !== lendo) return; // trocou de conta enquanto lia
    hist.lendo = null;
    const novos = hist.passos.length;
    hist.passos = [...l.passos, ...hist.passos].slice(-MAX_PASSOS);
    if (!novos) hist.refazer = l.refazer;
    atualizarVoltar();
    if (novos) guardarHist();
  });
}
/** Fotografa o que está gravado: é daqui que sai a "versão anterior" de cada passo. */
function fotografar() { hist.tx = new Map(st.tx.map(t => [t.id, JSON.stringify(t)])); hist.prefs = JSON.stringify(st.prefs); }
function comHistorico(s) {
  if (s.__hist) return s;
  s.__hist = true;
  const o = { salvar: s.salvarTransacoes.bind(s), um: s.salvarTransacao.bind(s), excluir: s.excluirTransacoes.bind(s), excluirUm: s.excluirTransacao.bind(s), prefs: s.salvarPrefs.bind(s) };
  let dentro = 0; // o armazenamento local salva um por um: só a chamada de fora registra
  const antes = ids => { const p = passoAtual(); if (p) for (const id of ids) if (!p.tx.has(id)) p.tx.set(id, hist.tx.get(id) ?? null); };
  const embrulhar = (fn, registrar, depois) => async (...a) => {
    if (dentro) return fn(...a);
    dentro++;
    try { registrar(...a); const r = await fn(...a); depois(...a); return r; }
    finally { dentro--; atualizarVoltar(); guardarHist(); }
  };
  const anotar = (id, t) => { const p = hist.pausa ? null : hist.aberto; if (p?.tx.has(id)) p.dep.set(id, marcaTx(t)); };
  const gravou = l => { for (const t of l) { const n = { ...JSON.parse(hist.tx.get(t.id) || '{}'), ...t }; hist.tx.set(t.id, JSON.stringify(n)); anotar(t.id, n); } };
  const saiu = ids => { for (const id of ids) { hist.tx.delete(id); anotar(id, null); } };
  // cada método chama o original; quando um chama o outro por dentro, o de dentro passa direto
  s.salvarTransacoes = embrulhar(o.salvar, l => antes(l.map(t => t.id)), gravou);
  s.salvarTransacao = embrulhar(o.um, t => antes([t.id]), t => gravou([t]));
  s.excluirTransacoes = embrulhar(o.excluir, ids => antes(ids), saiu);
  s.excluirTransacao = embrulhar(o.excluirUm, id => antes([id]), id => saiu([id]));
  s.salvarPrefs = embrulhar(o.prefs, p => {
    const novo = JSON.stringify(p);
    if (novo === hist.prefs) return;
    const passo = passoAtual();
    if (passo) anotarPrefs(passo, JSON.parse(hist.prefs), p);
  }, p => { hist.prefs = JSON.stringify(p); });
  return s;
}
let store = comHistorico(criarStore(conf));

const st = {
  mes: mesISO(),
  aba: 'painel',
  tx: [],
  caps: [],
  prefs: { categorias: [...CATEGORIAS_PADRAO], categoriasEntrada: [...CATEGORIAS_ENTRADA_PADRAO], regras: [], orcamento: {}, orcamentoMes: {}, patrimonio: normalizarPatrimonio(null), agenda: normalizarAgenda(null) },
  orcEditando: false,
  patEditando: false,
  token: '',
  busca: '',
  filtro: 'todos',
  sel: new Set(),
  impSel: '', // importação escolhida no filtro "Por importação" ('' = todas as do mês)
  impSelMes: '', // mês em que ela foi escolhida: ao trocar de mês, a escolha some
  filtroCat: '',
  filtroDia: '', // dia tocado no calendário de gastos do Painel (só vale no filtro Saídas)
  cartao: '', // cartão escolhido no filtro Crédito (chaveCartao); '' = todos
  contaDin: '', // conta escolhida no filtro Dinheiro (chaveConta); '' = todas
  tipoDin: 's', // lado escolhido dessa conta: 'e' entradas, 's' saídas
  estado: 'ok',      // ok | sync | erro
  erro: '',
  carregou: false,
  kpiAnt: {},
  abaAnimada: new Set(),
};

// ------------------------------------------------------------ dados

async function carregar({ silencioso = false } = {}) {
  let aviso = '';
  if (store instanceof NuvemStore && !store.pronto()) {
    st.tx = []; st.caps = []; st.estado = 'erro';
    st.erro = 'Modo nuvem sem login. Entre na sua conta em Ajustes.';
    st.carregou = true; render(); return;
  }
  if (!silencioso) { st.estado = 'sync'; atualizarChip(); }
  try {
    const [tx, caps, prefs] = await Promise.all([store.listarTransacoes(), store.listarCapturas(), store.lerPrefs()]);
    st.tx = tx; st.caps = caps;
    st.prefs = {
      ...migrarCategorias(prefs),
      regras: prefs.regras || [],
      orcamento: prefs.orcamento && typeof prefs.orcamento === 'object' ? prefs.orcamento : {},
      orcamentoMes: prefs.orcamentoMes && typeof prefs.orcamentoMes === 'object' ? prefs.orcamentoMes : {},
      patrimonio: normalizarPatrimonio(prefs.patrimonio),
      agenda: normalizarAgenda(prefs.agenda),
      importacao: prefs.importacao && typeof prefs.importacao === 'object' ? prefs.importacao : {},
      naoDuplicados: Array.isArray(prefs.naoDuplicados) ? prefs.naoDuplicados : [],
      estornosOk: Array.isArray(prefs.estornosOk) ? prefs.estornosOk : [],
      importacoes: Array.isArray(prefs.importacoes) ? prefs.importacoes.filter(x => x && x.id && Array.isArray(x.ids)) : [],
      nome: typeof prefs.nome === 'string' ? prefs.nome : '',
      cartoes: Array.isArray(prefs.cartoes) ? prefs.cartoes.filter(c => c && typeof c.nome === 'string' && c.nome.trim()).map(c => ({ nome: c.nome.trim(), final: /^\d{4}$/.test(c.final || '') ? c.final : '' })) : [],
      contas: Array.isArray(prefs.contas) ? prefs.contas.filter(c => c && typeof c.nome === 'string' && c.nome.trim()).map(c => ({ nome: c.nome.trim().slice(0, 60) })) : [],
      regra503020: normalizarRegra(prefs.regra503020),
      ...(metaPoupancaValida(prefs.metaPoupanca) ? { metaPoupanca: prefs.metaPoupanca } : {}),
      // nomes do titular das contas: Pix entre contas da mesma pessoa não é receita nem despesa
      titulares: juntarTitulares(Array.isArray(prefs.titulares) ? prefs.titulares : []),
    };
    definirTitulares(st.prefs.titulares);
    if (store instanceof NuvemStore) {
      // nome digitado nas boas-vindas antes de criar a conta: leva para a nuvem (só se a conta nunca teve nome)
      const nomeIni = (lerInicio().nome || '').trim();
      if (typeof prefs.nome !== 'string' && nomeIni) {
        st.prefs.nome = nomeIni;
        hist.pausa++; try { await salvarPrefs(); } finally { hist.pausa--; }
      }
      st.token = await store.lerToken().catch(() => '');
    }
    if (caps.some(c => c.status === 'pendente')) {
      hist.pausa++;
      const r = await processarPendentes(store, st.prefs, st.tx).finally(() => hist.pausa--);
      if (r.lancadas || r.revisar || r.ignoradas) {
        [st.tx, st.caps] = await Promise.all([store.listarTransacoes(), store.listarCapturas()]);
        if (r.lancadas) toast(`${numero(r.lancadas)} ${r.lancadas === 1 ? 'lançamento capturado' : 'lançamentos capturados'} automaticamente`);
        else if (r.revisar) toast(`${numero(r.revisar)} ${r.revisar === 1 ? 'aviso precisa' : 'avisos precisam'} de revisão em Capturas`);
      }
    }
    st.estado = 'ok'; st.erro = '';
    fotografar();
    abrirHist();
    aviso = await rodarAgenda();
  } catch (e) {
    st.estado = 'erro'; st.erro = e.message || String(e);
    if (!silencioso) toast(st.erro, true);
  }
  st.carregou = true;
  render();
  if (aviso) toast(aviso);
  if (st.estado === 'ok') { talvezInicio(); avisarVencidos(); }
}

/** Meta de poupança em %: só se edita no gráfico Taxa de poupança (Dashboard); os indicadores apenas a mostram. */
const metaPoupanca = () => normalizarMetaPoupanca(st.prefs.metaPoupanca);

async function salvarPrefs() {
  definirTitulares(st.prefs.titulares);
  try { await store.salvarPrefs(st.prefs); } catch (e) { toast(e.message, true); }
}

function trocarStore(novaConf) {
  conf = novaConf; salvarConf(conf);
  store = comHistorico(criarStore(conf));
  esquecerHist(); // outro lugar de dados: o histórico do anterior não vale aqui
  st.token = '';
  return carregar();
}

// ------------------------------------------------------------ interface comum

/** "exclusão de 2 lançamentos e mudança no orçamento": o que o passo fez, para o botão e o aviso. */
function descreverPasso(p) {
  let cri = 0, exc = 0, alt = 0;
  for (const [id, v] of p.tx) { if (v === null) { if (hist.tx.has(id)) cri++; } else if (!hist.tx.has(id)) exc++; else if (hist.tx.get(id) !== v) alt++; }
  const n = (k, txt) => `${txt} de ${numero(k)} ${k === 1 ? 'lançamento' : 'lançamentos'}`;
  const partes = [cri && n(cri, 'inclusão'), exc && n(exc, 'exclusão'), alt && n(alt, 'alteração')].filter(Boolean);
  if (p.prefs && !partes.length) {
    const ks = new Set(prefsDiferentes(p, JSON.parse(hist.prefs)).map(chaveDe)), mudou = k => ks.has(k);
    partes.push(mudou('orcamento') || mudou('orcamentoMes') ? 'mudança no orçamento' : mudou('agenda') ? 'mudança em contas a pagar e recebimentos' : mudou('patrimonio') ? 'mudança no patrimônio'
      : mudou('regras') ? 'mudança nas regras de categoria' : mudou('categorias') || mudou('categoriasEntrada') ? 'mudança nas categorias' : mudou('metaPoupanca') ? 'mudança na meta de poupança' : 'mudança nos ajustes');
  }
  return partes.join(' e ') || 'última ação';
}
/** Tira do fim da pilha os passos que não mudaram nada (ex.: salvar sem alterar). */
function limparVazios(pilha) {
  while (pilha.length) {
    const p = pilha.at(-1);
    const algo = prefsDiferentes(p, JSON.parse(hist.prefs)).length || [...p.tx].some(([id, v]) => (v === null ? hist.tx.has(id) : hist.tx.get(id) !== v));
    if (algo) break;
    pilha.pop(); if (hist.aberto === p) hist.aberto = null;
  }
}
/** Os dois botões aparecem juntos e não mudam de lugar: tocar várias vezes seguidas no Voltar nunca cai no Avançar. */
function atualizarVoltar() {
  const b = $('#btnVoltar'), a = $('#btnAvancar');
  if (!b) return;
  limparVazios(hist.passos);
  if (hist.aberto && hist.passos.at(-1) === hist.aberto) hist.refazer = []; // ação nova: não há mais o que refazer
  limparVazios(hist.refazer);
  const p = hist.passos.at(-1), r = hist.refazer.at(-1);
  const por = (e, txt) => { e.hidden = !p && !r; e.disabled = !txt; e.title = txt; e.setAttribute('aria-label', txt || (e === b ? 'Voltar: nada para desfazer' : 'Avançar: nada para refazer')); };
  por(b, p ? `Voltar: desfazer ${descreverPasso(p)}` : '');
  por(a, r ? `Avançar: refazer ${r.desc || 'última ação desfeita'}` : '');
}
/** Um de cada vez: tocar várias vezes seguidas desfaz (ou refaz) várias ações, na ordem. */
const desfazer = () => (hist.fila = hist.fila.then(() => trocarPasso(false)));
const refazer = () => (hist.fila = hist.fila.then(() => trocarPasso(true)));
/** Desfaz o último passo e guarda o contrário dele na outra pilha; refazer é o mesmo caminho no sentido oposto. */
async function trocarPasso(refaz) {
  hist.pausa++; hist.aberto = null; hist.ate = 0;
  let p = null;
  const de = () => (refaz ? hist.refazer : hist.passos), para = () => (refaz ? hist.passos : hist.refazer);
  try {
    // lê de novo antes: outro aparelho pode ter mudado alguma coisa depois
    await carregar({ silencioso: true });
    if (st.estado !== 'ok') throw new Error(st.erro || 'Não foi possível ler os dados agora.');
    await hist.lendo;
    limparVazios(de());
    p = de().pop();
    if (!p) { toast(refaz ? 'Nada para refazer.' : 'Nada para desfazer.'); return; }
    const desc = (refaz && p.desc) || descreverPasso(p), prefs = JSON.parse(hist.prefs), dep = mudouDepois(p, id => (hist.tx.has(id) ? JSON.parse(hist.tx.get(id)) : null), prefs);
    if ((dep.tx.length || dep.prefs.length) && !confirmar(`${refaz ? 'Refazer' : 'Desfazer'} ${desc}? Parte disso mudou de novo depois, em outro aparelho ou por um lançamento automático. Ao continuar, ${refaz ? 'a sua ação é refeita' : 'volta a versão de antes da sua ação'} e essa mudança se perde.`)) { de().push(p); return; }
    const volta = { tx: new Map(), dep: new Map(), desc }; // o contrário deste passo
    const apagar = [], gravar = [];
    for (const [id, v] of p.tx) {
      const agora = hist.tx.get(id) ?? null;
      if (agora === v) continue;
      if (v === null) apagar.push(id); else gravar.push(JSON.parse(v));
      volta.tx.set(id, agora); volta.dep.set(id, marcaTx(v === null ? null : JSON.parse(v)));
    }
    if (apagar.length) await store.excluirTransacoes(apagar);
    if (gravar.length) {
      // no aparelho a gravação mescla campos: apaga antes para voltar exatamente como era
      if (store instanceof LocalStore) await store.excluirTransacoes(gravar.map(t => t.id));
      await store.salvarTransacoes(gravar);
    }
    if (p.prefs) { const novo = voltarPrefs(p, prefs); await store.salvarPrefs(novo); anotarPrefs(volta, prefs, novo); }
    para().push(volta);
    if (para().length > MAX_PASSOS) para().shift();
    st.sel.clear();
    await carregar({ silencioso: true });
    limparVazios(de());
    const n = de().length;
    toast(`${refaz ? 'Refeito' : 'Desfeito'}: ${desc}${n ? `. Dá para ${refaz ? 'avançar' : 'voltar'} mais ${numero(n)}` : ''}`);
  } catch (e) {
    if (p) de().push(p); // não deu: o passo continua para tentar de novo
    toast(e.message, true);
  } finally { hist.pausa--; atualizarVoltar(); guardarHist(); }
}

/** Copia os lançamentos para o mês seguinte (mesmo dia), sem repetir o que já está lá e sem mexer em parcelas. */
async function repetirProximoMes(alvo) {
  const chave = t => `${semAcento(descBase(t.descricao || t.categoria || ''))}|${arred(t.valor)}|${t.conta || ''}`;
  const novos = [];
  let parc = 0, ja = 0;
  for (const t of alvo) {
    if (t.serie_id && t.recorrencia !== 'mensal') { parc++; continue; }
    const data = somarMesesData(t.data, 1), m = data.slice(0, 7);
    if (st.tx.some(x => x.data.startsWith(m) && chave(x) === chave(t))) { ja++; continue; }
    novos.push({ id: gerarId(), data, descricao: t.descricao || '', valor: t.valor, categoria: t.categoria, conta: t.conta || '', pagamento: t.pagamento || null, origem: 'manual', captura_id: null });
  }
  const fora = [parc && `${numero(parc)} ${parc === 1 ? 'parcela ficou' : 'parcelas ficaram'} de fora (as próximas já vêm da compra parcelada)`,
    ja && `${numero(ja)} já ${ja === 1 ? 'estava' : 'estavam'} no mês seguinte`].filter(Boolean).join('; ');
  if (!novos.length) { toast(`Nada repetido: ${fora}.`, true); return false; }
  try {
    await store.salvarTransacoes(novos);
    st.sel.clear();
    await carregar({ silencioso: true });
    const meses = [...new Set(novos.map(t => t.data.slice(0, 7)))];
    toast(`${numero(novos.length)} ${novos.length === 1 ? 'lançamento repetido' : 'lançamentos repetidos'} ${meses.length === 1 ? `em ${nomeMes(meses[0])}` : 'no mês seguinte'}${fora ? `; ${fora}` : ''}.`, false,
      meses.length === 1 && meses[0] !== st.mes ? { rot: 'Ver', fn: () => { st.mes = meses[0]; render(); window.scrollTo({ top: 0 }); } } : null);
    return true;
  } catch (e) { toast(e.message, true); return false; }
}

/** Nome ou apelido que a pessoa escolheu (boas-vindas ou Ajustes); vai nos avisos e instruções. */
const nomeUsuario = () => (st.nomeRascunho ?? (st.prefs.nome || lerInicio().nome || '')).trim();
// palavras que continuam com maiúscula depois do "Nome, "
const MANTEM_MAIUSCULA = /^(Supabase|Safari|Apple|Atalhos?|OFX|CSV|PDF|Nubank|Google|Excel|Money|Quicken|URL|Pix|PIX|Open Finance|R\$)\b/;
/** "Lançamento salvo" → "Ana, lançamento salvo". Sem nome, a mensagem fica como está. */
function comNome(msg) {
  const n = nomeUsuario();
  if (!n || !msg || msg.startsWith(n)) return msg;
  const m = MANTEM_MAIUSCULA.test(msg) || /^[A-ZÀ-Ý]{2}/.test(msg) ? msg : msg.charAt(0).toLowerCase() + msg.slice(1);
  return `${n}, ${m}`;
}
const confirmar = msg => confirm(comNome(msg));
async function salvarNome(v) {
  const nome = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  gravarInicio({ nome });
  delete st.nomeRascunho;
  if ((st.prefs.nome || '') === nome) return false;
  st.prefs.nome = nome;
  hist.pausa++; // trocar o nome não é uma ação para o Voltar
  try { await salvarPrefs(); } finally { hist.pausa--; }
  return true;
}

function toast(msg, erro = false, acao = null) {
  const t = $('#toast'), casa = $('#dlgInv').open ? $('#dlgInv') : document.body;
  if (t.parentElement !== casa) casa.append(t); // o aviso precisa ficar por cima da janela do consultor, que continua aberta
  t.textContent = comNome(msg);
  if (acao) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-acao'; b.textContent = acao.rot;
    b.addEventListener('click', () => { t.classList.remove('on', 'com-acao'); acao.fn(); }, { once: true });
    t.append(b);
  }
  t.classList.toggle('erro', erro);
  t.classList.toggle('com-acao', !!acao);
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on', 'com-acao'), acao ? 7000 : erro ? 5200 : 3200);
}

function atualizarChip() {
  const c = $('#modoChip');
  // no celular aparece só a palavra curta (data-curto); leitores de tela leem o texto completo
  const por = (texto, curto, classe = '') => {
    c.className = `top-modo ${classe}`.trim(); c.textContent = texto; c.dataset.curto = curto; c.setAttribute('aria-label', texto);
  };
  if (st.estado === 'sync') return por('Sincronizando…', 'Aguarde', 'sync');
  if (!(store instanceof NuvemStore)) return por('Neste aparelho', 'Local');
  if (!store.pronto()) return por('Nuvem · entrar', 'Entrar', 'erro');
  if (st.estado === 'erro') return por('Sem conexão', 'Offline', 'erro');
  por('Nuvem', 'Nuvem', 'ok');
}

// Rascunhos: o que a pessoa digita nesses campos sobrevive a re-renderizações e à troca de app
// (no iPhone o app instalado pode até reiniciar quando você vai copiar algo em outro app).
const LS_RASCUNHO = 'fin:rascunho:v1';
const CAMPOS_RASCUNHO = ['cfUrl', 'cfChave', 'lgEmail', 'rgTermo', 'ctNova'];
function lerRascunhos() {
  try { return JSON.parse(localStorage.getItem(LS_RASCUNHO) || '{}'); } catch { return {}; }
}
function guardarRascunho(id, valor) {
  const r = lerRascunhos();
  if (valor) r[id] = valor; else delete r[id];
  try { localStorage.setItem(LS_RASCUNHO, JSON.stringify(r)); } catch { /* sem espaço: segue sem rascunho */ }
}
function limparRascunhos(...ids) {
  const r = lerRascunhos();
  for (const id of ids) delete r[id];
  try { localStorage.setItem(LS_RASCUNHO, JSON.stringify(r)); } catch { /* ignora */ }
}
function restaurarRascunhos() {
  const r = lerRascunhos();
  for (const id of CAMPOS_RASCUNHO) {
    const el = document.getElementById(id);
    if (!el || r[id] == null || el.value === r[id]) continue;
    el.value = r[id];
  }
}

function render() {
  { const ks = chavesCartao(); definirEstorno(t => ehEstornoCartao(t, ks)); } // estornos de cartão abatem as saídas em todas as contas da tela
  // o Resumo mensal agora faz parte do Painel: links e atalhos antigos para #resumo abrem o Painel
  if (st.aba === 'resumo') { st.aba = 'painel'; if (location.hash === '#resumo') history.replaceState(null, '', '#painel'); }
  atualizarChip();
  atualizarVoltar();
  // ao trocar de aba ou de mês o botão Lançar volta a aparecer; atualizações automáticas não mexem nele
  if (st.telaFab !== st.aba + st.mes) { st.telaFab = st.aba + st.mes; $('#btnNovo').classList.remove('fab-oculto'); }
  const mesTela = ['resumo', 'painel', 'lancamentos', 'orcamento', 'contas', 'pagar', 'receber', 'patrimonio'].includes(st.aba);
  const recAno = st.aba === 'lancamentos' && recorte()?.per.length === 4 ? st.recorte.per : ''; // recorte do ano inteiro: o mês do topo não vale
  $('#mesNome').textContent = recAno ? `Ano de ${recAno}` : mesTela ? nomeMes(st.mes) : st.aba === 'dashboard' ? 'Dashboard Anual' : 'Ajustes';
  $('#mesAnt').hidden = $('#mesProx').hidden = !mesTela || !!recAno;
  $('#btnNovo').hidden = !mesTela || ['patrimonio', 'contas', 'pagar', 'receber'].includes(st.aba);
  document.querySelectorAll('.tab').forEach(b => { b.classList.toggle('on', b.dataset.aba === st.aba); b.classList.toggle('on-cel', b.dataset.aba === 'contas' && ['pagar', 'receber'].includes(st.aba)); });
  selosAgenda();

  if (st.aba !== 'patrimonio' && $('#dlgInv').open) $('#dlgInv').close();
  const view = $('#view');
  const animarAba = movimento() && !st.abaAnimada.has(st.aba) && st.carregou;
  if (!st.carregou) { view.innerHTML = '<div class="card"><p class="texto">Carregando…</p></div>'; return; }
  ({ painel: renderPainel, dashboard: renderDashboard, lancamentos: renderLancamentos, orcamento: renderOrcamento, contas: renderContas, pagar: renderPagar, receber: renderReceber, patrimonio: renderPatrimonio, ajustes: renderAjustes })[st.aba]();
  if (st.aba === 'painel') view.insertAdjacentHTML('afterbegin', cartaoInicioHTML() + (st.mes === mesISO() ? avisoAgendaHTML() : ''));
  restaurarRascunhos();
  if ($('#dobraRegras') && $('#rgTermo')?.value) $('#dobraRegras').open = true; // regra começada fica à vista
  if (animarAba) {
    st.abaAnimada.add(st.aba);
    view.classList.add('cascata');
    setTimeout(() => view.classList.remove('cascata'), 900);
  }
}

// ------------------------------------------------------------ primeiros passos

/*
 * Tela de boas-vindas: aparece uma vez, no primeiro uso (app vazio, neste aparelho). Mostra os três passos para
 * começar: guardar na nuvem, lançar a primeira despesa e importar a primeira fatura. Depois, o Painel mostra um
 * cartão com o progresso até os três estarem feitos ou a pessoa dispensar.
 */
const LS_INICIO = 'fin:inicio';
const lerInicio = () => { try { return JSON.parse(localStorage.getItem(LS_INICIO) || '{}'); } catch { return {}; } };
const gravarInicio = patch => localStorage.setItem(LS_INICIO, JSON.stringify({ ...lerInicio(), ...patch }));
function passosInicio() {
  const nuvem = store instanceof NuvemStore && store.pronto();
  return [
    { k: 'nuvem', feito: nuvem, tit: 'Guardar na nuvem',
      txt: comNome('Crie sua conta para ter cópia dos dados e usar o app no celular e no computador. Sem conta, tudo fica só neste aparelho.'),
      bt: 'Criar conta na nuvem', ok: nuvem ? `Conectado como ${store.email}` : '' },
    { k: 'despesa', feito: st.tx.some(t => t.origem !== 'importado' && t.valor < 0), tit: 'Lançar a primeira despesa',
      txt: comNome('Lance um gasto em segundos: valor, descrição e pronto, o app sugere a categoria. Dá para parcelar, repetir todo mês ou lançar por foto do cupom.'),
      bt: 'Lançar despesa', ok: 'Primeira despesa lançada' },
    { k: 'fatura', feito: (st.prefs.importacoes || []).length > 0 || st.tx.some(t => t.origem === 'importado'), tit: 'Importar a primeira fatura',
      txt: comNome('Baixe a fatura do cartão em OFX, CSV ou PDF no app ou site do banco. Você confere tudo antes de gravar, e as parcelas futuras já entram agendadas.'),
      bt: 'Importar fatura', ok: 'Primeira fatura importada' },
  ];
}
function iconePasso(k) {
  const d = { nuvem: 'M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.75 4.75 0 0 1-.5 9.5H7Z',
    despesa: 'M12 5v14M5 12h14', fatura: 'M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2' }[k];
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
}
function passoHTML(x, i, compacto) {
  return `<li class="ini-passo ${x.feito ? 'feito' : ''}">
    <span class="ini-num" aria-hidden="true">${x.feito ? '✓' : i + 1}</span>
    <div class="ini-txt"><b>${x.tit}</b>${x.feito ? `<small class="ini-ok">${esc(x.ok)}</small>` : compacto ? '' : `<small>${esc(x.txt)}</small>`}</div>
    ${x.feito ? '' : `<button class="btn ${compacto ? 'btn-peq' : ''} ${i === passosInicio().findIndex(p => !p.feito) ? 'btn-prim' : ''}" data-inicio="${x.k}">${iconePasso(x.k)}${x.bt}</button>`}
  </li>`;
}
/** Título, progresso e passos da boas-vindas com o nome atual (redesenha enquanto a pessoa digita o nome). */
function textosInicio() {
  const ps = passosInicio(), n = ps.filter(x => x.feito).length, nome = nomeUsuario();
  $('#iniTitulo').textContent = nome ? `Boas-vindas, ${nome}!` : 'Boas-vindas!';
  $('#iniProg').textContent = comNome(n ? `${numero(n)} de 3 passos feitos` : 'Três passos para começar');
  $('#iniPassos').innerHTML = ps.map((x, i) => passoHTML(x, i, false)).join('');
  $('#iniFechar').textContent = n === 3 ? 'Ir para o app' : 'Explorar o app primeiro';
  $('#iniNota').textContent = n === 3 ? 'Tudo pronto. Dá para rever em Ajustes.' : 'Os passos ficam no Dashboard Mensal até você concluir. Dá para rever em Ajustes.';
}
function abrirInicio() {
  $('#iniNome').value = nomeUsuario();
  textosInicio();
  const d = $('#dlgInicio');
  if (!d.open) d.showModal();
  gravarInicio({ visto: true });
}
/** Primeiro uso: app vazio, sem nuvem configurada. Quem já tem dados não vê a tela nem o cartão. */
function talvezInicio() {
  const ini = lerInicio();
  if (ini.visto) return;
  const vazio = !st.tx.length && !(st.prefs.importacoes || []).length && conf.modo !== 'nuvem';
  if (!vazio) { gravarInicio({ visto: true, dispensado: true }); return; }
  if (document.querySelector('dialog[open]')) return;
  abrirInicio();
}
function cartaoInicioHTML() {
  const ini = lerInicio();
  if (!ini.visto || ini.dispensado) return '';
  const ps = passosInicio(), n = ps.filter(x => x.feito).length;
  if (n === 3) return '';
  return `<section class="card ini-cartao">
    <div class="ini-cab"><h2 class="sec">${esc(nomeUsuario() ? `${nomeUsuario()}, seus primeiros passos` : 'Primeiros passos')} · ${numero(n)} de 3</h2><button class="btn-icone" data-inicio="dispensar" aria-label="Dispensar os primeiros passos" title="Dispensar">×</button></div>
    <div class="ini-barra" aria-hidden="true"><span style="width:${(n / 3) * 100}%"></span></div>
    <ol class="ini-lista">${ps.map((x, i) => passoHTML(x, i, true)).join('')}</ol>
  </section>`;
}
function acaoInicio(k) {
  const d = $('#dlgInicio');
  if (d.open) salvarNome($('#iniNome').value);
  if (k === 'fechar') { d.close(); return; }
  if (k === 'dispensar') { gravarInicio({ visto: true, dispensado: true }); d.close(); render(); toast('Primeiros passos dispensados. Dá para ver de novo em Ajustes.'); return; }
  if (k === 'rever') { gravarInicio({ dispensado: false }); abrirInicio(); return; }
  if (d.open) d.close();
  if (k === 'despesa') abrirForm();
  else if (k === 'fatura') acoes['importar-arquivo']();
  else if (k === 'nuvem') {
    irPara('ajustes');
    const c = $('#cardNuvem');
    if (c) { c.scrollIntoView({ block: 'center', behavior: movimento() ? 'smooth' : 'auto' }); c.classList.add('destaque'); setTimeout(() => c.classList.remove('destaque'), 2600); }
  }
}

function irPara(aba) {
  st.aba = aba;
  if (location.hash.slice(1) !== aba) history.replaceState(null, '', `#${aba}`);
  render();
  window.scrollTo({ top: 0 });
}

const clsValor = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const txDoMes = (m = st.mes) => st.tx.filter(t => t.data.startsWith(m));

function contaAte(el, alvo, chave, fmt) {
  const de = st.kpiAnt[chave] ?? 0;
  st.kpiAnt[chave] = alvo;
  if (!movimento() || de === alvo) { el.textContent = fmt(alvo); return; }
  const t0 = performance.now(), dur = 1200;
  const passo = now => {
    const p = Math.min(1, (now - t0) / dur);
    const e = 1 - (1 - p) ** 3;
    el.textContent = fmt(de + (alvo - de) * e);
    if (p < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

// ------------------------------------------------------------ Resumo


// cores categóricas em ordem fixa (validadas contra fundo branco); verde e vermelho ficam para entrada/saída
const CORES_PIZZA = ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#6A4CE2', '#0F8FA6'];
const COR_OUTRAS = '#A3AEBD';
// ---- aparência: claro, escuro ou igual ao aparelho (guardado neste aparelho, não na nuvem)
const LS_TEMA = 'fin:tema';
const lerTema = () => { try { const t = localStorage.getItem(LS_TEMA); return ['claro', 'escuro', 'auto'].includes(t) ? t : 'claro'; } catch { return 'claro'; } };
const escuroDoAparelho = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
function aplicarTema() {
  const t = lerTema(), r = t === 'auto' ? (escuroDoAparelho() ? 'escuro' : 'claro') : t;
  const mudou = document.documentElement.dataset.tema !== r;
  document.documentElement.dataset.tema = r;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', r === 'escuro' ? '#0B0B0D' : '#FFFFFF');
  return mudou;
}
// modo escuro: os mesmos tons, ajustados para o fundo escuro (validados contra #151517)
const CORES_ESCURO = new Map([['#257DE0', '#3B8BEA'], ['#00B894', '#00A884'], ['#F2A600', '#C98A00'], ['#EE7FAC', '#DE6A9A'], ['#6A4CE2', '#8466F0'], ['#0F8FA6', '#1597B0']]);
const corTema = c => (document.documentElement.dataset.tema === 'escuro' && CORES_ESCURO.get(c)) || c;

/**
 * Gráfico de pizza com legenda (nome, valor, %).
 * itens: [[nome, valor], ...] do maior para o menor. Até maxF fatias (ou maxF+1, sem sobra de uma só); o resto vira "Outras", que abre a lista.
 * acao: 'filtrar-cat' deixa tocar na categoria para ver os lançamentos; sem acao, só mostra.
 * cores: lista fixa por entidade (opcional); sem ela, a ordem categórica.
 */
function pizzaHTML(itens, total, { id = 'pizza', acao = 'filtrar-cat', cores = null, maxF = 6, rotulo = 'Distribuição' } = {}) {
  const corta = itens.length > maxF + 1;
  const top = corta ? itens.slice(0, maxF) : itens;
  const resto = corta ? itens.slice(maxF) : [];
  const somaResto = arred(resto.reduce((s, [, v]) => s + v, 0));
  const fatias = top.map(([c, v], i) => ({ c, v, cor: corTema(cores?.[i] || CORES_PIZZA[i]) }));
  if (resto.length) fatias.push({ c: `Outras (${resto.length})`, v: somaResto, cor: COR_OUTRAS, outras: true });
  const soma = fatias.reduce((s, f) => s + f.v, 0) || 1;
  const tot = total || soma;
  const R = 96, C = 100;
  const pt = a => `${(C + R * Math.sin(a)).toFixed(2)} ${(C - R * Math.cos(a)).toFixed(2)}`;
  let ang = 0;
  const pct = v => `${numero(Math.round(v / tot * 100))}%`;
  const attrs = (f, i) => f.outras ? `data-acao="pz-outras" data-alvo="${id}Resto"` : acao ? `data-acao="${acao}" data-cat="${esc(f.c)}"` : '';
  const tag = f => (f.outras || acao ? 'button' : 'div');
  const paths = fatias.map((f, i) => {
    const a0 = ang, a1 = ang + f.v / soma * Math.PI * 2;
    ang = a1;
    const d = fatias.length === 1 ? `M${C} ${C - R}A${R} ${R} 0 1 1 ${C - 0.01} ${C - R}Z`
      : `M${C} ${C}L${pt(a0)}A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1)}Z`;
    return `<path class="pz-fatia ${f.outras || acao ? '' : 'pz-fixa'}" d="${d}" fill="${f.cor}" data-pz="${i}" ${attrs(f, i)}><title>${esc(f.c)}: ${moeda(f.v)} (${pct(f.v)})</title></path>`;
  }).join('');
  const leg = fatias.map((f, i) => `<${tag(f)} class="pz-item" data-pz="${i}" ${attrs(f, i)} ${f.outras ? 'aria-expanded="false"' : ''} ${tag(f) === 'button' ? `aria-label="${esc(f.c)}: ${moeda(f.v)}, ${pct(f.v)}"` : ''}>
      <span class="pz-cor" style="background:${f.cor}"></span><span class="pz-nome">${esc(f.c)}</span><span class="pz-val">${moeda(f.v)}</span><span class="pz-pct">${pct(f.v)}</span>
    </${tag(f)}>`).join('');
  const extra = resto.length ? `<div class="pz-resto" id="${id}Resto" hidden>${resto.map(([c, v]) => `<${acao ? 'button' : 'div'} class="pz-item pz-sub" ${acao ? `data-acao="${acao}" data-cat="${esc(c)}" aria-label="${esc(c)}: ${moeda(v)}, ${pct(v)}"` : ''}><span class="pz-cor"></span><span class="pz-nome">${esc(c)}</span><span class="pz-val">${moeda(v)}</span><span class="pz-pct">${pct(v)}</span></${acao ? 'button' : 'div'}>`).join('')}</div>` : '';
  return `<div class="pz-caixa"><div class="pz ${movimento() ? 'anim' : ''}" id="${id}">
    <svg class="pz-svg" viewBox="0 0 200 200" role="img" aria-label="${esc(rotulo)}: ${esc(fatias.map(f => `${f.c} ${pct(f.v)}`).join(', '))}">${paths}</svg>
    <div class="pz-leg">${leg}${extra}</div>
  </div></div>`;
}

/** Liga as pizzas da tela: destaque junto (fatia + legenda) e animação de entrada. */
function ligarPizzas() {
  for (const pz of document.querySelectorAll('#view .pz')) {
    if (pz.classList.contains('anim')) requestAnimationFrame(() => requestAnimationFrame(() => pz.classList.add('on')));
    const marcar = i => {
      pz.classList.toggle('foco', i != null);
      for (const el of pz.querySelectorAll('[data-pz]')) el.classList.toggle('ativo', el.dataset.pz === i);
    };
    for (const el of pz.querySelectorAll('[data-pz]')) {
      el.addEventListener('pointerenter', () => marcar(el.dataset.pz));
      el.addEventListener('pointerleave', () => marcar(null));
      el.addEventListener('focus', () => marcar(el.dataset.pz));
      el.addEventListener('blur', () => marcar(null));
    }
  }
}



// ------------------------------------------------------------ Painel (visão geral)

const pctTxt = (x, casas = 0) => `${numero(x * 100, casas)}%`;
const pctSinal = (x, casas = 0) => `${x > 0 ? '+' : ''}${numero(x * 100, casas)}%`;
const mesRot = k => mesAbrev(Number(k.slice(5)));

function kpiPainel({ id, rot, val, cls = '', sub = '', est = 'neutro', dica = '', card = false }) {
  return `<div class="pn-kpi ${card ? 'pn-card' : ''} pn-est-${est}" ${id ? `data-kpi="${id}"` : ''}>
    <div class="pn-kpi-rot"><span class="pn-ponto" aria-hidden="true"></span>${rot}${dica ? `<span class="sr">${esc(dica)}</span>` : ''}</div>
    <div class="pn-kpi-val ${cls}">${val}</div>
    ${sub ? `<div class="pn-kpi-sub">${sub}</div>` : ''}
  </div>`;
}

/** Resultado do mês em destaque: o saldo grande, entradas e saídas, e quanto das entradas já saiu. */
function heroResultado(k, T, { futuro, passado }) {
  const pct = T.ent > 0 ? T.sai / T.ent : null;
  const msg = !T.n ? 'sem lançamentos no mês'
    : T.ent <= 0 ? `${moeda(T.sai)} de saídas, sem entradas`
    : T.saldo >= 0 ? `${futuro ? 'devem sobrar' : passado ? 'sobraram' : 'sobram'} ${pctTxt(T.saldo / T.ent)} das entradas`
    : `as saídas ${futuro ? 'devem passar' : passado ? 'passaram' : 'passam'} as entradas em ${moeda(-T.saldo)}`;
  return `<div class="card pn-hero pn-est-${k.est}" data-kpi="resultado">
    <div class="pn-kpi-rot"><span class="pn-ponto" aria-hidden="true"></span>${k.rot}</div>
    <div class="pn-hero-topo">
      <div class="pn-kpi-val pn-hero-val ${k.cls}">${k.val}</div>
      <div class="pn-hero-msg">${msg}</div>
    </div>
    <div class="pn-hero-es">
      <div class="pn-hero-ent"><span>Entradas</span><b>${moeda(T.ent)}</b></div>
      <div class="pn-hero-sai"><span>Saídas</span><b>${moeda(T.sai)}</b></div>
    </div>
    ${pct !== null ? `<div class="pn-hero-barra" role="img" aria-label="As saídas são ${pctTxt(pct)} das entradas"><span style="width:${Math.min(100, pct * 100).toFixed(1)}%" class="${pct > 1 ? 'passou' : ''}"></span></div>
    <div class="pn-hero-leg"><span>saídas: ${pctTxt(pct)} das entradas</span><span>${pct > 1 ? `passou ${moeda(T.sai - T.ent)}` : `resta ${moeda(T.ent - T.sai)}`}</span></div>` : ''}
  </div>`;
}

/** Indicadores do patrimônio no fim do mês m (patrimônio líquido, reserva, endividamento, rendimento). */
function kpisPatrimonio(m) {
  const pat = st.prefs.patrimonio;
  const ant = somarMes(m, -1);
  const r = resumoMes(pat.itens, m), rAnt = resumoMes(pat.itens, ant);
  const res = reserva(pat.itens, m, gastoMedioMensal(m).valor, pat.metaMeses);
  const endiv = r.ativos > 0 ? r.dividas / r.ativos : r.dividas > 0 ? 1 : null;
  const apl = resumoAplicado(pat.itens, m);
  const estRes = res.meses === null ? 'neutro' : res.meses >= pat.metaMeses ? 'ok' : res.meses >= Math.min(3, pat.metaMeses / 2) ? 'lim' : 'crit';
  const varPat = rAnt.temDados && r.temDados ? arred(r.liquido - rAnt.liquido) : null;
  return { temDados: r.temDados, kpis: [
    { id: 'patrimonio', rot: 'Patrimônio líquido', val: r.temDados ? moedaSinal(r.liquido) : '—', cls: r.temDados ? clsValor(r.liquido) : '',
      sub: !r.temDados ? 'cadastre na aba Patrimônio' : varPat === null ? 'primeiro mês registrado' : `${moedaSinal(varPat)} vs. ${esc(nomeMes(ant).split(' ')[0])}`,
      est: varPat === null ? 'neutro' : varPat >= 0 ? 'ok' : 'crit' },
    { id: 'reserva', rot: 'Reserva de emergência', val: res.meses === null ? (res.valor ? moeda(res.valor) : '—') : `${numero(res.meses, 1)} meses`,
      sub: res.meses === null ? (res.valor ? 'lance os gastos para ver quantos meses cobre' : 'classe "Reserva de emergência" no Patrimônio') : `${moeda(res.valor)} · meta de ${numero(pat.metaMeses)} meses`, est: estRes },
    { id: 'endividamento', rot: 'Endividamento', val: endiv === null ? '—' : pctTxt(endiv), cls: estadoEndividamento(endiv) === 'crit' ? 'neg' : '',
      sub: endiv === null ? 'sem dados no Patrimônio' : r.dividas ? `dívidas ${moeda(r.dividas)} sobre ${moeda(r.ativos)} de bens` : 'nenhuma dívida registrada', est: estadoEndividamento(endiv) },
    { id: 'rentabilidade', rot: 'Rendimento dos investimentos', val: apl ? pctSinal(apl.pct, 1) : '—', cls: apl ? clsValor(apl.ganho) : '',
      sub: apl ? `${moedaSinal(apl.ganho)} desde a aplicação` : 'informe o valor inicial investido', est: apl ? (apl.ganho >= 0 ? 'ok' : 'crit') : 'neutro' },
  ] };
}

/** Painel: quanto saiu em cada cartão e quanto entrou e saiu em dinheiro (débito, Pix, conta) nos lançamentos do mês. */
function formasHTML(ts, m, { futuro, passado }) {
  const cs = cartoesDoMes(ts);
  const ks = chavesCartao();
  let dEnt = 0, dSai = 0, nD = 0;
  for (const t of ts) {
    if (ehEntreContas(t) || ehEstornoCartao(t, ks) || t.pagamento === 'credito') continue;
    if (t.valor > 0) dEnt += t.valor; else dSai -= t.valor;
    nD++;
  }
  dEnt = arred(dEnt); dSai = arred(dSai);
  const totCart = arred(cs.reduce((a, c) => a + c.total, 0));
  const ate = futuro ? 'agendado' : passado ? '' : 'até hoje';
  return `<section class="card pn-formas" aria-label="Cartões e dinheiro">
    <div class="sec-linha"><h2 class="sec">Cartões e dinheiro</h2><span class="nota" style="margin:0">${esc(nomeMes(m))}${ate ? ` · ${ate}` : ''}</span></div>
    <div class="pn-formas-grade ${cs.length > 1 ? 'cheia' : ''}">
      <button class="pn-din ${Math.max(dEnt, dSai) >= 1e5 ? 'longo' : ''}" data-acao="pn-dinheiro" aria-label="${esc(`Dinheiro, débito e Pix: entradas ${moeda(dEnt)}, saídas ${moeda(dSai)}, ${numero(nD)} ${nD === 1 ? 'lançamento' : 'lançamentos'}`)}">
        <span class="pn-din-cab"><b>Dinheiro, débito e Pix</b><small>${numero(nD)} ${nD === 1 ? 'lançamento' : 'lançamentos'}</small></span>
        <span class="pn-din-v"><small>Entradas</small><b class="${dEnt ? 'pos' : 'zero'}">${dEnt ? `+${moeda(dEnt)}` : '—'}</b></span>
        <span class="pn-din-v"><small>Saídas</small><b class="${dSai ? 'neg' : 'zero'}">${dSai ? `−${moeda(dSai)}` : '—'}</b></span>
      </button>
      ${cs.map(c => botaoCartao(c).replace('data-acao="cartao"', 'data-acao="pn-cartao"').replace(/ on"/, '"')).join('')}
      ${cs.length ? '' : `<button class="cartao cartao-sem pn-cartao-add" data-acao="cartao-novo"><span class="cartao-nome">+ Adicionar cartão</span><span class="cartao-num cartao-txt">para ver o gasto de cada um</span></button>`}
    </div>
    <p class="nota">${cs.length ? `Cartões: ${moeda(totCart)} em compras${cs.some(c => c.estornos) ? ', já sem estornos' : ''}. ` : ''}Dinheiro inclui débito, Pix e conta; Pix entre contas suas fica de fora. Toque para ver os lançamentos.</p>
  </section>`;
}

function renderPainel() {
  const m = st.mes, hoje = hojeISO(), atual = mesISO();
  const futuro = m > atual, corrente = m === atual;
  const ts = futuro ? txDoMes(m) : doMesP(st.tx, m, hoje);
  const T = totais(ts);
  const ant = somarMes(m, -1);
  const pat = st.prefs.patrimonio;
  const r = resumoMes(pat.itens, m), rAnt = resumoMes(pat.itens, ant);
  const gasto = gastoMedioMensal(m);
  const res = reserva(pat.itens, m, gasto.valor, pat.metaMeses);
  const orc = orcamentoDoMes(m).valores;
  const totOrc = arred(Object.values(orc).reduce((s, v) => s + (v > 0 ? v : 0), 0));
  const dias = corrente ? Number(hoje.slice(8)) : diasNoMes(m);
  const proj = projecaoMes(T.consumo, m, hoje);
  const renda = rendaMedia(st.tx, m);
  const comp = m >= atual ? compromissos(st.tx, m, 6) : [];
  const totComp = arred(comp.reduce((s, x) => s + x.tot, 0));
  const pctComp = comp.length && renda.valor > 0 ? totComp / comp.length / renda.valor : null;
  const endiv = r.ativos > 0 ? r.dividas / r.ativos : r.dividas > 0 ? 1 : null;
  const apl = resumoAplicado(pat.itens, m);

  // ---- KPIs
  const estOrc = totOrc ? estadoOrc(T.sai, totOrc) : 'neutro';
  const estRes = res.meses === null ? 'neutro' : res.meses >= pat.metaMeses ? 'ok' : res.meses >= Math.min(3, pat.metaMeses / 2) ? 'lim' : 'crit';
  const varPat = rAnt.temDados && r.temDados ? arred(r.liquido - rAnt.liquido) : null;
  const kpis = [
    { id: 'resultado', rot: futuro ? 'Resultado previsto' : 'Resultado do mês', val: moedaSinal(T.saldo), cls: clsValor(T.saldo),
      sub: `entradas ${moeda(T.ent)} · saídas ${moeda(T.sai)}`, est: !T.n ? 'neutro' : T.saldo < 0 ? 'crit' : T.ent && T.sai / T.ent >= 0.85 ? 'lim' : 'ok' },
    { id: 'poupanca', rot: 'Taxa de poupança', val: T.taxaPoupanca === null ? '—' : pctSinal(T.taxaPoupanca), cls: T.taxaPoupanca === null ? '' : clsValor(T.taxaPoupanca),
      sub: T.taxaPoupanca === null ? 'sem entradas no mês' : `guardou ${moedaSinal(T.poupanca)} · meta: ${numero(metaPoupanca())}%`, est: estadoPoupanca(T.taxaPoupanca, metaPoupanca()) },
    { id: 'dia', rot: 'Gasto médio por dia', val: T.consumo ? moeda(T.consumo / dias) : '—',
      sub: proj !== null ? `no ritmo atual, o mês fecha com ${moeda(proj)} de gastos <span class="etq etq-agend">estimado</span>` : `${moeda(T.consumo)} em ${numero(dias)} dias, sem investimentos` },
    { id: 'orcamento', rot: 'Orçamento usado', val: totOrc ? pctTxt(T.sai / totOrc) : '—', cls: estOrc === 'crit' ? 'neg' : '',
      sub: totOrc ? `${moeda(T.sai)} de ${moeda(totOrc)}${T.sai > totOrc ? ` · passou ${moeda(T.sai - totOrc)}` : ` · restam ${moeda(totOrc - T.sai)}`}` : 'defina na aba Orçamento', est: estOrc },
    { id: 'comprometido', rot: 'Comprometido à frente', val: comp.length ? moeda(totComp) : '—',
      sub: !comp.length ? 'só no mês atual ou futuro' : pctComp !== null ? `${pctTxt(pctComp)} da renda média por mês, nos próximos 6 meses` : 'parcelas e contas dos próximos 6 meses', est: estadoComprometido(pctComp) },
    { id: 'credito', rot: 'Compras no crédito', val: T.sai ? pctTxt(T.cred / T.sai) : '—',
      sub: T.sai ? `${moeda(T.cred)} no crédito · ${moeda(T.din)} em dinheiro` : 'sem saídas no mês' },
  ];
  const kpiPor = id => kpis.find(k => k.id === id);
  const grupoMes = ['resultado', 'poupanca', 'dia', 'orcamento', 'credito', 'comprometido'].map(kpiPor);
  const crit = kpis.filter(k => k.est === 'crit'), lim = kpis.filter(k => k.est === 'lim');
  const nomes = l => l.map(k => k.rot.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' e $1');
  const alerta = !T.n ? ['neutro', `Ainda não há lançamentos em ${esc(nomeMes(m))}. Lance entradas e saídas para ver a avaliação do mês.`]
    : crit.length ? ['crit', `<b>${numero(crit.length)} ${crit.length === 1 ? 'indicador pede' : 'indicadores pedem'} atenção:</b> ${esc(nomes(crit))}.${lim.length ? ` No limite: ${esc(nomes(lim))}.` : ''}`]
    : lim.length ? ['lim', `<b>No limite:</b> ${esc(nomes(lim))}. Os demais indicadores estão em dia.`]
    : ['ok', `Todos os indicadores do mês avaliados estão em dia em ${esc(nomeMes(m))}.`];

  // ---- saldo dia a dia
  const temConta = rAnt.linhas.some(l => l.item.grupo === 'conta');
  const cal = calendario(st.tx, m, hoje, temConta ? rAnt.grupos.conta : 0);
  const algumPrev = cal.dias.some(d => d.previsto && d.n);


  // ---- gastos por categoria × orçamento
  const porCat = new Map();
  for (const t of ts) if (contaNasSaidas(t)) porCat.set(t.categoria || 'Outros', arred((porCat.get(t.categoria || 'Outros') || 0) - t.valor));
  for (const [c, v] of Object.entries(orc)) if (v > 0 && !porCat.has(c)) porCat.set(c, 0);
  const cats = [...porCat].filter(([c, v]) => v || orc[c] > 0).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...cats.map(([c, v]) => Math.max(v, orc[c] || 0)));
  const catsHTML = cats.length ? `<section class="card meia db-par">
      <div class="sec-linha"><h2 class="sec">Para onde foi o dinheiro</h2><span class="nota sec-tot">${moeda(-T.sai)}</span></div>
      <div class="pn-cats ${movimento() ? 'anim' : ''}" id="pnCats">
        ${cats.map(([c, v]) => {
          const o = orc[c] || 0, e = estadoOrc(v, o);
          return `<button class="pn-cat" data-acao="filtrar-cat" data-cat="${esc(c)}" aria-label="${esc(c)}: ${moeda(v)}${o ? ` de ${moeda(o)} orçados` : ''}">
            <span class="pn-cat-nome">${esc(c)}</span>
            <span class="pn-cat-trilha"><span class="pn-cat-fill pn-orc-${e}" style="--w:${(Math.max(0, v) / maxCat * 100).toFixed(1)}%"></span>${o ? `<span class="pn-cat-meta" style="left:${(o / maxCat * 100).toFixed(1)}%"></span>` : ''}</span>
            <span class="pn-cat-val">${moeda(v)}<span class="pn-cat-sub">${T.sai ? `${pctTxt(v / T.sai)} · ` : ''}${o ? `de ${compacto(o)}` : 'sem orçamento'}</span></span>
          </button>`;
        }).join('')}
      </div>
      <div class="pn-legenda"><span><i class="pn-orc-ok"></i>dentro do orçamento</span><span><i class="pn-orc-lim"></i>acima de 85%</span><span><i class="pn-orc-crit"></i>passou</span><span><i class="pn-meta-i"></i>orçado</span></div>
      <p class="nota">Saídas do mês por categoria, da maior para a menor, com a parte de cada uma no total e o orçamento. Toque numa categoria para ver os lançamentos.</p>
    </section>` : '';
  const agend = corrente ? txDoMes(m).filter(t => t.data > hoje) : [];
  const nAgend = agend.length, totAgend = arred(agend.reduce((s2, t) => s2 + t.valor, 0));

  // ---- KPIs isolados do mês (preenchem as colunas ao lado dos gráficos)
  const ehGasto = t => t.valor < 0 && !ehEntreContas(t) && t.categoria !== 'Investimentos';
  const gastosMes = ts.filter(ehGasto);
  const comEstorno = t => ehGasto(t) || (ehEstorno(t) && !ehEntreContas(t) && t.categoria !== 'Investimentos'); // por categoria, o estorno abate
  const somaGastos = l => arred(-l.reduce((s2, t) => s2 + t.valor, 0));
  const totGastosMes = somaGastos(gastosMes);
  const agrupa = (lista, chave) => { const mp = new Map(); for (const t of lista) mp.set(chave(t), arred((mp.get(chave(t)) || 0) - t.valor)); return [...mp].sort((a, b) => b[1] - a[1]); };
  const maiorG = gastosMes.reduce((a, t) => (!a || t.valor < a.valor ? t : a), null);
  const SEM = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const semTop = agrupa(gastosMes, t => new Date(`${t.data}T12:00:00`).getDay())[0];
  const limDia = corrente ? Number(hoje.slice(8)) : 31;
  const gastosAnt = doMesP(st.tx, ant, hoje).filter(t => comEstorno(t) && Number(t.data.slice(8)) <= limDia);
  const porCatAnt = new Map(agrupa(gastosAnt, t => t.categoria || 'Outros'));
  const subiu = agrupa(ts.filter(comEstorno), t => t.categoria || 'Outros').map(([c, v]) => [c, v, arred(v - (porCatAnt.get(c) || 0))]).filter(x => x[2] > 0).sort((a, b) => b[2] - a[2])[0];
  const credMes = gastosMes.filter(t => t.pagamento === 'credito');
  const entradasMes = ts.filter(t => !contaNasSaidas(t) && !ehEntreContas(t));
  const maiorE = entradasMes.reduce((a, t) => (!a || t.valor > a.valor ? t : a), null);
  const quando = corrente ? 'até o mesmo dia' : 'no mês inteiro';
  // ---- ritmo dos gastos e calendário de gastos por dia
  const gd = gastosPorDia(st.tx, m, hoje), gAnt = gastosPorDia(st.tx, ant, hoje);
  const vividos = gd.dias.filter(d => !d.previsto), totDias = gd.total;
  const fds = vividos.filter((d, i) => [0, 6].includes((gd.offset + i) % 7)), nFds = fds.length;
  const vFds = arred(fds.reduce((s2, d) => s2 + d.valor, 0));
  const temAnt = gAnt.dias.some(d => d.n), nomeAnt = nomeMes(ant).split(' ')[0], nomeM = nomeMes(m).split(' ')[0];
  const temGasto = vividos.some(d => d.n);
  const difR = temGasto && temAnt ? arred(totDias - gAnt.dias[Math.min(vividos.length, gAnt.dias.length) - 1].acum) : null;
  const ritmoHTML = temGasto ? `<section class="card pn-ritmo">
      <div class="sec-linha"><h2 class="sec">Ritmo dos gastos</h2><span class="nota sec-tot">${corrente ? `até o dia ${numero(vividos.length)}` : esc(nomeM)}</span></div>
      <p class="pn-frase">${difR === null ? `<b>${moeda(totDias)}</b> em gastos. Sem lançamentos em ${esc(nomeAnt)} para comparar.` : difR === 0 ? `Igual a ${esc(nomeAnt)} ${quando}` : `<b class="${difR > 0 ? 'neg' : 'pos'}">${moeda(Math.abs(difR))} a ${difR > 0 ? 'mais' : 'menos'}</b> que em ${esc(nomeAnt)} ${quando}`}</p>
      <div class="pn-legenda"><span><i class="pn-neg"></i>${esc(nomeM)}</span>${temAnt ? `<span><i class="ritmo-i-ant"></i>${esc(nomeAnt)}</span>` : ''}</div>
      <div class="graf" id="pnGrafRitmo"></div>
    </section>` : '';
  const caro = vividos.reduce((a, d) => (d.valor > (a?.valor || 0) ? d : a), null), nZero = vividos.filter(d => !d.n).length;
  const calHTML = gd.dias.some(d => d.n) ? `<section class="card pn-gdia">
      <div class="sec-linha"><h2 class="sec">Gastos por dia</h2><span class="nota sec-tot">${esc(nomeM)}</span></div>
      <p class="pn-frase">${caro ? `Dia mais caro: <b>${caro.dia}</b>, com <b>${moeda(caro.valor)}</b> · ` : ''}${vividos.length ? `<b>${numero(nZero)}</b> ${nZero === 1 ? 'dia' : 'dias'} sem gastar` : 'Só o que já está agendado'}</p>
      <div class="gdia-grade gdia-sem" aria-hidden="true">${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map(x => `<span>${x}</span>`).join('')}</div>
      <div class="gdia-grade" id="pnDias">
        ${gd.dias.map((d, i) => {
          const cls = `gdia n${d.nivel}${d.previsto ? ' prev' : ''}${d.hoje ? ' hoje' : ''}`, pos = i ? '' : ` style="grid-column-start:${gd.offset + 1}"`;
          const dentro = `<span class="gdia-d">${d.dia}</span><span class="gdia-v">${d.n ? (Math.abs(d.valor) < 1e5 ? numero(Math.round(d.valor)) : compacto(d.valor)) : ''}</span>`;
          return d.n ? `<button type="button" class="${cls}"${pos} data-acao="pn-dia" data-dia="${d.iso}" aria-label="${esc(`${dataLonga(d.iso)}: ${moeda(d.valor)}${d.previsto ? ' agendados' : ''}, ${numero(d.n)} ${d.n === 1 ? 'lançamento' : 'lançamentos'}`)}">${dentro}</button>` : `<div class="${cls}"${pos}>${dentro}</div>`;
        }).join('')}
      </div>
      <div class="gdia-leg"><span>menos</span>${[0, 1, 2, 3, 4].map(n => `<i class="gdia n${n}"></i>`).join('')}<span>mais</span>${corrente ? '<span class="gdia-leg-t">contorno: hoje · tracejado: próximos dias</span>' : ''}</div>
      <p class="nota">Toque num dia para ver os lançamentos. Investimentos não contam.</p>
    </section>` : '';
  const kpisMesA = [
    { id: 'm-maior', rot: 'Maior gasto do mês', val: maiorG ? moeda(-maiorG.valor) : '—',
      sub: maiorG ? `${esc(maiorG.descricao || maiorG.categoria)} · ${esc(dataCurta(maiorG.data))} · ${esc(maiorG.categoria || 'Outros')}` : 'sem gastos no mês' },
    { id: 'm-fds', rot: 'Gastos no fim de semana', val: nFds && totDias ? moeda(vFds) : '—',
      sub: !totDias ? 'sem gastos no mês' : !nFds ? 'nenhum fim de semana até aqui' : `${pctTxt(vFds / totDias)} do mês · média de ${moeda(vFds / nFds)} por dia` },
    { id: 'm-subiu', rot: 'Categoria que mais subiu', val: subiu ? esc(subiu[0]) : '—', cls: subiu ? 'neg' : '',
      sub: subiu ? `+${moeda(subiu[2])} vs. ${esc(nomeMes(ant).split(' ')[0])} ${quando}` : `nenhuma subiu vs. ${esc(nomeMes(ant).split(' ')[0])}` },
    { id: 'm-semana', rot: 'Dia da semana com mais gastos', val: semTop ? SEM[semTop[0]] : '—',
      sub: semTop ? `${moeda(semTop[1])} · ${pctTxt(semTop[1] / (totGastosMes || 1))} dos gastos do mês` : 'sem gastos no mês' },
  ];
  const kpisMesB = [
    { id: 'm-ticket', rot: 'Compra média no cartão', val: credMes.length ? moeda(somaGastos(credMes) / credMes.length) : '—',
      sub: credMes.length ? `${numero(credMes.length)} ${credMes.length === 1 ? 'compra' : 'compras'} · ${moeda(somaGastos(credMes))} no crédito` : 'sem compras no crédito no mês' },
    { id: 'm-entrada', rot: 'Maior entrada do mês', val: maiorE ? moeda(maiorE.valor) : '—', cls: maiorE ? 'pos' : '',
      sub: maiorE ? `${esc(maiorE.descricao || maiorE.categoria)} · ${esc(dataCurta(maiorE.data))}${T.ent ? ` · ${pctTxt(maiorE.valor / T.ent)} das entradas` : ''}` : 'sem entradas no mês' },
  ];
  const isol = l => `<div class="db-isolados">${l.map(k => kpiPainel({ ...k, card: true })).join('')}</div>`;

  // os indicadores vão para onde houver altura sobrando: a lista de categorias cresce com o mês, os gráficos não
  const kpisMes = isol([...kpisMesA, ...kpisMesB]), grafs = ritmoHTML + calHTML;
  const lugar = !catsHTML || !grafs ? '' : cats.length >= 17 && innerWidth >= 1200 ? 'dir' : cats.length > 10 ? 'baixo' : 'esq';
  const detalhe = !catsHTML ? grafs + kpisMes
    : !grafs ? `${catsHTML}<div class="meia db-par db-coluna">${kpisMes}</div>`
    : lugar === 'esq' ? `<div class="meia db-par db-coluna pn-col">${catsHTML.replace('card meia db-par', 'card')}${kpisMes}</div><div class="meia db-par db-coluna pn-col">${grafs}</div>`
    : `${catsHTML}<div class="meia db-par db-coluna pn-col">${grafs}${lugar === 'dir' ? kpisMes : ''}</div>${lugar === 'baixo' ? `<div class="pn-kpis-larg">${kpisMes}</div>` : ''}`;

  $('#view').innerHTML = `
    ${st.erro ? `<div class="card"><div class="alerta alerta-crit" style="margin:0"><span>${esc(st.erro)}</span></div></div>` : ''}
    <section class="card">
      <p class="kpi-rot">${esc(comNome(`Sua vida financeira em ${nomeMes(m)}`))}${futuro ? ' <span class="etq etq-agend">agendado</span>' : corrente ? ' até hoje' : ''}</p>
      <div class="alerta alerta-${alerta[0]}" style="margin-top:8px"><span>${alerta[1]}</span></div>
    </section>

    <section class="pn-mes" aria-label="O mês">
      ${heroResultado(kpiPor('resultado'), T, { futuro, passado: m < atual })}
      ${formasHTML(ts, m, { futuro, passado: m < atual })}
      <div class="pn-cards">${grupoMes.slice(1).map(k => kpiPainel({ ...k, card: true })).join('')}</div>
      <p class="nota pn-mes-nota">Bolinha verde: em dia. Âmbar: no limite. Vermelha: pede atenção. Cinza: sem dado para avaliar. Referências: poupar ${numero(metaPoupanca())}% ou mais das entradas (a sua meta, definida no gráfico Taxa de poupança do Dashboard Anual); parcelas futuras abaixo de 30% da renda. Os indicadores de patrimônio estão na aba Patrimônio.</p>
    </section>

    <button type="button" class="cs-abrir" data-acao="consultor-abrir" aria-haspopup="dialog" title="Consultor financeiro: previsão do mês, cortes e próximos meses">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z"/></svg><span>Consultor</span>
    </button>
    <h2 class="pn-titulo">O mês em detalhe</h2>

    ${detalhe}

    <section class="card ${totComp > 0 ? 'meia db-par' : ''}">
      <div class="sec-linha"><h2 class="sec">Saldo dia a dia</h2><span class="nota sec-tot">${esc(nomeMes(m).split(' ')[0])}</span></div>
      ${algumPrev || futuro ? '<div class="pn-legenda" style="margin:0 0 6px"><span><i class="pn-leg-prev"></i>tracejado: previsto (só o que já está agendado)</span></div>' : ''}
      <div class="graf" id="pnGrafDia"></div>
      <p class="nota">${temConta ? `Parte de <b>${moeda(cal.saldoInicial)}</b>, o saldo em contas de ${esc(nomeMes(ant))} no Patrimônio,` : 'Parte de zero (cadastre suas contas no Patrimônio para partir do saldo real)'} e soma as entradas e saídas de cada dia. Ponto mais baixo: dia ${cal.dias.reduce((a, d) => d.saldo < a.saldo ? d : a, cal.dias[0]).dia}. Toque na linha para ver o dia.${nAgend ? ` Ainda agendado até o fim do mês: <b class="${clsValor(totAgend)}">${moedaSinal(totAgend)}</b> em ${numero(nAgend)} ${nAgend === 1 ? 'lançamento' : 'lançamentos'}. <button class="link" data-acao="ver-agendados">Ver</button>` : ''}</p>
    </section>

    ${totComp > 0 ? `<section class="card meia db-par">
      <div class="sec-linha"><h2 class="sec">Compromissos dos próximos meses</h2></div>
      <div class="pn-legenda" style="margin:0 0 6px"><span><i class="pn-leg-prev"></i>previsto (parcelas e contas agendadas)</span>${renda.valor ? '<span><i class="pn-leg-ref"></i>renda média</span>' : ''}</div>
      <div class="graf" id="pnGrafComp"></div>
      <p class="nota">Total: ${moeda(totComp)}. Saídas já lançadas para cada mês. Os gastos do dia a dia desses meses ainda não aparecem.${renda.valor ? ` Renda média: ${moeda(renda.valor)} (${numero(renda.n)} ${renda.n === 1 ? 'mês' : 'meses'} anteriores).` : ''}</p>
    </section>` : ''}

    <p class="nota" style="padding:0 4px">Calculado com ${numero(T.n)} ${T.n === 1 ? 'lançamento' : 'lançamentos'} de ${esc(nomeMes(m))}${corrente ? ' até hoje' : ''} e com os valores da aba Patrimônio. O painel não sabe o saldo do banco: ele usa o que foi lançado e informado aqui.</p>
  `;

  st.csSaldo = temConta ? rAnt.grupos.conta : null;
  if ($('#dlgConsultor').open) renderConsultor($('#csCorpo'), st.csSaldo);

  // gráficos: desenhados agora e de novo quando a largura muda
  const animar = movimento() && st.pnAnimado !== m;
  st.pnAnimado = m;
  st.pnDesenhar = (anim = false) => {
    const g3 = $('#pnGrafDia');
    const iHoje = cal.dias.findIndex(d => d.previsto);
    const iMin = cal.dias.reduce((a, d, i) => d.saldo < cal.dias[a].saldo ? i : a, 0);
    if (g3) desenharLinha(g3, {
      rotulos: cal.dias.map(d => String(d.dia)), valores: cal.dias.map(d => d.saldo), incluirZero: true, animar: anim, semPontos: true,
      previstoDesde: iHoje > 0 ? iHoje - 1 : iHoje === 0 ? 0 : null,
      marca: { i: iMin, rotulo: `dia ${cal.dias[iMin].dia}` },
      fmtEixo: compacto, fmtFim: moedaSinal, aria: `Saldo dia a dia em ${nomeMes(m)}`,
      tip: i => {
        const d = cal.dias[i];
        const doDia = st.tx.filter(t => t.data === d.iso);
        return `<b>${esc(dataLonga(d.iso))}</b>${d.previsto ? ' · previsto' : ''}<br>Saldo <span class="${clsValor(d.saldo)}">${moedaSinal(d.saldo)}</span>${d.n ? ` · no dia <span class="${clsValor(d.mov)}">${moedaSinal(d.mov)}</span>` : ''}${doDia.slice(0, 3).map(t => `<br>${esc(t.descricao || t.categoria)} <span class="${clsValor(t.valor)}">${moedaSinal(t.valor)}</span>`).join('')}${doDia.length > 3 ? `<br>+ ${numero(doDia.length - 3)}` : ''}`;
      },
    });
    const gr = $('#pnGrafRitmo');
    if (gr) desenharRitmo(gr, {
      atual: vividos.map(d => d.acum), anterior: temAnt ? gAnt.dias.map(d => d.acum) : null, corrente, animar: anim, fmt: moeda,
      aria: `Gastos somados dia a dia em ${nomeMes(m)}${temAnt ? ` e em ${nomeMes(ant)}` : ''}`,
      tip: i => {
        const a = vividos[i], b = temAnt ? gAnt.dias[i] : null;
        return `<b>Até o dia ${i + 1}</b>${a ? `<br>${esc(nomeM)}: ${moeda(a.acum)}` : ''}${b ? `<br>${esc(nomeAnt)}: ${moeda(b.acum)}` : ''}${a && b && a.acum !== b.acum ? `<br><span class="${a.acum > b.acum ? 'neg' : 'pos'}">${moeda(Math.abs(arred(a.acum - b.acum)))} a ${a.acum > b.acum ? 'mais' : 'menos'}</span>` : ''}`;
      },
    });
    const g4 = $('#pnGrafComp');
    if (g4) desenharBarras(g4, {
      rotulos: comp.map(x => mesRot(x.m)), series: [{ nome: 'Compromissos', cls: 'neg', valores: comp.map(x => x.tot) }],
      previsto: comp.map(() => true), linhaRef: renda.valor || null, animar: anim,
      aria: 'Saídas já agendadas nos próximos 6 meses',
      tip: i => { const x = comp[i]; return `<b>${esc(nomeMes(x.m))}</b> · previsto<br><span class="neg">${moeda(x.tot)}</span> em ${numero(x.n)} ${x.n === 1 ? 'lançamento' : 'lançamentos'}${renda.valor ? `<br>${pctTxt(x.tot / renda.valor)} da renda média` : ''}`; },
    });
  };
  st.pnDesenhar(animar);
  const pc = $('#pnCats');
  if (pc && pc.classList.contains('anim')) requestAnimationFrame(() => requestAnimationFrame(() => pc.classList.add('on')));
  ligarPizzas();
}

// ------------------------------------------------------------ Dashboard (o ano inteiro)

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Saldo consolidado (contas + investimentos) do Patrimônio no mês m: o último informado até lá. */
function saldoConsolidado(m) {
  const r = resumoMes(st.prefs.patrimonio?.itens || [], m);
  const contas = r.grupos.conta, inv = r.grupos.investimento;
  return { contas, investimentos: inv, total: arred(contas + inv), liquido: r.liquido, temDados: r.linhas.some(l => l.item.grupo === 'conta' || l.item.grupo === 'investimento') };
}

/**
 * Ganhos acumulados no ano (KPIs, gráfico mês a mês e tabela ano a ano). Desde a 2.39 fica no Dashboard.
 * Devolve o HTML do card e a função que desenha o gráfico.
 */
function ganhosAno(ano, hoje) {
  const pat = st.prefs.patrimonio;
  const anos = ganhosPorAno(st.tx, hoje);
  const gA = anos.find(x => x.ano === ano);
  let rendAno = null;
  if (gA) for (const x of gA.mensal) {
    const mv = movInvestimentos(x.m);
    const r1 = rendimentoEstimado(pat.itens, x.m, mv.aportes, mv.resgates);
    if (r1) rendAno = arred((rendAno || 0) + r1.rend);
  }
  const totGeral = anos.reduce((acc, x) => ({ ent: arred(acc.ent + x.ent), saldo: arred(acc.saldo + x.saldo) }), { ent: 0, saldo: 0 });
  const ganhosHTML = gA ? `<section class="card">
      <div class="sec-linha"><h2 class="sec">Ganhos acumulados em ${ano}</h2>${gA.parcial ? '<span class="nota sec-tot">até hoje</span>' : ''}</div>
      <div class="pn-kpis pn-kpis-5">${[
        { id: 'g-ent', rot: 'Ganhos no ano', val: moeda(gA.ent), cls: 'pos', sub: `soma de ${numero(gA.meses)} ${gA.meses === 1 ? 'mês' : 'meses'} · média ${moeda(gA.meses ? gA.ent / gA.meses : 0)} por mês` },
        { id: 'g-sobra', rot: 'Sobra acumulada', val: moedaSinal(gA.saldo), cls: clsValor(gA.saldo), sub: gA.ent ? `${pctTxt(gA.saldo / gA.ent)} dos ganhos ficaram` : 'sem entradas no ano', est: gA.saldo < 0 ? 'crit' : gA.ent && gA.saldo / gA.ent < 0.1 ? 'lim' : 'ok' },
        { id: 'g-inv', rot: 'Investido no ano', val: moeda(gA.aportes), sub: `taxa de poupança do ano: ${gA.taxaPoupanca === null ? '—' : pctTxt(gA.taxaPoupanca)}`, est: estadoPoupanca(gA.taxaPoupanca, metaPoupanca()) },
        { id: 'g-rend', rot: 'Rendimento no ano', val: rendAno === null ? '—' : moedaSinal(rendAno), cls: rendAno === null ? '' : clsValor(rendAno), sub: rendAno === null ? 'atualize os investimentos no Patrimônio' : 'investimentos, pelo valor informado <span class="etq etq-agend">estimado</span>' },
        { id: 'g-total', rot: 'Ganhos desde o início', val: moeda(totGeral.ent), sub: `${anos.length === 1 ? `só ${anos[0].ano}` : `${anos[0].ano} a ${anos.at(-1).ano}`} · sobra total ${moedaSinal(totGeral.saldo)}` },
      ].map(kpiPainel).join('')}</div>
      <div class="pn-ganhos">
        <div>
          <h3 class="sub-sec">Ganhos acumulados mês a mês</h3>
          <div class="graf" id="dbGrafGanhos"></div>
        </div>
        <div>
          <h3 class="sub-sec">Ano a ano</h3>
          <table class="pn-tab">
            <thead><tr><th>Ano</th><th>Ganhos</th><th>Saídas</th><th>Sobra</th><th>Guardou</th></tr></thead>
            <tbody>${anos.slice().reverse().map(x => `<tr class="${x.ano === ano ? 'pn-tab-atual' : ''}"><td>${x.ano}${x.parcial ? '*' : ''}</td><td>${inteiro(x.ent)}</td><td>${inteiro(x.sai)}</td><td class="${clsValor(x.saldo)}">${inteiro(x.saldo, true)}</td><td>${x.taxaPoupanca === null ? '—' : pctTxt(x.taxaPoupanca)}</td></tr>`).join('')}</tbody>
            ${anos.length > 1 ? `<tfoot><tr><td>Total</td><td>${inteiro(totGeral.ent)}</td><td>${inteiro(totGeral.ent - totGeral.saldo)}</td><td class="${clsValor(totGeral.saldo)}">${inteiro(totGeral.saldo, true)}</td><td>${totGeral.ent ? pctTxt((totGeral.saldo + anos.reduce((s, x) => s + x.aportes, 0)) / totGeral.ent) : '—'}</td></tr></tfoot>` : ''}
          </table>
          <p class="nota">Valores em R$, sem centavos. Ganhos são todas as entradas; sobra é entradas menos saídas. Guardou: sobra mais o que foi investido, sobre os ganhos.${gA.parcial ? ' * ano em curso, até hoje.' : ''}</p>
        </div>
      </div>
    </section>` : '';
  const desenhar = (anim = false) => {
    const g = $('#dbGrafGanhos');
    if (g && gA) desenharLinha(g, {
      rotulos: gA.mensal.map(x => mesRot(x.m)), valores: gA.mensal.map(x => x.acumEnt), animar: anim, incluirZero: true,
      ultimoParcial: gA.mensal.at(-1).parcial, fmtEixo: compacto, fmtFim: moeda, aria: `Ganhos acumulados em ${ano}`,
      tip: i => { const x = gA.mensal[i]; return `<b>${esc(nomeMes(x.m))}</b>${x.parcial ? ' · até hoje' : ''}<br>Ganhos no mês <span class="pos">${moeda(x.ent)}</span><br>Acumulado no ano <b>${moeda(x.acumEnt)}</b><br>Sobra acumulada <span class="${clsValor(x.acumSaldo)}">${moedaSinal(x.acumSaldo)}</span>`; },
    });
  };
  const tabelaHTML = anos.length ? `<section class="card meia db-anos">
      <div class="sec-linha"><h2 class="sec">Ano a ano</h2></div>
      <table class="pn-tab">
        <thead><tr><th>Ano</th><th>Ganhos</th><th>Saídas</th><th>Sobra</th><th>Guardou</th></tr></thead>
        <tbody>${anos.slice().reverse().map(x => `<tr class="${x.ano === ano ? 'pn-tab-atual' : ''}"><td>${x.ano}${x.parcial ? '*' : ''}</td><td>${inteiro(x.ent)}</td><td>${inteiro(x.sai)}</td><td class="${clsValor(x.saldo)}">${inteiro(x.saldo, true)}</td><td>${x.taxaPoupanca === null ? '—' : pctTxt(x.taxaPoupanca)}</td></tr>`).join('')}</tbody>
        ${anos.length > 1 ? `<tfoot><tr><td>Total</td><td>${inteiro(totGeral.ent)}</td><td>${inteiro(totGeral.ent - totGeral.saldo)}</td><td class="${clsValor(totGeral.saldo)}">${inteiro(totGeral.saldo, true)}</td><td>${totGeral.ent ? pctTxt((totGeral.saldo + anos.reduce((s, x) => s + x.aportes, 0)) / totGeral.ent) : '—'}</td></tr></tfoot>` : ''}
      </table>
      <p class="nota">Valores em R$, sem centavos. Ganhos são todas as entradas; sobra é entradas menos saídas. Guardou: sobra mais o que foi investido, sobre os ganhos.${anos.some(x => x.parcial) ? ' * ano em curso, até hoje.' : ''}${anos.length > 1 ? ` Desde o início: ${moeda(totGeral.ent)} de ganhos.` : ''}</p>
    </section>` : '';
  return { html: ganhosHTML, desenhar, gA, rendAno, tabelaHTML };
}

/** Barras horizontais por categoria (as 8 maiores + Outras), com valor e parte no total. */
function barrasCat(itens, cls, tipo, ano, max = 8) {
  const lista = itens.length > max + 1 ? [...itens.slice(0, max), [`Outras (${itens.length - max})`, arred(itens.slice(max).reduce((s, [, v]) => s + v, 0)), itens.slice(max).map(([c]) => c)]] : itens;
  const tot = lista.reduce((s, [, v]) => s + v, 0) || 1, maior = Math.max(1, ...lista.map(([, v]) => v));
  return `<div class="pn-cats">${lista.map(([c, v, cats]) => `<button class="pn-cat db-cat" data-acao="dash-ver" data-per="${ano}" data-tipo="${tipo}" data-cats="${esc(JSON.stringify(cats || [c]))}" aria-label="${esc(c)}: ${moeda(v)}, ${pctTxt(v / tot)}. Ver os lançamentos">
      <span class="pn-cat-nome">${esc(c)}</span>
      <span class="pn-cat-trilha"><span class="pn-cat-fill ${cls}" style="--w:${(Math.max(0, v) / maior * 100).toFixed(1)}%"></span></span>
      <span class="pn-cat-val">${moeda(v)}<span class="pn-cat-sub">${pctTxt(v / tot)}</span></span>
    </button>`).join('')}</div>`;
}

function renderDashboard() {
  const hoje = hojeISO();
  const anos = anosDisponiveis(st.tx, hoje);
  if (!anos.includes(st.anoDash)) st.anoDash = anos[0];
  const ano = st.anoDash, corrente = String(ano) === hoje.slice(0, 4);
  const R = resumoAno(st.tx, ano, hoje, { orcamentoDoMes: m => orcamentoDoMes(m).valores });
  const sal = saldoConsolidado(R.ultimo);
  const V = analiseVertical(R, st.tx, hoje, st.prefs.regra503020);
  const T = R.T, nM = R.n;
  const plural = (n, a, b) => `${numero(n)} ${n === 1 ? a : b}`;
  const periodo = nM ? `${plural(nM, 'mês', 'meses')}${corrente ? ', até hoje' : ''}` : 'sem lançamentos';
  const estOrc = R.orcamento ? (R.orcamento.pct > 1 ? 'crit' : R.orcamento.pct >= 0.85 ? 'lim' : 'ok') : 'neutro';
  const ganhos = ganhosAno(ano, hoje), gA = ganhos.gA;
  const kpis = [
    { id: 'd-ent', rot: 'Entradas no ano', val: moeda(T.ent), cls: 'pos', sub: R.medias ? `média ${moeda(R.medias.ent)}/mês · ${periodo}` : periodo },
    { id: 'd-sai', rot: 'Saídas no ano', val: moeda(-T.sai), cls: T.sai ? 'neg' : '', sub: R.medias ? `média ${moeda(R.medias.sai)}/mês · ${periodo}` : periodo },
    { id: 'd-fluxo', rot: 'Sobra do ano', val: moedaSinal(T.saldo), cls: clsValor(T.saldo),
      sub: `${R.medias ? `média ${moedaSinal(R.medias.saldo)}/mês` : periodo}${T.ent ? ` · ${pctTxt(T.saldo / T.ent)} das entradas ficaram` : ''}`, est: !nM ? 'neutro' : T.saldo < 0 ? 'crit' : T.ent && T.sai / T.ent >= 0.85 ? 'lim' : 'ok' },
    { id: 'd-poup', rot: 'Taxa de poupança', val: T.taxaPoupanca === null ? '—' : pctSinal(T.taxaPoupanca), cls: T.taxaPoupanca === null ? '' : clsValor(T.taxaPoupanca),
      sub: T.taxaPoupanca === null ? 'sem entradas no ano' : `guardou ${moedaSinal(T.poupanca)} · meta: ${numero(metaPoupanca())}%`, est: estadoPoupanca(T.taxaPoupanca, metaPoupanca()) },
    { id: 'd-inv', rot: 'Investido no ano', val: gA ? moeda(gA.aportes) : '—', sub: 'aplicado na categoria Investimentos' },
    { id: 'd-rend', rot: 'Rendimento no ano', val: ganhos.rendAno === null ? '—' : moedaSinal(ganhos.rendAno), cls: ganhos.rendAno === null ? '' : clsValor(ganhos.rendAno),
      sub: ganhos.rendAno === null ? 'atualize os investimentos no Patrimônio' : 'investimentos, pelo valor informado <span class="etq etq-agend">estimado</span>' },
    { id: 'd-saldo', rot: 'Saldo atual consolidado', val: sal.temDados ? moeda(sal.total) : '—', cls: sal.temDados ? clsValor(sal.total) : '',
      sub: sal.temDados ? `contas ${moeda(sal.contas)} · investimentos ${moeda(sal.investimentos)} · ${esc(nomeMes(R.ultimo))}` : 'cadastre contas e investimentos no Patrimônio' },
    { id: 'd-orc', rot: 'Orçamento usado', val: R.orcamento ? pctTxt(R.orcamento.pct) : '—', cls: estOrc === 'crit' ? 'neg' : '', est: estOrc,
      sub: R.orcamento ? `${moeda(R.orcamento.usado)} de ${moeda(R.orcamento.orcado)} nos meses do ano` : 'defina na aba Orçamento' },
  ];
  const meses = R.meses.filter(x => x.decorrido);
  const serieP = serieMensal(st.tx, corrente ? hoje.slice(0, 7) : `${ano}-12`, hoje, 12).filter(x => x.m.startsWith(`${ano}-`) && !x.vazio);
  const tsAno = st.tx.filter(t => t.data.startsWith(`${ano}-`) && t.data <= hoje);
  const entCat = porCategoria(tsAno, 1), saiCat = porCategoria(tsAno, -1);
  // ---- KPIs isolados (preenchem as colunas ao lado dos gráficos)
  const saidasAno = tsAno.filter(t => t.valor < 0 && !ehEntreContas(t));
  const gastosAno = saidasAno.filter(t => t.categoria !== 'Investimentos');
  const somaPor = (lista, chave) => { const mp = new Map(); for (const t of lista) mp.set(chave(t), arred((mp.get(chave(t)) || 0) - t.valor)); return [...mp].sort((a, b) => b[1] - a[1]); };
  const cred = gastosAno.filter(t => t.pagamento === 'credito'), totCred = arred(-cred.reduce((s2, t) => s2 + t.valor, 0));
  const diaCred = somaPor(cred, t => Number(t.data.slice(8)))[0];
  const SEMANA_LONGA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const totGastos = arred(-gastosAno.reduce((s2, t) => s2 + t.valor, 0));
  const diaSem = somaPor(gastosAno, t => new Date(`${t.data}T12:00:00`).getDay())[0];
  const maiorGasto = gastosAno.reduce((a, t) => (!a || t.valor < a.valor ? t : a), null);
  const mesMaior = meses.filter(x => x.sai > 0).reduce((a, x) => (!a || x.sai > a.sai ? x : a), null);
  const kpiIsolado = k => kpiPainel({ ...k, card: true });
  const kpisA = [
    { id: 'd-diacred', rot: 'Dia do mês com mais gastos no cartão', val: diaCred ? `dia ${diaCred[0]}` : '—',
      sub: diaCred ? `${moeda(diaCred[1])} no ano · ${pctTxt(diaCred[1] / (totCred || 1))} das compras no crédito` : 'sem compras no crédito no ano' },
    { id: 'd-mesmaior', rot: 'Mês que mais saiu dinheiro', val: mesMaior ? esc(nomeMes(mesMaior.m).split(' ')[0]) : '—',
      sub: mesMaior ? `${moeda(mesMaior.sai)} de saídas${R.medias ? ` · média ${moeda(R.medias.sai)}/mês` : ''}` : 'sem saídas no ano' },
  ];
  const kpisB = [
    { id: 'd-maior', rot: 'Maior gasto do ano', val: maiorGasto ? moeda(-maiorGasto.valor) : '—',
      sub: maiorGasto ? `${esc(maiorGasto.descricao || maiorGasto.categoria)} · ${esc(dataCurta(maiorGasto.data))} · ${esc(maiorGasto.categoria || 'Outros')}` : 'sem gastos no ano' },
    { id: 'd-diasem', rot: 'Dia da semana com mais gastos', val: diaSem ? SEMANA_LONGA[diaSem[0]] : '—',
      sub: diaSem ? `${moeda(diaSem[1])} no ano · ${pctTxt(diaSem[1] / (totGastos || 1))} dos gastos` : 'sem gastos no ano' },
  ];
  const pctMeta = b => numero(V.regra.pct[b]);
  const ver = (per, tipo, txt, tem) => (tem ? `<button class="db-ver" data-acao="dash-ver" data-per="${per}" data-tipo="${tipo}" aria-label="${txt}: ver os lançamentos">${txt}</button>` : txt);
  const barra = x => `<div class="db-barra" aria-hidden="true"><span class="db-barra-val db-${x.est}" style="width:${Math.min(100, x.pct * 100).toFixed(1)}%"></span><i class="db-barra-meta" style="left:${Math.min(100, x.meta * 100)}%"></i></div>`;
  $('#view').innerHTML = `
    ${st.erro ? `<div class="card"><div class="alerta alerta-crit" style="margin:0"><span>${esc(st.erro)}</span></div></div>` : ''}
    <section class="card">
      <div class="db-cab"><p class="kpi-rot">${esc(comNome(`Seu ano de ${ano} em números`))}${corrente ? ' até hoje' : ''}</p>
        <div class="filtros db-anos" role="group" aria-label="Ano">${anos.map(a => `<button class="chip ${a === ano ? 'on' : ''}" data-acao="dash-ano" data-ano="${a}" aria-pressed="${a === ano}">${a}</button>`).join('')}</div></div>
      <h3 class="sub-sec pn-grupo">Totais e médias</h3>
      <div class="pn-kpis">${kpis.map(kpiPainel).join('')}</div>
      ${T.entreContas.ent || T.entreContas.sai ? `<p class="nota db-entre">Fora dos totais: ${[[T.entreContas.ent, 'recebidos'], [T.entreContas.sai, 'enviados']].filter(([v]) => v).map(([v, k]) => `${moeda(v)} ${k}`).join(' e ')} entre contas suas (Pix e transferências de mesma titularidade, em Transferências). O dinheiro só mudou de conta.</p>` : ''}
      <p class="nota">${!nM ? `Ainda não há lançamentos em ${ano}. Os números aparecem aqui assim que você lançar ou importar o primeiro.` : ''}${nM ? `Médias pelos ${plural(nM, 'mês', 'meses')} com lançamentos no ano${R.primeiro && R.primeiro !== `${ano}-01` ? ` (a partir de ${esc(nomeMes(R.primeiro))})` : ''}${corrente ? '; o mês atual conta até hoje, sem o que está agendado' : ''}. Saldo consolidado: contas e investimentos informados no Patrimônio.` : ''}</p>
    </section>

    <section class="card meia">
      <div class="sec-linha"><h2 class="sec">Burn rate: entradas e saídas acumuladas</h2><span class="nota sec-tot">${moedaSinal(T.saldo)}</span></div>
      <div class="pn-legenda" style="margin:0 0 6px"><span><i class="pn-pos"></i>Entradas</span><span><i class="pn-neg"></i>Saídas</span>${R.burn.some(b => b.previsto && b.acum !== null) || meses.some(x => x.parcial) ? '<span><i class="pn-leg-parc"></i>tracejado: previsto ou mês em curso</span>' : ''}</div>
      <div class="graf" id="dbGrafBurn"></div>
      <p class="nota">Quanto entrou e quanto saiu desde o começo do ano, somado mês a mês: entradas ${moeda(T.ent)}, saídas ${moeda(T.sai)}. Ritmo de saídas: ${moeda(R.mediaQueima)} por mês${corrente && R.fimDoAno !== null && R.burn.some(b => b.previsto && b.acum !== null) ? `; nesse ritmo, o ano fecha com ${moeda(R.fimDoAnoEnt)} de entradas e ${moeda(R.fimDoAno)} de saídas <span class="etq etq-agend">estimado</span>` : ''}. A distância entre as linhas é o que sobrou; se a vermelha passar da verde, saiu mais do que entrou.</p>
    </section>

    <section class="card meia">
      <div class="sec-linha"><h2 class="sec">Balanço mês a mês</h2></div>
      <div class="pn-legenda" style="margin:0 0 6px"><span><i class="pn-pos"></i>Entradas</span><span><i class="pn-neg"></i>Saídas</span>${meses.some(x => x.parcial) ? '<span><i class="pn-leg-parc"></i>mês em curso</span>' : ''}</div>
      <div class="graf" id="dbGrafMes"></div>
      <details class="db-dobra"><summary>Ver a tabela mês a mês</summary>
      <table class="pn-tab db-tab"><thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th><th>Fluxo líquido</th></tr></thead>
        <tbody>${meses.map(x => `<tr><td>${NOMES_MES[Number(x.m.slice(5)) - 1]}${x.parcial ? '*' : ''}</td><td>${ver(x.m, 'entradas', inteiro(x.ent), x.ent)}</td><td>${ver(x.m, 'saidas', inteiro(-x.sai, true), x.sai)}</td><td class="${clsValor(x.saldo)}">${ver(x.m, 'todos', inteiro(x.saldo, true), x.ent || x.sai)}</td></tr>`).join('') || '<tr><td colspan="4">Nenhum lançamento no ano.</td></tr>'}</tbody>
        ${meses.length ? `<tfoot><tr><td>Total</td><td>${ver(ano, 'entradas', inteiro(T.ent), T.ent)}</td><td>${ver(ano, 'saidas', inteiro(-T.sai, true), T.sai)}</td><td class="${clsValor(T.saldo)}">${inteiro(T.saldo, true)}</td></tr></tfoot>` : ''}</table></details>
      <p class="nota">Em R$, sem centavos. Fluxo líquido: entradas menos saídas. Toque num mês do gráfico ou num valor da tabela para ver os lançamentos.${meses.some(x => x.parcial) ? ' * mês em curso, até hoje.' : ''}</p>
    </section>

    ${serieP.length ? `<section class="card meia db-par">
      <div class="sec-linha"><h2 class="sec">Taxa de poupança · ${ano}</h2>
        <label class="db-meta"><i class="db-leg-meta" aria-hidden="true"></i>meta <input type="number" inputmode="numeric" min="1" max="100" step="1" value="${metaPoupanca()}" id="dbMetaPoup" aria-label="Meta de poupança em % das entradas" aria-describedby="dbMetaPoupErro">%</label></div>
      <p class="db-erro" id="dbMetaPoupErro" role="alert" hidden></p>
      <div class="graf" id="dbGrafPoup"></div>
      <p class="nota">Quanto das entradas sobrou ou foi investido em cada mês de ${ano}. A linha tracejada é a sua meta: mude o número acima e os indicadores acompanham.${serieP.at(-1).parcial ? ' O último ponto, vazado, é o mês em curso.' : ''}${metaPoupanca() !== META_POUPANCA_PADRAO ? ` <button class="link" id="dbMetaPoupPadrao">Voltar para ${numero(META_POUPANCA_PADRAO)}%</button>` : ''}</p>
    </section>` : ''}

    <div class="meia db-par db-coluna">
      ${ganhos.tabelaHTML.replace('card meia', 'card')}
      <div class="db-isolados">${kpisA.map(kpiIsolado).join('')}</div>
    </div>

    <div class="meia db-par db-coluna">
      ${entCat.length ? `<section class="card">
      <div class="sec-linha"><h2 class="sec">De onde vieram os ganhos</h2><span class="nota sec-tot">${moeda(T.ent)}</span></div>
      ${barrasCat(entCat, 'db-fill-ent', 'entradas', ano)}
      <p class="nota">Entradas de ${ano} por categoria${corrente ? ', até hoje' : ''}, com a parte de cada uma no total. Toque numa categoria para ver os lançamentos.</p>
    </section>` : ''}
      <div class="db-isolados">${kpisB.map(kpiIsolado).join('')}</div>
    </div>

    ${saiCat.length ? `<section class="card meia db-par">
      <div class="sec-linha"><h2 class="sec">Para onde foi o dinheiro no ano</h2><span class="nota sec-tot">${moeda(-arred(saiCat.reduce((s2, [, v]) => s2 + v, 0)))}</span></div>
      ${barrasCat(saiCat, 'db-fill-sai', 'saidas', ano)}
      <p class="nota">Saídas de ${ano} por categoria${corrente ? ', até hoje' : ''}. Inclui o que foi aplicado em Investimentos. Toque numa categoria para ver os lançamentos.</p>
    </section>` : ''}

    <section class="card db-503020">
      <div class="sec-linha"><h2 class="sec">Análise vertical das despesas · regra ${pctMeta('nec')}/${pctMeta('des')}/${pctMeta('obj')}</h2><span class="nota sec-tot">${V.baseRenda ? `sobre a renda de ${moeda(V.renda)}` : 'sem entradas: sobre as despesas'}</span></div>
      <div class="db-baldes">${V.baldes.map(x => `<div class="db-balde db-est-${x.est}" data-balde="${x.b}">
          <div class="db-balde-cab"><span class="db-balde-nome">${esc(x.nome)}</span>
            <label class="db-meta">meta <input type="number" inputmode="numeric" min="0" max="100" step="1" value="${V.regra.pct[x.b]}" data-meta="${x.b}" aria-label="Meta de ${esc(x.nome)} em %">%</label></div>
          <div class="db-balde-val">${pctTxt(x.pct)}<small> da ${V.baseRenda ? 'renda' : 'despesa'}</small></div>
          ${barra(x)}
          <div class="db-balde-sub">${moeda(x.valor)}${x.b === 'obj' ? ` · investido ${moeda(x.investido)} + sobra ${moeda(x.sobra)}` : ''} · ${x.est === 'ok' ? 'dentro da meta' : x.b === 'obj' ? `${pctTxt(-x.dif, 1)} abaixo da meta` : `${pctTxt(x.dif, 1)} acima da meta`}</div>
        </div>`).join('')}</div>
      <p class="db-erro" id="dbMetaErro" hidden></p>
      <details class="db-classif" id="dbClassif" ${st.dbClassifAberto ? 'open' : ''}><summary>Classificar despesas por categoria${V.cats.length ? ` (${numero(V.cats.length)})` : ''}</summary>
      <div class="db-cats-rola"><table class="pn-tab db-cats"><thead><tr><th>Categoria</th><th>Valor</th><th>% despesas</th><th>% renda</th><th>Grupo</th></tr></thead>
        <tbody>${V.cats.map(c => `<tr><td>${esc(c.categoria)}</td><td>${inteiro(c.valor)}</td><td>${pctTxt(c.pctDesp, 1)}</td><td>${c.pctRenda === null ? '—' : pctTxt(c.pctRenda, 1)}</td>
          <td><select data-balde-cat="${esc(c.categoria)}" aria-label="Grupo de ${esc(c.categoria)}" class="${c.escolhido ? 'db-escolhido' : ''}">${Object.entries(BALDES).map(([k, n]) => `<option value="${k}" ${c.balde === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="" ${c.balde === '' ? 'selected' : ''}>Fora da regra</option></select></td></tr>`).join('') || '<tr><td colspan="5">Nenhuma despesa no ano.</td></tr>'}</tbody>
        ${V.cats.length ? `<tfoot><tr><td>Total</td><td>${inteiro(V.desp)}</td><td>100%</td><td>${V.renda ? pctTxt(V.desp / V.renda, 1) : '—'}</td><td></td></tr></tfoot>` : ''}</table></div></details>
      <p class="nota">Edite aqui mesmo: as metas (precisam somar 100%) e, no botão acima, o grupo de cada categoria. Fica salvo${store instanceof NuvemStore ? ' na nuvem' : ''} e vale para todos os anos. Objetivos financeiros = categorias desse grupo (como Investimentos) + o que sobrou da renda. Transferências ficam fora da regra.${Object.keys(V.regra.cats).length || [ 'nec', 'des', 'obj' ].some(b => V.regra.pct[b] !== { nec: 50, des: 30, obj: 20 }[b]) ? ' <button class="link" data-acao="dash-padrao">Voltar ao padrão 50/30/20</button>' : ''}</p>
    </section>`;

  const animar = movimento() && st.dbAnimado !== ano;
  st.dbAnimado = ano;
  st.dbDesenhar = (anim = false) => {
    const g1 = $('#dbGrafBurn');
    const iAtual = R.burn.findIndex(b => b.parcial);
    if (g1) desenharLinhas(g1, {
      rotulos: R.burn.map(b => NOMES_MES[Number(b.m.slice(5)) - 1]), animar: anim,
      series: [{ nome: 'Entradas', cls: 'pos', valores: R.burn.map(b => b.acumEnt) }, { nome: 'Saídas', cls: 'neg', valores: R.burn.map(b => b.acum) }],
      previstoDesde: iAtual >= 0 && R.burn.some(b => b.previsto && b.acum !== null) ? iAtual : null,
      ultimoParcial: iAtual >= 0 && !R.burn.some(b => b.previsto && b.acum !== null),
      fmtEixo: compacto, fmtFim: moeda, aria: `Entradas e saídas acumuladas em ${ano}`,
      tip: i => {
        const b = R.burn[i], x = R.meses[i];
        return `<b>${esc(nomeMes(b.m))}</b>${b.previsto ? ' · previsto' : x.parcial ? ' · até hoje' : ''}<br>Entradas acumuladas <span class="pos">${moeda(b.acumEnt)}</span><br>Saídas acumuladas <span class="neg">${moeda(b.acum)}</span><br>Sobra <span class="${clsValor(b.acumEnt - b.acum)}">${moedaSinal(arred(b.acumEnt - b.acum))}</span>${b.previsto ? '' : `<br>No mês: <span class="pos">${moeda(x.ent)}</span> · <span class="neg">${moeda(x.sai)}</span>`}`;
      },
    });
    const g2 = $('#dbGrafMes');
    if (g2 && meses.length) desenharBarras(g2, {
      rotulos: meses.map(x => NOMES_MES[Number(x.m.slice(5)) - 1]),
      series: [{ nome: 'Entradas', cls: 'pos', valores: meses.map(x => x.ent) }, { nome: 'Saídas', cls: 'neg', valores: meses.map(x => x.sai) }],
      parcial: meses.map(x => x.parcial), animar: anim, aria: `Entradas e saídas de cada mês de ${ano}`,
      clique: (i, j) => verRecorte({ per: meses[i].m, tipo: ['entradas', 'saidas'][j] || 'todos' }),
      tip: i => { const x = meses[i]; return `<b>${esc(nomeMes(x.m))}</b>${x.parcial ? ' · até hoje' : ''}<br>Entradas <span class="pos">${moeda(x.ent)}</span> · saídas <span class="neg">${moeda(x.sai)}</span><br>Fluxo líquido <span class="${clsValor(x.saldo)}">${moedaSinal(x.saldo)}</span>`; },
    });
    const g3 = $('#dbGrafPoup');
    if (g3) desenharLinha(g3, {
      rotulos: serieP.map(x => NOMES_MES[Number(x.m.slice(5)) - 1]),
      valores: serieP.map(x => (x.taxaPoupanca === null ? null : Math.round(x.taxaPoupanca * 1000) / 10)),
      ref: { valor: metaPoupanca() }, ultimoParcial: serieP.at(-1).parcial, animar: anim,
      fmtEixo: v => `${numero(v)}%`, fmtFim: v => `${v > 0 ? '+' : ''}${numero(v, 1)}%`,
      aria: `Taxa de poupança por mês em ${ano}; meta de ${numero(metaPoupanca())}%`,
      tip: i => { const x = serieP[i]; return `<b>${esc(nomeMes(x.m))}</b>${x.parcial ? ' · até hoje' : ''}<br>Poupou <span class="${clsValor(x.poupanca)}">${moedaSinal(x.poupanca)}</span> de ${moeda(x.ent)} que entraram`; },
    });
  };
  st.dbDesenhar(animar);

  // meta de poupança: definida aqui, no gráfico; os indicadores só mostram o valor
  const salvarMetaPoupanca = async v => {
    st.prefs.metaPoupanca = v; await salvarPrefs(); renderDashboard();
    $('#dbMetaPoup')?.focus({ preventScroll: true });
  };
  $('#dbMetaPoup')?.addEventListener('change', e => {
    const v = e.target.value.trim() === '' ? NaN : Number(e.target.value), err = $('#dbMetaPoupErro');
    err.hidden = metaPoupancaValida(v);
    if (!err.hidden) { err.textContent = `Use um número inteiro de 1 a 100. A meta continua em ${numero(metaPoupanca())}%.`; return; }
    if (v !== metaPoupanca()) salvarMetaPoupanca(v);
  });
  $('#dbMetaPoupPadrao')?.addEventListener('click', () => salvarMetaPoupanca(META_POUPANCA_PADRAO));

  // edição na própria tela: metas (somam 100) e grupo de cada categoria
  const salvarRegra = async regra => { st.prefs.regra503020 = normalizarRegra(regra); await salvarPrefs(); renderDashboard(); };
  $('#view').querySelectorAll('[data-meta]').forEach(inp => inp.addEventListener('change', () => {
    const pct = {};
    $('#view').querySelectorAll('[data-meta]').forEach(i => { pct[i.dataset.meta] = Math.round(Number(i.value)); });
    const soma = pct.nec + pct.des + pct.obj;
    const err = $('#dbMetaErro');
    if (Object.values(pct).some(v => !Number.isFinite(v) || v < 0 || v > 100) || soma !== 100) {
      err.textContent = `As metas somam ${numero(soma || 0)}%. Ajuste para que somem 100% (por exemplo, ${numero(pct.nec || 0)}/${numero(pct.des || 0)}/${numero(Math.max(0, 100 - (pct.nec || 0) - (pct.des || 0)))}). Nada foi salvo ainda.`;
      err.hidden = false; return;
    }
    err.hidden = true;
    salvarRegra({ ...st.prefs.regra503020, pct });
  }));
  $('#dbClassif')?.addEventListener('toggle', e => { st.dbClassifAberto = e.target.open; });
  $('#view').querySelectorAll('[data-balde-cat]').forEach(sel => sel.addEventListener('change', () => {
    const cats = { ...(st.prefs.regra503020?.cats || {}) };
    cats[sel.dataset.baldeCat] = sel.value || 'fora';
    salvarRegra({ ...st.prefs.regra503020, cats });
  }));
}

// ------------------------------------------------------------ Consultor (previsão de caixa)

const mesCurto = m => nomeMes(m).split(' ')[0];

/** O que as previsões precisam saber dos cartões: o que é estorno e se a fatura do mês já foi importada. */
function opPrevisao() {
  const ks = chavesCartao();
  const porId = new Map(st.tx.map(t => [t.id, t]));
  const faturaImportada = mm => (st.prefs.importacoes || []).some(r => r.mes === mm && (r.ids || []).some(id => porId.get(id)?.pagamento === 'credito'));
  return { ehEstornoCartao: t => ehEstornoCartao(t, ks), faturaImportada, ...opAgenda() };
}

/**
 * Consultor: como o mês deve fechar (por item), o dia em que o caixa aperta, os próximos 3 meses,
 * as parcelas em aberto e o quanto a previsão acertou nos últimos meses. Os cálculos estão em consultor.js.
 */
function renderConsultor(alvo, saldoInicial = null) {
  if (!alvo) return;
  const m = st.mes, hoje = hojeISO(), mesAtual = mesISO();
  if (!st.tx.length) { alvo.innerHTML = ''; return; }
  const op = opPrevisao();
  const p = preverMes(st.tx, m, hoje, op);
  const corrente = m === mesAtual, passado = m < mesAtual, futuro = m > mesAtual;
  const nMeses = p.meses.length;
  const semHist = !nMeses;
  const aperto = diaQueAperta(p, { saldoInicial: corrente || futuro ? saldoInicial : null, vencimento: VENC_PADRAO });
  const cortados = 0; // a lista "O que dá para cortar" saiu na 2.39; sem cenário "com corte"
  const parcs = parcelasAbertas(st.tx, passado ? `${m}-31` : hoje);
  const prox = corrente ? proximosMeses(st.tx, m, p, { cortados, ...op }) : [];
  const afer = corrente && p.corte > 0 ? afericao(st.tx, m, p.corte, op) : [];
  const est = { previsto: p.saidas.previsto, normal: p.normalTotal };
  const varNormal = est.normal ? (est.previsto - est.normal) / est.normal : null;
  const plural = (n, a, b) => `${numero(n)} ${n === 1 ? a : b}`;
  const nomeM = esc(mesCurto(m));

  // ---- conselhos (no máximo cinco, do mais importante para o menos)
  const conselhos = [];
  if (semHist) conselhos.push(['neutro', 'Ainda não há mês fechado para servir de normal. A comparação aparece quando um mês terminar.']);
  else if (passado) conselhos.push([p.resultado < 0 ? 'crit' : 'ok', `${nomeM} fechou com saídas de <b>${moeda(p.saidas.real)}</b>${varNormal !== null ? `, ${varNormal >= 0 ? `${pctTxt(varNormal)} acima` : `${pctTxt(-varNormal)} abaixo`} do seu normal (${moeda(est.normal)})` : ''}, e resultado de <b class="${clsValor(p.resultado)}">${moedaSinal(p.resultado)}</b>.`]);
  else conselhos.push([p.resultado < 0 ? 'crit' : varNormal !== null && varNormal > 0.1 ? 'lim' : 'ok', `Pela tendência, ${nomeM} ${futuro ? 'deve ter' : 'deve fechar com'} saídas de <b>${moeda(est.previsto)}</b>${varNormal !== null ? ` (${varNormal >= 0 ? `${pctTxt(varNormal)} acima` : `${pctTxt(-varNormal)} abaixo`} do seu normal de ${moeda(est.normal)})` : ''} e resultado de <b class="${clsValor(p.resultado)}">${moedaSinal(p.resultado)}</b>.`]);
  const pior = p.porCategoria.filter(c => c.normal > 0 && c.desvio > 0).sort((a, b) => b.desvio - a.desvio)[0];
  const pctComp = p.entradas.previsto > 0 ? p.saidas.comprometido / p.entradas.previsto : null;
  if (!semHist && pctComp !== null && pctComp >= 0.3) {
    const totParc = arred(parcs.reduce((s, x) => s + x.total, 0));
    conselhos.push(['crit', `As parcelas levam <b>${pctTxt(pctComp)}</b> das entradas do mês (${moeda(p.saidas.comprometido)}). Ainda faltam ${moeda(totParc)} em ${plural(parcs.length, 'compra parcelada', 'compras parceladas')}: é aí que está o aperto, e cortar assinaturas não resolve sozinho.`]);
  } else if (pior && !semHist) {
    conselhos.push(['lim', `O que mais passa do normal é <b>${esc(pior.categoria)}</b>: ${moeda(pior.previsto)} ${passado ? 'no mês' : 'previstos'} contra ${moeda(pior.normal)} de costume (<span class="neg">${moedaSinal(-pior.desvio)}</span>).`]);
  }
  if (!passado && aperto.estado !== 'folgado') {
    const faixa = `entre os dias ${aperto.faixa[0]} e ${aperto.faixa[1]}`;
    conselhos.push([aperto.estado === 'negativo' ? 'crit' : 'lim', aperto.temSaldo
      ? `O caixa deve chegar ao ponto mais baixo ${faixa}: ${moedaSinal(aperto.pior.valor)}${aperto.pior.valor < 0 ? ', abaixo de zero' : ', com pouca folga'}. Segure gastos que dá para adiar até passar essa data.`
      : `${aperto.pior.valor < 0 ? `${faixa[0].toUpperCase()}${faixa.slice(1)}, o mês chega a ter saído ${moeda(-aperto.pior.valor)} a mais do que entrou` : `O mês fica com pouca folga ${faixa}`}. Sem o saldo das contas, isto é a variação desde o dia 1, não o saldo do banco.`]);
  }
  if (afer.length) {
    const medio = afer.reduce((s, x) => s + Math.abs(x.pct || 0), 0) / afer.length;
    conselhos.push(['neutro', `Nos ${plural(afer.length, 'último mês fechado', 'últimos meses fechados')}, esta previsão errou em média ${pctTxt(medio)} (detalhe em "A previsão acerta?").`]);
  }

  // ---- blocos
  const kpis = [
    { id: 'cs-ent', rot: passado ? 'Entradas' : 'Entradas previstas', val: moeda(p.entradas.previsto), cls: 'pos', sub: !passado && p.corte > 0 ? `${moeda(p.entradas.real)} até o dia ${p.corte}` : '' },
    { id: 'cs-sai', rot: passado ? 'Saídas' : 'Saídas previstas', val: moeda(-est.previsto), cls: 'neg', est: passado ? 'neutro' : varNormal !== null && varNormal > 0.1 ? 'lim' : 'neutro',
      sub: `${!passado && p.corte > 0 ? `${moeda(p.saidas.real)} até o dia ${p.corte} · ` : ''}${semHist ? 'sem histórico' : `normal ${moeda(est.normal)}`}${passado ? '' : ' <span class="etq etq-agend">estimado</span>'}` },
    { id: 'cs-res', rot: passado ? 'Resultado' : 'Resultado previsto', val: moedaSinal(p.resultado), cls: clsValor(p.resultado), est: p.resultado < 0 ? 'crit' : 'ok', sub: p.entradas.previsto > 0 ? `${pctTxt(p.resultado / p.entradas.previsto)} das entradas` : 'sem entradas no mês' },
  ];
  const compos = passado ? '' : `<ul class="cs-compos">
      <li><span>Já aconteceu (até o dia ${p.corte})</span><b>${moeda(p.saidas.caixaReal)}</b></li>
      <li><span>Agendado (parcelas, repetições, datas futuras)</span><b>${moeda(-arred(p.itens.filter(i => i.valor < 0 && i.tipo === 'agendado').reduce((s, i) => s + i.valor, 0)))}</b></li>
      <li><span>Contas que se repetem e ainda não vieram${p.faltando.some(i => i.valor < 0) ? ` (${esc(p.faltando.filter(i => i.valor < 0).slice(0, 3).map(i => i.descricao).join(', '))}${p.faltando.filter(i => i.valor < 0).length > 3 ? '…' : ''})` : ''}</span><b>${moeda(-arred(p.faltando.filter(i => i.valor < 0).reduce((s, i) => s + i.valor, 0)))}</b></li>
      <li><span>Dia a dia no ritmo atual (dinheiro, débito, Pix) <span class="etq etq-agend">estimado</span></span><b>${moeda(p.saidas.ritmo)}</b></li>
      <li><span>Cartão: ${p.cartao.importada ? 'fatura do mês' : p.cartao.estimado ? `fatura ainda não importada, pelo normal <span class="etq etq-agend">estimado</span>` : 'compras lançadas'}</span><b>${moeda(p.cartao.previsto)}</b></li>
      <li class="cs-compos-tot"><span>Saídas previstas</span><b>${moeda(est.previsto)}</b></li>
    </ul>`;

  const cats = p.porCategoria.slice(0, 8);
  const catsHTML = cats.length ? `<section class="card meia">
      <div class="sec-linha"><h2 class="sec">Categorias: normal × ${passado ? 'realizado' : 'previsto'}</h2></div>
      <table class="pn-tab cs-tab"><thead><tr><th>Categoria</th><th>Normal</th><th>${passado ? 'No mês' : 'Previsto'}</th><th>Diferença</th></tr></thead>
        <tbody>${cats.map(c => `<tr><td>${esc(c.categoria)}</td><td>${inteiro(c.normal)}</td><td>${inteiro(c.previsto)}</td><td class="${c.desvio > 0.5 ? 'neg' : c.desvio < -0.5 ? 'pos' : ''}">${inteiro(-c.desvio, true)}</td></tr>`).join('')}</tbody></table>
      <p class="nota">Normal: mediana dos ${plural(nMeses, 'mês fechado', 'meses fechados')} anteriores${nMeses < 6 ? ` (o ideal são 6; ${nMeses === 1 ? 'há só 1' : `há ${numero(nMeses)}`})` : ''}, sem Transferências e Investimentos. Mediana, e não média, para um mês fora da curva não distorcer. Em R$, sem centavos; diferença negativa é gasto acima do normal.</p>
    </section>` : '';

  const apertoHTML = passado ? '' : `<section class="card meia">
      <div class="sec-linha"><h2 class="sec">O dia em que aperta</h2><span class="nota sec-tot">${aperto.estado === 'negativo' ? '<span class="cs-est cs-est-crit">aperta</span>' : aperto.estado === 'pouca' ? '<span class="cs-est cs-est-lim">pouca folga</span>' : '<span class="cs-est cs-est-ok">folgado</span>'}</span></div>
      <div class="graf" id="csGrafCaixa"></div>
      <p class="nota">${aperto.temSaldo ? `Parte do saldo em contas informado no Patrimônio (${moeda(saldoInicial)}).` : 'Sem o saldo das contas, a linha é a <b>variação desde o dia 1</b>, não o saldo do banco.'} Ponto mais baixo: dia ${aperto.pior.dia} (${moedaSinal(aperto.pior.valor)}), faixa dos dias ${aperto.faixa[0]} a ${aperto.faixa[1]}. Só entra o caixa: o cartão sai pela fatura no dia ${aperto.vencimento} (vencimento considerado), e o dia a dia previsto é diluído nos dias que faltam. Transferências e aplicações não entram.</p>
    </section>`;

  const proxHTML = prox.length ? `<section class="card meia">
      <div class="sec-linha"><h2 class="sec">Próximos 3 meses</h2></div>
      <table class="pn-tab cs-tab"><thead><tr><th></th>${prox.map(x => `<th>${esc(mesCurto(x.m))}</th>`).join('')}</tr></thead>
        <tbody>
          <tr><td>Entradas</td>${prox.map(x => `<td class="pos">${inteiro(x.entrada)}</td>`).join('')}</tr>
          <tr><td>Parcelas</td>${prox.map(x => `<td>${inteiro(-x.comprometido, true)}</td>`).join('')}</tr>
          <tr><td>Contas fixas</td>${prox.map(x => `<td>${inteiro(-x.fixo, true)}</td>`).join('')}</tr>
          <tr><td>Dia a dia e cartão</td>${prox.map(x => `<td>${inteiro(-x.variavel, true)}</td>`).join('')}</tr>
        </tbody>
        <tfoot><tr><td>Resultado</td>${prox.map(x => `<td class="${clsValor(x.resultado)}">${inteiro(x.resultado, true)}</td>`).join('')}</tr>
          ${cortados ? `<tr><td>Com corte</td>${prox.map(x => `<td class="${clsValor(x.comCorte)}">${inteiro(x.comCorte, true)}</td>`).join('')}</tr>` : ''}
          <tr class="cs-conf"><td>Confiança</td>${prox.map(x => `<td>${x.confianca}</td>`).join('')}</tr></tfoot></table>
      <p class="nota">${op.temFixo ? 'Entradas: os recebimentos fixos programados e as entradas que se repetem.' : 'Entradas: mediana dos meses fechados (sem transferências e rendimentos).'} Parcelas: as que de fato restam em cada mês. Contas fixas: as de Contas a pagar, as agendadas e as que se repetem. Dia a dia e cartão: o ritmo deste mês e o normal do cartão fora das parcelas. <span class="etq etq-agend">estimado</span> Quanto mais longe, menos confiável.</p>
    </section>` : '';

  const parcHTML = parcs.length ? `<section class="card meia">
      <div class="sec-linha"><h2 class="sec">Parcelas em aberto</h2><span class="nota sec-tot">${moeda(arred(parcs.reduce((s, x) => s + x.total, 0)))}</span></div>
      <table class="pn-tab cs-tab"><thead><tr><th>Compra</th><th>Parcela</th><th>Faltam</th><th>Até</th></tr></thead>
        <tbody>${parcs.slice(0, 8).map(x => `<tr><td>${esc(x.descricao)}</td><td>${inteiro(x.valor)}</td><td>${inteiro(x.total)} <small>(${numero(x.restam)}×)</small></td><td>${esc(mesAbrev(Number(x.ate.slice(5, 7))))}/${x.ate.slice(2, 4)}</td></tr>`).join('')}</tbody></table>
      <p class="nota">${parcs.length > 8 ? `As 8 maiores de ${numero(parcs.length)}. ` : ''}Parcelas lançadas depois de ${passado ? `${nomeMes(m)}` : 'hoje'}, por compra, em R$ sem centavos.</p>
    </section>` : '';

  const aferHTML = afer.length ? `<section class="card meia">
      <div class="sec-linha"><h2 class="sec">A previsão acerta?</h2></div>
      <table class="pn-tab cs-tab"><thead><tr><th>Mês</th><th>Previsto</th><th>Real</th><th>Erro</th></tr></thead>
        <tbody>${afer.map(x => `<tr><td>${esc(mesCurto(x.m))}</td><td>${inteiro(x.previsto)}</td><td>${inteiro(x.real)}</td><td>${x.pct === null ? '—' : `${inteiro(x.erro, true)} <small>(${pctSinal(x.pct)})</small>`}</td></tr>`).join('')}</tbody></table>
      <p class="nota">Cada mês foi previsto do jeito de hoje: escondendo o que aconteceu depois do dia ${p.corte} e comparando com o que de fato saiu. Erro positivo: a previsão ficou acima; negativo: abaixo. O cartão entra pela fatura importada, então o erro vem quase todo do dinheiro, débito e Pix. Nada aqui é ajustado para compensar.</p>
    </section>` : '';

  alvo.innerHTML = `
    <h2 class="pn-titulo">Consultor financeiro</h2>
    <section class="card cs-card">
      <p class="kpi-rot">${passado ? `Como ${nomeM} fechou` : futuro ? `O que já se sabe de ${nomeM}` : `Como ${nomeM} deve fechar`} ${passado ? '' : '<span class="etq etq-agend">previsão</span>'}</p>
      <div class="pn-kpis cs-kpis">${kpis.map(kpiPainel).join('')}</div>
      ${conselhos.length ? `<ol class="cs-conselhos">${conselhos.slice(0, 5).map(([e, t]) => `<li class="cs-c-${e}">${t}</li>`).join('')}</ol>` : ''}
      ${compos}
      <p class="nota">Previsão por item, nunca por categoria: o que já aconteceu, o agendado, as contas que se repetem no dia delas (mesma descrição em 2 dos 3 últimos meses) e o dia a dia esticado pelo ritmo até hoje. O cartão entra pela fatura do mês. Transferências, aplicações e rendimentos ficam fora. É soma e regra de três: sem fórmulas escondidas.</p>
    </section>
    ${apertoHTML}
    ${catsHTML}
    ${proxHTML}
    ${parcHTML}
    ${aferHTML}`;

  // gráfico do caixa (passado cheio, previsto tracejado) e redesenho na mudança de largura
  const desenhar = () => {
    const g = $('#csGrafCaixa');
    if (!g) return;
    const pts = aperto.pontos;
    desenharLinha(g, {
      rotulos: pts.map(x => String(Number(x.iso.slice(8)))), valores: pts.map(x => x.saldo), incluirZero: true,
      previstoDesde: p.corte > 0 && p.corte < p.dm ? p.corte - 1 : p.corte === 0 ? 0 : null,
      marca: { i: aperto.pior.dia - 1, rotulo: `dia ${aperto.pior.dia}` },
      fmtEixo: compacto, fmtFim: moedaSinal, aria: `Caixa dia a dia em ${nomeMes(m)}`,
      tip: i => `<b>${esc(dataLonga(pts[i].iso))}</b>${pts[i].previsto ? ' · previsto' : ''}<br>${aperto.temSaldo ? 'Saldo' : 'Variação desde o dia 1'}: <span class="${clsValor(pts[i].saldo)}">${moedaSinal(pts[i].saldo)}</span>`,
    });
  };
  desenhar();
  st.csDesenhar = desenhar;
}

/** Valor em reais sem centavos, para tabelas estreitas: 74.700 / +3.050 / -1.200. */
function inteiro(v, sinal = false) {
  const r = Math.round(v);
  return (sinal && r > 0 ? '+' : r < 0 ? '-' : '') + numero(Math.abs(r));
}


// ------------------------------------------------------------ Orçamento

/** Saídas do mês por categoria, já sem os estornos de cartão: { real: já aconteceu, agend: data futura (parcelas, repetições) }. */
function gastosDivididos(m) {
  const hoje = hojeISO();
  const g = new Map();
  for (const t of txDoMes(m)) {
    if (!contaNasSaidas(t)) continue;
    const c = t.categoria || 'Outros';
    const x = g.get(c) || { real: 0, agend: 0 };
    if (t.data > hoje) x.agend = arred(x.agend - t.valor); else x.real = arred(x.real - t.valor);
    g.set(c, x);
  }
  return g;
}

function gastosPorCategoria(m) {
  const g = new Map();
  for (const t of txDoMes(m)) if (contaNasSaidas(t)) g.set(t.categoria || 'Outros', arred((g.get(t.categoria || 'Outros') || 0) - t.valor));
  for (const [c, v] of g) if (!v) g.delete(c); // compra e estorno do mesmo valor
  return g;
}

/** Média mensal de saídas por categoria nos 3 meses anteriores que têm lançamentos. */
function mediaTresMeses(base) {
  const meses = [1, 2, 3].map(i => somarMes(base, -i)).filter(m => txDoMes(m).length);
  const soma = new Map();
  for (const m of meses) for (const [c, v] of gastosPorCategoria(m)) soma.set(c, (soma.get(c) || 0) + v);
  const media = new Map();
  for (const [c, v] of soma) media.set(c, Math.max(0, Math.ceil(v / meses.length / 10) * 10));
  return { media, nMeses: meses.length };
}

function estadoOrc(gasto, orcado) {
  if (!orcado) return 'sem';
  const pct = gasto / orcado;
  return pct > 1 ? 'crit' : pct >= 0.85 ? 'lim' : 'ok';
}

const LS_ORC_RASCUNHO = 'fin:rascunho-orc:v1';
/** Rascunho da edição: { mes, valores: {categoria: texto} } (formato antigo, só valores, vale para o mês aberto). */
function lerRascunhoOrc() {
  try {
    const r = JSON.parse(localStorage.getItem(LS_ORC_RASCUNHO) || 'null');
    if (!r) return null;
    return r.valores ? r : { mes: st.mes, valores: r };
  } catch { return null; }
}

/**
 * Orçamento que vale no mês: o próprio do mês, se houver; senão o padrão.
 * @returns {{valores: Object<string, number>, proprio: boolean}}
 */
function orcamentoDoMes(m) {
  const proprio = st.prefs.orcamentoMes?.[m];
  if (proprio && Object.keys(proprio).length) return { valores: proprio, proprio: true };
  return { valores: st.prefs.orcamento || {}, proprio: false };
}
function gravarRascunhoOrc(r) { try { if (r) localStorage.setItem(LS_ORC_RASCUNHO, JSON.stringify(r)); else localStorage.removeItem(LS_ORC_RASCUNHO); } catch { /* ignora */ } }

function renderOrcamento() {
  const { valores: orc, proprio } = orcamentoDoMes(st.mes);
  const gastos = gastosPorCategoria(st.mes);
  const mesAtual = mesISO();
  const passado = st.mes < mesAtual, futuro = st.mes > mesAtual;
  let rasc = lerRascunhoOrc();
  // rascunho de outro mês (a pessoa trocou de mês no meio da edição): descarta
  if (rasc && rasc.mes !== st.mes) { gravarRascunhoOrc(null); rasc = null; st.orcEditando = false; }
  if (rasc) st.orcEditando = true;
  $('#btnNovo').hidden = st.orcEditando; // o botão flutuante cobriria os campos da edição

  if (st.orcEditando) { renderOrcamentoEdicao(rasc?.valores || {}); return; }

  const temSug = !passado && sugerirOrcamento(st.tx, st.mes, hojeISO(), opPrevisao()).itens.some(i => i.valor > 0);
  const comOrc = Object.entries(orc).filter(([, v]) => v > 0);
  if (!comOrc.length) {
    $('#view').innerHTML = `
      <section class="card">
        <h2 class="sec">Orçamento por categoria</h2>
        <p class="texto"><strong>Defina quanto você planeja gastar por mês em cada categoria.</strong> O app compara com o que já saiu e avisa quando uma categoria está perto do limite ou passou dele.</p>
        <p class="texto">Você define um orçamento padrão para todos os meses e, se quiser, um próprio para meses diferentes, como dezembro. ${temSug ? 'O app já tem um valor sugerido para cada categoria, com base nos seus gastos.' : 'Dá para começar pela média dos seus últimos meses.'}</p>
        <div class="btns">${temSug ? '<button class="btn btn-prim" data-acao="orc-sugerir">Ver orçamento sugerido</button>' : ''}<button class="btn ${temSug ? '' : 'btn-prim'}" data-acao="orc-editar">Montar orçamento</button></div>
      </section>`;
    return;
  }

  const totOrc = arred(comOrc.reduce((s, [, v]) => s + v, 0));
  const totGastoOrc = arred(comOrc.reduce((s, [c]) => s + (gastos.get(c) || 0), 0));
  const semOrc = [...gastos.entries()].filter(([c]) => !(orc[c] > 0)).sort((a, b) => b[1] - a[1]);
  const totSemOrc = arred(semOrc.reduce((s, [, v]) => s + v, 0));
  const disp = arred(totOrc - totGastoOrc);
  const div = gastosDivididos(st.mes);
  const totAgendOrc = arred(comOrc.reduce((s, [c]) => s + (div.get(c)?.agend || 0), 0));

  // quanto do mês já passou, para comparar com o quanto do orçamento já foi usado
  // (sem projeção: gastos fixos como aluguel não se repetem e distorceriam a conta)
  let decorrido = '';
  if (st.mes === mesAtual) {
    const dia = Number(hojeISO().slice(8)), dias = diasNoMes(st.mes);
    decorrido = `<div class="kpi"><div class="kpi-rot">Mês decorrido</div><div class="kpi-val">${numero(Math.round(dia / dias * 100))}%</div><div class="kpi-sub">dia ${numero(dia)} de ${numero(dias)}</div></div>`;
  }

  const linhas = comOrc.map(([c, v]) => ({ c, orc: v, gasto: gastos.get(c) || 0, real: div.get(c)?.real || 0, agend: div.get(c)?.agend || 0 }))
    .map(l => ({ ...l, pct: l.gasto / l.orc, est: estadoOrc(l.gasto, l.orc) }))
    .sort((a, b) => b.pct - a.pct);
  const nCrit = linhas.filter(l => l.est === 'crit').length;
  const nLim = linhas.filter(l => l.est === 'lim').length;

  let alerta;
  if (futuro && !totGastoOrc) alerta = ['neutro', `Orçamento de ${moeda(totOrc)} para ${nomeMes(st.mes)}. Os gastos aparecem aqui quando forem lançados.`];
  else if (futuro) alerta = [nCrit ? 'crit' : nLim ? 'lim' : 'neutro', `Já há <b>${moeda(totGastoOrc)}</b> agendado para ${nomeMes(st.mes)} (parcelas e repetições), ${numero(Math.round(totGastoOrc / totOrc * 100))}% do orçado.${nCrit ? ` ${numero(nCrit)} ${nCrit === 1 ? 'categoria já passa' : 'categorias já passam'} do orçamento só com isso.` : ''} Sobram ${moeda(Math.max(0, disp))} para o resto.`];
  else if (nCrit) alerta = ['crit', `<b>${numero(nCrit)} ${nCrit === 1 ? 'categoria passou' : 'categorias passaram'}</b> do orçamento${nLim ? ` e ${numero(nLim)} ${nLim === 1 ? 'está' : 'estão'} no limite` : ''}. ${disp < 0 ? `No total, o mês ${passado ? 'fechou' : 'está'} ${moeda(-disp)} acima do planejado.` : `No total, ${passado ? 'sobraram' : 'ainda restam'} ${moeda(disp)}.`}`];
  else if (nLim) alerta = ['lim', `<b>${numero(nLim)} ${nLim === 1 ? 'categoria está' : 'categorias estão'}</b> com 85% ou mais do orçamento ${passado ? 'usado' : 'já usado'}. ${passado ? 'Sobraram' : 'Restam'} ${moeda(disp)} no total.`];
  else alerta = ['ok', `Todas as categorias ${passado ? 'ficaram' : 'estão'} dentro do orçamento. ${passado ? 'Sobraram' : 'Restam'} <b>${moeda(disp)}</b> do planejado.`];

  // mês corrente: como cada categoria deve fechar e quanto ainda dá para gastar por dia (contas em orcador.js)
  const prev = st.mes === mesAtual ? preverOrcamento(st.tx, st.mes, hojeISO(), orc, opPrevisao()) : null;
  const temPrev = !!prev?.meses.length, porC = new Map((prev?.linhas || []).map(l => [l.c, l]));
  if (temPrev) linhas.sort((a, b) => { const x = porC.get(a.c), y = porC.get(b.c), ex = x.previsto - x.orc, ey = y.previsto - y.orc; return ex > 0 || ey > 0 ? ey - ex : b.pct - a.pct; });
  const doDia = (prev?.linhas || []).filter(l => !l.fixa).sort((a, b) => b.porDia - a.porDia);
  const totPrev = prev ? arred(prev.linhas.reduce((s, l) => s + l.previsto, 0)) : 0;
  const citar = (l, f) => l.slice(0, 4).map(x => `${esc(x.c)} (+${moeda(f(x))})`).join(', ') + (l.length > 4 ? ` e mais ${numero(l.length - 4)}` : '');
  if (temPrev) {
    const ja = prev.linhas.filter(l => l.usado > l.orc).sort((a, b) => (b.usado - b.orc) - (a.usado - a.orc));
    const vao = prev.linhas.filter(l => l.usado <= l.orc && l.previsto > l.orc).sort((a, b) => (b.previsto - b.orc) - (a.previsto - a.orc));
    const tVao = vao.length ? `${numero(vao.length)} ${vao.length === 1 ? 'categoria deve' : 'categorias devem'} passar` : '';
    if (ja.length) alerta = ['crit', `<b>${numero(ja.length)} ${ja.length === 1 ? 'categoria já passou' : 'categorias já passaram'}:</b> ${citar(ja, l => arred(l.usado - l.orc))}.${vao.length ? ` Pelo seu gasto normal, mais ${tVao}: ${citar(vao, l => arred(l.previsto - l.orc))}.` : ''}`];
    else if (vao.length) alerta = ['lim', `<b>Pelo seu gasto normal, ${tVao}:</b> ${citar(vao, l => arred(l.previsto - l.orc))}.`];
    else alerta = ['ok', `Pelo seu gasto normal, todas as categorias devem fechar dentro do orçamento, com sobra de <b>${moeda(arred(totOrc - totPrev))}</b>.`];
  }
  const topoDia = prev && doDia.length;
  const porDiaHTML = topoDia ? porDiaCard(prev, doDia) : '';
  const semHTML = semOrc.length ? `<section class="card">
      <div class="sec-linha"><h2 class="sec">Gastos sem orçamento</h2><span class="nota" style="margin:0">${moeda(totSemOrc)}</span></div>
      ${semOrc.map(([c, v]) => `<button class="orc-item orc-item-sem" data-acao="filtrar-cat" data-cat="${esc(c)}"><span class="orc-cab"><span class="orc-nome">${esc(c)}</span><span class="orc-val"><b>${moeda(v)}</b></span></span></button>`).join('')}
      <p class="nota">Estas categorias tiveram saídas em ${nomeMes(st.mes)}, mas não têm valor planejado. <button class="link" data-acao="orc-editar">Definir</button></p>
    </section>` : '';
  // lado a lado só quando as alturas se parecem; senão, uma coluna ficaria com um vazio grande
  const altEsq = 150 + linhas.length * 78, altDir = 170 + doDia.length * 62 + (semOrc.length ? 130 + semOrc.length * 42 : 0);
  const lado = !!porDiaHTML && altDir >= altEsq * 0.7 && altEsq >= altDir * 0.6;

  const corBarra = { ok: 'orc-ok', lim: 'orc-lim', crit: 'orc-crit' };
  $('#view').innerHTML = `
    ${temSug && !lerSugDispensada() ? `<section class="card orc-sug">
      <p><b>Orçamento sugerido pronto.</b> Um valor por categoria, com base nos seus gastos anteriores.</p>
      <span class="btns"><button class="btn btn-peq btn-prim" data-acao="orc-sugerir">Ver sugestão</button><button class="btn btn-peq" data-acao="orc-sug-dispensar">Agora não</button></span>
    </section>` : ''}
    <section class="card orc-origem">
      <span><span class="etq ${proprio ? '' : 'etq-cinza'}">${proprio ? 'orçamento próprio' : 'orçamento padrão'}</span> ${proprio ? `Valores só de ${nomeMes(st.mes)}.` : 'Vale para todos os meses sem orçamento próprio.'}</span>
      ${proprio ? '<button class="link" data-acao="orc-usar-padrao">Usar o padrão</button>' : ''}
    </section>

    <section class="card">
      ${topoDia ? `<p class="kpi-rot">${prev.livre > 0 ? 'Ainda dá para gastar no dia a dia' : 'O orçamento do dia a dia acabou'}</p>
      <p class="kpi-big ${prev.livre < 0 ? 'neg' : ''}"><span class="conta-num" id="kDisp">${moeda(prev.livre > 0 ? prev.porDia : Math.abs(prev.livre))}</span> <small class="orc-pd">${prev.livre > 0 ? 'por dia' : prev.livre < 0 ? 'acima' : ''}</small></p>
      <div class="kpi-row">
        <div class="kpi"><div class="kpi-rot">Orçado</div><div class="kpi-val">${moeda(totOrc)}</div><div class="kpi-sub">${disp >= 0 ? `restam ${moeda(disp)}` : `passou ${moeda(-disp)}`}</div></div>
        <div class="kpi"><div class="kpi-rot">${totAgendOrc ? 'Gasto + agendado' : 'Gasto'}</div><div class="kpi-val">${moeda(totGastoOrc)}</div><div class="kpi-sub">${numero(Math.round(totGastoOrc / totOrc * 100))}% do orçado${totAgendOrc ? ` · <span class="orc-agend">${moeda(totAgendOrc)} agendado</span>` : ''}</div></div>
        ${temPrev ? `<div class="kpi"><div class="kpi-rot">Deve fechar em</div><div class="kpi-val ${totPrev > totOrc ? 'neg' : ''}">${moeda(totPrev)}</div><div class="kpi-sub">${totPrev > totOrc ? `${moeda(arred(totPrev - totOrc))} acima do orçado` : `sobram ${moeda(arred(totOrc - totPrev))}`}</div></div>` : decorrido}
      </div>` : `<p class="kpi-rot">${disp >= 0 ? (passado ? 'Sobrou do orçamento' : 'Disponível no orçamento') : (passado ? 'Passou do orçamento' : 'Acima do orçamento')}</p>
      <p class="kpi-big ${disp < 0 ? 'neg' : ''}"><span class="conta-num" id="kDisp">${moeda(Math.abs(disp))}</span></p>
      <div class="kpi-row">
        <div class="kpi"><div class="kpi-rot">Orçado</div><div class="kpi-val">${moeda(totOrc)}</div></div>
        <div class="kpi"><div class="kpi-rot">${totAgendOrc ? 'Gasto + agendado' : 'Gasto'}</div><div class="kpi-val">${moeda(totGastoOrc)}</div><div class="kpi-sub">${numero(Math.round(totGastoOrc / totOrc * 100))}% do orçado${totAgendOrc ? ` · <span class="orc-agend">${moeda(totAgendOrc)} agendado</span>` : ''}</div></div>
        ${decorrido}
      </div>`}
      <div class="alerta alerta-${alerta[0]}"><span>${alerta[1]}</span></div>
    </section>

    <div class="${porDiaHTML ? (lado ? 'orc-duas' : 'orc-uma') : ''}">
    <section class="card orc-cats">
      <div class="sec-linha"><h2 class="sec">${temPrev ? 'Como cada categoria deve fechar' : 'Por categoria'}</h2><button class="link" data-acao="orc-editar">Editar ${proprio ? `orçamento de ${nomeMes(st.mes).split(' ')[0]}` : 'orçamento'}</button></div>
      <div class="orc-lista ${movimento() ? 'anim' : ''}" id="orcLista">
        ${linhas.map(l => {
          const resto = arred(l.orc - l.gasto);
          if (temPrev) return linhaPrevista(l, porC.get(l.c), corBarra);
          return `<button class="orc-item" data-acao="filtrar-cat" data-cat="${esc(l.c)}" aria-label="${esc(l.c)}: ${moeda(l.gasto)} de ${moeda(l.orc)}">
            <span class="orc-cab"><span class="orc-nome">${esc(l.c)}</span><span class="orc-val"><b>${moeda(l.gasto)}</b> de ${moeda(l.orc)}</span></span>
            <span class="orc-trilha"><span class="orc-fill ${corBarra[l.est]}" style="--w:${Math.max(0, Math.min(100, l.real / l.orc * 100)).toFixed(1)}%"></span>${l.agend ? `<span class="orc-fill-agend" style="width:${Math.max(0, Math.min(100 - l.real / l.orc * 100, l.agend / l.orc * 100)).toFixed(1)}%"></span>` : ''}</span>
            <span class="orc-sub ${l.est === 'crit' ? 'neg' : l.est === 'lim' ? 'amb' : ''}">${resto >= 0 ? `${passado ? 'Sobraram' : 'Restam'} ${moeda(resto)}` : `Passou ${moeda(-resto)}`} · ${numero(Math.round(l.pct * 100))}%${l.agend ? ` · <span class="orc-agend">${moeda(l.agend)} agendado</span>` : ''}</span>
          </button>`;
        }).join('')}
      </div>
      <p class="nota">${temPrev ? `Cor cheia: já saiu. Listrado: agendado. Cor clara: o que deve faltar, pelo seu gasto normal de ${numero(prev.meses.length)} ${prev.meses.length === 1 ? 'mês' : 'meses'}${prev.meses.length < 3 ? ' (base ainda curta)' : ''}. Risco: o orçado.${prev.soCaixa ? ' A fatura do cartão já está no mês, então só dinheiro, débito e Pix entram no que falta.' : ''} Toque para ver os lançamentos.` : `Verde até 85% do orçado, âmbar de 85% a 100%, vermelho acima. A parte listrada é o que já está agendado para o mês (parcelas e repetições) e conta no orçamento. Toque numa categoria para ver os lançamentos.`}</p>
    </section>
    ${lado ? `<div class="orc-dir">${porDiaHTML}${semHTML}</div>` : `${porDiaHTML}`}
    </div>
    ${lado ? '' : semHTML}

    <p class="nota" style="padding:0 4px">${proprio ? `${nomeMes(st.mes)[0].toUpperCase()}${nomeMes(st.mes).slice(1)} usa um orçamento próprio; os outros meses seguem o padrão ou o seu próprio.` : 'Este mês usa o orçamento padrão. Para valores diferentes só neste mês, toque em Editar e salve "só para este mês".'} "Gasto" soma só as saídas de cada categoria; estornos de cartão abatem, outras entradas não. O que você gastou em ${nomeMes(st.mes)} sem orçamento definido soma ${moeda(totSemOrc)}.</p>`;

  const lista = $('#orcLista');
  if (lista?.classList.contains('anim')) requestAnimationFrame(() => requestAnimationFrame(() => lista.classList.add('on')));
}

/** Uma categoria no mês corrente: o que saiu, o agendado, o que deve faltar e o orçado (risco, quando a previsão passa dele). */
function linhaPrevista(l, p, cor) {
  const max = Math.max(l.orc, p.previsto, l.gasto, 1), w = v => `${Math.max(0, v / max * 100).toFixed(1)}%`;
  const est = l.gasto > l.orc ? 'crit' : p.previsto > l.orc ? 'lim' : 'ok', passa = arred(p.previsto - l.orc);
  const fim = p.fixa && !p.falta ? `${l.agend ? `${moeda(l.agend)} agendado` : l.gasto > 0 ? 'Já lançado' : 'Nada lançado ainda'}${l.gasto < l.orc ? ` · restam ${moeda(arred(l.orc - l.gasto))}` : ''}`
    : `Deve fechar em ${moeda(p.previsto)}, ${passa > 0 ? `<b class="neg">${moeda(passa)} acima</b>` : passa < 0 ? `sobram ${moeda(-passa)}` : 'igual ao orçado'}`;
  const txt = l.gasto > l.orc ? `<b class="neg">Passou ${moeda(arred(l.gasto - l.orc))}</b>${p.falta ? ` · deve fechar em ${moeda(p.previsto)}` : ''}` : fim;
  return `<button class="orc-item" data-acao="filtrar-cat" data-cat="${esc(l.c)}" aria-label="${esc(l.c)}: ${moeda(l.gasto)} de ${moeda(l.orc)}, deve fechar em ${moeda(p.previsto)}">
            <span class="orc-cab"><span class="orc-nome">${esc(l.c)}</span><span class="orc-val"><b>${moeda(l.gasto)}</b> de ${moeda(l.orc)}</span></span>
            <span class="orc-tr2"><span class="orc-trilha"><span class="orc-fill ${cor[est]}" style="--w:${w(l.real)}"></span>${l.agend > 0 ? `<span class="orc-fill-agend" style="width:${w(l.agend)}"></span>` : ''}${p.falta > 0 ? `<span class="orc-prev ${cor[est]}" style="width:${w(p.falta)}"></span>` : ''}</span>${max > l.orc ? `<i class="orc-meta" style="left:${w(l.orc)}"></i>` : ''}</span>
            <span class="orc-sub">${txt}</span>
          </button>`;
}

function porDiaCard(prev, doDia) {
  // a categoria em que o ritmo normal mais passa do que ainda cabe por dia
  const freio = doDia.filter(l => l.porDia > 0 && l.normalDia - l.porDia >= 1 && l.previsto > l.orc).sort((a, b) => (b.normalDia - b.porDia) - (a.normalDia - a.porDia))[0];
  const inteiros = v => (v >= 1 ? `R$ ${numero(Math.floor(v))}` : moeda(v));
  return `<section class="card orc-dia">
      <div class="sec-linha"><h2 class="sec">Quanto dá para gastar por dia</h2><span class="nota sec-tot">${prev.dias === 1 ? 'último dia' : `${numero(prev.dias)} dias`}</span></div>
      <div class="orc-dia-l">${doDia.map(l => `<button class="orc-dia-i" data-acao="filtrar-cat" data-cat="${esc(l.c)}"><span class="orc-dia-n">${esc(l.c)}<small>${l.livre > 0 ? `restam ${moeda(l.livre)}${l.normalDia >= 1 ? ` · normal: ${inteiros(l.normalDia)}/dia` : ''}` : l.livre < 0 ? `${l.usado > l.orc ? 'passou' : 'vai passar'} ${moeda(-l.livre)}` : 'usou tudo'}</small></span><span class="orc-dia-v ${l.livre > 0 ? '' : 'neg'}">${l.livre > 0 ? `${inteiros(l.porDia)}<small>/dia</small>` : 'esgotado'}</span></button>`).join('')}</div>
      ${freio ? `<div class="alerta alerta-lim"><span>Para caber no orçamento, <b>${esc(freio.c)}</b> precisa cair de ${inteiros(freio.normalDia)} para ${inteiros(freio.porDia)} por dia.</span></div>` : ''}
      <p class="nota">Conta de hoje até o fim do mês, já descontando o agendado e as contas que se repetem. Contas fixas, parcelas e investimentos ficam de fora.</p>
    </section>`;
}

// ---- orçamento sugerido: janela com um valor e o motivo por categoria
const LS_ORC_SUG = 'fin:orc-sug:v1';
const lerSugDispensada = () => { try { return localStorage.getItem(LS_ORC_SUG) === '1'; } catch { return false; } };
const dispensarSug = () => { try { localStorage.setItem(LS_ORC_SUG, '1'); } catch { /* ignora */ } };

function motivoSug(i, n) {
  const semCent = v => `R$ ${numero(Math.round(v))}`;
  if (i.tipo === 'rara') return `só em ${numero(i.nCom)} de ${numero(n)} meses: melhor sem valor fixo`;
  if (i.tipo === 'parcela') return `${i.base ? `normal de ${semCent(i.base)} + ` : ''}parcelas de ${semCent(i.parcelas)}${i.ate > st.mes ? ` até ${esc(nomeMes(i.ate))}` : ' neste mês'}`;
  if (i.fora) return `seu normal; ${esc(mesCurto(i.fora.m))}, com ${semCent(i.fora.valor)}, não pesou`;
  if (i.tipo === 'fixa') return i.max > i.min * 1.1 ? `contas que se repetem, de ${semCent(i.min)} a ${semCent(i.max)}` : 'contas que se repetem todo mês';
  return i.max > i.min * 1.1 ? `seu normal; variou de ${semCent(i.min)} a ${semCent(i.max)}` : 'parecido todo mês';
}

function abrirSugestao() {
  const { valores: orc, proprio } = orcamentoDoMes(st.mes), s = sugerirOrcamento(st.tx, st.mes, hojeISO(), opPrevisao()), n = s.meses.length;
  const renda = rendaMedia(st.tx, st.mes > mesISO() ? mesISO() : st.mes).valor, atual = arred(Object.values(orc).reduce((a, v) => a + (v > 0 ? v : 0), 0));
  const fora = Object.entries(orc).filter(([c, v]) => v > 0 && !s.itens.some(i => i.c === c)).map(([c]) => c);
  st.orcSug = { orc, renda };
  $('#orcSugCorpo').innerHTML = `
    <p class="texto" style="margin:0">${n === 1 ? `Com base só em ${esc(nomeMes(s.meses[0]))}` : `Com base em ${numero(n)} meses, de ${esc(nomeMes(s.meses.at(-1)))} a ${esc(nomeMes(s.meses[0]))}`}. Desmarque ou mude o que quiser.</p>
    ${n < 3 ? '<div class="alerta alerta-lim"><span><b>A base ainda é curta.</b> Com três meses ou mais, os valores ficam mais confiáveis.</span></div>' : ''}
    <div class="kpi-row"><div class="kpi"><div class="kpi-rot">Total com a sugestão</div><div class="kpi-val" id="orcSugTot"></div><div class="kpi-sub">${atual ? `hoje: ${moeda(atual)}` : 'ainda sem orçamento'}</div></div>
      ${renda ? `<div class="kpi"><div class="kpi-rot">Sobra da sua renda</div><div class="kpi-val" id="orcSugSobra"></div><div class="kpi-sub">renda média: ${moeda(renda)}</div></div>` : ''}</div>
    <div class="orc-sug-l">${s.itens.map((i, k) => `<div class="orc-sug-i"><input type="checkbox" id="orcSug${k}" data-sug-on="${esc(i.c)}" ${i.valor ? 'checked' : ''}><label for="orcSug${k}"><b>${esc(i.c)}</b><small>${motivoSug(i, n)}</small></label>
      <span class="orc-sug-v"><span class="orc-campo-in"><span class="valor-rs" aria-hidden="true">R$</span><input data-sug-cat="${esc(i.c)}" inputmode="decimal" autocomplete="off" placeholder="—" value="${i.valor ? esc(formatarValorCampo(i.valor)) : ''}" aria-label="Valor sugerido de ${esc(i.c)}"></span><small>${orc[i.c] > 0 ? (orc[i.c] === i.valor ? 'igual ao atual' : `atual: ${moeda(orc[i.c])}`) : ''}</small></span></div>`).join('')}</div>
    ${fora.length ? `<p class="nota">Sem gastos nesse período, continuam com o valor atual: ${esc(fora.join(', '))}.</p>` : ''}
    <p class="erro-campo" id="orcSugErro" hidden></p>
    <div class="orc-sug-b"><button type="button" class="btn btn-prim" data-sug-aplicar="padrao">Aplicar em todos os meses</button><button type="button" class="btn" data-sug-aplicar="mes">Aplicar só em ${esc(mesCurto(st.mes))}</button></div>
    <p class="nota">As categorias desmarcadas ficam como estão.${proprio ? ` ${esc(nomeMes(st.mes)[0].toUpperCase() + nomeMes(st.mes).slice(1))} tem um orçamento próprio: ao aplicar em todos os meses, ele passa a usar o padrão.` : ''} Você pode desfazer no botão Voltar.</p>`;
  somarSug();
  const d = $('#dlgOrc'); if (!d.open) d.showModal(); d.scrollTop = 0;
}

/** Orçamento que resulta das categorias marcadas, por cima de `base`. null se algum valor marcado for inválido. */
function lerSug(base) {
  const v = { ...base }; let ruim = null;
  document.querySelectorAll('#orcSugCorpo [data-sug-on]').forEach(c => {
    if (!c.checked) return;
    const inp = document.querySelector(`[data-sug-cat="${CSS.escape(c.dataset.sugOn)}"]`), x = parseValorBR(inp.value);
    if (!(x > 0)) ruim ||= inp; else v[c.dataset.sugOn] = arred(x);
  });
  return { v, ruim };
}
function somarSug() {
  const { v } = lerSug(st.orcSug.orc), tot = arred(Object.values(v).reduce((a, x) => a + (x > 0 ? x : 0), 0)), sobra = arred(st.orcSug.renda - tot), el = $('#orcSugSobra');
  $('#orcSugTot').textContent = moeda(tot);
  if (el) { el.textContent = moedaSinal(sobra); el.className = `kpi-val ${clsValor(sobra)}`; }
}
function ligarSugestao() {
  const d = $('#dlgOrc');
  d.addEventListener('input', e => {
    const c = e.target.dataset.sugCat;
    if (c) document.querySelector(`[data-sug-on="${CSS.escape(c)}"]`).checked = !!e.target.value.trim();
    $('#orcSugErro').hidden = true; somarSug();
  });
  d.addEventListener('click', async e => {
    if (e.target.closest('[data-fechar-orc]') || e.target === d) { d.close(); return; }
    const b = e.target.closest('[data-sug-aplicar]');
    if (!b) return;
    const esc0 = b.dataset.sugAplicar, { v, ruim } = lerSug(esc0 === 'padrao' ? st.prefs.orcamento || {} : st.orcSug.orc);
    if (ruim) { const er = $('#orcSugErro'); er.textContent = `Informe um valor maior que zero em ${ruim.dataset.sugCat} ou desmarque a categoria.`; er.hidden = false; ruim.focus(); return; }
    d.close(); dispensarSug();
    await gravarOrcamento(v, esc0);
  });
}

/** Grava o orçamento do mês na tela ou o padrão (o mês na tela passa a seguir o padrão recém-salvo). */
async function gravarOrcamento(novo, escopo) {
  const meses = { ...(st.prefs.orcamentoMes || {}) }, tem = Object.keys(novo).length > 0;
  let msg;
  if (escopo === 'mes') {
    if (tem) meses[st.mes] = novo; else delete meses[st.mes];
    msg = tem ? `Orçamento de ${nomeMes(st.mes)} salvo` : `${nomeMes(st.mes)} voltou ao padrão`;
  } else {
    st.prefs.orcamento = novo;
    delete meses[st.mes];
    msg = tem ? 'Orçamento padrão salvo' : 'Orçamento padrão apagado';
  }
  st.prefs.orcamentoMes = meses;
  await salvarPrefs();
  st.orcEditando = false; gravarRascunhoOrc(null);
  toast(msg);
  renderOrcamento(); window.scrollTo({ top: 0 });
}

function renderOrcamentoEdicao(rasc) {
  const { valores: orc, proprio } = orcamentoDoMes(st.mes);
  const nome = nomeMes(st.mes);
  const temPadrao = Object.values(st.prefs.orcamento || {}).some(v => v > 0);
  const { media, nMeses } = mediaTresMeses(st.mes);
  const gastos = gastosPorCategoria(st.mes);
  // categorias de entrada costumam não ter orçamento: vão para o fim da lista
  const entradas = new Set([...st.prefs.categoriasEntrada, 'Investimentos']);
  const cats = [...new Set([...st.prefs.categorias, ...Object.keys(orc), ...gastos.keys()])]
    .sort((a, b) => (entradas.has(a) - entradas.has(b)) || ((media.get(b) || 0) - (media.get(a) || 0)));
  const valorCampo = c => (c in rasc ? rasc[c] : (orc[c] > 0 ? formatarValorCampo(orc[c]) : ''));
  const soma = cats.reduce((s, c) => { const v = parseValorBR(valorCampo(c)); return s + (v > 0 ? v : 0); }, 0);

  $('#view').innerHTML = `
    <section class="card">
      <div class="sec-linha"><h2 class="sec">Editar orçamento · ${esc(nome)}</h2><span class="nota" style="margin:0">Total <b id="orcSoma">${moeda(soma)}</b></span></div>
      <p class="texto">${proprio ? `Editando o orçamento próprio de ${esc(nome)}.` : temPadrao ? `Começa com o orçamento padrão. Mude o que for diferente em ${esc(nome)} e salve só para este mês, ou salve como novo padrão.` : 'Quanto você planeja gastar por mês em cada categoria.'} Deixe em branco o que não quer acompanhar. ${nMeses ? `A média ao lado vem ${nMeses === 1 ? 'do último mês' : `dos últimos ${numero(nMeses)} meses`} com lançamentos.` : 'Ainda não há meses anteriores com lançamentos para sugerir valores.'}</p>
      ${nMeses ? '<div class="btns" style="margin-bottom:12px"><button class="btn btn-peq" data-acao="orc-sugerir">Ver orçamento sugerido</button><button class="btn btn-peq" data-acao="orc-media">Preencher vazios com a média</button></div>' : ''}
      <div class="orc-form">
        ${cats.map(c => `
          <label class="orc-campo">
            <span class="orc-campo-nome">${esc(c)}${media.get(c) ? `<span class="orc-media">média ${moeda(media.get(c))}</span>` : ''}</span>
            <span class="orc-campo-in"><span class="valor-rs" aria-hidden="true">R$</span><input data-orc-cat="${esc(c)}" inputmode="decimal" autocomplete="off" placeholder="—" value="${esc(valorCampo(c))}" aria-label="Orçamento de ${esc(c)}"></span>
          </label>`).join('')}
      </div>
      <p class="erro-campo" id="orcErro" hidden></p>
      <div class="orc-acoes">
        <button class="btn btn-prim" data-acao="orc-salvar" data-escopo="mes">Salvar só para ${esc(nome.split(' ')[0])}${st.mes.slice(0, 4) !== mesISO().slice(0, 4) ? ` de ${st.mes.slice(0, 4)}` : ''}</button>
        <button class="btn" data-acao="orc-salvar" data-escopo="padrao">Salvar como padrão (todos os meses)</button>
        <button class="btn" data-acao="orc-cancelar">Cancelar</button>
      </div>
      <p class="nota">"Como padrão" vale para todos os meses que não têm orçamento próprio${proprio ? `, e ${esc(nome)} volta a usar o padrão` : ''}.</p>
    </section>`;
}

function atualizarSomaOrc() {
  const el = $('#orcSoma');
  if (!el) return;
  const soma = Object.values(rascunhoOrcAtual()).reduce((s, t) => { const v = parseValorBR(t); return s + (v > 0 ? v : 0); }, 0);
  el.textContent = moeda(soma);
}

function rascunhoOrcAtual() {
  const r = {};
  document.querySelectorAll('[data-orc-cat]').forEach(i => { r[i.dataset.orcCat] = i.value; });
  return r;
}

// ------------------------------------------------------------ Lançamentos

/** Possíveis duplicidades que tocam o mês na tela (calculado uma vez por carga de dados e mês). */
/** Grupo com um lançado à mão (ou por foto) e um da fatura: dá para juntar os dois num só. */
function parParaJuntar(g) {
  const m = g?.txs.find(t => t.origem !== 'importado'), fat = g?.txs.find(t => t.origem === 'importado');
  return g?.txs.length === 2 && m && fat && m.pagamento === 'credito' && !m.serie_id ? { m, fat } : null;
}
function duplicadosDoMes() {
  const ign = st.prefs.naoDuplicados || [];
  const chave = `${st.mes}|${ign.length}`;
  if (st.dupCache?.tx !== st.tx || st.dupCache.chave !== chave) {
    const todos = gruposDuplicados(st.tx, new Set(ign), { cartaoDe: t => (t.pagamento === 'credito' && t.conta ? chaveCartao(t.conta) : '') });
    const porId = new Map(st.tx.map(t => [t.id, t]));
    const grupos = todos.filter(g => g.ids.some(id => porId.get(id)?.data.startsWith(st.mes)))
      .map(g => ({ ...g, txs: g.ids.map(id => porId.get(id)).sort((a, b) => a.data.localeCompare(b.data) || String(a.criado_em || '').localeCompare(String(b.criado_em || ''))) }));
    st.dupCache = { tx: st.tx, chave, grupos };
  }
  return st.dupCache.grupos;
}

// ------------------------------------------------------------ cartões de crédito (filtro Crédito)

// nomes comuns que vêm no OFX ou no CSV → nome curto do cartão
const EMISSORES = [[/^nu pagamentos|^nubank/, 'Nubank'], [/^itau|^banco itau/, 'Itaú'], [/^banco do brasil|^bb\b/, 'Banco do Brasil'],
  [/^bradesco|^banco bradesco/, 'Bradesco'], [/^santander|^banco santander/, 'Santander'], [/^caixa|^cef\b/, 'Caixa'],
  [/^(banco )?inter\b/, 'Inter'], [/^c6\b|^banco c6/, 'C6 Bank'], [/^btg/, 'BTG'], [/^xp\b|^banco xp/, 'XP'], [/^picpay/, 'PicPay'],
  [/^mercado ?pago/, 'Mercado Pago'], [/^neon\b/, 'Neon'], [/^(banco )?pan\b/, 'Banco Pan'], [/^sicredi/, 'Sicredi'],
  [/^sicoob/, 'Sicoob'], [/^porto/, 'Porto Bank'], [/^will\b/, 'Will Bank'], [/^banco original/, 'Original']];

/** "NU PAGAMENTOS S.A. final 3356" → { nome: 'Nubank', final: '3356' }; conta vazia → "Sem cartão". */
function nomeCartao(conta) {
  const c = String(conta || '').replace(/\s+/g, ' ').trim();
  if (!c) return { nome: 'Sem cartão informado', final: '' };
  const m = c.match(/(?:final|fim|\*{2,}|x{3,}|•{2,})\s*(\d{4})\b/i);
  let nome = (m ? c.replace(m[0], '') : c).replace(/\b(s\.?\s?\/?a\.?|ltda\.?|instituicao de pagamento|instituição de pagamento)(?=\s|$)/gi, '').replace(/[\s,.-]+$/, '').trim() || c;
  // nome curto do banco só para o texto que vem do banco (em maiúsculas, como "NU PAGAMENTOS S.A.") ou o nome puro;
  // o que a pessoa digitou ("Itaú Visa", "Inter Black") fica como está
  const bruto = semAcento(nome).toLowerCase();
  const emissor = EMISSORES.find(([r, n]) => r.test(bruto) && (nome === nome.toUpperCase() || bruto === semAcento(n).toLowerCase()));
  if (emissor) nome = emissor[1];
  else if (nome === nome.toUpperCase()) nome = nome.toLowerCase().replace(/(^|\s)\p{L}/gu, x => x.toUpperCase());
  else nome = nome.charAt(0).toUpperCase() + nome.slice(1);
  return { nome, final: m ? m[1] : '' };
}
const chaveCartao = conta => { const n = nomeCartao(conta); return `${semAcento(n.nome).toLowerCase()}|${n.final}`; };

const contaDoCartao = c => `${c.nome}${c.final ? ` final ${c.final}` : ''}`;
const rotuloCartao = c => `${c.nome}${c.final ? ` •••• ${c.final}` : ''}`;
const LS_CARTAO = 'fin:cartao:v1';

/**
 * Cartões que existem no app: os das compras no crédito (lançadas ou importadas) e os cadastrados à mão.
 * conta = o texto gravado nos lançamentos desse cartão (o mais usado; sem lançamento, o do cadastro).
 */
function cartoesAtivos() {
  const m = new Map();
  for (const t of st.tx) {
    const c = String(t.conta || '').trim();
    if (!c || t.pagamento !== 'credito') continue;
    const k = chaveCartao(c);
    if (!m.has(k)) m.set(k, { k, ...nomeCartao(c), contas: new Map(), n: 0, manual: false });
    const x = m.get(k); x.n++; x.contas.set(c, (x.contas.get(c) || 0) + 1);
  }
  for (const p of st.prefs.cartoes || []) {
    const conta = contaDoCartao(p), k = chaveCartao(conta);
    if (!m.has(k)) m.set(k, { k, ...nomeCartao(conta), contas: new Map([[conta, 0]]), n: 0, manual: true });
    else m.get(k).manual = true;
  }
  return [...m.values()].map(({ contas, ...x }) => ({ ...x, conta: [...contas.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR'));
}
const cartaoPorChave = k => (k ? cartoesAtivos().find(c => c.k === k) : null) || null;
/** Cartão sugerido para a próxima compra: o último usado; com um cartão só, ele. */
function ultimoCartao() {
  const cs = cartoesAtivos();
  let k = ''; try { k = localStorage.getItem(LS_CARTAO) || ''; } catch { /* ignora */ }
  return cs.some(c => c.k === k) ? k : cs.length === 1 ? cs[0].k : '';
}
/** Compras de um cartão em todos os meses (as parcelas de uma compra vão juntas); "sem cartão" = crédito sem conta. */
function txDoCartao(c) {
  const base = c.sem ? st.tx.filter(t => t.valor < 0 && t.pagamento === 'credito' && !String(t.conta || '').trim())
    : st.tx.filter(t => String(t.conta || '').trim() && chaveCartao(t.conta) === c.k && (t.pagamento === 'credito' || t.valor > 0));
  const ids = new Set(base.map(t => t.id));
  for (const t of [...base]) if (t.serie_id && t.recorrencia !== 'mensal') for (const x of serieInteira(t, st.tx)) if (!ids.has(x.id)) { ids.add(x.id); base.push(x); }
  return base;
}
/** Opções de um seletor de cartão: os cartões, "escolha" e "adicionar". */
function opcoesCartao(k, { exceto = '', vazio = 'Escolha o cartão' } = {}) {
  const cs = cartoesAtivos().filter(c => c.k !== exceto);
  return `<option value="" ${k ? '' : 'selected'}>${cs.length ? vazio : 'Nenhum cartão ainda'}</option>`
    + cs.map(c => `<option value="${esc(c.k)}" ${c.k === k ? 'selected' : ''}>${esc(rotuloCartao(c))}</option>`).join('')
    + '<option value="__novo">＋ Adicionar cartão…</option>';
}

// ---- janela "Adicionar cartão": devolve o cartão criado (ou null se cancelar)
let pedidoCartao = null;
function pedirCartao(sugestao = {}) {
  const f = $('#formCartao');
  f.reset(); $('#crErro').hidden = true;
  f.nome.value = sugestao.nome || ''; f.final.value = sugestao.final || '';
  pedidoCartao?.(null);
  $('#dlgCartao').showModal(); f.nome.focus();
  return new Promise(res => { pedidoCartao = res; });
}
async function salvarCartao(e) {
  e.preventDefault();
  const f = $('#formCartao'), err = $('#crErro');
  const falha = (msg, el) => { err.textContent = msg; err.hidden = false; el?.focus(); };
  const nome = f.nome.value.replace(/\s+/g, ' ').trim().slice(0, 30), final = f.final.value.trim();
  if (!nome) return falha('Dê um nome ao cartão, como Nubank ou Itaú Visa.', f.nome);
  if (final && !/^\d{4}$/.test(final)) return falha('O final do cartão tem 4 números. Se não souber, deixe em branco.', f.final);
  const c = { nome, final };
  const k = chaveCartao(contaDoCartao(c));
  const ja = cartoesAtivos().find(x => x.k === k);
  if (ja) return falha(`Esse cartão já existe: ${rotuloCartao(ja)}.`, f.nome);
  st.prefs.cartoes = [...(st.prefs.cartoes || []), c];
  await salvarPrefs();
  const r = pedidoCartao; pedidoCartao = null;
  $('#dlgCartao').close();
  const novo = cartaoPorChave(k);
  toast(`Cartão ${rotuloCartao(novo)} adicionado`);
  r?.(novo);
}
function ligarCartao() {
  $('#formCartao').addEventListener('submit', salvarCartao);
  for (const id of ['#crFechar', '#crCancelar']) $(id).addEventListener('click', () => $('#dlgCartao').close());
  $('#dlgCartao').addEventListener('close', () => { const r = pedidoCartao; pedidoCartao = null; r?.(null); });
  $('#formCartao').final.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
}

/** Chaves dos cartões de crédito do app (para reconhecer estornos e créditos lançados neles). */
const chavesCartao = () => new Set(cartoesAtivos().map(c => c.k));
/** Estorno ou crédito na fatura: entrada gravada na conta de um cartão (o pagamento da fatura não é importado). */
const ehEstornoCartao = (t, ks = chavesCartao()) => t.valor > 0 && !!String(t.conta || '').trim() && ks.has(chaveCartao(t.conta));

/** Cartões com saídas no crédito no mês (sem a busca): nome, final, total líquido (compras − estornos), compras, estornos e quantos lançamentos. */
function cartoesDoMes(lista = txDoMes()) {
  const g = new Map(), ks = chavesCartao();
  for (const t of lista) {
    const est = ehEstornoCartao(t, ks);
    if (!est && (t.valor >= 0 || t.pagamento !== 'credito')) continue;
    const k = chaveCartao(t.conta);
    if (!g.has(k)) g.set(k, { k, ...nomeCartao(t.conta), total: 0, compras: 0, estornos: 0, n: 0, sem: !String(t.conta || '').trim() });
    const c = g.get(k); c.n++;
    if (est) c.estornos += t.valor; else c.compras += -t.valor;
    c.total = c.compras - c.estornos;
  }
  // todos os cartões aparecem em todos os meses (zerados quando não tiveram compra), sempre na mesma ordem
  const ativos = cartoesAtivos();
  for (const c of ativos) if (!g.has(c.k)) g.set(c.k, { k: c.k, nome: c.nome, final: c.final, total: 0, compras: 0, estornos: 0, n: 0, sem: false, manual: c.manual });
  const ordem = new Map(ativos.map((c, i) => [c.k, i]));
  // a cor segue o cartão (pelo nome, não pela posição no total) e cartões do mesmo mês não repetem cor enquanto houver cor livre
  const usados = new Set(), tons = new Map();
  for (const k of [...g.keys()].filter(k => !g.get(k).sem).sort()) {
    let t = tomDe(k);
    for (let i = 0; i < 4 && usados.has(t); i++) t = (t + 1) % 4;
    usados.add(t); tons.set(k, t);
  }
  return [...g.values()].map(c => ({ ...c, total: arred(c.total), compras: arred(c.compras), estornos: arred(c.estornos), tom: tons.get(c.k) }))
    .sort((a, b) => a.sem - b.sem || (ordem.get(a.k) ?? 1e9) - (ordem.get(b.k) ?? 1e9) || b.total - a.total);
}

/** Um cartão da fileira (filtro Crédito e resumo do Todos). */
function botaoCartao(c) {
  const plural = (n, a, b) => `${numero(n)} ${n === 1 ? a : b}`;
  const valorCurto = v => moeda(v).replace(/^R\$\s*/, '<i>R$ </i>'); // no celular o cifrão some para caber
  const bk = c.sem ? null : bancoDe(c.nome);
  return `<button class="cartao ${c.sem ? 'cartao-sem' : `tom-${c.tom}${bk ? ` bk bk-${bk.id}` : ''}`} ${c.k === st.cartao ? 'on' : ''}" ${bk ? `style="${estiloBanco(bk)}"` : ''} data-acao="cartao" data-k="${esc(c.k)}" aria-pressed="${c.k === st.cartao}"
        aria-label="${esc(`${c.nome}${c.final ? ` final ${c.final}` : ''}: ${moeda(c.total)} em ${plural(c.n, 'lançamento', 'lançamentos')}${c.estornos ? `, compras ${moeda(c.compras)} menos estornos ${moeda(c.estornos)}` : ''}`)}"
        ${c.estornos ? `title="${esc(`Compras ${moeda(c.compras)} − estornos e créditos ${moeda(c.estornos)} = ${moeda(c.total)}, como na fatura`)}"` : ''}>
        <span class="cartao-topo"><span class="cartao-nome">${esc(c.nome)}</span>${c.sem ? '' : '<span class="cartao-chip" aria-hidden="true"></span>'}</span>
        <span class="cartao-num ${c.final ? '' : 'cartao-txt'}">${c.final ? `•••• ${c.final}` : c.sem ? 'vincule a um cartão' : '&nbsp;'}</span>
        <span class="cartao-pe">${c.estornos ? `<span class="cartao-est"><span>Compras <b>${valorCurto(c.compras)}</b></span><span class="cartao-est-v">Estornos <b>−${valorCurto(c.estornos)}</b></span></span>` : ''}<span class="cartao-total">${moeda(c.total)}</span><span class="cartao-n">${c.n ? plural(c.n, 'lançamento', 'lançamentos') : 'nenhum lançamento no mês'}</span></span>
      </button>`;
}
function cartoesHTML() {
  const cs = cartoesDoMes();
  if (st.cartao && !cs.some(c => c.k === st.cartao)) st.cartao = '';
  const sel = cs.find(c => c.k === st.cartao);
  const semCartao = cs.find(c => c.sem);
  const nSemTotal = semCartao ? txDoCartao(semCartao).length : 0;
  const plural = (n, a, b) => `${numero(n)} ${n === 1 ? a : b}`;
  let barra = '';
  if (sel) {
    const alvo = txDoCartao(sel);
    const removivel = !sel.sem && !alvo.length && (st.prefs.cartoes || []).some(p => chaveCartao(contaDoCartao(p)) === sel.k);
    if (alvo.length) {
      barra = `<div class="cartao-mover ${sel.sem ? 'cartao-vincular' : ''}">
        <span>${sel.sem ? `Toda compra no crédito precisa de um cartão. Vincular ${alvo.length === 1 ? 'a compra sem cartão' : `as ${numero(alvo.length)} compras sem cartão`} (de todos os meses) a:`
          : `Juntar com outro cartão: mover ${alvo.length === 1 ? 'a compra' : `as ${numero(alvo.length)} compras`} de ${esc(rotuloCartao(sel))} (de todos os meses) para:`}</span>
        <span class="cartao-mover-acao"><select data-cartao-destino aria-label="Cartão de destino">${opcoesCartao('', { exceto: sel.sem ? '' : sel.k })}</select>
        <button class="btn btn-peq ${sel.sem ? 'btn-prim' : ''}" data-acao="cartao-mover">${sel.sem ? 'Vincular' : 'Mover'}</button></span>
      </div>`;
    } else if (removivel) {
      barra = `<div class="cartao-mover"><span>Nenhuma compra neste cartão ainda.</span><button class="btn btn-peq btn-perigo" data-acao="cartao-remover">Remover este cartão</button></div>`;
    }
  }
  return `<div class="cartoes-cab"><span>${cs.length ? `${cs.length === 1 ? 'Cartão' : `${numero(cs.length)} cartões`} em ${esc(nomeMes(st.mes))}` : 'Cartões de crédito'}</span>
      <span class="nota">${sel ? `Só ${esc(sel.nome)}${sel.final ? ` final ${sel.final}` : ''}. Toque de novo para ver todos.`
        : nSemTotal ? `${plural(nSemTotal, 'compra no crédito está', 'compras no crédito estão')} sem cartão: toque em "Sem cartão informado" para vincular.`
        : cs.length ? 'Toque em um cartão para ver só os lançamentos dele.' : 'Adicione o cartão para lançar compras no crédito.'}</span></div>
    <div class="cartoes ${sel ? 'com-sel' : ''}" role="group" aria-label="Filtrar por cartão de crédito">
      ${cs.map(botaoCartao).join('')}
      <button class="cartao cartao-add" data-acao="cartao-novo"><span class="cartao-mais" aria-hidden="true">+</span><span>Adicionar cartão</span></button>
    </div>
    ${barra}`;
}

// ---- filtro Dinheiro: um quadro por conta, com as entradas e as saídas
// (os lançamentos sem conta ficam em "Sem conta informada"; estornos de cartão ficam no Crédito)
const chaveConta = conta => { const c = semAcento(String(conta || '').replace(/\s+/g, ' ').trim()).toLowerCase(); return c ? `c|${c}` : 'sem'; };
/** 'e' = entrada, 's' = saída em dinheiro/débito/Pix, '' = não entra no filtro Dinheiro. */
function tipoDin(t, ks = chavesCartao()) {
  if (t.valor > 0) return ehEstornoCartao(t, ks) ? '' : 'e';
  if (t.valor < 0 && t.pagamento === 'dinheiro' && !ks.has(chaveCartao(t.conta))) return 's';
  return '';
}
const SEM_CONTA = 'Sem conta informada';
/** Contas com entradas ou saídas em dinheiro (de todos os meses) e as cadastradas à mão; a mais usada primeiro, os lançamentos sem conta no fim. */
function contasDinheiro() {
  const m = new Map(), ks = chavesCartao();
  const pegar = (conta, manual) => {
    const k = chaveConta(conta);
    if (!m.has(k)) m.set(k, { k, conta: String(conta || '').trim(), nome: k === 'sem' ? SEM_CONTA : String(conta).trim(), n: 0, manual: false, sem: k === 'sem' });
    const x = m.get(k); if (manual) x.manual = true; else x.n++;
  };
  for (const t of st.tx) if (tipoDin(t, ks)) pegar(t.conta, false);
  for (const c of st.prefs.contas || []) pegar(c.nome, true);
  return [...m.values()].sort((a, b) => a.sem - b.sem || b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR'));
}
/** Lançamentos de uma conta, em todos os meses: só as entradas ('e'), só as saídas ('s') ou ambos (''). */
function txDaConta(c, tipo = '') {
  const ks = chavesCartao();
  return st.tx.filter(t => { const x = tipoDin(t, ks); return x && (!tipo || x === tipo) && chaveConta(t.conta) === c.k; });
}
const NOME_TIPO = { e: ['entrada', 'entradas'], s: ['saída', 'saídas'] };
const qtTipo = (n, tipo) => `${numero(n)} ${NOME_TIPO[tipo][n === 1 ? 0 : 1]}`;
/** Contas do mês, sempre na mesma ordem: para cada uma, as entradas e as saídas com o total do mês. */
function contasDoMes() {
  const tot = new Map(), ks = chavesCartao();
  for (const t of txDoMes()) {
    const tipo = tipoDin(t, ks); if (!tipo) continue;
    const k = `${tipo}${chaveConta(t.conta)}`, x = tot.get(k) || { total: 0, n: 0 };
    x.total += Math.abs(t.valor); x.n++; tot.set(k, x);
  }
  return contasDinheiro().flatMap(c => ['e', 's'].map(tipo => {
    const x = tot.get(`${tipo}${c.k}`);
    return { ...c, tipo, total: arred(x?.total || 0), nMes: x?.n || 0 };
  }));
}

/** Nome da conta para a tela: sem o "final 1234" (vai ao lado) e sem tudo em maiúsculas, como vem do banco. */
function nomeConta(nome) {
  const m = nome.match(/[\s,-]*\bfinal\s*(\d{4})\b/i);
  const n = (m ? nome.replace(m[0], '') : nome).trim() || nome;
  return { nome: n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s)\p{L}/gu, x => x.toUpperCase()) : n, final: m ? m[1] : '' };
}

/** Quadros das contas do mês (filtros Dinheiro e Todos): cor do banco no topo, entradas e saídas lado a lado. */
function contasHTML(cs, sel = null, comSem = true) {
  const pares = [];
  for (let i = 0; i < cs.length; i += 2) pares.push([cs[i], cs[i + 1]]);
  const lado = c => {
    const on = sel && c.k === sel.k && c.tipo === sel.tipo;
    return `<button class="conta-lado conta-${c.tipo} ${on ? 'on' : ''}" data-acao="nota" data-k="${esc(c.k)}" data-t="${c.tipo}" aria-pressed="${!!on}"
          aria-label="${esc(`${c.nome}, ${NOME_TIPO[c.tipo][1]}: ${moeda(c.total)} em ${qtTipo(c.nMes, c.tipo)}`)}">
          <span class="conta-q">${c.nMes ? qtTipo(c.nMes, c.tipo) : c.tipo === 'e' ? 'Entradas' : 'Saídas'}</span>
          ${c.nMes ? `<b class="${c.tipo === 'e' ? 'pos' : 'neg'}">${c.tipo === 'e' ? '+' : '−'}${moeda(c.total)}</b>` : '<b class="conta-zero">—</b>'}</button>`;
  };
  const vivos = pares.filter(([e, s]) => e.nMes || s.nMes);
  const parados = pares.filter(([e, s]) => !e.nMes && !s.nMes && (comSem || !e.sem)).map(([e]) => e);
  return `${vivos.length ? `<div class="contas ${sel ? 'com-sel' : ''}" role="group" aria-label="Contas do mês">
      ${vivos.map(([e, s]) => {
        const n = nomeConta(e.nome), b = e.sem ? null : bancoDe(e.nome);
        return `<div class="conta ${b ? `bk bk-${b.id}` : e.sem ? 'conta-sem' : `conta-tom tom-${tomDe(e.k)}`}" ${b ? `style="${estiloBanco(b)}"` : ''} data-conta="${esc(e.k)}">
        <div class="conta-topo" title="${esc(e.nome)}"><span class="conta-nome">${esc(n.nome)}</span><small>${n.final ? `•••• ${n.final}` : e.sem ? `${numero(e.nMes + s.nMes)} ${e.nMes + s.nMes === 1 ? 'lançamento' : 'lançamentos'}` : 'conta'}</small></div>
        <div class="conta-lados">${lado(e)}${lado(s)}</div></div>`;
      }).join('')}
    </div>` : ''}${parados.length ? `<p class="nota contas-paradas">Sem movimento em ${esc(nomeMes(st.mes).split(' ')[0])}: ${parados.map(c => `<button class="link ${sel?.k === c.k ? 'on' : ''}" data-acao="nota" data-k="${esc(c.k)}" data-t="e" aria-pressed="${sel?.k === c.k}">${esc(nomeConta(c.nome).nome)}</button>`).join(', ')}</p>` : ''}`;
}
const totalContasHTML = cs => { const t = tipo => arred(cs.filter(c => c.tipo === tipo).reduce((s, c) => s + c.total, 0)); return `entrou <b class="pos">${moeda(t('e'))}</b> · saiu <b class="neg">${moeda(t('s'))}</b>`; };
function notasHTML() {
  const cs = contasDoMes();
  if (st.contaDin && !cs.some(c => c.k === st.contaDin)) st.contaDin = '';
  if (!['e', 's'].includes(st.tipoDin)) st.tipoDin = 's';
  const sel = st.contaDin ? cs.find(c => c.k === st.contaDin && c.tipo === st.tipoDin) : null;
  const nContas = new Set(cs.map(c => c.k)).size;
  let barra = '';
  if (sel) {
    const todas = txDaConta(sel, sel.tipo).length;
    const outras = cs.filter(c => c.k !== sel.k && !c.sem && c.tipo === 'e');
    if (todas) {
      // o texto e o botão mudam com as caixas marcadas na lista (atualizarMover)
      barra = `<div class="cartao-mover" id="contaMover">
        <span class="mover-txt"><span id="moverTxt" aria-live="polite"></span><small id="moverDica"></small>
          <label id="moverTodosWrap" hidden><input type="checkbox" id="moverTodos"><span>Só os programados daqui para frente (${numero(programadosDaConta(sel).length)})</span></label></span>
        <span class="cartao-mover-acao"><select data-conta-destino aria-label="Conta de destino"><option value="">${outras.length ? 'Escolha a conta' : 'Nenhuma outra conta'}</option>${outras.map(c => `<option value="${esc(c.k)}">${esc(c.nome)}</option>`).join('')}${sel.sem ? '' : '<option value="sem">Sem conta informada</option>'}<option value="__nova">＋ Adicionar conta…</option></select>
        <button class="btn btn-peq" data-acao="nota-mover" id="moverBtn">Passar</button><button class="btn btn-peq btn-perigo" data-acao="nota-excluir" id="moverExcluir">Excluir</button></span>
      </div>`;
    } else if (sel.manual && !txDaConta(sel).length) {
      barra = `<div class="cartao-mover"><span>Nenhum lançamento nesta conta ainda.</span><button class="btn btn-peq btn-perigo" data-acao="nota-remover">Remover esta conta</button></div>`;
    }
  }
  return `<div class="cartoes-cab"><span>${nContas > 1 ? `${numero(nContas)} contas` : 'Contas'} em ${esc(nomeMes(st.mes))}</span>
      <span class="nota">${sel ? `Só as ${NOME_TIPO[sel.tipo][1]} de ${esc(sel.sem ? 'lançamentos sem conta' : sel.nome)}. Toque de novo para ver tudo.` : cs.length ? totalContasHTML(cs) : 'Adicione uma conta para separar entradas e saídas em dinheiro, débito e Pix.'}</span></div>
    ${contasHTML(cs, sel)}
    ${barra}
    <button class="btn btn-peq contas-add" data-acao="nota-nova">＋ Adicionar conta</button>`;
}

/** Lançamentos da conta que ainda não aconteceram: depois de hoje e do mês aberto em diante. O que já passou nunca entra. */
const programadosDaConta = c => txDaConta(c, st.tipoDin).filter(t => t.data > hojeISO() && t.data.slice(0, 7) >= st.mes);
/** O que Passar e Excluir levam: só os marcados; sem marcar, os da lista na tela (mês aberto); a série programada, só a pedido e só para frente. */
function alvoMover() {
  const marcados = st.tx.filter(t => st.sel.has(t.id));
  if (marcados.length) return { modo: 'sel', lista: marcados };
  const origem = contasDinheiro().find(c => c.k === st.contaDin);
  if ($('#moverTodos')?.checked && origem) return { modo: 'todos', lista: programadosDaConta(origem) };
  return { modo: 'mes', lista: filtrados() };
}
function atualizarMover() {
  if (!$('#contaMover')) return;
  const { modo, lista } = alvoMover(), n = lista.length, mes = nomeMes(st.mes);
  const origem = contasDinheiro().find(c => c.k === st.contaDin);
  const de = origem?.sem ? ' sem conta' : ` de ${origem?.nome}`;
  const parcial = st.busca.trim() || st.filtroCat || diaFiltrado() ? ' da lista' : '';
  const qt = n === 1 ? `a ${NOME_TIPO[st.tipoDin][0]}` : `as ${numero(n)} ${NOME_TIPO[st.tipoDin][1]}`;
  $('#moverTxt').innerHTML = modo === 'sel' ? `Passar <b>${n === 1 ? `a ${NOME_TIPO[st.tipoDin][0]} marcada` : `as ${numero(n)} ${NOME_TIPO[st.tipoDin][1]} marcadas`}</b> para:`
    : !n ? `Nenhuma ${NOME_TIPO[st.tipoDin][0]}${esc(de)}${parcial} em ${esc(mes)}.`
      : `Passar <b>${qt}${parcial}${esc(de)}, ${modo === 'todos' ? `${n === 1 ? 'programada' : 'programadas'} daqui para frente` : `só de ${esc(mes)}`}</b>, para:`;
  $('#moverDica').textContent = modo === 'mes' && n > 1 ? 'Para passar ou excluir só algumas, marque as caixas na lista abaixo.' : '';
  const adiante = !!origem && programadosDaConta(origem).some(t => t.data.slice(0, 7) > st.mes);
  $('#moverTodosWrap').hidden = modo === 'sel' || (modo === 'mes' && !adiante);
  $('#moverBtn').disabled = !n;
  $('#moverBtn').textContent = n ? `Passar ${numero(n)}` : 'Passar';
  $('#moverExcluir').disabled = !n;
  $('#moverExcluir').textContent = n ? `Excluir ${numero(n)}` : 'Excluir';
}

// ---- janela "Adicionar conta": devolve a conta criada (ou null se cancelar)
let pedidoConta = null;
function pedirConta() {
  const f = $('#formConta');
  f.reset(); $('#ctErro').hidden = true;
  pedidoConta?.(null);
  return new Promise(r => { pedidoConta = r; $('#dlgConta').showModal(); f.nome.focus(); });
}
async function salvarConta(e) {
  e.preventDefault();
  const f = $('#formConta'), err = $('#ctErro');
  const nome = f.nome.value.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!nome) { err.textContent = 'Dê um nome à conta, como Carteira ou Itaú conta corrente.'; err.hidden = false; f.nome.focus(); return; }
  const k = chaveConta(nome);
  const ja = contasDinheiro().find(c => c.k === k);
  if (ja) { err.textContent = `Essa conta já existe: ${ja.nome}.`; err.hidden = false; f.nome.focus(); return; }
  st.prefs.contas = [...(st.prefs.contas || []), { nome }];
  await salvarPrefs();
  const r = pedidoConta; pedidoConta = null;
  $('#dlgConta').close();
  toast(`Conta ${nome} adicionada`);
  r?.(contasDinheiro().find(c => c.k === k));
}
function ligarConta() {
  $('#formConta').addEventListener('submit', salvarConta);
  for (const id of ['#ctFechar', '#ctCancelar']) $(id).addEventListener('click', () => $('#dlgConta').close());
  $('#dlgConta').addEventListener('close', () => { const r = pedidoConta; pedidoConta = null; r?.(null); });
}

/** Filtro Todos: os cartões numa fileira e, embaixo, as contas do mês; tocar leva ao filtro Crédito ou Dinheiro já escolhido. */
function resumoTodosHTML() {
  const cs = cartoesDoMes(), ns = contasDoMes();
  if (!cs.length && !ns.length) return '';
  const dica = 'Toque em um cartão ou conta para ver só os lançamentos dele.', mov = ns.some(c => c.nMes || !c.sem);
  return `${cs.length ? `<div class="cartoes-cab"><span>Cartões em ${esc(nomeMes(st.mes))}</span><span class="nota">${dica}</span></div>
    <div class="cartoes cartoes-todos" role="group" aria-label="Cartões do mês">${cs.map(botaoCartao).join('')}</div>` : ''}
    ${mov ? `<div class="cartoes-cab"><span>Contas${cs.length ? '' : ` em ${esc(nomeMes(st.mes))}`}</span><span class="nota">${totalContasHTML(ns)}</span></div>
    ${contasHTML(ns, null, false)}` : ''}`;
}

/** Busca sem resultado na lista: diz se o que foi digitado está em outro filtro deste mês ou em outros meses. */
function buscaForaHTML() {
  const q = st.busca.trim();
  if (!q) return '';
  const achados = st.tx.filter(t => combinaBusca(t, q));
  const aqui = achados.filter(t => t.data.startsWith(st.mes)).length;
  const porMes = new Map();
  for (const t of achados) { const m = t.data.slice(0, 7); if (m !== st.mes) porMes.set(m, (porMes.get(m) || 0) + 1); }
  if (!aqui && !porMes.size) return `<p class="nota busca-fora">Não achei "${esc(q)}" em nenhum mês.</p>`;
  const meses = [...porMes].sort((a, b) => b[0].localeCompare(a[0]));
  return `<div class="busca-fora"><p class="nota">"${esc(q)}" aparece em:</p><div class="chips">${aqui ? `<button class="chip" data-acao="busca-todos">${esc(nomeMes(st.mes))}, sem o filtro (${numero(aqui)})</button>` : ''}${meses.slice(0, 6).map(([m, n]) => `<button class="chip" data-acao="ir-mes" data-mes="${m}">${esc(nomeMes(m))} (${numero(n)})</button>`).join('')}</div>${meses.length > 6 ? `<p class="nota">e em mais ${numero(meses.length - 6)} ${meses.length === 7 ? 'mês' : 'meses'}.</p>` : ''}</div>`;
}

/**
 * Recorte aberto pelo Dashboard: um mês ou o ano inteiro, entradas ou saídas, uma ou mais categorias.
 * Usa as mesmas contas do Dashboard (até hoje; por mês, sem as transferências entre contas próprias), para o total bater.
 * Deixa de valer quando a pessoa escolhe outro filtro.
 */
function recorte() {
  const r = st.recorte;
  if (r && (st.filtro !== r.tipo || st.filtroCat || st.filtroDia || st.cartao || st.contaDin)) st.recorte = null;
  if (st.recorte?.per.length === 7) st.recorte.per = st.mes; // trocou de mês com o filtro ligado: o filtro acompanha
  return st.recorte || null;
}
/** Sai do recorte e devolve o mês e o filtro de antes. O mês que a pessoa escolheu nas setas, com o filtro ligado, fica. */
function sairRecorte() {
  const a = recorte()?.antes;
  st.recorte = null;
  if (!a) return;
  if (st.mes === a.aberto) st.mes = a.mes;
  Object.assign(st, a.filtros);
}
function verRecorte({ per, tipo, cats = null }) {
  st.dashY = scrollY;
  const { filtro, filtroCat, filtroDia, cartao, contaDin } = st;
  st.recorte = { per, tipo, cats, ano: per.length === 4 ? per : '', antes: { mes: st.mes, aberto: per.length === 7 ? per : st.mes, filtros: { filtro, filtroCat, filtroDia, cartao, contaDin } } };
  st.filtro = tipo; st.filtroCat = ''; st.filtroDia = ''; st.busca = ''; st.cartao = ''; st.contaDin = ''; st.sel.clear();
  if (per.length === 7) st.mes = per;
  irPara('lancamentos');
}
function doRecorte(r) {
  const hoje = hojeISO();
  return st.tx.filter(t => t.data.startsWith(r.per) && (t.data <= hoje || r.per > hoje.slice(0, r.per.length))
    && (r.tipo === 'todos' || contaNasSaidas(t) === (r.tipo === 'saidas'))
    && (r.cats ? r.cats.includes(t.categoria || 'Outros') : !ehEntreContas(t)))
    .sort((a, b) => b.data.localeCompare(a.data) || String(b.criado_em || '').localeCompare(String(a.criado_em || '')));
}
/** Meses do ano em que o recorte tem lançamentos (e o que está aberto), do mais novo para o mais antigo. */
const mesesDoRecorte = r => [...new Set([...doRecorte({ ...r, per: r.ano }).map(t => t.data.slice(0, 7)), ...(r.per.length === 7 ? [r.per] : [])])].sort().reverse();
function periodoRecorte(per) {
  const r = recorte();
  if (!r) return;
  r.per = per; st.sel.clear();
  st.mes = per.length === 7 ? per : r.antes.mes;
  r.antes.aberto = st.mes;
  render();
}
function recorteHTML(r) {
  const soma = x => arred(x.reduce((s, t) => s + t.valor, 0));
  const l = doRecorte(r), tot = soma(l);
  const oque = { entradas: 'Entradas', saidas: 'Saídas', todos: 'Entradas e saídas' }[r.tipo];
  const quando = r.per.length === 4 ? r.per : nomeMes(r.per);
  return `<section class="rec" aria-label="Filtro do Dashboard">
      <div class="rec-topo"><button class="link" data-acao="rec-voltar">‹ Voltar ao Dashboard Anual</button><button class="link" data-acao="rec-limpar">Tirar filtro ×</button></div>
      <div class="rec-corpo"><div><p class="rec-tit">${esc(r.cats?.length === 1 ? r.cats[0] : r.cats ? `Outras categorias (${numero(r.cats.length)})` : oque)}</p>
        <p class="nota">${r.cats ? `${oque} de ` : ''}${esc(quando)}${r.per === hojeISO().slice(0, r.per.length) ? ', até hoje' : ''} · ${numero(l.length)} ${l.length === 1 ? 'lançamento' : 'lançamentos'}</p></div>
        <b class="rec-val ${clsValor(tot)}">${moedaSinal(tot)}</b></div>
      ${r.cats?.length > 1 ? `<p class="nota rec-cats">${esc(r.cats.join(', '))}</p>` : ''}
      ${r.ano ? `<label class="campo rec-per"><span>Período</span><select data-rec-per aria-label="Período do filtro">${[r.ano, ...mesesDoRecorte(r)].map(p => `<option value="${p}" ${p === r.per ? 'selected' : ''}>${p === r.ano ? `Ano de ${p}` : esc(nomeMes(p))}</option>`).join('')}</select></label>` : ''}
      ${r.cats ? '' : `<div class="rec-tipos" role="group" aria-label="O que mostrar">${[['todos', 'Tudo'], ['entradas', 'Entradas'], ['saidas', 'Saídas']].map(([k, n]) => `<button class="rec-tipo ${r.tipo === k ? 'on' : ''}" data-acao="rec-tipo" data-tipo="${k}" aria-pressed="${r.tipo === k}"><span>${n}</span><b>${moedaSinal(soma(doRecorte({ ...r, tipo: k })))}</b></button>`).join('')}</div>`}
    </section>`;
}

function filtrados() {
  const q = st.busca.trim();
  if (recorte()) return doRecorte(st.recorte).filter(t => combinaBusca(t, q));
  if (st.filtro === 'importacao') {
    // com um arquivo escolhido: os lançamentos dele, de todos os meses (com as parcelas que agendou);
    // sem escolha: os lançamentos do mês que vieram de alguma importação. Sempre em ordem cronológica.
    const ui = importacaoSel();
    const ids = new Set(ui ? ui.ids : importacoesVivas().flatMap(x => x.ids));
    const base = ui ? st.tx : txDoMes();
    return base.filter(t => (ids.has(t.id) || (!ui && t.origem === 'importado')) && combinaBusca(t, q))
      .sort((a, b) => a.data.localeCompare(b.data) || String(a.descricao).localeCompare(String(b.descricao)));
  }
  if (st.filtro === 'duplicados') {
    return duplicadosDoMes().flatMap(g => g.txs).filter(t => combinaBusca(t, q));
  }
  const ks = st.filtro === 'credito' ? chavesCartao() : null;
  const ksDin = st.filtro === 'dinheiro' ? chavesCartao() : null;
  return txDoMes().filter(t => {
    // estorno de cartão fica nas saídas, abatendo, para as somas baterem com o Painel
    if (st.filtro === 'saidas' && !contaNasSaidas(t)) return false;
    if (st.filtro === 'entradas' && (t.valor <= 0 || ehEstorno(t))) return false;
    if (st.filtro === 'capturados' && t.origem !== 'captura') return false;
    if (st.filtro === 'importados' && t.origem !== 'importado') return false;
    // no crédito entram também os estornos e créditos lançados num cartão: a soma da lista bate com a fatura
    if (st.filtro === 'credito' && (t.valor >= 0 || t.pagamento !== 'credito') && !ehEstornoCartao(t, ks)) return false;
    if (st.filtro === 'dinheiro' && !tipoDin(t, ksDin)) return false;
    if (st.filtro === 'dinheiro' && st.contaDin && tipoDin(t, ksDin) !== st.tipoDin) return false;
    if (st.filtro === 'credito' && st.cartao && chaveCartao(t.conta) !== st.cartao) return false;
    if (st.filtro === 'dinheiro' && st.contaDin && chaveConta(t.conta) !== st.contaDin) return false;
    if (st.filtroCat && t.categoria !== st.filtroCat) return false;
    if (diaFiltrado() && (t.data !== st.filtroDia || !ehConsumo(t))) return false;
    if (st.filtro === 'agendados' && t.data <= hojeISO()) return false;
    if (!combinaBusca(t, q)) return false;
    return true;
  }).sort((a, b) => b.data.localeCompare(a.data) || String(b.criado_em || '').localeCompare(String(a.criado_em || '')));
}

const diaFiltrado = () => st.filtro === 'saidas' && !!st.filtroDia && st.filtroDia.startsWith(st.mes);

function renderLancamentos() {
  const fs = [['todos', 'Todos'], ['saidas', 'Saídas'], ['entradas', 'Entradas'], ['credito', 'Crédito'], ['dinheiro', 'Dinheiro'], ['agendados', 'Agendados'], ['capturados', 'Por foto']];
  if (st.tx.some(t => t.origem === 'importado') || st.filtro === 'importados') fs.push(['importados', 'Importados']);
  const imps = importacoesVivas();
  if (imps.length) fs.splice(1, 0, ['importacao', 'Por importação']); // logo depois de Todos, para ficar à vista
  else if (st.filtro === 'importacao') st.filtro = 'todos';
  const ui = st.filtro === 'importacao' ? importacaoSel() : null;
  // cartões e contas ficam juntos num quadro de destaque, igual nos três filtros
  const rec = recorte();
  const destaque = rec ? '' : (st.filtro === 'credito' ? cartoesHTML() : st.filtro === 'dinheiro' ? notasHTML() : st.filtro === 'todos' ? resumoTodosHTML() : '').trim();
  const nDup = duplicadosDoMes().length;
  if (nDup || st.filtro === 'duplicados') fs.push(['duplicados', `Duplicados${nDup ? ` (${numero(nDup)})` : ''}`]);
  $('#view').innerHTML = `
    ${rec ? recorteHTML(rec) : ''}
    ${!rec && nDup && st.filtro !== 'duplicados' ? `<div class="alerta alerta-lim dup-aviso"><span><b>${numero(nDup)} ${nDup === 1 ? 'possível compra em duplicidade' : 'possíveis compras em duplicidade'}</b> em ${esc(nomeMes(st.mes))}: mesmo valor e mesmo lugar em datas próximas, a mesma parcela lançada duas vezes, ou um gasto lançado à mão que também veio na fatura. <button class="link" data-acao="filtro" data-f="duplicados">Revisar</button></span></div>` : ''}
    ${rec ? '' : estornosHTML()}
    <div class="lanc-topo"><button class="btn btn-peq btn-prim" data-acao="importar-arquivo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>Importar arquivo (PDF, CSV ou OFX)</button></div>
    <div class="busca"><input type="search" id="busca" placeholder="Buscar descrição, categoria, valor…" value="${esc(st.busca)}" aria-label="Buscar"></div>
    <div class="filtros" role="group" aria-label="Filtro">
      ${fs.map(([k, n]) => `<button class="chip ${!rec && st.filtro === k ? 'on' : ''}" data-acao="filtro" data-f="${k}">${n}</button>`).join('')}
      ${st.filtroCat ? `<button class="chip on" data-acao="limpar-cat" aria-label="Remover filtro de categoria">${esc(st.filtroCat)} ×</button>` : ''}
      ${diaFiltrado() ? `<button class="chip on" data-acao="limpar-dia" aria-label="Remover filtro do dia">Gastos de ${esc(dataCurta(st.filtroDia))} ×</button>` : ''}
    </div>
    ${st.filtro === 'importacao' ? `<div class="imp-filtro">
      <label class="campo"><span>Importação</span><select data-imp-sel aria-label="Escolher a importação">
        <option value="" ${ui ? '' : 'selected'}>Todas as importações do mês</option>
        ${[[`Despesas de ${nomeMes(st.mes)}`, imps.filter(x => mesDaImportacao(x) === st.mes)], ['Outros meses', imps.filter(x => mesDaImportacao(x) !== st.mes)]]
          .filter(([, l]) => l.length).map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(x => `<option value="${esc(x.id)}" ${x.id === ui?.id ? 'selected' : ''}>${esc(rotuloImportacao(x))}</option>`).join('')}</optgroup>`).join('')}
      </select></label>
      <p class="nota">${ui ? `Todos os lançamentos deste arquivo, de qualquer mês, em ordem cronológica, com as parcelas que ele agendou.${ui.conta ? ` Conta: ${esc(ui.conta)}.` : ''}` : `Lançamentos de ${esc(nomeMes(st.mes))} que vieram de arquivos importados. Escolha um arquivo para ver tudo o que ele trouxe e conferir com a fatura.`}</p>
    </div>${ui ? conferenciaHTML(ui) : ''}` : ''}
    ${destaque ? `<section class="dest" aria-label="Cartões e contas do mês">${destaque}</section>` : ''}
    <div id="lista"></div>`;
  renderLista();
}

/** Estornos do mês que estão numa categoria diferente da compra que devolvem. */
function estornosParaAcertar() {
  const ks = chavesCartao(), ign = new Set(st.prefs.estornosOk || []), porCartao = new Map();
  const comprasDe = t => {
    const k = chaveCartao(t.conta);
    if (!porCartao.has(k)) porCartao.set(k, st.tx.filter(x => x.valor < 0 && x.pagamento === 'credito' && chaveCartao(x.conta) === k));
    return porCartao.get(k);
  };
  return estornosForaDaCategoria(txDoMes().filter(t => ehEstornoCartao(t, ks)), comprasDe, ign);
}
function estornosHTML() {
  const l = estornosParaAcertar(), n = l.length;
  if (!n) return '';
  return `<div class="alerta alerta-lim est-aviso"><span><b>${n === 1 ? '1 estorno está em outra categoria' : `${numero(n)} estornos estão em outra categoria`}, diferente da compra:</b> ${l.slice(0, 3).map(({ t, compra }) => `${esc(descBase(compra.descricao))}, ${moeda(t.valor)} (de ${esc(t.categoria || 'sem categoria')} para ${esc(compra.categoria)})`).join('; ')}${n > 3 ? ` e mais ${numero(n - 3)}` : ''}. <button class="link" data-acao="est-acertar">Usar a categoria da compra</button> · <button class="link" data-acao="est-manter">Deixar como está</button></span></div>`;
}

function renderLista() {
  const l = filtrados();
  const el = $('#lista');
  if (!el) return;
  if (!l.length) {
    st.sel.clear(); atualizarMover();
    const temNoMes = st.filtro === 'importacao' || txDoMes().length;
    const semImp = st.filtro === 'importacao' && !importacaoSel() && !st.busca.trim();
    el.innerHTML = semImp
      ? `<div class="card"><p class="vazio"><strong>Nenhum lançamento importado em ${esc(nomeMes(st.mes))}</strong>Troque de mês ou escolha um arquivo acima para ver os lançamentos dele.</p></div>`
      : `<div class="card"><p class="vazio"><strong>${temNoMes ? 'Nada com esse filtro' : 'Nenhum lançamento neste mês'}</strong>${temNoMes ? 'Mude a busca ou o filtro para ver os outros lançamentos.' : esc(comNome('Toque em Lançar para registrar um gasto ou uma entrada. Os avisos capturados do banco aparecem aqui sozinhos.'))}</p>${buscaForaHTML()}</div>`;
    return;
  }
  const ent = l.filter(t => !contaNasSaidas(t)).reduce((s, t) => s + t.valor, 0);
  const sai = l.filter(contaNasSaidas).reduce((s, t) => s + t.valor, 0);
  // seleção: só vale para o que está na tela (mudar filtro ou busca tira da seleção o que sumiu)
  const visiveis = new Set(l.map(t => t.id));
  for (const id of st.sel) if (!visiveis.has(id)) st.sel.delete(id);
  const grupos = new Map();
  const hoje = hojeISO();
  const modoDup = st.filtro === 'duplicados', recAno = recorte()?.per.length === 4;
  // filtro por importação junta meses: o cabeçalho do dia leva o ano quando não é o atual
  const comAno = d => st.filtro === 'importacao' && d.slice(0, 4) !== hoje.slice(0, 4) ? ` de ${d.slice(0, 4)}` : '';
  const dupGrupos = modoDup ? duplicadosDoMes() : [];
  if (modoDup) {
    const vis = new Set(l.map(t => t.id));
    for (const [i, g] of dupGrupos.entries()) { const ts = g.txs.filter(t => vis.has(t.id)); if (ts.length) grupos.set(`dup${i}`, ts); }
  } else for (const t of l) { if (!grupos.has(t.data)) grupos.set(t.data, []); grupos.get(t.data).push(t); }
  const marcaTodos = (ids) => { const n = ids.filter(id => st.sel.has(id)).length; return n === ids.length ? 'checked' : n ? 'data-misto="1"' : ''; };
  const etqAg = etiquetasAg();
  el.innerHTML = `
    <div class="sel-barra" id="selBarra">
      <label class="sel-todos"><input type="checkbox" data-sel-todos ${marcaTodos(l.map(t => t.id))} aria-label="Selecionar todos os ${numero(l.length)} lançamentos da lista"><span id="selInfo"></span></label>
      <span class="sel-acoes">
        <button class="btn btn-peq" data-acao="sel-limpar" id="selLimpar" aria-label="Limpar a seleção"><span class="sel-x" aria-hidden="true">×</span><span class="sel-l">Limpar</span></button>
        <button class="btn btn-peq" data-acao="sel-passar" id="selPassar" hidden>Passar<span class="so-largo"> para outra conta</span></button>
        <button class="btn btn-peq" data-acao="sel-repetir" id="selRepetir" title="Repetir no próximo mês"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/></svg>Repetir<span class="so-largo"> no próximo mês</span></button>
        <button class="btn btn-peq btn-perigo" data-acao="sel-excluir" id="selExcluir"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>Excluir</button>
      </span>
    </div>
    <p class="nota" style="margin:0 4px 12px">${numero(l.length)} ${l.length === 1 ? 'lançamento' : 'lançamentos'} · entradas <span class="pos">${moeda(ent)}</span> · saídas <span class="neg">${moeda(sai)}</span></p>
    ${modoDup ? `<p class="nota dup-nota">Cada grupo junta lançamentos que parecem a mesma compra. <b>Juntar</b> deixa um só: o valor e a data da fatura, com o nome e a categoria que você deu. Se preferir, marque os repetidos e toque em Excluir, ou diga que não é duplicidade para o grupo não aparecer mais.</p>` : ''}
    ${[...grupos.entries()].map(([dia, ts], i, gs) => {
      const tot = ts.reduce((s, t) => s + t.valor, 0);
      const mesNovo = recAno && dia.slice(0, 7) !== gs[i - 1]?.[0].slice(0, 7) ? l.filter(t => t.data.startsWith(dia.slice(0, 7))) : null;
      const g = modoDup ? dupGrupos[Number(dia.slice(3))] : null;
      return `${mesNovo ? `<h2 class="rec-mes"><span>${esc(nomeMes(dia.slice(0, 7)))}</span><span class="mono">${moedaSinal(arred(mesNovo.reduce((s, t) => s + t.valor, 0)))}</span></h2>` : ''}<div class="dia ${g ? `dup-grupo dup-${g.nivel}` : ''}">
        ${g ? `<div class="dia-cab dup-cab"><label class="sel-dia"><input type="checkbox" data-sel-dia="${dia}" ${marcaTodos(ts.map(t => t.id))} aria-label="Selecionar este grupo"><span>${g.nivel === 'alta' ? 'Duplicidade provável' : 'Possível duplicidade'}: ${esc(g.motivo)}</span></label>
          <span class="dup-acoes">${parParaJuntar(g) ? `<button class="btn btn-peq btn-prim" data-acao="dup-juntar" data-g="${dia.slice(3)}">Juntar</button>` : ''}<button class="link" data-acao="dup-repetidos" data-g="${dia.slice(3)}">Marcar repetidos</button><button class="link" data-acao="dup-ignorar" data-g="${dia.slice(3)}">Não é duplicidade</button></span></div>`
        : `<div class="dia-cab"><label class="sel-dia"><input type="checkbox" data-sel-dia="${dia}" ${marcaTodos(ts.map(t => t.id))} aria-label="Selecionar os lançamentos de ${esc(dataLonga(dia))}"><span>${esc(dataLonga(dia) + comAno(dia))}</span></label><span class="mono ${clsValor(tot)}">${moedaSinal(tot)}</span></div>`}
        <div class="card dia-lista" style="padding:4px 0">
          ${ts.map(t => `<div class="item-linha ${st.sel.has(t.id) ? 'sel' : ''}">
          <label class="item-sel"><input type="checkbox" data-sel="${esc(t.id)}" ${st.sel.has(t.id) ? 'checked' : ''} aria-label="Selecionar ${esc(t.descricao || t.categoria)} ${moedaSinal(t.valor)}"></label>
          <button class="item ${t.data > hoje ? 'agendado' : ''}" data-acao="editar" data-id="${esc(t.id)}">
            <span class="item-ic" aria-hidden="true">${esc((t.categoria || '?').slice(0, 2))}</span>
            <span class="item-meio">
              <span class="item-tit" style="display:block">${esc(t.descricao || t.categoria)}${rotuloParcela(t) ? `<span class="item-parc">${rotuloParcela(t)}</span>` : ''}${ehEstorno(t) ? '<span class="etq etq-cinza">estorno</span>' : ''}${t.origem === 'captura' ? '<span class="etq">auto</span>' : ''}${t.data > hoje ? '<span class="etq etq-agend">agendado</span>' : ''}</span>
              <span class="item-sub" style="display:block">${etqAg.get(t.id) || ''}${esc([modoDup ? `${dataCurta(t.data)} de ${t.data.slice(0, 4)}` : '', t.categoria, t.valor < 0 ? PAG_CURTO[t.pagamento] : '', t.conta, modoDup ? ORIGEM_TXT[t.origem] : ''].filter(Boolean).join(' · '))}</span>
            </span>
            <span class="item-val ${clsValor(t.valor)}">${moedaSinal(t.valor)}</span>
          </button></div>`).join('')}
        </div>
      </div>`;
    }).join('')}`;
  for (const c of el.querySelectorAll('[data-misto]')) c.indeterminate = true;
  atualizarSel();
}

/** Importações que ainda têm lançamentos no app, da mais nova para a mais antiga. */
function importacoesVivas() {
  const ids = new Set(st.tx.map(t => t.id));
  return (st.prefs.importacoes || []).filter(x => x.ids.some(id => ids.has(id)));
}
function importacaoSel() {
  const l = importacoesVivas();
  if (st.impSel && st.impSelMes !== st.mes) st.impSel = ''; // trocou de mês: volta para "todas deste mês"
  return (st.impSel && l.find(x => x.id === st.impSel)) || null;
}
/** Mês das despesas de uma importação (as antigas não guardavam: usa o dia da importação). */
const mesDaImportacao = x => x.mes || (x.em || '').slice(0, 7);
/**
 * Conferência com a fatura: o que esta importação deixou contando como despesa no app hoje, separado entre
 * o que já estava no app (parcelas agendadas antes, lançamentos existentes) e o que entrou agora.
 * Esse total tem que ser igual ao total da fatura no app do banco; o resto do arquivo fica em "fora desta conta".
 */
function conferencia(ui) {
  const porId = new Map(st.tx.map(t => [t.id, t]));
  const usados = new Set();
  const ja = [], novo = [], nao = [], pagto = [], entre = [], excl = [];
  for (const l of ui.linhas) {
    const repetida = l.id && usados.has(l.id); // duas linhas do arquivo apontando para o mesmo lançamento
    const t = l.id && !repetida ? porId.get(l.id) : null;
    if (l.id) usados.add(l.id);
    const notas = [];
    if (repetida) { nao.push({ l, v: l.v, notas: ['outra linha do arquivo já corresponde ao mesmo lançamento'] }); continue; }
    if (!l.id) {
      if (l.s === 'fatura') { pagto.push({ l, v: l.v, notas }); continue; }
      if (l.s === 'titular') { entre.push({ l, v: l.v, notas }); continue; }
      const jaLanc = l.s === 'parecido' && l.dup && !usados.has(l.dup) ? porId.get(l.dup) : null;
      if (jaLanc) { usados.add(jaLanc.id); ja.push({ l, t: jaLanc, v: jaLanc.valor, notas: [`já estava no app: ${jaLanc.descricao || jaLanc.categoria}, ${dataCurta(jaLanc.data)}`] }); continue; }
      let m = l.s === 'parecido' ? 'possível duplicidade' : l.s === 'repetido' ? 'repetida no arquivo' : 'desmarcada na importação';
      const d = l.dup && porId.get(l.dup);
      if (d) m += ` (no app: ${d.descricao || d.categoria}, ${dataCurta(d.data)}, ${moedaSinal(d.valor)})`;
      nao.push({ l, v: l.v, notas: [m] });
      continue;
    }
    if (!t) { excl.push({ l, v: l.v, notas: ['excluída depois da importação'] }); continue; }
    if (l.va !== undefined && Math.abs(t.valor - l.va) >= 0.005) notas.push(`editada depois: era ${moedaSinal(l.va)}`);
    if (l.s === 'existe' || l.s === 'agendada') notas.push(t.parcela ? `parcela ${t.parcela}/${t.parcelas} lançada antes` : l.s === 'agendada' ? 'agendada antes' : 'já estava no app');
    if (ui.mes && !t.data.startsWith(ui.mes)) notas.push(`está em ${nomeMes(t.data.slice(0, 7))}`);
    (l.s === 'existe' || l.s === 'agendada' ? ja : novo).push({ l, t, v: t.valor, notas });
  }
  const soma = l => arred(-l.reduce((s, x) => s + x.v, 0)); // despesa positiva, crédito abate
  const futs = (ui.futuras || []).map(id => porId.get(id)).filter(Boolean);
  return { ja, novo, nao, pagto, entre, excl, futs, tJa: soma(ja), tNovo: soma(novo), total: soma([...ja, ...novo]),
    tFut: soma(futs.map(t => ({ v: t.valor }))) };
}

/** Comparação com o total que a pessoa digitou do app do banco, com um palpite quando uma linha sozinha explica. */
function confBancoHTML(c, banco) {
  if (!(banco > 0)) return '<p class="conf-res" id="confBancoRes">Digite o total da fatura que aparece no app do banco para conferir.</p>';
  const dif = arred(c.total - banco);
  if (Math.abs(dif) < 0.005) return '<p class="conf-res conf-res-ok" id="confBancoRes"><b>✓ Bate com a fatura do banco.</b></p>';
  const linhas = [...c.nao, ...c.excl, ...c.ja, ...c.novo];
  const palpite = linhas.find(x => Math.abs(Math.abs(x.v) - Math.abs(dif)) < 0.015);
  const onde = palpite && (c.nao.includes(palpite) || c.excl.includes(palpite) ? 'ficou fora desta conta' : 'está contando no app');
  return `<p class="conf-res conf-res-dif" id="confBancoRes"><b>Diferença de ${moeda(Math.abs(dif))}</b>: o app tem ${dif > 0 ? 'mais' : 'menos'} despesa que o banco.${palpite ? ` É o valor de "${esc(palpite.l.t)}" (${dataCurta(palpite.l.da || palpite.l.d)}, ${moedaSinal(palpite.v)}), que ${onde}.` : ' Veja abaixo o que ficou fora desta conta.'}</p>`;
}

function conferenciaHTML(ui) {
  if (!ui.linhas) return `<section class="card conf"><h2 class="sec">Conferência com a fatura</h2><p class="nota">Disponível para os arquivos importados a partir da versão 2.17. Importe este arquivo de novo para conferir: nada é duplicado.</p></section>`;
  const c = conferencia(ui);
  const valor = v => (v < 0 ? '−' : '') + moeda(Math.abs(v));
  const lista = l => `<ul>${l.map(x => `<li class="conf-l"><span class="conf-d">${dataCurta(x.t?.data || x.l.da || x.l.d)}</span><span class="conf-t">${esc(x.l.t || '(sem descrição)')}${x.notas.length ? `<small>${esc(x.notas.join(' · '))}</small>` : ''}</span><span class="conf-v ${clsValor(x.v)}">${moedaSinal(x.v)}</span></li>`).join('')}</ul>`;
  const qtd = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
  const credito = l => arred(l.filter(x => x.v > 0).reduce((s, x) => s + x.v, 0));
  const parte = (tit, l, sub) => `<details class="conf-p"><summary><span class="conf-p-n"><span class="conf-tit">${tit}</span><small>${sub}</small></span><b>${valor(-l.reduce((s, x) => s + x.v, 0))}</b></summary>${l.length ? lista(l) : '<p class="nota">Nenhuma linha.</p>'}</details>`;
  const nParc = c.ja.filter(x => x.t.parcela).length; // parcelas lançadas por importações anteriores
  const cNovo = credito(c.novo);
  const fora = [
    c.pagto.length && ['Pagamento de fatura', c.pagto, 'é o pagamento da fatura anterior, não é despesa'],
    c.entre.length && ['Entre contas suas', c.entre, 'Pix e transferências de mesma titularidade: não são receita nem despesa'],
    c.nao.length && ['Não importados', c.nao, 'estão no arquivo e não entraram no app'],
    c.excl.length && ['Excluídos depois', c.excl, 'entraram e foram excluídos mais tarde; se foi por engano, importe o arquivo de novo: eles voltam marcados e nada é duplicado'],
  ].filter(Boolean);
  const nFora = fora.reduce((s, f) => s + f[1].length, 0) + c.futs.length;
  const banco = Number(ui.banco);
  const abrirFora = banco > 0 && Math.abs(c.total - banco) >= 0.005;
  return `<section class="card conf">
    <h2 class="sec">Conferência com a fatura</h2>
    <div class="conf-total">
      <span>Total de despesas desta fatura no app</span>
      <b>${valor(c.total)}</b>
      <small><b>Tem que ser igual ao total da fatura no app do banco.</b></small>
    </div>
    <div class="conf-partes">
      ${parte('Já estavam no app', c.ja, c.ja.length ? `${qtd(c.ja.length, 'linha', 'linhas')}${nParc ? `, ${qtd(nParc, 'parcela lançada antes', 'parcelas lançadas antes')}` : ''}` : 'nenhuma')}
      ${parte('Importado agora', c.novo, `${qtd(c.novo.length, 'lançamento', 'lançamentos')}${cNovo ? `, já descontados ${moeda(cNovo)} de estornos e créditos` : ''}`)}
    </div>
    <div class="conf-banco">
      <label for="confBanco">Total da fatura no banco</label>
      <span class="orc-campo-in"><span class="valor-rs" aria-hidden="true">R$</span><input id="confBanco" data-conf-banco inputmode="decimal" autocomplete="off" placeholder="0,00" value="${banco > 0 ? esc(formatarValorCampo(banco)) : ''}"></span>
      ${confBancoHTML(c, banco)}
    </div>
    ${nFora ? `<details class="conf-fora" ${abrirFora ? 'open' : ''}><summary>Fora desta conta · ${qtd(nFora, 'item', 'itens')}</summary>
      ${fora.map(([tit, l, sub]) => `<details class="conf-g"><summary><span class="conf-p-n"><span class="conf-tit">${tit} · ${numero(l.length)}</span><small>${sub}</small></span><span class="conf-ef">${moedaSinal(l.reduce((s, x) => s + x.v, 0))}</span></summary>${lista(l)}</details>`).join('')}
      ${c.futs.length ? `<div class="conf-g conf-g-fut"><span class="conf-p-n">Parcelas futuras · ${numero(c.futs.length)}<small>agendadas por esta importação para os próximos meses; não estão nesta fatura</small></span><span class="conf-ef">${moedaSinal(-c.tFut)}</span></div>` : ''}
    </details>` : ''}
  </section>`;
}

function rotuloImportacao(x) {
  const ids = new Set(x.ids);
  const n = st.tx.filter(t => ids.has(t.id)).length;
  const quando = x.em ? `${dataCurta(x.em.slice(0, 10))} ${x.em.slice(11, 16)}` : '';
  return [x.nome, x.mes && `despesas de ${nomeMes(x.mes)}`, `${numero(n)} ${n === 1 ? 'lançamento' : 'lançamentos'}`, quando && `importado em ${quando}`].filter(Boolean).join(' · ');
}

const ORIGEM_TXT = { manual: 'lançado à mão', importado: 'importado', captura: 'por foto' };

/** Barra de seleção: quantos, total e botões. */
function atualizarSel() {
  atualizarMover();
  const info = $('#selInfo');
  if (!info) return;
  const sel = st.tx.filter(t => st.sel.has(t.id));
  const tot = arred(sel.reduce((s, t) => s + t.valor, 0));
  info.innerHTML = sel.length ? `<b>${numero(sel.length)}</b> ${sel.length === 1 ? 'selecionado' : 'selecionados'} · <span class="mono ${clsValor(tot)}">${moedaSinal(tot)}</span>` : 'Selecionar todos';
  $('#selBarra').classList.toggle('ativa', sel.length > 0);
  $('#selExcluir').disabled = !sel.length;
  $('#selExcluir').lastChild.textContent = sel.length ? `Excluir ${numero(sel.length)}` : 'Excluir';
  $('#selLimpar').hidden = !sel.length;
  $('#selRepetir').hidden = !sel.length;
  $('#selPassar').hidden = !sel.length || !$('#contaMover');
}

/** Marca ou desmarca e acerta as caixas de "todos" sem redesenhar a lista. */
function marcarSel(ids, marcar) {
  for (const id of ids) marcar ? st.sel.add(id) : st.sel.delete(id);
  const el = $('#lista');
  for (const c of el.querySelectorAll('[data-sel]')) { c.checked = st.sel.has(c.dataset.sel); c.closest('.item-linha').classList.toggle('sel', c.checked); }
  const estado = (c, ids2) => { const n = ids2.filter(id => st.sel.has(id)).length; c.checked = n === ids2.length && n > 0; c.indeterminate = n > 0 && n < ids2.length; };
  for (const c of el.querySelectorAll('[data-sel-dia]')) estado(c, [...c.closest('.dia').querySelectorAll('[data-sel]')].map(x => x.dataset.sel));
  const todos = el.querySelector('[data-sel-todos]');
  if (todos) estado(todos, [...el.querySelectorAll('[data-sel]')].map(x => x.dataset.sel));
  atualizarSel();
}

async function excluirSelecionados() {
  const alvo = st.tx.filter(t => st.sel.has(t.id));
  if (!alvo.length) return;
  const tot = arred(alvo.reduce((s, t) => s + t.valor, 0));
  const parc = alvo.filter(t => t.serie_id).length;
  const pergunta = alvo.length === 1
    ? `Excluir "${alvo[0].descricao || alvo[0].categoria}" (${moedaSinal(alvo[0].valor)})?`
    : `Excluir ${numero(alvo.length)} lançamentos selecionados (total ${moedaSinal(tot)})?`;
  if (!confirmar(pergunta + (parc ? ` ${parc === 1 ? 'Um deles faz' : `${numero(parc)} deles fazem`} parte de parcelas ou repetições; as outras parcelas da série continuam.` : ''))) return;
  try {
    await store.excluirTransacoes(alvo.map(t => t.id));
    st.sel.clear();
    await carregar({ silencioso: true });
    toast(`${numero(alvo.length)} ${alvo.length === 1 ? 'lançamento excluído' : 'lançamentos excluídos'}`, false, {
      rot: 'Desfazer',
      fn: () => desfazer(),
    });
  } catch (e) { toast(e.message, true); }
}

// ------------------------------------------------------------ Ajustes

function renderAjustes() {
  const nuvem = conf.modo === 'nuvem';
  const logado = store instanceof NuvemStore && store.pronto();
  const local = new LocalStore();

  $('#view').innerHTML = `
    <section class="card meia">
      <h2 class="sec">Você</h2>
      <label class="campo"><span>Como podemos te chamar?</span><input id="cfNome" maxlength="30" autocomplete="given-name" placeholder="Seu nome ou apelido" value="${esc(nomeUsuario())}"></label>
      <p class="nota">Aparece nos avisos, nas confirmações e nas instruções do app.</p>
    </section>

    <section class="card meia">
      <h2 class="sec">Aparência</h2>
      <div class="seg seg3" role="radiogroup" aria-label="Aparência">
        ${[['claro', 'Claro'], ['escuro', 'Escuro'], ['auto', 'Igual ao aparelho']].map(([v, r]) => `<label class="seg-op seg-modo"><input type="radio" name="tema" value="${v}" ${lerTema() === v ? 'checked' : ''}><span>${r}</span></label>`).join('')}
      </div>
      <p class="nota">Vale para este aparelho. "Igual ao aparelho" segue o modo claro ou escuro do celular ou do computador.</p>
    </section>

    <section class="card meia" id="cardNuvem">
      <h2 class="sec">Onde guardar os dados</h2>
      <div class="seg" role="radiogroup" aria-label="Modo">
        <label class="seg-op seg-modo"><input type="radio" name="modo" value="local" ${!nuvem ? 'checked' : ''}><span>Neste aparelho</span></label>
        <label class="seg-op seg-modo"><input type="radio" name="modo" value="nuvem" ${nuvem ? 'checked' : ''}><span>Nuvem (Supabase)</span></label>
      </div>
      ${!nuvem ? `<p class="texto">Os dados ficam só neste navegador. Bom para começar, mas apagar os dados do navegador (Safari, Chrome ou outro) apaga tudo: baixe um backup de vez em quando. Para ter cópia na nuvem e usar em mais de um aparelho, use a nuvem.</p>` : `
      <p class="texto">Crie um projeto grátis em <b>supabase.com</b>, rode o arquivo <code>schema.sql</code> no SQL Editor e copie a URL e a chave <b>anon public</b> (ou <b>publishable</b>) em Project Settings → API.</p>
      <label class="campo"><span>URL do projeto</span><input id="cfUrl" placeholder="https://xxxx.supabase.co" value="${esc(conf.url)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="campo"><span>Chave pública (anon / publishable)</span><input id="cfChave" placeholder="eyJ… ou sb_publishable_…" value="${esc(conf.chave)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <div class="btns" style="margin-bottom:14px"><button class="btn" data-acao="salvar-conexao">Salvar conexão</button></div>
      ${conf.url && conf.chave ? (logado ? `
        <div class="alerta alerta-ok" style="margin-top:0"><span>Conectado como <b>${esc(store.email)}</b>.</span></div>
        <div class="btns" style="margin-top:12px"><button class="btn btn-peq" data-acao="sair">Sair da conta</button></div>` : `
        <h2 class="sec" style="margin-top:6px">Sua conta</h2>
        <label class="campo"><span>E-mail</span><input id="lgEmail" type="email" autocomplete="username" autocapitalize="off"></label>
        <label class="campo"><span>Senha</span><input id="lgSenha" type="password" autocomplete="current-password"></label>
        <div class="btns"><button class="btn btn-prim" data-acao="entrar">Entrar</button><button class="btn" data-acao="cadastrar">Criar conta</button></div>`) : ''}`}
    </section>

    ${logado && st.token ? `<section class="card meia" id="cardChaveAntiga">
      <h2 class="sec">Chave antiga do Atalho</h2>
      <p class="texto">O app não usa mais o Atalho do iPhone: a fatura entra pelo botão <b>Importar arquivo (PDF, CSV ou OFX)</b>. Apague a chave e, se tiver montado o Atalho ou alguma automação, apague também no app Atalhos.</p>
      <div class="btns"><button class="btn btn-perigo btn-peq" data-acao="apagar-token">Apagar a chave do Atalho</button></div>
    </section>` : ''}

    <section class="card meia card-dobra">
      <details id="dobraRegras" ${st.regrasAbertas ? 'open' : ''}>
      <summary class="dobra-cab"><h2 class="sec">Regras de categoria</h2><span class="dobra-info">${st.prefs.regras.length ? `${numero(st.prefs.regras.length)} ${st.prefs.regras.length === 1 ? 'regra sua' : 'regras suas'}` : 'nenhuma regra sua'}</span><span class="dobra-seta" aria-hidden="true">›</span></summary>
      <p class="texto">Se a descrição contém o termo, o lançamento vai para a categoria. Suas regras valem antes das regras prontas (iFood → Alimentação, Uber → Transporte…).</p>
      <div>${st.prefs.regras.length ? st.prefs.regras.map((r, i) => `
        <div class="regra"><span><code>${esc(r.termo)}</code> → ${esc(r.categoria)}</span><button class="btn-icone" style="width:30px;height:30px;font-size:18px" data-acao="rem-regra" data-i="${i}" aria-label="Remover regra ${esc(r.termo)}">×</button></div>`).join('')
        : '<p class="vazio">Nenhuma regra sua ainda. Ao editar um lançamento, marque "usar sempre esta categoria" para criar uma.</p>'}</div>
      <div class="linha-form" style="margin-top:12px">
        <label class="campo"><span>Termo</span><input id="rgTermo" placeholder="ex.: padaria do zé" maxlength="40"></label>
        <label class="campo"><span>Categoria</span><select id="rgCat"><optgroup label="Saídas">${st.prefs.categorias.map(c => `<option>${esc(c)}</option>`).join('')}</optgroup><optgroup label="Entradas">${st.prefs.categoriasEntrada.map(c => `<option>${esc(c)}</option>`).join('')}</optgroup></select></label>
        <button class="btn" data-acao="add-regra">Adicionar</button>
      </div>
      </details>
    </section>

    <section class="card meia">
      <h2 class="sec">Categorias</h2>
      <h3 class="sub-sec">De saída (gastos)</h3>
      <div class="chips">${st.prefs.categorias.map((c, i) => `<span class="chip-x">${esc(c)}<button data-acao="rem-cat" data-lista="saida" data-i="${i}" aria-label="Remover ${esc(c)}">×</button></span>`).join('')}</div>
      <h3 class="sub-sec">De entrada</h3>
      <div class="chips">${st.prefs.categoriasEntrada.map((c, i) => `<span class="chip-x">${esc(c)}<button data-acao="rem-cat" data-lista="entrada" data-i="${i}" aria-label="Remover ${esc(c)}">×</button></span>`).join('')}</div>
      <p class="nota">Transferências e Outros aparecem nos dois tipos.</p>
      <div class="linha-form" style="margin-top:12px">
        <label class="campo"><span>Nova categoria</span><input id="ctNova" maxlength="30"></label>
        <label class="campo campo-n"><span>Tipo</span><select id="ctTipo"><option value="saida">Saída</option><option value="entrada">Entrada</option></select></label>
        <button class="btn" data-acao="add-cat">Adicionar</button>
      </div>
    </section>

    <section class="card meia">
      <h2 class="sec">Dados</h2>
      <div class="btns">
        <button class="btn btn-peq btn-prim" data-acao="importar-arquivo">Importar arquivo (PDF, CSV ou OFX)</button>
        <button class="btn btn-peq" data-acao="exportar-csv">Exportar planilha (CSV)</button>
        <button class="btn btn-peq" data-acao="exportar-json">Baixar backup</button>
        <label class="btn btn-peq" style="display:inline-flex;align-items:center">Restaurar backup<input type="file" id="importar" accept="application/json,.json" hidden></label>
        ${logado ? botaoMigrar(local._ler()) : ''}
        ${!nuvem ? '<button class="btn btn-peq btn-perigo" data-acao="apagar-local">Apagar dados deste aparelho</button>' : ''}
      </div>
      <label class="imp-chk imp-sempre"><input type="checkbox" id="impConferir" ${sempreConferir() ? 'checked' : ''}> <span>Conferir sempre antes de importar <small>a janela abre mesmo quando a fatura já está conferida (neste aparelho)</small></span></label>
      <p class="nota">Importar arquivo: escolha uma ou várias faturas e extratos baixados do banco; o app reconhece qual é qual. Fatura conferida entra direto, com Desfazer; extrato abre a janela para você conferir. O backup leva lançamentos, categorias, regras e orçamento. Restaurar soma ao que já existe; lançamentos com o mesmo identificador são substituídos.</p>
    </section>

    <section class="card meia card-plano">
      <h2 class="sec">O que este app não faz</h2>
      <div class="btns" style="margin-bottom:10px"><button class="btn btn-peq" data-inicio="rever">Ver os primeiros passos</button></div>
      <p class="texto">Não lê SMS nem notificações do banco e não se conecta sozinho à sua conta (Open Finance): use a importação de faturas e extratos. As previsões do mês são estimativas pelos seus gastos anteriores, e as sugestões de investimento não substituem um profissional certificado. Versão ${VERSAO}.</p>
    </section>`;

  document.querySelectorAll('input[name="modo"]').forEach(r => r.addEventListener('change', () => {
    trocarStore({ ...conf, modo: r.value });
  }));
  $('#importar')?.addEventListener('change', importarBackup);
}

// ------------------------------------------------------------ Patrimônio

const LS_PAT_RASCUNHO = 'fin:rascunho-pat:v1';
function lerRascunhoPat() { try { return JSON.parse(localStorage.getItem(LS_PAT_RASCUNHO) || 'null'); } catch { return null; } }
function gravarRascunhoPat(r) { try { if (r) localStorage.setItem(LS_PAT_RASCUNHO, JSON.stringify(r)); else localStorage.removeItem(LS_PAT_RASCUNHO); } catch { /* ignora */ } }

const mesCurtoPat = m => `${mesAbrev(Number(m.slice(5, 7)))}/${m.slice(2, 4)}`;
const nomeMesSo = m => nomeMes(m).split(' ')[0];
// "+512,30 (+5,1%)" e "+0,85% ao mês" embaixo do valor do investimento
function ganhoHTML(l) {
  const g = ganhoDesdeAplicacao(l.item, l.valor, l.mesRef, hojeISO());
  if (!g || l.valor <= 0) return '';
  // ao mês as taxas são pequenas: duas casas abaixo de 10%
  const pct = (x, casas = 1) => `${x > 0 ? '+' : ''}${numero(x * 100, casas)}%`;
  return `<span class="pat-ganho ${clsValor(g.ganho)}">${moedaSinal(g.ganho).replace('R$\u00a0', '').replace('R$ ', '')} (${pct(g.pct)})</span>${g.mensal !== null ? `<span class="pat-ganho pat-am ${clsValor(g.mensal)}" title="Rentabilidade média ao mês desde o início">${pct(g.mensal, Math.abs(g.mensal) < 0.1 ? 2 : 1)} ao mês</span>` : ''}`;
}
const dataBR = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Gasto médio mensal (saídas sem estornos nem aplicações) nos 3 meses anteriores que têm lançamentos. */
function gastoMedioMensal(m) {
  const meses = [1, 2, 3].map(i => somarMes(m, -i)).filter(k => txDoMes(k).length);
  if (!meses.length) return { valor: 0, n: 0 };
  const soma = meses.reduce((s, k) => s + txDoMes(k).filter(t => contaNasSaidas(t) && t.categoria !== 'Investimentos').reduce((a, t) => a - t.valor, 0), 0);
  return { valor: arred(soma / meses.length), n: meses.length };
}

/** Aplicações (saídas) e resgates (entradas) da categoria Investimentos no mês. */
function movInvestimentos(m) {
  return movimentosDoMes(st.prefs.patrimonio.itens, m, txDoMes(m).filter(t => t.categoria === 'Investimentos').map(t => t.valor), hojeISO());
}

// ---- consultor de investimentos (contas em investidor.js; taxas em taxas.json, gravado todo dia útil pelo GitHub)
let taxas = null, taxasEstado = '';
async function carregarTaxas() {
  if (taxas || taxasEstado === 'lendo') return;
  taxasEstado = 'lendo';
  const ler = async (u, op) => { const r = await fetch(u, op); if (!r.ok) throw new Error(r.status); return abrirTaxas(await r.json()); };
  try { taxas = await ler('./taxas.json'); } catch { taxas = null; }
  // o site pode demorar a republicar: com taxas de mais de 4 dias, tenta o arquivo direto do repositório
  const dono = location.hostname.match(/^([^.]+)\.github\.io$/)?.[1], repo = location.pathname.split('/')[1];
  if (dono && repo && (!taxas || diasEntre(taxas.data, hojeISO()) > 4)) {
    try { const n = await ler(`https://raw.githubusercontent.com/${dono}/${repo}/main/taxas.json`, { cache: 'no-cache', credentials: 'omit' }); if (!taxas || n.data > taxas.data) taxas = n; } catch { /* fica com o que tem */ }
  }
  taxasEstado = taxas ? 'ok' : 'erro';
  pintarConsultor();
}
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

const LS_COMP = 'fin:comparador:v1';
const PRAZOS = [[6, '6 meses'], [12, '1 ano'], [24, '2 anos'], [36, '3 anos'], [60, '5 anos']];
function lerComp() {
  let c = {}; try { c = JSON.parse(localStorage.getItem(LS_COMP) || '{}') || {}; } catch { /* ignora */ }
  return { valor: '10.000,00', meses: 24, cdb: '110', lci: '92', lciIR: hojeISO() > '2026-12-31', ...c };
}
const pct1 = (x, casas = 1) => `${numero(x * 100, casas)}%`;
const lerTaxa = t => { const n = Number(String(t).replace('%', '').trim().replace(/\./g, x => (String(t).includes(',') ? '' : x)).replace(',', '.')); return Number.isFinite(n) && n >= 0 && n <= 1000 ? n : NaN; };

const investimentosEm = m => st.prefs.patrimonio.itens.filter(i => i.grupo === 'investimento' && valorNoMes(i, m)?.valor > 0);
const analisesInv = m => investimentosEm(m).map(i => analisar(i, m, hojeISO(), taxas)).filter(Boolean);
function consultorHTML(m) {
  const inv = investimentosEm(m);
  const cab = extra => `<div class="sec-linha"><h2 class="sec">Taxas e rentabilidade</h2>${extra}</div>`;
  if (!taxas) return `<section class="card inv">${cab('')}<p class="texto">${taxasEstado === 'erro' ? 'Não consegui ler as taxas do dia. Confira a internet. <button class="link" data-acao="inv-tentar">Tentar de novo</button>' : 'Buscando as taxas do dia…'}</p></section>`;
  const hoje = hojeISO(), tx = taxas, as = analisesInv(m), cart = analisarCarteira(as);
  const velho = diasEntre(tx.data, hoje) > 7;
  const cel = (rot, v, un) => `<div><small>${rot}</small><b>${v}</b><small>${un}</small></div>`;
  const falta = inv.map(i => ({ i, f: dadosQueFaltam(i, m) })).filter(x => x.f.length);
  const kpis = !cart ? '' : `<div class="pn-kpis">${[
    { rot: 'Seus investimentos renderam', val: pctSinal(cart.pctGanho, 1), cls: clsValor(cart.ganho), sub: `${moedaSinal(cart.ganho)} desde a aplicação`, est: cart.ganho >= 0 ? 'ok' : 'crit' },
    { rot: 'Comparados ao CDI', val: cart.pct === null ? 'abaixo de 0' : pct1(cart.pct, 0), cls: '', sub: `${moeda(Math.abs(cart.difCDI))} ${cart.difCDI >= 0 ? 'a mais' : 'a menos'} que 100% do CDI`, est: cart.pct >= 1 ? 'ok' : cart.pct >= 0.8 ? 'lim' : 'crit' },
    { rot: 'Comparados à poupança', val: moedaSinal(cart.difPoupanca), cls: clsValor(cart.difPoupanca), sub: 'em relação ao mesmo dinheiro na poupança', est: cart.difPoupanca >= 0 ? 'ok' : 'crit' },
    { rot: 'Acima da inflação', val: moedaSinal(cart.difInflacao), cls: clsValor(cart.difInflacao), sub: 'ganho real, descontado o IPCA', est: cart.difInflacao >= 0 ? 'ok' : 'crit' },
  ].map(k => kpiPainel({ id: '', ...k })).join('')}</div>${cart.n < inv.length ? `<p class="nota">Conta ${numero(cart.n)} de ${numero(inv.length)} investimentos: os que têm valor inicial, data de início e pelo menos 15 dias.</p>` : ''}`;
  return `${m === mesISO() && inv.length ? sugestoesHTML(as, m) : ''}
    <section class="card inv" aria-label="Taxas e rentabilidade">${cab(`<span class="nota" style="margin:0">Banco Central · ${dataBR(tx.data)}</span>`)}
      <div class="inv-taxas">${cel('Selic', `${numero(tx.selic, 2)}%`, 'ao ano')}${cel('CDI', `${numero(tx.cdiAno, 2)}%`, 'ao ano')}${cel('Inflação (IPCA)', `${numero(ipca12(tx), 2)}%`, 'em 12 meses')}${cel('Poupança', `${numero(tx.poup.hoje, 2)}%`, 'ao mês')}</div>
      ${velho ? `<div class="alerta alerta-lim"><span>As taxas são de ${dataBR(tx.data)}: a atualização diária parou. Os números abaixo valem até essa data.</span></div>` : ''}
      ${kpis}
      ${falta.length ? `<div class="inv-falta"><h3 class="sub-sec">Complete para comparar</h3>${falta.map(({ i, f }) => `<button class="venc" data-acao="pat-editar" data-id="${esc(i.id)}"><span class="venc-nome">${esc(i.nome)}<span class="nota" style="margin:0;display:block">falta ${esc(f.length > 1 ? `${f.slice(0, -1).join(', ')} e ${f.at(-1)}` : f[0])}</span></span><span class="link">Completar</span></button>`).join('')}</div>` : ''}
      ${inv.length ? '' : '<p class="texto">Adicione um investimento para comparar com o CDI. O comparador de produtos abaixo já funciona.</p>'}
    </section>
    ${inv.length ? contraCDIHTML(as) : ''}
    ${comparadorHTML()}`;
}

/** Texto de cada sugestão (as regras ficam em investidor.js). */
function textoSugestao(s) {
  const n = `<b>${esc(s.nome || '')}`;
  const meses = x => `${numero(x, 1)} ${x >= 0.95 && x < 1.05 ? 'mês' : 'meses'}`;
  switch (s.id) {
    case 'vence': return `${n} vence ${s.dias === 0 ? 'hoje' : `em ${numero(s.dias)} ${s.dias === 1 ? 'dia' : 'dias'}`}</b> (${dataBR(s.data)}). Compare opções abaixo antes de renovar ${moeda(s.valor)}.`;
    case 'conferir': return `${n}: o rendimento não bate com o contratado.</b> Medi ${s.medido === null ? 'prejuízo' : `${pct1(s.medido, 0)} do CDI`} e você informou ${numero(s.contratado, s.contratado % 1 ? 1 : 0)}%. Confira o saldo e se falta algum aporte ou resgate.`;
    case 'rendePouco': return `${n} rende ${s.pct === null ? 'menos que zero' : `${pct1(s.pct, 0)} do CDI`}.</b> A 100% do CDI você teria ${moeda(s.perda)} a mais. ${s.livre
      ? `${s.degrau ? `Se for trocar, espere ${dataBR(s.degrau.data)}: o imposto cai de ${pct1(s.degrau.de)} para ${pct1(s.degrau.para)}.` : `${s.fundo ? 'Veja a taxa de administração e compare' : 'Compare'} com um CDB de resgate diário ou o Tesouro Selic.`}`
      : 'Sem resgate rápido: no vencimento, renove só se pagar 100% do CDI ou mais.'}`;
    case 'poupanca': return `<b>${moeda(s.valor)} na poupança.</b> Num CDB de 100% do CDI, já com imposto, renderia cerca de ${moeda(s.dif)} a mais em 1 ano.`;
    case 'parado': return `<b>${moeda(s.valor)} em conta corrente</b>, ${meses(s.meses)} de gastos. Se a conta não rende, deixe só o do mês e aplique o resto com resgate diário.`;
    case 'reservaPresa': return `${n} é reserva de emergência, mas demora para resgatar.</b> A reserva precisa de resgate no dia, como CDB de liquidez diária ou Tesouro Selic.`;
    case 'reservaFalta': return `<b>Faltam ${moeda(s.falta)} na reserva de emergência.</b> Ela cobre ${meses(s.meses)} de gastos: complete antes de prender dinheiro em prazos longos.`;
    case 'reservaOk': return `<b>A reserva de emergência está completa:</b> cobre ${meses(s.meses)} de gastos.`;
    case 'fgc': return `${n} tem ${moeda(s.valor)} em renda fixa.</b> O FGC garante até ${moeda(s.limite)} por instituição, contando os juros: distribua o excedente.`;
    case 'concentrado': return `${n} é ${pct1(s.parte, 0)} dos seus investimentos</b> e oscila bastante. Distribuir reduz o risco de um só ativo.`;
    case 'lciPrazo': return '<b>LCI e LCA podem perder a isenção em 2027.</b> O Congresso aprovou 5% de imposto para as novas e, em 23/12/2026, faltava a sanção. As emitidas e pagas até 31/12/2026 seguiriam isentas: confirme com o banco.';
    case 'carteiraOk': return `<b>Seus investimentos rendem ${pct1(s.pct, 0)} do CDI</b>, no nível ou acima da referência.`;
    default: return '';
  }
}
function listaSugestoes(as, m) {
  const pat = st.prefs.patrimonio, gasto = gastoMedioMensal(m).valor;
  return sugerir(as, taxas, { hoje: hojeISO(), m, itens: pat.itens, reserva: reserva(pat.itens, m, gasto, pat.metaMeses), gasto });
}
function sugestoesHTML(as, m) {
  const l = listaSugestoes(as, m);
  const linha = s => `<li class="cs-c-${s.nivel}">${textoSugestao(s)}${s.itemId ? ` <button class="link" data-acao="pat-editar" data-id="${esc(s.itemId)}">Abrir</button>` : ''}</li>`;
  return `<section class="card inv" aria-label="Sugestões de investimento"><h2 class="sec">Sugestões para você</h2>
    ${l.length ? `<ul class="cs-conselhos">${l.slice(0, 5).map(linha).join('')}</ul>${l.length > 5 ? `<details class="inv-mais"><summary>Ver mais ${numero(l.length - 5)}</summary><ul class="cs-conselhos">${l.slice(5).map(linha).join('')}</ul></details>` : ''}`
      : '<p class="texto">Nenhum ponto de atenção com os dados cadastrados.</p>'}
    <p class="nota">Sugestões por regras fixas, a partir do que você cadastrou. Não são recomendação de profissional certificado: confirme taxa, prazo e risco antes de aplicar.</p></section>`;
}

function contraCDIHTML(as) {
  const l = as.filter(a => !a.motivo).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  const outros = as.filter(a => a.motivo === 'recente' || a.motivo === 'antigo');
  if (!l.length && !outros.length) return '';
  const max = Math.max(1.2, ...l.map(a => Math.min(2, a.pct || 0)));
  const linha = a => {
    const cor = a.pct === null ? 'neg' : a.variavel ? 'neutro' : (a.equivale ?? a.pct) >= 0.99 ? 'pos' : (a.equivale ?? a.pct) >= 0.85 ? 'neutro' : 'neg';
    const contrato = a.item.indexador ? { cdi: `contratado ${numero(a.item.taxa, a.item.taxa % 1 ? 1 : 0)}% do CDI`, cdimais: `contratado CDI + ${numero(a.item.taxa, 2)}%`, selic: `contratado Selic + ${numero(a.item.taxa, 2)}%`, pre: `contratado ${numero(a.item.taxa, 2)}% ao ano`, ipca: `contratado IPCA + ${numero(a.item.taxa, 2)}%` }[a.item.indexador] : '';
    return `<button class="inv-it" data-acao="pat-editar" data-id="${esc(a.item.id)}">
      <span class="orc-cab"><span class="orc-nome">${esc(a.item.nome)}</span><span class="orc-val"><b>${a.pct === null ? 'prejuízo' : `${pct1(a.pct, 0)}`}</b>${a.pct === null ? '' : ' do CDI'}</span></span>
      <span class="inv-tr"><span class="inv-f inv-${cor}" style="width:${(Math.min(max, a.pct || 0) / max * 100).toFixed(1)}%"></span><i style="left:${(100 / max).toFixed(1)}%"></i></span>
      <span class="orc-sub"><b class="${clsValor(a.ganho)}">${moedaSinal(a.ganho)}</b> · no CDI seriam ${moedaSinal(arred(a.noCDI + a.resgatado - a.aplicado))}${a.dias >= 60 ? ` · ${pct1(a.taxaAno)} ao ano` : ''}${contrato ? ` · ${contrato}` : ''}${a.equivale ? ` · equivale a CDB de ${pct1(a.equivale, 0)}` : ''}</span>
      <span class="orc-sub">${a.liquidoInformado ? `bruto estimado ${moeda(a.bruto)} · líquido informado ${moeda(a.liquido)}` : a.liquido !== null && a.liquido !== a.bruto ? `bruto ${moeda(a.bruto)} · líquido estimado ${moeda(a.liquido)}` : `saldo ${moeda(a.bruto)}`} · em ${dataBR(a.ate)}</span></button>`;
  };
  return `<section class="card inv" aria-label="Seus investimentos contra o CDI"><div class="sec-linha"><h2 class="sec">Seus investimentos contra o CDI</h2><span class="nota" style="margin:0">desde a aplicação</span></div>
    <div class="inv-grade">${l.map(linha).join('')}</div>
    ${outros.map(a => `<p class="nota"><b>${esc(a.item.nome)}</b>: ${a.motivo === 'recente' ? 'menos de 15 dias até o saldo, cedo para comparar.' : `começou antes de ${taxas.ini.slice(0, 4)}, fora do histórico de taxas.`}</p>`).join('')}
    <p class="nota">O traço marca 100% do CDI. A comparação usa o saldo bruto, que é a base do CDI; do líquido, o app calcula o bruto pela tabela do imposto. ${as.some(a => a.variavel) ? 'Ações, fundos imobiliários e previdência oscilam, e o saldo não inclui dividendos já recebidos.' : ''}</p></section>`;
}

function comparadorHTML() {
  const c = lerComp();
  return `<section class="card inv" aria-label="Comparar produtos"><h2 class="sec">Comparar produtos</h2>
    <div class="inv-form" id="invForm">
      <label class="campo"><span>Quanto investir (R$)</span><input name="valor" inputmode="decimal" autocomplete="off" value="${esc(c.valor)}"></label>
      <label class="campo"><span>Por quanto tempo</span><select name="meses">${PRAZOS.map(([n, t]) => `<option value="${n}" ${n === Number(c.meses) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="campo"><span>CDB oferecido (% do CDI)</span><input name="cdb" data-taxa inputmode="decimal" autocomplete="off" value="${esc(c.cdb)}"></label>
      <label class="campo"><span>LCI/LCA oferecida (% do CDI)</span><input name="lci" data-taxa inputmode="decimal" autocomplete="off" value="${esc(c.lci)}"></label>
    </div>
    <label class="inv-ir"><input type="checkbox" id="invLciIR" ${c.lciIR ? 'checked' : ''}><span>LCI/LCA com 5% de imposto (emitidas a partir de 2027, se a lei for sancionada)</span></label>
    <div id="invComp" aria-live="polite">${comparadorListaHTML(c)}</div></section>`;
}
function comparadorListaHTML(c) {
  const valor = parseValorBR(c.valor), cdb = lerTaxa(c.cdb), lci = lerTaxa(c.lci);
  if (!(valor > 0) || valor > 1e9) return '<p class="erro-campo">Informe quanto investir, como 10.000,00.</p>';
  if (Number.isNaN(cdb) || Number.isNaN(lci)) return '<p class="erro-campo">Informe as taxas em % do CDI, como 110 ou 92,5.</p>';
  const l = comparar(taxas, { valor, meses: Number(c.meses), cdb, lci, lciIR: c.lciIR }, hojeISO()), max = Math.max(l[0].ganho, 0.01);
  const nome = p => `${p.nome}${p.pct ? ` ${numero(p.pct, p.pct % 1 ? 1 : 0)}% do CDI` : ''}`;
  const nota = p => ({ cdb: 'coberto pelo FGC · confira se há resgate antes do vencimento', cdb100: 'coberto pelo FGC · costuma ter resgate diário', lci: `coberta pelo FGC · ${c.lciIR ? 'com 5% de imposto' : 'isenta de imposto'}`,
    selic: 'garantido pelo Tesouro · resgate em 1 dia útil', poupanca: 'isenta · só rende no aniversário do depósito' }[p.id] || `${p.id === 'pre' ? `${numero(p.titulo.taxa, 2)}% ao ano` : `IPCA + ${numero(p.titulo.taxa, 2)}%`} · ${p.antes ? `vence em ${dataBR(p.titulo.venc)}, oscila se vender antes` : `vence em ${dataBR(p.titulo.venc)}, antes do prazo`}`);
  return `<div class="inv-grade">${l.map((p, i) => `<div class="inv-it"><span class="orc-cab"><span class="orc-nome">${esc(nome(p))}${i ? '' : ' <span class="etq inv-melhor">rende mais</span>'}</span><span class="orc-val"><b>${moeda(p.liquido)}</b></span></span>
      <span class="inv-tr"><span class="inv-f inv-${i ? 'neutro' : 'pos'}" style="width:${Math.max(0, p.ganho / max * 100).toFixed(1)}%"></span></span>
      <span class="orc-sub">ganho de ${moeda(p.ganho)} · ${pct1(p.liqAno, 2)} ao ano líquido · ${nota(p)}</span></div>`).join('')}</div>
    <p class="nota">Já com imposto de renda e a taxa da B3 no Tesouro. Supõe o CDI parado em ${numero(taxas.cdiAno, 2)}%${taxas.focus ? ` e inflação de ${numero(taxas.focus.ipca12, 2)}% ao ano (previsão do mercado, Focus de ${dataBR(taxas.focus.data)})` : ''}. ${taxas.tesouro ? `Tesouro: taxas de ${dataBR(taxas.tesouro.data)}. ` : ''}É estimativa, não garantia.</p>`;
}
/** Refaz só a janela do consultor (se aberta) e o número de sugestões no botão: o resto da tela não pisca. */
function pintarConsultor() {
  if ($('#dlgInv').open) $('#consultorInv').innerHTML = consultorHTML(st.mes);
  const b = $('#invAbrir'), sel = $('#invN');
  if (!b) return;
  const n = taxas && st.mes === mesISO() ? listaSugestoes(analisesInv(st.mes), st.mes).filter(s => s.nivel !== 'ok').length : 0;
  sel.hidden = !n; sel.textContent = n || '';
  b.setAttribute('aria-label', `Consultor de investimentos${n ? `: ${numero(n)} ${n === 1 ? 'sugestão' : 'sugestões'}` : ''}`);
}
function ligarConsultorInv() {
  $('#dlgInv').addEventListener('input', e => {
    if (!e.target.closest('#invForm, .inv-ir')) return;
    const f = $('#invForm'), v = n => f.querySelector(`[name=${n}]`).value;
    const c = { valor: v('valor'), meses: Number(v('meses')), cdb: v('cdb'), lci: v('lci'), lciIR: $('#invLciIR').checked };
    try { localStorage.setItem(LS_COMP, JSON.stringify(c)); } catch { /* ignora */ }
    $('#invComp').innerHTML = comparadorListaHTML(c);
  });
}

async function salvarPatrimonio(itens, msg) {
  st.prefs.patrimonio = { ...st.prefs.patrimonio, itens };
  await salvarPrefs();
  if (msg) toast(msg);
  render();
}

// ------------------------------------------------------------ Conta Corrente
// Mesmo cadastro do Patrimônio (Contas e dinheiro › Conta corrente): o que muda aqui muda lá, e vice-versa.

/** Movimento da conta nos lançamentos depois do dia do saldo informado, até o fim do mês m (no máximo hoje). */
function movDesdeSaldo(c, m) {
  // o dinheiro de um investimento vencido, já somado ao saldo, também vem no extrato (às vezes no dia útil seguinte)
  const finais = st.prefs.patrimonio.itens.filter(i => i.final?.paraId === c.item.id);
  const pagos = new Set((c.item.pagos || []).map(p => p.tx).filter(Boolean));
  const jaSomado = t => pagos.has(t.id) || (c.item.creditos || []).some(x => Math.abs(x.valor - t.valor) < 0.005 && t.data >= x.data && diasEntre(x.data, t.data) <= 5) || finais.some(i => Math.abs(i.final.valor - t.valor) < 0.005 && t.data >= i.fim && diasEntre(i.fim, t.data) <= 5);
  const hoje = hojeISO(), fim = m < mesISO() ? `${m}-31` : hoje, dia = diaDoSaldo(c.item, c.mesRef, hoje);
  const ks = chavesCartao(), nomes = new Set([c.item.nome, c.item.instituicao].filter(Boolean).map(chaveConta));
  const ts = st.tx.filter(t => t.data > dia && t.data <= fim && tipoDin(t, ks) && nomes.has(chaveConta(t.conta)) && !jaSomado(t));
  const ent = arred(ts.filter(t => t.valor > 0).reduce((s, t) => s + t.valor, 0)), sai = arred(-ts.filter(t => t.valor < 0).reduce((s, t) => s + t.valor, 0));
  return { dia, n: ts.length, ent, sai, estimado: arred(c.valor + ent - sai) };
}
const corConta = item => { const b = bancoDe(item.nome) || bancoDe(item.instituicao); return b ? { cls: `bk bk-${b.id}`, estilo: estiloBanco(b), fundo: b.p } : { cls: `tom-${tomDe(item.nome)}`, estilo: '', fundo: '' }; };

const finalConta = n => n.replace(/-/g, '').slice(-4);

let contaLida = null;
/** Pede o extrato. alvo: id da conta que a pessoa quer atualizar ('' = descobrir pelo número). */
function pedirExtratoConta(alvo = '') { contaLida = { alvo }; const i = $('#arqConta'); i.value = ''; i.click(); }

/** Lê só agência, conta e saldo. Sem os três, o arquivo é recusado e nada muda. */
async function lerExtratoConta(arq) {
  const alvo = contaLida?.alvo || '', falha = m => { mostrarRecusaConta(m, alvo); };
  if (!arq) return;
  if (arq.size > 8 * 1024 * 1024) return falha('O arquivo é grande demais (mais de 8 MB).');
  const hoje = hojeISO();
  let buf, r;
  try { buf = await arq.arrayBuffer(); } catch { return falha('Não consegui abrir o arquivo.'); }
  if (/\.pdf$/i.test(arq.name) || arq.type === 'application/pdf' || new TextDecoder().decode(new Uint8Array(buf.slice(0, 5))) === '%PDF-') {
    toast('Lendo o extrato…');
    try {
      const { lerPDF } = await import('./leitorpdf.js'), lido = await lerPDF(buf), ext = lerExtratoPDF(lido.paginas, lido.linhas);
      const ultimo = ext ? ext.linhas.slice(1).map(l => l[0].split('/').reverse().join('-')).sort().at(-1) : '';
      r = contaDoTexto(lido.linhas, hoje, ext && { banco: ext.banco, saldoFinal: ext.quebras ? null : ext.saldoFinal, ultimo });
    } catch (ex) {
      if (ex.code === 'senha') { $('#toast').classList.remove('on'); $('#dlgSenhaPdf').dataset.para = 'conta'; $('#dlgSenhaPdf').showModal(); return; }
      return falha(ex.message || 'Não consegui ler este PDF.');
    }
  } else {
    if (/^(image|video|audio)\//.test(arq.type) || new Uint8Array(buf.slice(0, 4000)).includes(0) || /\.(xlsx?|zip|docx?)$/i.test(arq.name)) return falha('Este arquivo não é um extrato em PDF, OFX ou CSV.');
    const texto = decodificar(buf);
    r = ehOFX(texto) ? contaDoOFX(texto, hoje) : contaDoCSV(lerCSV(texto), hoje);
  }
  $('#toast').classList.remove('on');
  if (r.recusa === 'cartao') return falha('Este arquivo é de cartão de crédito, não de conta corrente. A fatura entra em Lançamentos, no botão Importar arquivo.');
  if (r.recusa === 'poupanca') return falha('Este extrato é de poupança, não de conta corrente. A poupança se cadastra no Patrimônio.');
  if (r.faltam.length) return falha(`Não encontrei neste arquivo: <b>${r.faltam.join(', ').replace(/, ([^,]*)$/, ' e $1')}</b>.`);
  const correntes = st.prefs.patrimonio.itens.filter(ehContaCorrente), dona = correntes.find(i => mesmaConta(i, r)), escolhida = correntes.find(i => i.id === alvo);
  if (escolhida && dona?.id !== alvo && (dona || (escolhida.agencia && escolhida.numero))) {
    return falha(`Este extrato é da agência ${esc(r.agencia)}, conta ${esc(r.numero)}${dona ? ` (${esc(dona.nome)})` : ''}, e não de <b>${esc(escolhida.nome)}</b>.`);
  }
  // sem o número cadastrado: sugere a conta do mesmo banco, quando só há uma; a pessoa confirma
  const semNumero = correntes.filter(i => !(i.agencia && i.numero)), b = bancoDe(r.banco)?.id;
  const doBanco = b ? semNumero.filter(i => (bancoDe(i.nome) || bancoDe(i.instituicao))?.id === b) : [];
  contaLida = { ...r, alvo, certa: !!dona || !!escolhida, destino: dona?.id || escolhida?.id || (doBanco.length === 1 ? doBanco[0].id : ''), opcoes: semNumero };
  renderConta();
  if (!$('#dlgExtConta').open) $('#dlgExtConta').showModal();
}
const cabConta = t => `<div class="sheet-cab"><h2 id="ccTitulo">${t}</h2><button type="button" class="btn-icone" data-cc="fechar" aria-label="Fechar">×</button></div>`;
function mostrarRecusaConta(m, alvo) {
  $('#toast').classList.remove('on');
  contaLida = { alvo };
  $('#formExtConta').innerHTML = `${cabConta('Este arquivo não serve')}
    <div class="alerta alerta-crit"><span>${m}</span></div>
    <p class="texto">Só entram extratos de conta corrente que trazem <b>agência (ou cooperativa), número da conta e saldo</b>. Nada foi alterado.</p>
    <p class="nota">No app ou site do banco, baixe o extrato da conta em PDF ou OFX. Se o banco não mostra esses dados no arquivo, informe o saldo à mão.</p>
    <div class="sheet-acoes"><button type="button" class="btn" data-cc="mao">Informar à mão</button><button type="button" class="btn btn-prim" data-cc="outro">Escolher outro arquivo</button></div>`;
  if (!$('#dlgExtConta').open) $('#dlgExtConta').showModal();
}
/** Confirmação: o que foi lido e em qual conta vai entrar. Nada é gravado antes de a pessoa confirmar. */
function renderConta() {
  const c = contaLida, item = st.prefs.patrimonio.itens.find(i => i.id === c.destino), m = c.dia.slice(0, 7);
  const antes = item && item.valores[m] !== undefined ? { v: item.valores[m], d: item.dias?.[m] || '' } : null;
  const maisNovo = item && Object.keys(item.valores).some(k => k > m), velho = antes?.d > c.dia;
  $('#formExtConta').innerHTML = `${cabConta(item ? 'Atualizar saldo' : 'Nova conta corrente')}
    <dl class="cc-lido"><div><dt>Banco</dt><dd>${esc(c.banco || 'não identificado')}</dd></div><div><dt>Agência</dt><dd>${esc(c.agencia)}</dd></div><div><dt>Conta</dt><dd>${esc(c.numero)}</dd></div>
      <div class="cc-lido-saldo"><dt>Saldo em ${dataBR(c.dia)}</dt><dd class="${c.saldo < 0 ? 'neg' : ''}">${moeda(c.saldo)}</dd></div></dl>
    ${c.certa ? `<p class="texto">Conta: <b>${esc(item.nome)}</b></p>` : c.opcoes.length ? `<label class="campo"><span>Em qual conta?</span><select name="destino"><option value="">Cadastrar como conta nova</option>${c.opcoes.map(i => `<option value="${esc(i.id)}" ${i.id === c.destino ? 'selected' : ''}>${esc(i.nome)}</option>`).join('')}</select></label>` : ''}
    ${item ? '' : `<label class="campo"><span>Nome da conta</span><input name="nome" maxlength="60" autocomplete="off" value="${esc(c.nome ?? c.banco)}" placeholder="Ex.: Conta do dia a dia"></label>`}
    ${velho ? `<div class="alerta alerta-lim"><span>Você já informou um saldo mais novo neste mês: ${moeda(antes.v)} em ${dataBR(antes.d)}. Se continuar, vale o do extrato.</span></div>`
      : antes ? `<p class="nota">Saldo anterior em ${esc(nomeMes(m))}: ${moeda(antes.v)}${antes.d ? `, de ${dataBR(antes.d)}` : ''}.</p>` : ''}
    ${maisNovo ? `<div class="alerta alerta-lim"><span>O extrato é de ${esc(nomeMes(m))} e você já tem saldo de um mês mais novo. Ele entra em ${esc(nomeMes(m))}, e o saldo atual não muda.</span></div>` : ''}
    <p class="erro-campo" id="ccErro" role="alert" hidden></p>
    <div class="sheet-acoes"><button type="button" class="btn" data-cc="fechar">Cancelar</button><button type="submit" class="btn btn-prim">${item ? 'Atualizar saldo' : 'Cadastrar conta'}</button></div>`;
}
async function salvarContaLida() {
  const c = contaLida, itens = st.prefs.patrimonio.itens, item = itens.find(i => i.id === c.destino), m = c.dia.slice(0, 7);
  const nome = item ? item.nome : $('#formExtConta').nome.value.trim();
  if (!nome) { const e = $('#ccErro'); e.textContent = 'Dê um nome à conta.'; e.hidden = false; $('#formExtConta').nome.focus(); return; }
  const base = item || { id: gerarId(), nome, grupo: 'conta', classe: CLASSE_CORRENTE, instituicao: c.banco && c.banco !== nome ? c.banco : '', liquidez: '', inicio: '', fim: '', aplicado: 0, valores: {} };
  const novo = definirValor({ ...base, agencia: c.agencia, numero: c.numero }, m, c.saldo, c.dia);
  $('#dlgExtConta').close(); st.mes = m;
  await salvarPatrimonio(item ? itens.map(i => (i.id === item.id ? novo : i)) : [...itens, novo], `${nome}: saldo ${moeda(c.saldo)} em ${dataBR(c.dia)}. Também está no Patrimônio.`);
}

function renderContas() {
  const m = st.mes, itens = st.prefs.patrimonio.itens, { contas, total, dif, novas } = contasCorrentes(itens, m), futuro = m > mesISO();
  if (!contas.length) {
    const ini = primeiroMes(itens.filter(ehContaCorrente));
    $('#view').innerHTML = `${trocaContas()}<section class="card"><h2 class="sec">Conta Corrente</h2>
      ${ini ? `<p class="texto"><strong>Não há saldo de conta corrente até ${esc(nomeMes(m))}.</strong> O primeiro é de ${esc(nomeMes(ini))}.</p>
        <div class="btns"><button class="btn" data-acao="ir-mes" data-mes="${ini}">Ir para ${esc(nomeMes(ini))}</button><button class="btn btn-prim" data-acao="cc-nova">Adicionar conta</button></div>`
      : `<p class="texto"><strong>Veja quanto você tem em cada banco.</strong> Cadastre suas contas correntes com o saldo de hoje. Elas entram sozinhas no Patrimônio, em Contas e dinheiro.</p>
        <div class="btns"><button class="btn btn-prim" data-acao="cc-extrato">Importar saldo do extrato</button><button class="btn" data-acao="cc-nova">Adicionar à mão</button></div>
        <p class="nota">O extrato pode ser PDF, OFX ou CSV e precisa trazer agência, conta e saldo.</p>`}</section>`;
    return;
  }
  const ant = somarMes(m, -1), neg = contas.filter(c => c.valor < 0);
  const positivos = contas.filter(c => c.valor > 0), somaPos = positivos.reduce((s, c) => s + c.valor, 0);
  const velhas = futuro ? [] : contas.filter(c => c.repetido), evo = [];
  const ini = primeiroMes(itens.filter(ehContaCorrente));
  for (let k = m; k >= ini && evo.length < 6; k = somarMes(k, -1)) evo.unshift({ m: k, total: contasCorrentes(itens, k).total });
  const maxEvo = Math.max(1, ...evo.map(x => Math.abs(x.total)));
  const outras = resumoMes(itens, m).linhas.filter(l => l.item.grupo === 'conta' && !ehContaCorrente(l.item) && l.valor > 0);
  $('#view').innerHTML = `${trocaContas()}
    <section class="card cc-topo">
      <p class="kpi-rot">Saldo em contas correntes${futuro ? ' (último informado)' : ''}</p>
      <p class="kpi-big ${total < 0 ? 'neg' : ''}"><span class="conta-num" id="kCC">${moeda(total)}</span></p>
      <p class="nota cc-sub">${contas.length === 1 ? '1 conta' : `${numero(contas.length)} contas`}${dif === null || futuro ? '' : ` · <b class="${clsValor(dif)}">${dif ? moedaSinal(dif) : 'igual'}</b> em relação a ${esc(nomeMes(ant))}${novas ? `, sem contar ${novas === 1 ? 'a conta nova' : 'as contas novas'}` : ''}`}</p>
      ${positivos.length > 1 ? `<div class="cc-faixa" role="img" aria-label="${esc(positivos.map(c => `${c.item.nome} ${numero(Math.round(c.valor / somaPos * 100))}%`).join(', '))}">${positivos.map(c => { const k = corConta(c.item); return `<span class="${k.fundo ? '' : `cc-${k.cls}`}" style="flex:${c.valor} 1 0;${k.fundo ? `background:${k.fundo}` : ''}"></span>`; }).join('')}</div>
      <p class="cc-leg">${positivos.map(c => { const k = corConta(c.item); return `<span><i class="${k.fundo ? '' : `cc-${k.cls}`}" style="${k.fundo ? `background:${k.fundo}` : ''}"></i>${esc(c.item.nome)} <b>${numero(Math.round(c.valor / somaPos * 100))}%</b></span>`; }).join('')}</p>` : ''}
      ${neg.length ? `<div class="alerta alerta-crit"><span><b>${esc(neg.map(c => c.item.nome).join(', '))}</b> ${neg.length === 1 ? 'está' : 'estão'} no negativo. O cheque especial cobra juros por dia.</span></div>` : ''}
      ${velhas.length ? `<div class="alerta alerta-lim"><span>${velhas.length === 1 ? `O saldo de <b>${esc(velhas[0].item.nome)}</b> é` : `${numero(velhas.length)} saldos são`} de um mês anterior. Toque na conta para atualizar.</span></div>` : ''}
    </section>
    <section class="card">
      <div class="sec-linha"><h2 class="sec">Suas contas</h2><span class="nota" style="margin:0">Toque para atualizar o saldo</span></div>
      <div class="cc-grade">
        ${contas.map(c => { const k = corConta(c.item), mv = futuro ? { n: 0, dia: diaDoSaldo(c.item, c.mesRef, hojeISO()) } : movDesdeSaldo(c, m);
          return `<div class="cc-item"><button class="cartao cc-cartao ${k.cls}" style="${k.estilo}" data-acao="cc-editar" data-id="${esc(c.item.id)}" aria-label="${esc(`${c.item.nome}, saldo ${moedaSinal(c.valor)}. Atualizar`)}">
            <span class="cartao-topo"><span class="cartao-nome">${esc(c.item.nome)}</span></span>
            <span class="cartao-num cartao-txt">${esc(c.item.agencia && c.item.numero ? `ag. ${c.item.agencia} · conta •••• ${finalConta(c.item.numero)}` : 'conta corrente')}</span>
            <span class="cartao-pe"><span class="cartao-total cc-saldo">${moeda(c.valor)}</span><span class="cartao-n">${c.valor < 0 ? 'no negativo · ' : ''}${c.item.dias?.[c.mesRef] || c.item.desde?.[c.mesRef] ? `saldo de ${dataCurta(mv.dia)}` : `saldo de ${mesCurtoPat(c.mesRef)}`}</span></span></button>
            ${mv.n ? `<div class="cc-mov"><span>Depois disso, nos lançamentos: <b class="pos">+${moeda(mv.ent)}</b> <b class="neg">−${moeda(mv.sai)}</b></span><span>Saldo estimado <b>${moeda(mv.estimado)}</b> <button class="link" data-acao="cc-usar" data-id="${esc(c.item.id)}">Usar este saldo</button></span></div>` : ''}</div>`; }).join('')}
      </div>
      <div class="cc-botoes"><button class="btn btn-prim" data-acao="cc-extrato">Importar saldo do extrato</button><button class="btn" data-acao="cc-nova">Adicionar à mão</button></div>
      <p class="nota">O extrato pode ser PDF, OFX ou CSV e precisa trazer agência, conta e saldo. Só o saldo entra aqui.</p>
      <p class="nota">As mesmas contas aparecem no Patrimônio, em Contas e dinheiro (${moeda(resumoMes(itens, m).grupos.conta)}${outras.length ? `, com ${esc(outras.map(l => `${l.item.nome} ${moeda(l.valor)}`).join(' e '))}` : ''}). O que você muda aqui muda lá, e vice-versa. Os pagamentos e recebimentos confirmados pelo app já estão no saldo. O saldo estimado não inclui pagamento de fatura nem transferência entre contas suas: confira com o banco antes de usar.</p>
    </section>
    ${evo.length > 1 ? `<section class="card"><h2 class="sec">Saldo mês a mês</h2>
      <div class="bars">${evo.map(x => `<button class="bar ${x.m === m ? 'bar-atual' : ''}" data-acao="ir-mes" data-mes="${x.m}" aria-label="${esc(nomeMes(x.m))}: ${moeda(x.total)}"><span class="bar-nome">${mesCurtoPat(x.m)}</span><span class="bar-trilha"><span class="bar-fill ${x.total >= 0 ? 'pat' : ''}" style="--w:${(Math.abs(x.total) / maxEvo * 100).toFixed(1)}%"></span></span><span class="bar-val ${x.total < 0 ? 'neg' : ''}">${moeda(x.total)}</span></button>`).join('')}</div>
      <p class="nota">Mês sem atualização repete o último saldo de cada conta. Toque num mês para abrir.</p></section>` : ''}`;
  contaAte($('#kCC'), total, 'cc', moeda);
}

// ------------------------------------------------------------ Contas a pagar e recebimentos
// As regras (quando cai, o que é automático, o que entra na projeção) estão em agenda.js; o saldo das contas, em patrimonio.js.

const AG = {
  pagar: { nova: 'Nova conta a pagar', feito: 'paga', acao: 'Pagar', cat: 'saida' },
  receber: { nova: 'Programar recebimento', feito: 'recebido', acao: 'Receber', cat: 'entrada' },
};
let agCtx = null; // { modo: 'nova' | 'editar' | 'baixa' | 'cartao', tipo, id, m, k }
const agItem = id => st.prefs.agenda.itens.find(i => i.id === id);
const refAg = (id, m) => `${id}|${m}`;
const nomeDaConta = id => itemPat(id)?.nome || '';
const plural = (n, a, b) => `${numero(n)} ${n === 1 ? a : b}`;
/** No celular, saldos, contas a pagar e recebimentos ficam na mesma aba; no computador, cada um tem item no menu. */
const trocaContas = () => `<div class="seg seg-modo ag-troca" role="group" aria-label="Contas">${[['contas', 'Saldos'], ['pagar', 'A pagar'], ['receber', 'A receber']]
  .map(([a, t]) => `<button type="button" class="${st.aba === a ? 'on' : ''}" ${st.aba === a ? 'aria-current="page"' : ''} data-acao="ir" data-aba="${a}">${t}</button>`).join('')}</div>`;

/** Mês em que vence a fatura das compras do mês m. */
const mesDaFatura = (cfg, m) => (cfg?.mesmo ? m : somarMes(m, 1));
/** Faturas das compras do mês m: o total vem dos lançamentos do cartão; o vencimento é informado uma vez e, em geral, é no mês seguinte. */
function faturasDoMes(m) {
  const cs = st.prefs.agenda.cartoes, out = [];
  for (const c of cartoesDoMes(txDoMes(m))) {
    if (c.sem) continue;
    const cfg = cs[c.k], oc = cfg?.oc[m];
    if (!(c.total > 0) && !oc) continue;
    out.push({ fatura: c.k, m, item: { id: `fatura|${c.k}`, nome: `Fatura ${c.nome}${c.final ? ` •••• ${c.final}` : ''}`, contaId: cfg?.contaId || '', tipo: 'pagar' }, venc: cfg ? dataNoMes(mesDaFatura(cfg, m), cfg.dia) : '', valor: oc ? oc.valor : c.total, st: oc ? 'ok' : 'aberta', oc });
  }
  return out;
}
/** Faturas para pagar no mês m: as que vencem nele. As que já tinham vencido quando o dia foi informado ficam de fora. */
function faturasQueVencem(m) {
  const cs = st.prefs.agenda.cartoes, ant = faturasDoMes(somarMes(m, -1)), deste = faturasDoMes(m);
  const out = [...ant, ...deste].filter(f => f.venc && f.venc.startsWith(m) && (f.oc || f.venc >= cs[f.fatura].desde));
  if (m < mesISO()) return out;
  // cartão sem o dia informado: a fatura das compras do mês anterior; no mês atual, se não houver, a deste mês
  const sem = ant.filter(f => !f.venc);
  if (m === mesISO()) sem.push(...deste.filter(f => !f.venc && !sem.some(x => x.fatura === f.fatura)).map(f => ({ ...f, prox: true })));
  return [...out, ...sem];
}
/** Contas a pagar do mês, com as faturas; no mês atual, também as que ficaram em aberto. */
function contasAPagar(m) {
  const hoje = hojeISO(), fat = faturasQueVencem(m);
  if (m === mesISO()) {
    const ini = Object.values(st.prefs.agenda.cartoes).map(c => c.desde.slice(0, 7)).sort()[0];
    for (let x = ini; x && x < m; x = somarMes(x, 1)) fat.push(...faturasQueVencem(x).filter(f => f.st === 'aberta'));
  }
  return [...doMesAg(st.prefs.agenda, 'pagar', m, hoje), ...fat].sort((a, b) => (a.venc || '9').localeCompare(b.venc || '9') || a.item.nome.localeCompare(b.item.nome, 'pt-BR'));
}
/** Lançamento ligado a uma conta a pagar ou recebimento: id → etiqueta fixa/fixo ou variável. */
function etiquetasAg() {
  const m = new Map();
  for (const i of st.prefs.agenda.itens) for (const [mes, o] of Object.entries(i.oc)) if (o.st === 'ok' && o.tx) m.set(o.tx, `<span class="${itemEm(i, mes).varia ? 'et-v' : 'et-f'} et-tx">${itemEm(i, mes).varia ? 'variável' : i.tipo === 'pagar' ? 'fixa' : 'fixo'}</span>`);
  return m;
}
const somaAg = l => arred(l.reduce((s, o) => s + o.valor, 0));
/** Quantas contas estão atrasadas ou vencem hoje, e quantos recebimentos esperam confirmação. */
function avisosAgenda() {
  const hoje = hojeISO(), l = contasAPagar(mesISO()).filter(o => o.st === 'aberta' && o.venc);
  return { atrasadas: l.filter(o => o.venc < hoje), hoje: l.filter(o => o.venc === hoje), confirmar: doMesAg(st.prefs.agenda, 'receber', mesISO(), hoje).filter(o => o.st === 'aberta' && o.venc <= hoje) };
}
function avisoAgendaHTML() {
  const a = avisosAgenda(), n = a.atrasadas.length + a.hoje.length;
  if (!n && !a.confirmar.length) return '';
  const p = [a.atrasadas.length && `<b class="neg">${plural(a.atrasadas.length, 'conta atrasada', 'contas atrasadas')}</b> (${moeda(somaAg(a.atrasadas))})`, a.hoje.length && `<b>${plural(a.hoje.length, 'conta vence', 'contas vencem')} hoje</b> (${moeda(somaAg(a.hoje))})`,
    a.confirmar.length && `<b>${plural(a.confirmar.length, 'recebimento', 'recebimentos')} a confirmar</b>`].filter(Boolean);
  return `<section class="card ag-aviso"><p>${p.join(' · ')}</p><button class="btn btn-peq" data-acao="ir" data-aba="${n ? 'pagar' : 'receber'}">Ver</button></section>`;
}
function selosAgenda() {
  const a = st.carregou ? avisosAgenda() : null, n = a ? a.atrasadas.length + a.hoje.length : 0;
  const por = (aba, q, txt, cls = '') => { const b = $(`.tab[data-aba=${aba}]`); b.querySelector('.tab-badge')?.remove(); if (q) b.insertAdjacentHTML('beforeend', `<span class="tab-badge ${cls}" role="img" aria-label="${esc(txt)}">${numero(q)}</span>`); };
  por('pagar', n, plural(n, 'conta para pagar agora', 'contas para pagar agora'));
  por('receber', a?.confirmar.length || 0, 'recebimentos a confirmar');
  const t = n + (a?.confirmar.length || 0);
  por('contas', t, `${numero(t)} em contas a pagar e a receber`, 'ag-cel');
}

function linhaAg(o, hoje) {
  const { item, m } = o, pg = item.tipo === 'pagar', ok = o.st === 'ok', atrasada = o.st === 'aberta' && o.venc && o.venc < hoje, ehHoje = o.st === 'aberta' && o.venc === hoje;
  const data = ok ? o.oc.data : o.venc, dia = data ? `<b>${Number(data.slice(8))}</b>${esc(mesAbrev(Number(data.slice(5, 7))))}` : '<b>?</b>dia';
  const alvo = o.fatura ? `data-k="${esc(o.fatura)}" data-m="${m}"` : `data-id="${esc(item.id)}" data-m="${m}"`, d = o.venc ? diasEntre(o.venc, hoje) : 0;
  const rep = o.fatura ? '' : item.rep === 'parc' ? `parcela ${o.parcela} de ${item.parcelas}` : item.rep === 'uma' ? 'uma vez' : item.fim ? `todo mês até ${mesCurtoPat(item.fim)}` : 'todo mês';
  const conta = nomeDaConta(ok ? o.oc.contaId : item.contaId);
  const sub = ok ? [pg ? 'paga' : 'recebido', o.fatura && `compras de ${nomeMes(m).split(' ')[0]}`, conta && (pg ? `saiu de ${conta}` : `entrou em ${conta}`), item.auto && o.oc.criou && 'lançado sozinho']
    : o.st === 'pulada' ? ['não tem neste mês'] : [atrasada && (pg ? `atrasada há ${plural(d, 'dia', 'dias')}` : `esperado há ${plural(d, 'dia', 'dias')}`), o.fatura && `compras de ${nomeMes(m).split(' ')[0]}`, o.fatura && !o.venc && 'informe o dia do vencimento', !o.fatura && item.categoria, rep, item.auto && !o.oc && (pg ? 'débito automático' : `entra sozinho${conta ? ` em ${conta}` : ''}`)];
  const botao = ok || o.st === 'pulada' ? `<button class="link" data-acao="ag-desfazer" ${alvo}>${ok && !pg && item.auto ? 'Não caiu' : 'Desfazer'}</button>`
    : o.fatura && !o.venc ? `<button class="btn btn-peq" data-acao="ag-cartao" ${alvo}>Informar dia</button>`
    : (o.fatura ? m : o.venc.slice(0, 7)) > hoje.slice(0, 7) ? '' : `<button class="btn btn-peq ${!item.auto || o.venc <= hoje ? 'btn-prim' : ''}" data-acao="ag-baixa" ${alvo} aria-label="${esc(`${AG[item.tipo].acao} ${item.nome}`)}">${!pg && item.auto && o.venc > hoje ? 'Já caiu' : AG[item.tipo].acao}</button>`;
  return `<div class="ag-lin ${atrasada && pg ? 'ag-atr' : atrasada || ehHoje ? 'ag-hoje' : ''} ${o.st === 'pulada' ? 'ag-pul' : ''}">
    <span class="ag-data">${dia}</span>
    <span class="ag-nome"><button type="button" class="ag-ed" data-acao="${o.fatura ? 'ag-cartao' : 'ag-editar'}" ${alvo} title="Editar">${esc(item.nome)}</button>${o.fatura ? '' : `<span class="${item.varia ? 'et-v' : 'et-f'}">${item.varia ? 'variável' : pg ? 'fixa' : 'fixo'}</span>`}</span>
    <span class="ag-val">${item.varia && o.st === 'aberta' ? '<span aria-label="cerca de">≈</span> ' : ''}${moeda(o.valor)}</span>
    <span class="ag-sub">${esc(sub.filter(Boolean).join(' · '))}</span><span class="ag-bt">${botao}</span></div>`;
}
const grupoAg = (t, l, hoje, cls = '', total = true) => (l.length ? `<h3 class="ag-grupo ${cls}"><span>${t}</span>${total ? `<span>${moeda(somaAg(l))}</span>` : ''}</h3>${l.map(o => linhaAg(o, hoje)).join('')}` : '');

function renderPagar() {
  const m = st.mes, hoje = hojeISO(), atual = m === mesISO(), todas = contasAPagar(m), em7 = new Date(Date.parse(hoje) + 7 * 864e5).toISOString().slice(0, 10);
  const nome = esc(nomeMes(m).split(' ')[0]);
  if (!todas.length) {
    $('#view').innerHTML = `${trocaContas()}<section class="card"><h2 class="sec">Contas a pagar</h2><p class="texto"><strong>${st.prefs.agenda.itens.some(i => i.tipo === 'pagar') ? `Nada para pagar em ${esc(nomeMes(m))}.` : 'Cadastre aluguel, internet, energia e outras contas.'}</strong> O app avisa o que vence, pergunta de qual conta saiu e acerta o saldo. A fatura do cartão aparece sozinha.</p>
      <div class="btns"><button class="btn btn-prim" data-acao="ag-nova" data-tipo="pagar">Nova conta a pagar</button></div></section>`;
    return;
  }
  const ab = todas.filter(o => o.st === 'aberta'), com = ab.filter(o => o.venc), semDia = ab.filter(o => !o.venc), pagas = todas.filter(o => o.st === 'ok'), pul = todas.filter(o => o.st === 'pulada');
  const f = fn => com.filter(o => fn(o.venc)), falta = somaAg(com), pago = somaAg(pagas), s = contasCorrentes(st.prefs.patrimonio.itens, m);
  const grupos = m < mesISO() ? grupoAg('Ficaram em aberto', com, hoje, 'a') : atual ? grupoAg('Atrasadas', f(v => v < hoje), hoje, 'a') + grupoAg('Vence hoje', f(v => v === hoje), hoje, 'h') + grupoAg('Próximos 7 dias', f(v => v > hoje && v <= em7), hoje) + grupoAg('Depois', f(v => v > em7), hoje) : grupoAg('A pagar', com, hoje);
  $('#view').innerHTML = `${trocaContas()}<section class="card">
      <p class="kpi-rot">Falta pagar em ${nome}</p><p class="kpi-big"><span class="conta-num" id="kPagar">${moeda(falta)}</span></p>
      <div class="ag-barra" aria-hidden="true"><i style="width:${falta + pago ? pago / (falta + pago) * 100 : 100}%"></i></div>
      <p class="nota ag-n0">${numero(pagas.length)} de ${plural(pagas.length + com.length, 'conta paga', 'contas pagas')} · ${moeda(pago)}</p>
      ${atual ? `<div class="ag-kpis"><div><small>Atrasadas</small><b class="${f(v => v < hoje).length ? 'neg' : ''}">${moeda(somaAg(f(v => v < hoje)))}</b></div><div><small>Até 7 dias</small><b>${moeda(somaAg(f(v => v >= hoje && v <= em7)))}</b></div><div><small>Depois</small><b>${moeda(somaAg(f(v => v > em7)))}</b></div></div>` : ''}
      ${atual && falta > 0 && s.contas.length ? `<div class="alerta ${s.total >= falta ? 'alerta-ok' : 'alerta-crit'}"><span>Você tem <b>${moeda(s.total)}</b> nas contas correntes. ${s.total >= falta ? `Dá para pagar tudo e ${s.total > falta ? `sobram <b>${moeda(arred(s.total - falta))}</b>` : 'não sobra nada'}.` : `Faltam <b>${moeda(arred(falta - s.total))}</b> para pagar tudo.`}</span></div>` : ''}
    </section>
    <section class="card"><div class="sec-linha"><h2 class="sec">Contas</h2><button class="btn btn-peq" data-acao="ag-nova" data-tipo="pagar">+ Nova conta</button></div>
      ${grupos}${grupoAg('Faturas sem dia de vencimento', semDia, hoje)}${grupoAg('Pagas', pagas, hoje)}${grupoAg('Sem cobrança neste mês', pul, hoje, '', false)}
      <p class="nota">Toque no nome para editar. A conta só vira despesa quando é paga.${semDia.length ? ' As faturas sem dia não entram no total até você informar o vencimento.' : ''}</p></section>`;
  contaAte($('#kPagar'), falta, 'agp', moeda);
}

/** Seis meses: recebimentos fixos contra contas a pagar e faturas já lançadas. O variável aparece, mas não entra na sobra. */
function projecaoAgenda() {
  const ag = st.prefs.agenda, hoje = hojeISO();
  return Array.from({ length: 6 }, (_, k) => somarMes(mesISO(), k)).map(m => {
    const rec = doMesAg(ag, 'receber', m, hoje).filter(o => o.st !== 'pulada' && (o.m === m || o.st === 'aberta')), certo = o => !o.item.varia || o.st === 'ok';
    return { m, fixo: somaAg(rec.filter(certo)), varia: somaAg(rec.filter(o => !certo(o))), sai: somaAg(contasAPagar(m).filter(o => o.st !== 'pulada' && !o.prox)) };
  });
}
function renderReceber() {
  const m = st.mes, hoje = hojeISO(), todas = doMesAg(st.prefs.agenda, 'receber', m, hoje), tem = st.prefs.agenda.itens.some(i => i.tipo === 'receber');
  if (!tem) {
    $('#view').innerHTML = `${trocaContas()}<section class="card"><h2 class="sec">Recebimentos</h2><p class="texto"><strong>Programe salário, aluguel, comissão e o que mais você recebe.</strong> O fixo entra sozinho no dia e conta nas projeções. No variável, o app pergunta quanto entrou.</p>
      <div class="btns"><button class="btn btn-prim" data-acao="ag-nova" data-tipo="receber">Programar recebimento</button></div></section>`;
    return;
  }
  const ab = todas.filter(o => o.st === 'aberta'), rec = todas.filter(o => o.st === 'ok'), pul = todas.filter(o => o.st === 'pulada'), fx = ab.filter(o => !o.item.varia), va = ab.filter(o => o.item.varia);
  const entrou = somaAg(rec), prev = arred(entrou + somaAg(fx)), conf = ab.filter(o => o.venc <= hoje), P = projecaoAgenda(), mx = Math.max(1, ...P.map(p => Math.max(p.fixo + p.varia, p.sai)));
  $('#view').innerHTML = `${trocaContas()}<section class="card">
      <p class="kpi-rot">Entradas previstas em ${esc(nomeMes(m).split(' ')[0])}</p><p class="kpi-big pos"><span class="conta-num" id="kReceber">${moeda(prev)}</span></p>
      <div class="ag-barra" aria-hidden="true"><i style="width:${prev ? entrou / prev * 100 : 0}%"></i></div><p class="nota ag-n0">Já entrou ${moeda(entrou)}</p>
      <div class="ag-kpis ag-2"><div><small>Fixo a receber</small><b>${moeda(somaAg(fx))}</b></div><div><small>Variável, se vier</small><b>≈ ${moeda(somaAg(va))}</b></div></div></section>
    <section class="card"><div class="sec-linha"><h2 class="sec">Recebimentos</h2><button class="btn btn-peq" data-acao="ag-nova" data-tipo="receber">+ Programar</button></div>
      ${todas.length ? '' : `<p class="texto">Nada programado para ${esc(nomeMes(m))}.</p>`}${grupoAg('A confirmar', conf, hoje, 'h')}${grupoAg('A receber', ab.filter(o => o.venc > hoje), hoje)}${grupoAg('Recebidos', rec, hoje)}${grupoAg('Sem recebimento neste mês', pul, hoje, '', false)}
      <p class="nota">Toque no nome para editar. Só entra aqui o que foi programado: outras entradas ficam em Lançamentos.</p></section>
    <section class="card"><h2 class="sec">Próximos 6 meses</h2><p class="ag-leg"><span><i class="ag-f"></i>fixo</span><span><i class="ag-v"></i>variável</span><span><i class="ag-s"></i>contas a pagar</span></p>
      ${P.map(p => { const d = arred(p.fixo - p.sai), w = v => `style="width:${v / mx * 100}%"`; return `<button class="ag-mes" data-acao="ir-mes" data-mes="${p.m}" aria-label="${esc(`${nomeMes(p.m)}: entradas fixas ${moeda(p.fixo)}, variáveis ${moeda(p.varia)}, contas a pagar ${moeda(p.sai)}, sobra ${moedaSinal(d)}`)}"><b>${esc(mesAbrev(Number(p.m.slice(5))))}</b><span><span class="ag-b">${p.fixo ? `<i class="ag-f" ${w(p.fixo)}></i>` : ''}${p.varia ? `<i class="ag-v" ${w(p.varia)}></i>` : ''}</span><span class="ag-b">${p.sai ? `<i class="ag-s" ${w(p.sai)}></i>` : ''}</span></span><b class="${clsValor(d)}">${moedaSinal(d)}</b></button>`; }).join('')}
      <p class="nota">À direita, o que sobra só com o que é fixo (e o variável já recebido), menos as contas a pagar e as faturas já lançadas. Mercado e outros gastos do dia a dia não entram aqui: para isso, veja o Consultor no Dashboard Mensal.</p></section>`;
  contaAte($('#kReceber'), prev, 'agr', moeda);
}

// ---- janela: cadastrar, editar, pagar ou receber
const cabAg = t => `<div class="sheet-cab"><h2 id="agTitulo">${esc(t)}</h2><button type="button" class="btn-icone" data-ag="fechar" aria-label="Fechar">×</button></div>`;
const peAg = rot => `<p class="erro-campo" id="agErro" role="alert" hidden></p><div class="sheet-acoes"><button type="button" class="btn" data-ag="fechar">Cancelar</button><button type="submit" class="btn btn-prim">${rot}</button></div>`;
const campoValorAg = (rot, v) => `<label class="campo"><span id="agValorRot">${rot}</span><input name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${v ? esc(formatarValorCampo(v)) : ''}"></label>`;
const opcoesContaAg = (sel, vazio) => `<option value="">${vazio}</option>${contasDestino().map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}`;
function abrirDlgAg(html) { $('#formAg').innerHTML = html; const d = $('#dlgAg'); if (!d.open) d.showModal(); d.scrollTop = 0; }
const falhaAg = (m, c) => { const e = $('#agErro'); e.textContent = m; e.hidden = false; c?.focus(); };

function abrirItemAg(tipo, id = '', m = st.mes) {
  const i = id ? agItem(id) : null, pg = tipo === 'pagar', mes = i ? corteEm(i, m) : st.mes < mesISO() ? mesISO() : st.mes, o = i && ocorrencia(i, mes), aberto = i && ocorrencia(i, m)?.st === 'aberta';
  agCtx = { modo: i ? 'editar' : 'nova', tipo, id, m: mes, visto: m }; // editar: o primeiro mês que a mudança alcança
  const cats = categoriasDoTipo(st.prefs, AG[tipo].cat), cat = i?.categoria || (pg ? 'Moradia' : 'Salário'), lista = cats.includes(cat) || !i ? cats : [...cats, cat];
  const tp = (v, t, s) => `<label><input type="radio" name="varia" value="${v}" ${(i ? i.varia : false) === (v === '1') ? 'checked' : ''}><b>${t}</b><small>${s}</small></label>`;
  abrirDlgAg(`${cabAg(i ? `Editar ${i.nome}` : AG[tipo].nova)}
    <div class="ag-tipo" role="radiogroup" aria-label="Tipo">${pg ? tp('0', 'Fixa', 'Mesmo valor: aluguel, internet') + tp('1', 'Variável', 'O valor muda: energia, água') : tp('0', 'Fixo', 'Mesmo valor: salário, aluguel') + tp('1', 'Variável', 'O valor muda: comissão, freelance')}</div>
    <label class="campo"><span>O que é</span><input name="nome" maxlength="60" autocomplete="off" value="${esc(i?.nome || '')}" placeholder="${pg ? 'Ex.: Internet' : 'Ex.: Salário'}"></label>
    <div class="ag-duas">${campoValorAg('Valor', i ? valorEm(i, mes) : 0)}
      ${i && i.rep !== 'uma' ? `<label class="campo"><span>${pg ? 'Dia do vencimento' : 'Dia do mês'}</span><input name="dia" inputmode="numeric" maxlength="2" autocomplete="off" value="${i.dia}"></label>`
      : `<label class="campo"><span>${pg ? 'Vencimento' : 'Próxima data'}</span><input name="data" type="date" min="${mesISO()}-01" value="${i ? dataNoMes(i.inicio, i.dia) : mes === mesISO() ? '' : `${mes}-01`}"></label>`}</div>
    ${i ? '' : `<div class="seg seg-modo ag-rep" role="radiogroup" aria-label="Repetição">${[['mes', 'Todo mês'], ['uma', 'Uma vez'], ...(pg ? [['parc', 'Parcelada']] : [])].map(([v, t], k) => `<label class="seg-op"><input type="radio" name="rep" value="${v}" ${k ? '' : 'checked'}><span>${t}</span></label>`).join('')}</div>`}
    ${i ? '' : '<div class="ag-duas" id="agParc" hidden><label class="campo"><span>Esta é a parcela</span><input name="parcela" inputmode="numeric" maxlength="3" value="1"></label><label class="campo"><span>De quantas</span><input name="parcelas" inputmode="numeric" maxlength="3" placeholder="10"></label></div>'}
    <label class="campo" id="agFim" ${i && i.rep !== 'mes' ? 'hidden' : ''}><span>Por quantos meses (vazio = sem fim)</span><input name="meses" inputmode="numeric" maxlength="3" autocomplete="off" value="${i?.fim ? Math.max(1, mesesEntre(i.inicio, i.fim) + 1) : ''}"></label>
    <div class="ag-duas"><label class="campo"><span>Categoria</span><select name="categoria">${lista.map(c => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label class="campo"><span>${pg ? 'Sai de' : 'Entra em'}</span><select name="conta">${opcoesContaAg(i?.contaId, pg ? 'Decidir ao pagar' : 'Não informar')}</select></label></div>
    ${pg ? `<label class="aporte-soma" id="agAuto"><input type="checkbox" name="auto" ${i?.auto ? 'checked' : ''}> <span>Débito automático: no vencimento, dar como paga e descontar da conta</span></label>` : ''}
    <p class="pat-conta" id="agTxt" aria-live="polite"></p>
    ${i ? `<p class="vc-pe vc-pe2 ag-mais">${aberto ? `<button type="button" class="link" data-ag="pular">Não tem em ${esc(nomeMes(m).split(' ')[0])}</button>` : ''}${o && !(i.rep === 'uma' && o.st === 'ok') ? `<button type="button" class="link" data-ag="excluir">${i.rep === 'uma' || mes <= i.inicio ? 'Excluir' : `Excluir de ${esc(nomeMes(mes).split(' ')[0])} em diante`}</button>` : ''}</p>` : ''}
    ${peAg(i ? 'Salvar' : pg ? 'Salvar conta' : 'Programar')}`);
  textoItemAg();
}
const mesesEntre = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
function textoItemAg() {
  const f = $('#formAg'), i = agCtx.id && agItem(agCtx.id), pg = agCtx.tipo === 'pagar', varia = f.varia.value === '1', rep = i ? i.rep : f.rep.value, auto = pg && !varia && f.auto.checked;
  $('#agValorRot').textContent = varia ? 'Valor esperado' : 'Valor';
  if (pg) $('#agAuto').hidden = varia;
  if (!i) { $('#agParc').hidden = rep !== 'parc'; $('#agFim').hidden = rep !== 'mes'; }
  const v = parseValorBR(f.valor.value), novo = i && v > 0 && Math.abs(v - valorEm(i, agCtx.m)) >= 0.005 && i.rep !== 'uma';
  $('#agTxt').textContent = (i && i.rep !== 'uma' && i.inicio < agCtx.m ? `O que você mudar vale de ${nomeMes(agCtx.m)} em diante. O que veio antes fica como está. ` : novo ? `O novo valor vale de ${nomeMes(agCtx.m)} em diante. ` : '') + (pg ? auto ? 'No vencimento, entra sozinha em Lançamentos. Se o banco não debitar, dá para desfazer.' : varia ? 'Entra nas projeções com o valor esperado. Ao pagar, você informa o valor certo.' : 'Fica "a pagar" até você confirmar. Entra nas projeções dos próximos meses.'
    : varia ? 'No dia, o app pergunta quanto entrou. Até confirmar, fica fora do total e das projeções.' : 'No dia, entra sozinho em Lançamentos e no saldo da conta. Conta nas projeções dos próximos meses.');
}
async function salvarItemAg() {
  const f = $('#formAg'), { tipo, id, m } = agCtx, pg = tipo === 'pagar', velho = id ? agItem(id) : null, inteiroDe = c => (/^\d+$/.test(c.value.trim()) ? Number(c.value) : NaN);
  const nome = f.nome.value.replace(/\s+/g, ' ').trim(), valor = parseValorBR(f.valor.value), varia = f.varia.value === '1', auto = pg && !varia && f.auto.checked, contaId = f.conta.value;
  if (!nome) return falhaAg(pg ? 'Diga o que é a conta, como Internet.' : 'Diga o que é, como Salário.', f.nome);
  if (!(valor > 0)) return falhaAg('Informe o valor, como 1.200,00.', f.valor);
  if (auto && !contaId) return falhaAg('No débito automático, escolha de qual conta sai.', f.conta);
  let inicio = velho?.inicio, dia = velho?.dia;
  if (f.dia) { dia = inteiroDe(f.dia); if (!(dia >= 1 && dia <= 31)) return falhaAg('O dia vai de 1 a 31.', f.dia); }
  else {
    const d = f.data.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return falhaAg(pg ? 'Escolha o vencimento.' : 'Escolha a data.', f.data);
    if (d.slice(0, 7) < mesISO() && !(velho && d.slice(0, 7) === velho.inicio)) return falhaAg('Comece por uma data deste mês em diante. O que já passou fica em Lançamentos.', f.data);
    inicio = d.slice(0, 7); dia = Number(d.slice(8));
  }
  const rep = velho ? velho.rep : f.rep.value, extra = {};
  if (rep === 'parc' && !velho) {
    extra.parcela = inteiroDe(f.parcela); extra.parcelas = inteiroDe(f.parcelas);
    if (!(extra.parcelas >= 1 && extra.parcelas <= 480)) return falhaAg('Informe o total de parcelas.', f.parcelas);
    if (!(extra.parcela >= 1 && extra.parcela <= extra.parcelas)) return falhaAg('Confira o número desta parcela.', f.parcela);
  }
  let fim = '';
  if (rep === 'mes' && f.meses.value.trim()) { const n = inteiroDe(f.meses); if (!(n >= 1 && n <= 480)) return falhaAg('Informe quantos meses, ou deixe vazio.', f.meses); fim = somarMes(inicio, n - 1);
    const jaFoi = velho && velho.inicio < m ? mesesEntre(inicio, m) : 0;
    if (n < jaFoi) return falhaAg(`Já se passaram ${numero(jaFoi)} meses. Informe ${numero(jaFoi)} ou mais.`, f.meses); }
  const comum = { nome, categoria: f.categoria.value, varia, auto: !varia && (!pg || auto), contaId, dia, inicio, fim };
  let novo;
  if (velho) {
    novo = reajustar(mudarDe(velho, m, comum), m, arred(valor));
    if (inicio !== velho.inicio) { novo.precos = [{ de: inicio, valor: arred(valor) }]; novo.oc = {}; } // só a de uma vez muda de mês, e só enquanto está em aberto
    if (novo.auto && !velho.auto) novo.criado = hojeISO(); // passou a ser automática agora: o que já venceu continua para confirmar
  } else novo = { id: gerarId(), tipo, rep, ...comum, ...extra, criado: hojeISO(), precos: [{ de: inicio, valor: arred(valor) }], oc: {} };
  if (velho && velho.rep === 'uma' && velho.oc[velho.inicio]?.st === 'ok' && inicio !== velho.inicio) return falhaAg('Esta já foi confirmada. Desfaça antes de mudar a data.', f.data);
  const ag = st.prefs.agenda;
  st.prefs.agenda = { ...ag, itens: velho ? ag.itens.map(i => (i.id === id ? novo : i)) : [...ag.itens, novo] };
  $('#dlgAg').close();
  await salvarPrefs();
  if (!velho && inicio > st.mes) st.mes = inicio;
  await carregar({ silencioso: true });
  toast(velho ? `"${nome}" atualizada` .replace('atualizada', pg ? 'atualizada' : 'atualizado') : pg ? `"${nome}" cadastrada` : `"${nome}" programado`);
}
async function mudarItemAg(acao) {
  const { id, m, visto } = agCtx, i = agItem(id); if (!i) return;
  const ag = st.prefs.agenda, nMes = nomeMes(visto).split(' ')[0];
  if (acao === 'pular') st.prefs.agenda = marcarOc(ag, id, visto, { st: 'pulada' });
  else {
    // só para frente: os meses anteriores, pagos ou não, continuam na lista
    const fica = encerrarEm(i, m);
    if (!confirmar(fica ? `Excluir "${i.nome}" de ${nomeMes(m)} em diante? Os meses anteriores e os lançamentos já feitos ficam como estão.` : `Excluir "${i.nome}"? Os lançamentos já feitos continuam no app.`)) return;
    st.prefs.agenda = { ...ag, itens: fica ? ag.itens.map(x => (x.id === id ? fica : x)) : ag.itens.filter(x => x.id !== id) };
  }
  $('#dlgAg').close();
  await salvarPrefs(); render();
  toast(acao === 'pular' ? `"${i.nome}" fora de ${nMes}` : `"${i.nome}" ${i.tipo === 'pagar' ? 'excluída' : 'excluído'}${i.rep !== 'uma' && m > i.inicio ? ` de ${nomeMes(m)} em diante` : ''}`);
}

/** Vencimento da fatura de um cartão: informado uma vez, vale todo mês. */
function abrirCartaoAg(k) {
  const c = cartaoPorChave(k), cfg = st.prefs.agenda.cartoes[k];
  if (!c) return;
  agCtx = { modo: 'cartao', tipo: 'pagar', k };
  abrirDlgAg(`${cabAg(`Fatura ${rotuloCartao(c)}`)}
    <div class="ag-duas"><label class="campo"><span>Dia do vencimento</span><input name="dia" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="10" value="${cfg?.dia || ''}"></label>
      <label class="campo"><span>Sai de</span><select name="conta">${opcoesContaAg(cfg?.contaId, 'Decidir ao pagar')}</select></label></div>
    <label class="campo"><span>As compras de ${esc(nomeMes(mesISO()).split(' ')[0])} são pagas em</span><select name="mesmo"><option value="">${esc(nomeMes(somarMes(mesISO(), 1)))} (mês seguinte)</option><option value="1" ${cfg?.mesmo ? 'selected' : ''}>${esc(nomeMes(mesISO()))} (mesmo mês)</option></select></label>
    <p class="pat-conta">Vale para todos os meses. O valor é o total dos lançamentos do cartão no mês das compras.</p>${peAg('Salvar')}`);
}
async function salvarCartaoAg() {
  const f = $('#formAg'), dia = Number(f.dia.value), { k } = agCtx, ag = st.prefs.agenda;
  if (!(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return falhaAg('O dia vai de 1 a 31.', f.dia);
  st.prefs.agenda = { ...ag, cartoes: { ...ag.cartoes, [k]: { oc: {}, desde: hojeISO(), ...ag.cartoes[k], dia, contaId: f.conta.value, mesmo: !!f.mesmo.value } } };
  $('#dlgAg').close(); await salvarPrefs(); render();
  const prox = [-1, 0, 1].flatMap(n => faturasDoMes(somarMes(mesISO(), n))).find(x => x.fatura === k && x.st === 'aberta' && x.venc >= hojeISO());
  toast(prox ? `Vencimento salvo. A fatura das compras de ${nomeMes(prox.m).split(' ')[0]} vence em ${dataCurta(prox.venc)}` : 'Vencimento da fatura salvo');
}

/** A conta (ou fatura) escolhida na lista. */
const ocAg = ({ id, k, m }) => (k ? faturasDoMes(m).find(f => f.fatura === k) : agItem(id) && ocorrencia(agItem(id), m)) || null;
function abrirBaixaAg({ id, k, m }) {
  const o = ocAg({ id, k, m }); if (!o || o.st !== 'aberta') return;
  const { item } = o, pg = item.tipo === 'pagar', hoje = hojeISO(), contas = contasDestino();
  const ja = o.fatura ? null : acharLancamento(o, st.tx, ligados(st.prefs.agenda)), sel = itemPat(item.contaId) ? item.contaId : contas.length === 1 ? contas[0].id : '';
  agCtx = { modo: 'baixa', tipo: item.tipo, id, k, m, ja, mexeu: false };
  const op = (v, nome, sub, ic = '') => `<label class="vc-op"><i ${ic} aria-hidden="true"></i><span><b>${esc(nome)}</b><small>${esc(sub)}</small></span><input type="radio" name="conta" value="${esc(v)}" ${v === sel && sel ? 'checked' : ''}></label>`;
  abrirDlgAg(`${cabAg(`${AG[item.tipo].acao} ${item.nome}`)}
    ${ja ? `<label class="aporte-soma ag-ja"><input type="checkbox" name="ja" checked> <span>${ja.data <= hoje ? 'Já está em Lançamentos' : 'Já está agendado em Lançamentos'}: <b>${esc(ja.descricao || ja.categoria)}</b>, ${esc(dataCurta(ja.data))}, ${esc(moeda(Math.abs(ja.valor)))}. Usar este, sem criar outro</span></label>` : ''}
    <div id="agCampos"><div class="ag-duas">${campoValorAg(pg ? 'Valor pago' : 'Valor recebido', o.valor)}<label class="campo"><span>${pg ? 'Data do pagamento' : 'Data'}</span><input name="data" type="date" max="${hoje}" value="${hoje}"></label></div>
      <fieldset class="vc-ops"><legend>${pg ? 'De qual conta sai?' : 'Em qual conta entrou?'}</legend>
      ${contas.map(i => { const s = saldoDestino(i, 0, hoje, hoje), c = corConta(i); return op(i.id, i.nome, `${s.mesRef ? `saldo ${moeda(s.saldo)}` : 'sem saldo informado'}${i.id === item.contaId ? ' · a de sempre' : ''}`, c.fundo ? `style="background:${c.fundo}"` : `class="cc-${c.cls}"`); }).join('')}
      ${op('__nao', 'Outra', contas.length ? 'não mexer em nenhum saldo' : 'cadastre suas contas em Saldos para o app acertar o saldo')}</fieldset>
      <label class="aporte-soma vc-soma" id="agSomaWrap" hidden><input type="checkbox" name="somar"> <span></span></label>
      <p class="pat-conta" id="agConta" aria-live="polite" hidden></p><div id="agAviso"></div></div>
    <p class="nota ag-n0" id="agNota"></p>${peAg(pg ? 'Confirmar pagamento' : 'Confirmar')}`);
  atualizarBaixaAg(true);
}
function atualizarBaixaAg(sugerir = false) {
  const f = $('#formAg'), o = ocAg(agCtx); if (!o) return;
  const pg = o.item.tipo === 'pagar', usarJa = !!f.ja?.checked && agCtx.ja.data <= hojeISO(), v = parseValorBR(f.valor.value), data = f.data.value, c = itemPat(f.conta.value), rot = $('#agSomaWrap'), nota = $('#agConta'), av = [];
  $('#agCampos').hidden = usarJa;
  $('#agNota').textContent = usarJa ? 'O lançamento fica como está, e o saldo da conta não muda.' : o.fatura ? 'As compras já estão nos lançamentos, então a fatura só desconta da conta. Não vira despesa de novo.' : `Entra em Lançamentos como ${pg ? 'despesa' : 'entrada'} de ${o.item.categoria}.`;
  const tem = v > 0 && data && data <= hojeISO(), s = c && tem ? saldoDestino(c, v, data, hojeISO()) : null;
  rot.hidden = nota.hidden = true;
  if (s?.mesRef) {
    rot.hidden = false;
    if (sugerir && !agCtx.mexeu) f.somar.checked = s.somar;
    const verbo = pg ? 'Descontar do saldo' : 'Somar ao saldo';
    rot.querySelector('span').textContent = f.somar.checked ? verbo : `${verbo}: marque se o saldo de ${s.dia ? dataCurta(s.dia) : mesCurtoPat(s.mesRef)} ainda não inclui este valor`;
    const fica = arred(s.saldo + (pg ? -v : v));
    nota.hidden = false;
    nota.textContent = semQuebra(f.somar.checked ? `${c.nome}: ${moeda(s.saldo)} ${pg ? '−' : '+'} ${moeda(v)} = ${moeda(fica)}` : `O saldo de ${c.nome} não muda: ${moeda(s.saldo)}`);
    if (pg && f.somar.checked && fica < 0) av.push(`<div class="alerta alerta-crit"><span>O saldo de <b>${esc(c.nome)}</b> não cobre este pagamento.</span></div>`);
  }
  const dif = tem ? arred(v - o.valor) : 0;
  if (dif) av.push(`<p class="nota ag-n0">${moeda(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'} que o previsto${pg && dif > 0 && o.venc && data > o.venc && !o.item.varia ? ' (juros ou multa)' : ''}.</p>`);
  $('#agAviso').innerHTML = av.join('');
}
async function salvarBaixaAg() {
  const f = $('#formAg'), o = ocAg(agCtx), hoje = hojeISO(); if (!o || o.st !== 'aberta') { $('#dlgAg').close(); return; }
  const ja = f.ja?.checked ? agCtx.ja : null;
  if (ja && ja.data <= hoje) {
    $('#dlgAg').close();
    const conta = contasDestino().find(c => chaveConta(c.nome) === chaveConta(ja.conta));
    st.prefs.agenda = marcarOc(st.prefs.agenda, o.item.id, o.m, { st: 'ok', tx: ja.id, criou: false, valor: Math.abs(ja.valor), data: ja.data, contaId: conta?.id || '' });
    await salvarPrefs(); await carregar({ silencioso: true }); toast(`${o.item.nome}: ligado ao lançamento que já existia`); return;
  }
  const valor = parseValorBR(f.valor.value), data = f.data.value, sel = f.conta.value;
  if (!(valor > 0)) return falhaAg('Informe o valor, como 1.200,00.', f.valor);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return falhaAg('Escolha a data.', f.data);
  if (data > hoje) return falhaAg('A data não pode ser futura: confirme no dia em que acontecer.', f.data);
  if (!sel) return falhaAg(o.item.tipo === 'pagar' ? 'Escolha de qual conta saiu.' : 'Escolha em qual conta entrou.', f.querySelector('[name=conta]'));
  const contaId = itemPat(sel) ? sel : '', bt = f.querySelector('[type=submit]');
  bt.disabled = true;
  try {
    await gravarBaixaAg(o, { valor: arred(valor), data, contaId, somar: !!contaId && f.somar.checked, troca: ja });
    $('#dlgAg').close();
    await carregar({ silencioso: true });
    toast(`${o.item.nome}: ${moeda(valor)} ${o.item.tipo === 'pagar' ? `${contaId ? `saiu de ${nomeDaConta(contaId)}` : 'pago'}` : `${contaId ? `entrou em ${nomeDaConta(contaId)}` : 'recebido'}`}`);
  } catch (e) { falhaAg(e.message || 'Não foi possível salvar. Tente de novo.'); } finally { bt.disabled = false; }
}
/** Lança (a fatura não: as compras já estão lá), marca como paga e acerta o saldo. troca: lançamento agendado à mão que vira este. */
async function gravarBaixaAg(o, { valor, data, contaId, somar, troca = null }) {
  const pg = o.item.tipo === 'pagar', sinal = pg ? -1 : 1, ref = refAg(o.item.id, o.m);
  let tx = '';
  if (!o.fatura) {
    const t = { ...(troca || { id: await uuidDe(`agenda|${ref}`), descricao: `${o.item.nome}${o.item.rep === 'parc' ? ` ${o.parcela}/${o.item.parcelas}` : ''}`, categoria: o.item.categoria, origem: 'manual', captura_id: null }), data, valor: sinal * valor, conta: nomeDaConta(contaId), pagamento: pg ? 'dinheiro' : null };
    await store.salvarTransacoes([t]); tx = t.id;
  }
  const oc = { st: 'ok', tx, criou: !troca, valor, data, contaId };
  st.prefs.agenda = o.fatura ? marcarFatura(st.prefs.agenda, o.fatura, o.m, oc) : marcarOc(st.prefs.agenda, o.item.id, o.m, oc);
  if (somar) st.prefs.patrimonio = { ...st.prefs.patrimonio, itens: aplicarPago(st.prefs.patrimonio.itens, contaId, { ref, tx, data, valor: sinal * valor }) };
  await salvarPrefs();
}
/** Volta a ficar em aberto: tira o lançamento que o app criou e devolve o saldo. */
async function desfazerBaixaAg({ id, k, m }) {
  const i = id && agItem(id), oc = k ? st.prefs.agenda.cartoes[k]?.oc[m] : i?.oc[m];
  if (!oc) return;
  const nome = k ? 'Fatura' : i.nome, ref = refAg(k ? `fatura|${k}` : id, m);
  try { if (oc.criou && oc.tx && st.tx.some(t => t.id === oc.tx)) await store.excluirTransacoes([oc.tx]); } catch (e) { toast(e.message, true); return; }
  st.prefs.agenda = k ? marcarFatura(st.prefs.agenda, k, m, null) : marcarOc(st.prefs.agenda, id, m, i.auto && oc.st === 'ok' ? { st: 'nao' } : null);
  st.prefs.patrimonio = { ...st.prefs.patrimonio, itens: desfazerPago(st.prefs.patrimonio.itens, ref) };
  await salvarPrefs(); await carregar({ silencioso: true });
  toast(oc.st === 'pulada' ? `"${nome}" voltou para a lista` : `${nome}: voltou a ficar em aberto${oc.criou && oc.tx ? ', sem o lançamento' : ''}`);
}

/**
 * Depois de ler os dados: acerta o que mudou em Lançamentos (apagado ou editado) e lança o que é automático e já venceu.
 * Devolve o aviso a mostrar. O id do lançamento é fixo por conta e mês: dois aparelhos ao mesmo tempo não lançam em dobro.
 */
let agRodando = false;
async function rodarAgenda() {
  if (agRodando) return '';
  agRodando = true;
  try {
    const porId = new Map(st.tx.map(t => [t.id, t])), hoje = hojeISO();
    let ag = st.prefs.agenda, itens = st.prefs.patrimonio.itens, mudou = false;
    for (const i of ag.itens) for (const [m, oc] of Object.entries(i.oc)) {
      if (oc.st !== 'ok' || !oc.tx) continue;
      const t = porId.get(oc.tx), ref = refAg(i.id, m), sinal = i.tipo === 'pagar' ? -1 : 1, conta = nomeDaConta(oc.contaId);
      if (!t) { ag = marcarOc(ag, i.id, m, i.auto ? { st: 'nao' } : null); itens = desfazerPago(itens, ref); mudou = true; continue; }
      const outra = !!conta && chaveConta(t.conta) !== chaveConta(conta), v = Math.abs(t.valor);
      if (Math.sign(t.valor) !== sinal || (Math.abs(v - oc.valor) < 0.005 && t.data === oc.data && !outra)) continue;
      const somado = pagoSomado(itens, ref), dest = outra ? contasDestino().find(c => chaveConta(c.nome) === chaveConta(t.conta)) : itens.find(c => c.id === oc.contaId);
      itens = desfazerPago(itens, ref);
      if (somado && dest && t.data <= hoje) itens = aplicarPago(itens, dest.id, { ref, tx: t.id, data: t.data, valor: t.valor });
      ag = marcarOc(ag, i.id, m, { ...oc, valor: v, data: t.data, contaId: dest?.id || '' }); mudou = true;
    }
    if (mudou) { st.prefs.agenda = ag; st.prefs.patrimonio = { ...st.prefs.patrimonio, itens }; await salvarPrefs(); }
    const auto = automaticas(st.prefs.agenda, hoje);
    if (!auto.length) return '';
    const solto = !hist.aberto; // veio de uma ação da pessoa (programar algo que vence hoje): o Voltar desfaz junto
    if (solto) hist.pausa++; // não é uma ação da pessoa: fica fora do Voltar
    const feitas = [];
    try {
      for (const o of auto) {
        const id = await uuidDe(`agenda|${refAg(o.item.id, o.m)}`), meu = st.tx.find(t => t.id === id), ja = meu || acharLancamento(o, st.tx, ligados(st.prefs.agenda)), conta = itemPat(o.item.contaId);
        if (ja) {
          // já veio do extrato (ou de outro aparelho): só liga
          st.prefs.agenda = marcarOc(st.prefs.agenda, o.item.id, o.m, { st: 'ok', tx: ja.id, criou: !!meu, valor: Math.abs(ja.valor), data: ja.data, contaId: conta?.id || '' });
          await salvarPrefs(); continue;
        }
        const s = conta && saldoDestino(conta, o.valor, o.venc, hoje);
        await gravarBaixaAg(o, { valor: o.valor, data: o.venc, contaId: conta?.id || '', somar: !!s?.mesRef && s.somar });
        feitas.push(o); st.tx = await store.listarTransacoes();
      }
    } finally { if (solto) hist.pausa--; fotografar(); }
    if (!feitas.length) return '';
    const o = feitas[0];
    return feitas.length > 1 ? `${numero(feitas.length)} contas e recebimentos automáticos lançados` : `${o.item.nome}: ${moeda(o.valor)} ${o.item.tipo === 'pagar' ? 'em débito automático' : 'entrou'}${nomeDaConta(o.item.contaId) ? ` ${o.item.tipo === 'pagar' ? 'saiu de' : 'em'} ${nomeDaConta(o.item.contaId)}` : ''}`;
  } catch (e) { return ''; } finally { agRodando = false; }
}
/** O que as projeções do Consultor usam das contas a pagar e dos recebimentos. */
function opAgenda() {
  const ag = st.prefs.agenda, hoje = hojeISO();
  if (!ag.itens.length) return {};
  return { programados: m => programados(ag, m, hoje, st.tx), cobertos: m => cobertosNoMes(ag, m), fixos: ligados(ag), temFixo: ag.itens.some(i => i.tipo === 'receber' && !i.varia) };
}
/** Linha do extrato que o app já lançou por aqui: mesmo valor, até 4 dias e mesma conta (quando as duas são conhecidas). */
function lancadoPelaAgenda(it, conta, usados) {
  const criadas = new Set(st.prefs.agenda.itens.flatMap(i => Object.values(i.oc).filter(o => o.criou && o.tx).map(o => o.tx)));
  const t = st.tx.find(x => criadas.has(x.id) && !usados.has(x.id) && Math.abs(x.valor - it.valor) < 0.005 && Math.abs(diasEntre(x.data, it.data)) <= 4 && (!x.conta || !conta || chaveConta(x.conta) === chaveConta(conta) || bancoDe(x.conta)?.id === (bancoDe(conta)?.id ?? 0)));
  if (!t) return null;
  usados.add(t.id);
  return { t, nivel: 'alta', motivo: t.valor < 0 ? 'lançado em Contas a pagar' : 'lançado em Recebimentos' };
}
function ligarAgenda() {
  const d = $('#dlgAg'), f = $('#formAg');
  d.addEventListener('click', e => {
    if (e.target === d) { d.close(); return; }
    const a = e.target.closest('[data-ag]')?.dataset.ag;
    if (a === 'fechar') d.close(); else if (a) mudarItemAg(a);
  });
  const muda = e => {
    if (agCtx.modo === 'baixa') { if (e.target.name === 'somar') agCtx.mexeu = true; if (e.target.name === 'conta') agCtx.mexeu = false; atualizarBaixaAg(true); }
    else if (agCtx.modo !== 'cartao') textoItemAg();
    if (e.type === 'input') $('#agErro').hidden = true;
  };
  f.addEventListener('input', muda); f.addEventListener('change', muda);
  f.addEventListener('submit', e => { e.preventDefault(); ({ nova: salvarItemAg, editar: salvarItemAg, cartao: salvarCartaoAg, baixa: salvarBaixaAg })[agCtx.modo](); });
}

function renderPatrimonio() {
  const pat = st.prefs.patrimonio;
  const m = st.mes;
  let rasc = lerRascunhoPat();
  if (rasc && rasc.mes !== m) { gravarRascunhoPat(null); rasc = null; st.patEditando = false; }
  if (rasc) st.patEditando = true;
  if (st.patEditando && pat.itens.length) { renderPatrimonioEdicao(rasc?.valores || {}); return; }
  st.patEditando = false;

  const r = resumoMes(pat.itens, m), arq = arquivados(pat.itens, m);
  if (!r.temDados) {
    const ini = primeiroMes(pat.itens);
    $('#view').innerHTML = `
      <section class="card">
        <h2 class="sec">Patrimônio e investimentos</h2>
        ${arq.length ? `<p class="texto"><strong>Seus investimentos já venceram.</strong> Eles estão no histórico e não somam nos totais.</p>
          <div class="btns"><button class="btn btn-prim" data-acao="pat-novo">Adicionar item</button></div>`
        : ini ? `<p class="texto"><strong>Não há valores até ${esc(nomeMes(m))}.</strong> O primeiro registro é de ${esc(nomeMes(ini))}.</p>
          <div class="btns"><button class="btn" data-acao="ir-mes" data-mes="${ini}">Ir para ${esc(nomeMes(ini))}</button><button class="btn btn-prim" data-acao="pat-novo">Adicionar item</button></div>`
        : `<p class="texto"><strong>Registre o que você tem e o que deve.</strong> Contas, investimentos (CDB, Tesouro, ações, FIIs, previdência, cripto), bens como imóvel e carro, e dívidas como financiamentos.</p>
          <p class="texto">Uma vez por mês, atualize os saldos. O app mostra o patrimônio líquido, quanto ele cresceu, como seus investimentos estão divididos, quanto renderam descontando os aportes e se a reserva de emergência cobre seus gastos.</p>
          <div class="btns"><button class="btn btn-prim" data-acao="pat-novo">Adicionar primeiro item</button></div>`}
      </section>${historicoInvHTML(arq)}`;
    return;
  }

  const ant = somarMes(m, -1);
  const rAnt = resumoMes(pat.itens, ant);
  const varLiq = rAnt.temDados ? arred(r.liquido - rAnt.liquido) : null;
  const futuro = m > mesISO();
  const mov = movInvestimentos(m);
  const rend = rendimentoEstimado(pat.itens, m, mov.aportes, mov.resgates);
  const aloc = alocacao(pat.itens, m);
  const evo = evolucao(pat.itens, m, 12);
  const gasto = gastoMedioMensal(m);
  const res = reserva(pat.itens, m, gasto.valor, pat.metaMeses);

  let alerta;
  if (futuro) alerta = ['neutro', `Mês futuro: os valores repetem o último informado de cada item.`];
  else if (varLiq === null) alerta = ['neutro', `Primeiro mês registrado. A variação aparece a partir de ${esc(nomeMes(somarMes(m, 1)))}.`];
  else if (varLiq >= 0) alerta = ['ok', `O patrimônio líquido ${varLiq ? `cresceu <b>${moeda(varLiq)}</b>${rAnt.liquido > 0 ? ` (${numero(varLiq / rAnt.liquido * 100, 1)}%)` : ''}` : 'ficou igual'} em relação a ${esc(nomeMes(ant))}.`];
  else alerta = ['crit', `O patrimônio líquido caiu <b>${moeda(-varLiq)}</b>${rAnt.liquido > 0 ? ` (${numero(-varLiq / rAnt.liquido * 100, 1)}%)` : ''} em relação a ${esc(nomeMes(ant))}.`];

  const maxEvo = Math.max(...evo.map(x => Math.abs(x.liquido)), 1);
  const liq = resumoLiquidez(pat.itens, m);
  const apl = resumoAplicado(pat.itens, m);
  const venc = m === mesISO() ? vencimentos(pat.itens, hojeISO(), 180, m) : [];
  const liqHTML = liq.length && (liq.length > 1 || liq[0].id !== 'sem' || venc.length) ? `<section class="card meia">
      <h2 class="sec">Liquidez e vencimentos</h2>
      <div class="orc-lista pat-aloc ${movimento() ? 'anim' : ''}" id="barrasLiq">
        ${liq.map(f => `<div class="orc-item"><span class="orc-cab"><span class="orc-nome">${esc(f.nome)}</span><span class="orc-val"><b>${moeda(f.valor)}</b> · ${numero(Math.round(f.pct * 100))}%</span></span><span class="orc-trilha"><span class="orc-fill ${f.id === 'rapida' ? 'pat-fill' : f.id === 'sem' ? 'liq-sem' : 'liq-fill'}" style="--w:${(f.pct * 100).toFixed(1)}%"></span></span></div>`).join('')}
      </div>
      ${venc.length ? `<h3 class="sub-sec">Vencimentos nos próximos 6 meses</h3>
        ${venc.map(x => `<button class="venc" data-acao="pat-editar" data-id="${esc(x.item.id)}"><span class="venc-nome">${esc(x.item.nome)}<span class="nota" style="margin:0;display:block">${x.dias === 0 ? 'vence hoje' : `vence em ${dataBR(x.fim)} · ${x.dias === 1 ? 'amanhã' : `daqui a ${numero(x.dias)} dias`}`}</span></span><span class="item-val">${moeda(x.valor)}</span></button>`).join('')}` : ''}
      <p class="nota">A liquidez diz em quanto tempo o dinheiro volta para a conta depois do resgate. "Mais de 30 dias" inclui o que só sai no vencimento. Edite um investimento para informar liquidez e vencimento.</p>
    </section>` : '';
  const linhasGrupo = g => r.linhas.filter(l => l.item.grupo === g).sort((a, b) => b.valor - a.valor);
  const estRes = res.meses === null ? null : res.meses >= pat.metaMeses ? 'ok' : res.meses >= Math.min(3, pat.metaMeses / 2) ? 'lim' : 'crit';

  $('#view').innerHTML = `
    <section class="card">
      <p class="kpi-rot">Patrimônio líquido${futuro ? ' previsto' : ''}</p>
      <p class="kpi-big ${r.liquido < 0 ? 'neg' : ''}"><span class="conta-num" id="kPat">${moeda(r.liquido)}</span></p>
      <div class="kpi-row">
        <div class="kpi"><div class="kpi-rot">Investimentos</div><div class="kpi-val">${moeda(r.grupos.investimento)}</div></div>
        <div class="kpi"><div class="kpi-rot">Contas e bens</div><div class="kpi-val">${moeda(arred(r.grupos.conta + r.grupos.bem))}</div><div class="kpi-sub">contas ${moeda(r.grupos.conta)} · bens ${moeda(r.grupos.bem)}</div></div>
        <div class="kpi"><div class="kpi-rot">Dívidas</div><div class="kpi-val ${r.dividas ? 'neg' : ''}">${r.dividas ? `-${moeda(r.dividas)}` : moeda(0)}</div>${r.ativos ? `<div class="kpi-sub">${numero(r.dividas / r.ativos * 100)}% do que você tem</div>` : ''}</div>
      </div>
      ${avisosVencidosHTML(arq, m)}
      ${arq.some(x => x.pendente && x.item.fim.startsWith(m)) ? '' : `<div class="alerta alerta-${alerta[0]}"><span>${alerta[1]}</span></div>`}
      ${r.nRepetidos && !futuro ? `<p class="nota">${numero(r.nRepetidos)} ${r.nRepetidos === 1 ? 'item está' : 'itens estão'} com o último valor informado, não o de ${esc(nomeMesSo(m))}. <button class="link" data-acao="pat-atualizar">Atualizar saldos</button></p>` : ''}
    </section>

    <section class="card" data-pat="indicadores">
      <div class="sec-linha"><h2 class="sec">Indicadores do patrimônio</h2><span class="nota" style="margin:0">${esc(nomeMes(m))}</span></div>
      <div class="pn-kpis">${kpisPatrimonio(m).kpis.filter(k => k.id !== 'patrimonio').map(kpiPainel).join('')}</div>
      <p class="nota">Bolinha verde: em dia. Âmbar: no limite. Vermelha: pede atenção. Cinza: sem dado para avaliar. Referências: reserva de ${numero(pat.metaMeses)} meses de gastos; dívidas abaixo de 30% dos bens.</p>
    </section>

    ${futuro ? '' : `<button type="button" class="cs-abrir" id="invAbrir" data-acao="inv-abrir" aria-haspopup="dialog" title="Consultor de investimentos: sugestões, comparação com o CDI e comparador de produtos">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z"/></svg><span>Consultor</span><b class="cs-n" id="invN" hidden></b>
    </button>`}

    ${aloc.length ? `<section class="card meia">
      <div class="sec-linha"><h2 class="sec">Investimentos por classe</h2><span class="nota" style="margin:0">${moeda(r.grupos.investimento)}</span></div>
      <div class="orc-lista pat-aloc ${movimento() ? 'anim' : ''}" id="barrasAloc">
        ${aloc.map(a => `<div class="orc-item"><span class="orc-cab"><span class="orc-nome">${esc(a.classe)}</span><span class="orc-val"><b>${moeda(a.valor)}</b> · ${numero(Math.round(a.pct * 100))}%</span></span><span class="orc-trilha"><span class="orc-fill pat-fill" style="--w:${(a.pct * 100).toFixed(1)}%"></span></span></div>`).join('')}
      </div>
      <div class="kpi-row">
        <div class="kpi"><div class="kpi-rot">Aplicado no mês</div><div class="kpi-val">${moeda(mov.aportes)}</div><div class="kpi-sub">${mov.resgates ? `resgatado ${moeda(mov.resgates)} · ` : ''}aportes e lançamentos</div></div>
        <div class="kpi"><div class="kpi-rot">Rendimento estimado</div><div class="kpi-val ${rend ? clsValor(rend.rend) : ''}">${rend ? moedaSinal(rend.rend) : '—'}</div><div class="kpi-sub">${rend ? `${numero(rend.pct * 100, 2)}% no mês` : `atualize ${esc(nomeMesSo(m))} e ${esc(nomeMesSo(ant))}`}</div></div>
      </div>
      <p class="nota">Rendimento estimado = saldo dos investimentos agora − saldo do mês anterior − o que você aplicou + o que resgatou. Entram os aportes e resgates registrados em cada investimento e os lançamentos da categoria Investimentos; o que está nos dois conta uma vez.</p>
    </section>` : ''}

    ${liqHTML}

    <section class="card meia">
      <div class="sec-linha"><h2 class="sec">Reserva de emergência</h2>
        <label class="pat-meta"><span class="nota" style="margin:0">Meta</span><select id="patMeta" aria-label="Meta da reserva em meses de gastos">${[3, 6, 12].map(n => `<option value="${n}" ${n === pat.metaMeses ? 'selected' : ''}>${n} meses</option>`).join('')}</select></label></div>
      ${!res.valor ? `<p class="texto">Nenhum investimento marcado como "Reserva de emergência". Ao adicionar ou editar um investimento, escolha essa classe para acompanhar aqui.${gasto.n ? ` Com seus gastos, a meta de ${numero(pat.metaMeses)} meses seria <b>${moeda(res.meta)}</b>.` : ''}</p>`
      : !gasto.n ? `<p class="texto">Você tem <b>${moeda(res.valor)}</b> de reserva. Lance seus gastos para ver quantos meses ela cobre.</p>`
      : `<div class="orc-cab"><span class="orc-nome">${moeda(res.valor)}</span><span class="orc-val">cobre <b>${numero(res.meses, 1)}</b> ${res.meses >= 0.95 && res.meses < 1.05 ? 'mês' : 'meses'}</span></div>
        <span class="orc-trilha"><span class="orc-fill ${{ ok: 'orc-ok', lim: 'orc-lim', crit: 'orc-crit' }[estRes]}" style="--w:${Math.min(100, res.valor / res.meta * 100).toFixed(1)}%"></span></span>
        <span class="orc-sub">Meta ${moeda(res.meta)} · ${numero(Math.min(999, Math.round(res.valor / res.meta * 100)))}%</span>
        <div class="alerta alerta-${estRes}"><span>${res.falta ? `Faltam <b>${moeda(res.falta)}</b> para cobrir ${numero(pat.metaMeses)} meses de gastos.` : `A reserva já cobre a meta de ${numero(pat.metaMeses)} meses.`}</span></div>
        <p class="nota">Gasto médio de ${moeda(gasto.valor)} por mês, ${gasto.n === 1 ? 'pelo último mês' : `pela média dos últimos ${numero(gasto.n)} meses`} com lançamentos (sem as aplicações).</p>`}
    </section>

    ${evo.length > 1 ? `<section class="card meia">
      <h2 class="sec">Evolução do patrimônio líquido</h2>
      <div class="bars ${movimento() ? 'anim' : ''}" id="barrasEvo">
        ${evo.map(x => `<button class="bar ${x.m === m ? 'bar-atual' : ''}" data-acao="ir-mes" data-mes="${x.m}" aria-label="${esc(nomeMes(x.m))}: ${moeda(x.liquido)}"><span class="bar-nome">${mesCurtoPat(x.m)}</span><span class="bar-trilha"><span class="bar-fill ${x.liquido >= 0 ? 'pat' : ''}" style="--w:${(Math.abs(x.liquido) / maxEvo * 100).toFixed(1)}%"></span></span><span class="bar-val ${x.liquido < 0 ? 'neg' : ''}">${moeda(x.liquido)}</span></button>`).join('')}
      </div>
      <p class="nota">Bens e investimentos menos dívidas, ao fim de cada mês. Meses sem atualização repetem o último valor de cada item. Toque num mês para abrir.</p>
    </section>` : ''}

    <section class="card pat-lista">
      <div class="sec-linha"><h2 class="sec">Itens em ${esc(nomeMesSo(m))}</h2><button class="link" data-acao="pat-atualizar">Atualizar saldos</button></div>
      ${ORDEM_GRUPOS.filter(g => linhasGrupo(g).length).map(g => `
        <h3 class="sub-sec">${GRUPOS[g].nome} <span class="pat-tot ${g === 'divida' ? 'neg' : ''}">${g === 'divida' ? '-' : ''}${moeda(r.grupos[g])}</span></h3>
        ${g === 'investimento' && apl ? `<p class="nota" style="margin-top:-4px">Desde a aplicação${apl.n > 1 ? ` (${numero(apl.n)} investimentos com valor inicial)` : ''}: aplicado ${moeda(apl.aplicado)}, vale ${moeda(apl.atual)} · <b class="${clsValor(apl.ganho)}">${moedaSinal(apl.ganho)}</b> (${apl.ganho > 0 ? '+' : ''}${numero(apl.pct * 100, 1)}%)</p>` : ''}
        ${linhasGrupo(g).map(l => `<button class="item ${l.valor === 0 ? 'agendado' : ''}" data-acao="pat-editar" data-id="${esc(l.item.id)}">
          <span class="item-ic pat-ic-${g}" aria-hidden="true">${esc(l.item.classe.slice(0, 2))}</span>
          <span class="item-meio">
            <span class="item-tit" style="display:block">${esc(l.item.nome)}</span>
            <span class="item-sub" style="display:block">${l.repetido ? `<span class="etq etq-cinza">valor de ${mesCurtoPat(l.mesRef)}</span>` : ''}${l.item.fim && l.item.fim < hojeISO() && l.valor > 0 ? '<span class="etq etq-amb">vencido</span>' : ''}${esc([l.item.classe, l.item.ref === 'liquido' ? 'saldo líquido' : '', l.item.instituicao, LIQUIDEZ[l.item.liquidez], l.item.fim ? `${l.item.fim < hojeISO() ? 'venceu' : 'vence'} ${dataBR(l.item.fim)}` : ''].filter(Boolean).join(' · '))}${l.item.aplicado && l.valor > 0 ? `<span style="display:block">aplicado ${moeda(movimentosItem(l.item, diaDoSaldo(l.item, l.mesRef, hojeISO())).aplicado)}</span>` : ''}</span>
          </span>
          <span class="item-val ${(g === 'divida' && l.valor) || l.valor < 0 ? 'neg' : ''}">${g === 'divida' && l.valor ? '-' : ''}${moeda(l.valor)}${ganhoHTML(l)}</span>
        </button>`).join('')}`).join('')}
      <div class="btns" style="margin-top:12px"><button class="btn btn-prim btn-peq" data-acao="pat-novo">Adicionar item</button></div>
    </section>
    ${historicoInvHTML(arq)}`;

  pintarConsultor();
  if (!futuro && !taxas && taxasEstado !== 'erro') carregarTaxas();
  contaAte($('#kPat'), r.liquido, 'pat', moeda);
  for (const id of ['#barrasAloc', '#barrasEvo', '#barrasLiq']) {
    const b = $(id);
    if (b?.classList.contains('anim')) requestAnimationFrame(() => requestAnimationFrame(() => b.classList.add('on')));
  }
}

function renderPatrimonioEdicao(rasc) {
  const m = st.mes;
  const r = resumoMes(st.prefs.patrimonio.itens, m);
  const porId = new Map(r.linhas.map(l => [l.item.id, l]));
  const campo = item => {
    if (item.id in rasc) return rasc[item.id];
    const v = item.valores[m];
    return v !== undefined ? formatarValorCampo(v) : '';
  };
  $('#btnNovo').hidden = true;
  $('#view').innerHTML = `
    <section class="card">
      <h2 class="sec">Atualizar saldos · ${esc(nomeMes(m))}</h2>
      <p class="texto">Informe quanto cada item vale agora (o saldo da corretora, do banco ou quanto falta pagar na dívida). Deixe em branco para manter o último valor informado. Nos investimentos, prefira o saldo bruto, antes do imposto.</p>
      ${ORDEM_GRUPOS.map(g => {
        const itens = st.prefs.patrimonio.itens.filter(i => i.grupo === g && !vencidoEm(i, m));
        if (!itens.length) return '';
        return `<h3 class="sub-sec">${GRUPOS[g].nome}</h3><div class="orc-form">${itens.map(i => {
          const l = porId.get(i.id);
          const ultimo = l && l.mesRef !== m ? `${moeda(l.valor)} em ${mesCurtoPat(l.mesRef)}` : '';
          return `<label class="orc-campo">
            <span class="orc-campo-nome">${esc(i.nome)}${g === 'investimento' && i.ref ? ` <span class="etq etq-cinza">${REFERENCIAS[i.ref].toLowerCase()}</span>` : ''}${ultimo ? `<span class="orc-media">último ${ultimo}</span>` : ''}</span>
            <span class="orc-campo-in"><span class="valor-rs" aria-hidden="true">R$</span><input data-pat-id="${esc(i.id)}" inputmode="decimal" autocomplete="off" placeholder="${l ? esc(formatarValorCampo(l.valor)) : '—'}" value="${esc(campo(i))}" aria-label="Valor de ${esc(i.nome)} em ${esc(nomeMes(m))}"></span>
          </label>`;
        }).join('')}</div>`;
      }).join('')}
      <p class="erro-campo" id="patSaldosErro" role="alert" hidden></p>
      <div class="orc-acoes">
        <button class="btn btn-prim" data-acao="pat-salvar-saldos">Salvar saldos de ${esc(nomeMesSo(m))}</button>
        <button class="btn" data-acao="pat-cancelar">Cancelar</button>
      </div>
    </section>`;
}

function rascunhoPatAtual() {
  const r = {};
  document.querySelectorAll('[data-pat-id]').forEach(i => { r[i.dataset.patId] = i.value; });
  return r;
}

// diálogo de item
let patCtx = null;

function preencherClassesPat(grupo, atual) {
  $('#patInvWrap').hidden = grupo !== 'investimento';
  const sel = $('#formPat').classe;
  sel.innerHTML = CLASSES[grupo].map(c => `<option ${c === atual ? 'selected' : ''}>${esc(c)}</option>`).join('');
  $('#patNumWrap').hidden = $('#patNegWrap').hidden = !(grupo === 'conta' && sel.value === CLASSE_CORRENTE);
  // com o mesmo nome da conta dos lançamentos, o app soma o movimento depois do saldo
  if (grupo === 'conta') { $('#formPat').nome.setAttribute('list', 'listaContasPat'); $('#listaContasPat').innerHTML = contasDinheiro().filter(c => !c.sem).map(c => `<option value="${esc(c.conta)}">`).join(''); }
  else $('#formPat').nome.removeAttribute('list');
  $('#patValorRot').textContent = `${grupo === 'divida' ? 'Quanto falta pagar' : 'Valor'} em ${nomeMes(st.mes)}`;
  $('#formPat').nome.placeholder = { investimento: 'Ex.: CDB Banco X, Tesouro Selic', conta: 'Ex.: Nubank, carteira', bem: 'Ex.: Apartamento, Carro', divida: 'Ex.: Financiamento do carro' }[grupo];
}

/** cc: aberto pela aba Conta Corrente, já com o tipo e a classe certos. */
function abrirPat(item = null, cc = false) {
  const f = $('#formPat');
  f.reset();
  patCtx = { item };
  $('#patErro').hidden = true;
  $('#patTitulo').textContent = cc ? (item ? 'Atualizar conta corrente' : 'Nova conta corrente') : item ? 'Editar item' : 'Novo item';
  f.classList.toggle('pat-cc', cc);
  $('#patExcluir').hidden = !item;
  const grupo = item?.grupo || (cc ? 'conta' : 'investimento');
  f.grupo.value = grupo;
  preencherClassesPat(grupo, item?.classe);
  f.nome.value = item?.nome || '';
  f.instituicao.value = item?.instituicao || '';
  f.liquidez.value = item ? item.liquidez || '' : liquidezPadrao(f.classe.value);
  f.inicio.value = item?.inicio || '';
  f.fim.value = item?.fim || '';
  f.aplicado.value = item?.aplicado ? formatarValorCampo(item.aplicado) : '';
  patCtx.liqManual = !!item?.liquidez;
  f.imposto.value = item?.imposto || impostoPadrao(f.classe.value, f.nome.value);
  patCtx.impManual = !!item?.imposto;
  f.indexador.value = item?.indexador || '';
  f.taxa.value = item?.indexador ? String(item.taxa).replace('.', ',') : '';
  f.ref.value = item ? item.ref || '' : 'bruto';
  {
    // quais resgates já estão somados no saldo de uma conta
    const cred = item ? st.prefs.patrimonio.itens.flatMap(i => (i.creditos || []).filter(c => c.de === item.id).map(c => ({ ...c, id: i.id }))) : [];
    $('#patAportes').innerHTML = (item?.aportes || []).map(a => {
      const k = cred.findIndex(c => c.id === a.paraId && c.data === a.data && Math.abs(c.valor + a.valor) < 0.005);
      return linhaAporte(a, k >= 0 && !!cred.splice(k, 1));
    }).join('');
  }
  ajustarFormInv();
  const v = item ? ultimoValor(item, st.mes) : null;
  f.valor.value = v ? formatarValorCampo(Math.abs(v.valor)) : '';
  f.negativo.checked = v?.valor < 0;
  f.agencia.value = item?.agencia || ''; f.numero.value = item?.numero || '';
  $('#patExtrato').hidden = !(cc && item);
  // num item novo, o valor do mês acompanha o valor aplicado até a pessoa mexer nele
  patCtx.valorManual = !!item;
  // dia do saldo informado: separa o aporte que ele já inclui do que ainda falta somar
  patCtx.mesSaldo = v?.mesRef || ''; patCtx.diaSaldo = v ? item.dias?.[v.mesRef] || '' : ''; patCtx.base = null;
  somarAportes(false);
  $('#patHist').hidden = !item;
  if (item) {
    const hist = Object.entries(item.valores).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
    $('#patHist').innerHTML = hist.length ? `Últimos valores: ${hist.map(([k, x]) => `${mesCurtoPat(k)} ${moeda(x)}`).join(' · ')}` : '';
  }
  $('#dlgPat').showModal();
  if (!item) f.nome.focus(); else if (cc) { f.valor.focus(); f.valor.select(); }
}

/** Uma linha de aporte ou resgate no formulário. */
const linhaAporte = (a = null, creditado = false) => `<div class="aporte" ${creditado ? 'data-creditado="1"' : ''} ${a ? `data-salvo="1" data-somado="${esc(a.somado || '')}"` : ''}>
  <select data-ap="tipo" aria-label="Aporte ou resgate"><option value="1">Aporte</option><option value="-1" ${a?.valor < 0 ? 'selected' : ''}>Resgate</option></select>
  <input data-ap="data" type="date" aria-label="Data" value="${esc(a?.data || '')}" max="${hojeISO()}">
  <input data-ap="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor em reais" value="${a ? esc(formatarValorCampo(Math.abs(a.valor))) : ''}">
  <button type="button" class="btn-icone" data-ap="tirar" aria-label="Tirar esta linha">×</button>
  <label class="aporte-soma" hidden><input type="checkbox" data-ap="somar"> <span></span></label>
  <div class="aporte-conta" hidden>
    <label class="campo"><span>Para qual conta foi?</span><select data-ap="conta">${opcoesContaResgate(a)}</select></label>
    <input data-ap="nova" maxlength="60" autocomplete="off" placeholder="Nome da conta nova" aria-label="Nome da conta nova" hidden>
    <label class="aporte-soma" hidden><input type="checkbox" data-ap="somarConta" ${creditado ? 'checked' : ''}> <span></span></label>
  </div></div>`;
/** Contas que podem receber dinheiro: as correntes primeiro. */
const contasDestino = () => st.prefs.patrimonio.itens.filter(i => i.grupo === 'conta').sort((a, b) => ehContaCorrente(b) - ehContaCorrente(a) || a.nome.localeCompare(b.nome, 'pt-BR'));
function opcoesContaResgate(a) {
  const cs = contasDestino(), op = (v, t, sel) => `<option value="${esc(v)}" ${sel ? 'selected' : ''}>${esc(t)}</option>`;
  return op('', a ? 'Não informada' : 'Escolha a conta', !a?.paraId) + cs.map(c => op(c.id, c.nome, c.id === a?.paraId)).join('')
    + (a?.paraId && !cs.some(c => c.id === a.paraId) ? op(a.paraId, `${a.para || 'Conta'} (excluída)`, true) : '')
    + op('__nova', '＋ Cadastrar outra conta') + (a ? '' : op('__nao', 'Não foi para uma conta minha'));
}
/** Resgates do formulário com a conta de destino: [{ data, valor, paraId, nova, somar }]. */
function lerResgates() {
  return [...document.querySelectorAll('#patAportes .aporte')].map(el => {
    const c = n => el.querySelector(`[data-ap=${n}]`), v = parseValorBR(c('valor').value), data = c('data').value, conta = c('conta').value;
    return { el, c, data, valor: v > 0 ? arred(v) : 0, conta, nova: conta === '__nova' ? c('nova').value.trim() : '', somar: c('somarConta').checked, resgate: c('tipo').value === '-1' };
  });
}
/** Mostra a conta de cada resgate e como fica o saldo dela, antes de gravar. */
function atualizarResgates() {
  const nota = $('#patContaDest'), inv = $('#formPat').grupo.value === 'investimento', itens = st.prefs.patrimonio.itens;
  nota.hidden = true;
  const rs = lerResgates();
  for (const r of rs) {
    const bloco = r.el.querySelector('.aporte-conta'), rot = r.c('somarConta').closest('label'), conta = itens.find(i => i.id === r.conta), pronto = r.valor > 0 && r.data && r.data <= hojeISO();
    bloco.hidden = !r.resgate;
    r.c('nova').hidden = r.conta !== '__nova';
    rot.hidden = !(r.resgate && conta && pronto);
    if (rot.hidden) { if (r.resgate && !pronto && r.el.dataset.creditado) continue; r.c('somarConta').checked = false; continue; }
    const s = saldoDestino(conta, r.valor, r.data, hojeISO());
    if (!r.el.dataset.contaEscolhida) r.c('somarConta').checked = r.el.dataset.salvo && !r.el.dataset.contaMudou ? !!r.el.dataset.creditado : s.somar;
    const de = s.dia ? dataCurta(s.dia) : s.mesRef ? mesCurtoPat(s.mesRef) : '';
    rot.querySelector('span').textContent = r.c('somarConta').checked || !de ? `Somar ao saldo de ${conta.nome}` : `Somar ao saldo de ${conta.nome}: marque se o saldo de ${de} ainda não inclui este valor`;
  }
  if (!inv) return;
  const depois = ajustarResgates(itens, patCtx?.item?.id || '-', resgatesSomados(lerResgates()), hojeISO()), m = mesISO();
  const linhas = depois.map((d, k) => ({ d, a: valorNoMes(itens[k], m)?.valor || 0, b: valorNoMes(d, m)?.valor || 0 })).filter(x => x.d.grupo === 'conta' && x.a !== x.b)
    .map(x => `${x.d.nome}: ${moeda(x.a)} ${x.b > x.a ? '+' : '−'} ${moeda(Math.abs(arred(x.b - x.a)))} = ${moeda(x.b)}`);
  for (const r of rs) if (r.resgate && r.conta === '__nova' && r.valor) linhas.push(`${r.nova || 'Conta nova'}: começa com ${moeda(r.valor)}. Se ela já tinha dinheiro, atualize o saldo depois.`);
  nota.hidden = !linhas.length;
  nota.innerHTML = linhas.map(l => esc(semQuebra(l))).join('<br>');
}
const resgatesSomados = rs => rs.filter(r => r.resgate && r.somar && r.valor && r.data && !r.conta.startsWith('__')).map(r => ({ data: r.data, valor: r.valor, paraId: r.conta }));

/**
 * Saldo com os aportes e resgates: o app soma (ou desconta) os marcados e mostra a conta. base = saldo sem eles.
 * Um aporte novo já vem marcado quando é do dia do saldo ou de depois; antes disso o saldo do banco já o inclui.
 */
function lerLinhasAporte() {
  return [...document.querySelectorAll('#patAportes .aporte')].map(el => {
    const c = n => el.querySelector(`[data-ap=${n}]`), v = parseValorBR(c('valor').value), data = c('data').value;
    return { el, caixa: c('somar'), data, valor: v > 0 && data ? arred(v * Number(c('tipo').value)) : 0 };
  });
}
function somarAportes(mudou = true) {
  atualizarResgates();
  const f = $('#formPat'), x = patCtx, nota = $('#patConta');
  nota.hidden = true;
  if (!x || f.grupo.value !== 'investimento') return;
  const ls = lerLinhasAporte();
  for (const l of ls) {
    const rot = l.caixa.closest('label'), cabe = l.valor && l.data.slice(0, 7) <= st.mes && l.data <= hojeISO();
    rot.hidden = !cabe;
    if (!cabe) { l.caixa.checked = false; continue; }
    const depois = entraNoSaldo(l.data, x.diaSaldo, x.mesSaldo);
    // até a pessoa escolher, o app decide: linha nova pela data; linha já salva, como ficou salva
    if (!l.el.dataset.escolhido) l.caixa.checked = l.el.dataset.salvo ? !!l.el.dataset.somado && l.el.dataset.somado === x.mesSaldo : depois;
    const tipo = l.valor > 0 ? 'Somar ao saldo' : 'Descontar do saldo';
    rot.querySelector('span').textContent = l.caixa.checked ? tipo : `${tipo}: marque se o saldo ainda não inclui este ${l.valor > 0 ? 'aporte' : 'resgate'}`;
  }
  const marc = ls.filter(l => l.valor && l.caixa.checked), delta = arred(marc.reduce((s, l) => s + l.valor, 0));
  if (x.base === null) { const v = parseValorBR(f.valor.value); x.base = Number.isFinite(v) ? arred(v - delta) : null; mudou = false; }
  if (x.base === null) return;
  const total = arred(x.base + delta);
  if (mudou) { f.valor.value = formatarValorCampo(Math.max(0, total)); x.somou = true; }
  if (!marc.length) return;
  const ent = arred(marc.filter(l => l.valor > 0).reduce((s, l) => s + l.valor, 0)), sai = arred(ent - delta);
  nota.hidden = false;
  nota.classList.toggle('neg', total < 0);
  nota.textContent = total < 0 ? `O resgate de ${moeda(sai)} é maior que o saldo de ${moeda(arred(x.base + ent))}. Confira o valor.`
    : `Saldo ${moeda(x.base)}${ent ? ` + aporte ${moeda(ent)}` : ''}${sai ? ` − resgate ${moeda(sai)}` : ''} = ${moeda(total)}`;
  nota.textContent = nota.textContent.replace(/R\$\s/g, 'R$\u00a0'); // o R$ não se separa do número na quebra de linha
}
/** Mostra só o que faz sentido: a taxa depende do tipo; bruto e líquido são iguais sem imposto. */
function ajustarFormInv() {
  const f = $('#formPat'), inv = f.grupo.value === 'investimento', ix = f.indexador.value;
  $('#patNumWrap').hidden = $('#patNegWrap').hidden = !(f.grupo.value === 'conta' && f.classe.value === CLASSE_CORRENTE);
  $('#patTaxaWrap').hidden = !ix;
  $('#patTaxaRot').textContent = { cdi: '% do CDI', cdimais: 'CDI + (% ao ano)', selic: 'Selic + (% ao ano)', pre: '% ao ano', ipca: 'IPCA + (% ao ano)' }[ix] || 'Taxa';
  f.taxa.placeholder = { cdi: '110', cdimais: '1,5', selic: '0,05', pre: '13,5', ipca: '7,2' }[ix] || '';
  $('#patRefWrap').hidden = !inv || !['regressivo', 'r5'].includes(f.imposto.value);
}
/** Lê os aportes do formulário. Linhas vazias são ignoradas; erro: { erro, campo }. */
function lerAportes(inicio) {
  const out = []; let soma = 0;
  for (const l of document.querySelectorAll('#patAportes .aporte')) {
    const c = n => l.querySelector(`[data-ap=${n}]`), data = c('data').value, txt = c('valor').value.trim();
    if (!data && !txt) continue;
    const v = parseValorBR(txt);
    if (!(v > 0)) return { erro: 'Informe o valor do aporte ou resgate, como 1.000,00.', campo: c('valor') };
    if (!data) return { erro: 'Informe a data do aporte ou resgate.', campo: c('data') };
    if (data > hojeISO()) return { erro: 'O aporte ou resgate não pode ter data futura.', campo: c('data') };
    if (inicio && data < inicio) return { erro: `O aporte ou resgate não pode ser antes do início (${dataBR(inicio)}).`, campo: c('data') };
    const valor = arred(v * Number(c('tipo').value)), marcado = c('somar').checked;
    const conta = valor < 0 ? c('conta').value : '', nova = conta === '__nova' ? c('nova').value.trim() : '';
    if (valor < 0 && !conta && !l.dataset.salvo) return { erro: 'Escolha para qual conta foi o resgate.', campo: c('conta') };
    if (conta === '__nova' && !nova) return { erro: 'Dê um nome à conta que recebeu o resgate.', campo: c('nova') };
    if (nova && contasDestino().some(i => semAcento(i.nome) === semAcento(nova))) return { erro: `"${nova}" já existe. Escolha na lista.`, campo: c('nova') };
    if (marcado) soma += valor;
    out.push({ data, valor, marcado, antes: l.dataset.somado || '', conta, nova, somarConta: c('somarConta').checked, paraAntes: l.querySelector('[data-ap=conta]').selectedOptions[0]?.textContent.replace(/ \(excluída\)$/, '') });
  }
  return { lista: out.sort((a, b) => a.data.localeCompare(b.data)), soma: arred(soma) };
}

async function salvarPat(e) {
  e.preventDefault();
  const f = $('#formPat');
  const err = $('#patErro');
  const nome = f.nome.value.trim();
  const lido = parseValorBR(f.valor.value), corrente = f.grupo.value === 'conta' && f.classe.value === CLASSE_CORRENTE;
  const v = corrente && f.negativo.checked ? -Math.abs(lido) : lido;
  if (!nome) { err.textContent = 'Dê um nome ao item.'; err.hidden = false; f.nome.focus(); return; }
  if (!Number.isFinite(v) || (v < 0 && !corrente)) { err.textContent = 'Informe o valor, como 15.000,00 (pode ser 0).'; err.hidden = false; f.valor.focus(); return; }
  const inv = f.grupo.value === 'investimento';
  if (inv && f.inicio.value && f.fim.value && f.fim.value < f.inicio.value) { err.textContent = 'O vencimento não pode ser antes da data de início.'; err.hidden = false; f.fim.focus(); return; }
  const aplicado = inv && f.aplicado.value.trim() ? parseValorBR(f.aplicado.value) : 0;
  if (!Number.isFinite(aplicado) || aplicado < 0) { err.textContent = 'Informe o valor inicial investido, como 10.000,00, ou deixe em branco.'; err.hidden = false; f.aplicado.focus(); return; }
  const falhou = (msg, campo) => { err.textContent = msg; err.hidden = false; campo.focus(); };
  const ap = inv ? lerAportes(f.inicio.value) : { lista: [] };
  if (inv && patCtx?.somou && arred(patCtx.base + ap.soma) < 0) { falhou('O resgate é maior que o saldo. Confira o valor.', f.valor); return; }
  if (ap.erro) { falhou(ap.erro, ap.campo); return; }
  if (ap.lista.length && !(aplicado > 0 && f.inicio.value)) { falhou('Para usar aportes e resgates, informe também o valor inicial e a data de início.', aplicado > 0 ? f.inicio : f.aplicado); return; }
  const indexador = inv ? f.indexador.value : '', taxa = indexador ? lerTaxa(f.taxa.value || 'x') : 0;
  if (Number.isNaN(taxa)) { falhou('Informe a taxa contratada, como 110 ou 13,5.', f.taxa); return; }
  if (['cdimais', 'selic'].includes(indexador) && taxa > 30) { falhou('Essa taxa é alta demais para somar ao CDI ou à Selic. Se for 110% do CDI, escolha "Pós-fixado: % do CDI".', f.taxa); return; }
  const base = patCtx?.item || { id: gerarId(), valores: {} };
  // o investimento cujo saldo não foi mexido continua com o último informado: repetir o valor antigo como se fosse de hoje distorceria a rentabilidade
  const antes = patCtx?.item && inv ? ultimoValor(patCtx.item, st.mes) : null;
  const mesmoSaldo = antes && antes.valor === arred(v);
  // resgates: cadastra as contas novas e anota o destino de cada um
  const novas = [];
  for (const a of ap.lista) {
    if (!a.conta || a.conta === '__nao') continue;
    if (a.nova) {
      let c = novas.find(x => semAcento(x.nome) === semAcento(a.nova));
      if (!c) novas.push(c = { id: gerarId(), nome: a.nova, grupo: 'conta', classe: CLASSE_CORRENTE, instituicao: '', liquidez: '', inicio: '', fim: '', aplicado: 0, agencia: '', numero: '', valores: { [a.data.slice(0, 7)]: 0 }, dias: {} });
      a.conta = c.id; a.somarConta = true; a.para = c.nome;
    } else a.para = a.paraAntes;
    a.paraId = a.conta;
  }
  const extras = inv ? { imposto: patCtx?.impManual ? f.imposto.value : '', indexador, taxa, aportes: ap.lista, ref: $('#patRefWrap').hidden ? base.ref || '' : f.ref.value }
    : corrente ? { agencia: numeroConta(f.agencia.value), numero: numeroConta(f.numero.value) } : {};
  // saldo calculado pelo app: vale no dia do aporte mais novo (ou no do saldo, se for depois), não no dia em que foi digitado
  const auto = inv && !!patCtx?.somou, somados = ap.lista.filter(a => a.marcado);
  const diaAuto = patCtx?.digitou ? hojeISO() : [antes ? diaDoSaldo(patCtx.item, antes.mesRef, hojeISO()) : '', ...somados.map(a => a.data)].sort().at(-1) || hojeISO();
  const definir = (i, m, val) => {
    const n = mesmoSaldo ? i : definirValor(i, m, val, auto && diaAuto.startsWith(m) ? diaAuto : hojeISO());
    if (inv) n.aportes = ap.lista.map(a => { const s = a.marcado && auto ? m : mesmoSaldo ? a.antes : ''; return { data: a.data, valor: a.valor, ...(s ? { somado: s } : {}), ...destinoResgate(a) }; });
    return n;
  };
  const item = definir({ ...base, ...extras, nome, grupo: f.grupo.value, classe: f.classe.value, instituicao: f.instituicao.value.trim(),
    liquidez: inv ? f.liquidez.value : '', inicio: inv ? f.inicio.value : '', fim: inv ? f.fim.value : '', aplicado: arred(aplicado) }, st.mes, v);
  // vencimento corrigido para o futuro: volta para a lista, sem o valor final
  const voltou = item.final && !(item.fim && item.fim < hojeISO()) ? item.final : null;
  if (voltou) delete item.final;
  let itens = patCtx?.item ? st.prefs.patrimonio.itens.map(i => (i.id === item.id ? item : i)) : [...st.prefs.patrimonio.itens, item];
  if (inv) itens = ajustarResgates([...itens, ...novas], item.id, ap.lista.filter(a => a.paraId && a.somarConta).map(a => ({ data: a.data, valor: -a.valor, paraId: a.paraId })), hojeISO());
  $('#dlgPat').close();
  await salvarPatrimonio(itens, voltou?.para ? `"${nome}" voltou para a lista. Confira o saldo de ${voltou.para}, que tinha recebido o dinheiro.` : patCtx?.item ? 'Item atualizado' : f.classList.contains('pat-cc') ? `"${nome}" adicionada aqui e no Patrimônio` : `"${nome}" adicionado ao patrimônio`);
  avisarVencidos();
}

async function excluirPat(item = patCtx?.item) {
  if (!item) return;
  if (!confirmar(`Excluir "${item.nome}" e todo o histórico de valores? Se você vendeu ou quitou, prefira informar valor 0 neste mês: o histórico dos meses anteriores fica preservado.`)) return;
  $('#dlgPat').close();
  await salvarPatrimonio(st.prefs.patrimonio.itens.filter(i => i.id !== item.id), 'Item excluído');
}

// ------------------------------------------------------------ investimentos vencidos

const LS_VENC = 'fin:vencidos:v1';
const adiados = () => { try { return JSON.parse(localStorage.getItem(LS_VENC) || '{}') || {}; } catch { return {}; } };
let vencCtx = null; // { id, modo: 'aviso' | 'ficha' }
const itemPat = id => st.prefs.patrimonio.itens.find(i => i.id === id);
const semQuebra = t => t.replace(/R\$\s/g, 'R$\u00a0');

/** Investimento que venceu e ainda tem saldo: pergunta quanto rendeu e para onde foi. Um por vez; "Lembrar depois" volta no dia seguinte. */
function avisarVencidos() {
  if (st.estado !== 'ok' || !lerInicio().visto || st.patEditando || document.querySelector('dialog[open]')) return;
  if (document.activeElement?.matches?.('input,select,textarea')) return;
  const ad = adiados(), x = arquivados(st.prefs.patrimonio.itens, mesISO()).filter(a => a.pendente && ad[a.item.id] !== hojeISO()).at(-1);
  if (x) abrirVencido(x.item.id);
}
function adiarVencido() {
  const vivos = new Set(st.prefs.patrimonio.itens.map(i => i.id));
  const ad = Object.fromEntries(Object.entries({ ...adiados(), [vencCtx.id]: hojeISO() }).filter(([k]) => vivos.has(k)));
  try { localStorage.setItem(LS_VENC, JSON.stringify(ad)); } catch { /* ignora */ }
}
const cabVenc = t => `<div class="sheet-cab"><h2 id="vcTitulo">${t}</h2><button type="button" class="btn-icone" data-vc="fechar" aria-label="Fechar">×</button></div>`;

function abrirVencido(id) {
  const x = arquivados(st.prefs.patrimonio.itens, mesISO()).find(a => a.item.id === id);
  if (!x) return;
  vencCtx = { id, modo: 'aviso' };
  const itens = st.prefs.patrimonio.itens, hoje = hojeISO();
  const contas = contasDestino();
  const invs = itens.filter(i => i.grupo === 'investimento' && !vencidoEm(i, mesISO())).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const op = (v, nome, sub, ic = '') => `<label class="vc-op"><i ${ic} aria-hidden="true"></i><span><b>${esc(nome)}</b><small>${sub}</small></span><input type="radio" name="destino" value="${esc(v)}"></label>`;
  $('#formVenc').innerHTML = `${cabVenc('Seu investimento venceu')}
    <p class="texto"><b>${esc(x.item.nome)}</b> venceu em ${dataBR(x.item.fim)}.${x.ultimo ? ` Último saldo: <b>${semQuebra(moeda(x.ultimo.valor))}</b> em ${esc(nomeMes(x.ultimo.mesRef))}.` : ''}</p>
    <label class="campo campo-valor"><span>Quanto você recebeu?</span><div class="valor-wrap"><span class="valor-rs">R$</span><input name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00"></div></label>
    <fieldset class="vc-ops"><legend>Para onde foi o dinheiro?</legend>
      ${contas.map(i => { const s = saldoDestino(i, 0, x.item.fim, hoje), k = corConta(i);
        return op(i.id, i.nome, s.mesRef ? `${moeda(s.saldo)} · saldo de ${s.dia ? dataCurta(s.dia) : mesCurtoPat(s.mesRef)}` : 'sem saldo informado', k.fundo ? `style="background:${k.fundo}"` : `class="cc-${k.cls}"`); }).join('')}
      ${op('__conta', 'Outra conta', 'cadastrar agora')}
      ${op('__inv', 'Reapliquei em outro investimento', invs.length ? 'novo ou um que já existe' : 'cadastrar agora')}
    </fieldset>
    <label class="campo" id="vcInvWrap" hidden><span>Qual investimento?</span><select name="inv"><option value="">Cadastrar um novo</option>${invs.map(i => `<option value="${esc(i.id)}">${esc(i.nome)}</option>`).join('')}</select></label>
    <label class="campo" id="vcNomeWrap" hidden><span id="vcNomeRot">Nome da conta</span><input name="nome" maxlength="60" autocomplete="off"></label>
    <label class="aporte-soma vc-soma" id="vcSomaWrap" hidden><input type="checkbox" name="somar"> <span></span></label>
    <p class="pat-conta" id="vcConta" aria-live="polite" hidden></p>
    <p class="erro-campo" id="vcErro" role="alert" hidden></p>
    <button type="submit" class="btn btn-prim vc-ok">Confirmar</button>
    <p class="vc-pe"><button type="button" class="link" data-vc="depois">Lembrar depois</button></p>`;
  const d = $('#dlgVenc');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}

/** Destino escolhido no aviso: { tipo, item?, nome } ou null. */
function destinoVenc() {
  const f = $('#formVenc'), v = f.destino?.value || '';
  if (!v) return null;
  if (v === '__conta') return { tipo: 'conta', nome: f.nome.value.trim() };
  if (v === '__inv') return f.inv.value ? { tipo: 'item', item: itemPat(f.inv.value) } : { tipo: 'investimento', nome: f.nome.value.trim() };
  return { tipo: 'item', item: itemPat(v) };
}
/** Mostra a conta antes de gravar. novoDestino: volta a marca de somar para a sugestão do app. */
function atualizarVenc(novoDestino = false) {
  const f = $('#formVenc'), d = destinoVenc(), x = itemPat(vencCtx.id), valor = parseValorBR(f.valor.value), tem = valor > 0, nota = $('#vcConta'), rot = $('#vcSomaWrap');
  $('#vcErro').hidden = true;
  $('#vcInvWrap').hidden = f.destino?.value !== '__inv';
  $('#vcNomeWrap').hidden = !d || d.tipo === 'item';
  $('#vcNomeRot').textContent = d?.tipo === 'investimento' ? 'Nome do investimento' : 'Nome da conta';
  f.nome.placeholder = d?.tipo === 'investimento' ? 'Ex.: CDB Banco X 2028' : 'Ex.: Conta do dia a dia';
  f.querySelector('.vc-ok').classList.toggle('vc-falta', !d || !(valor >= 0));
  rot.hidden = nota.hidden = true;
  if (!d) return;
  if (d.tipo !== 'item') {
    if (tem) { nota.hidden = false; nota.textContent = semQuebra(d.tipo === 'conta' ? `A conta começa com ${moeda(valor)}. Se ela já tinha dinheiro, atualize o saldo depois.` : `O investimento começa com ${moeda(valor)}, em ${dataBR(x.fim)}.`); }
    return;
  }
  const s = saldoDestino(d.item, tem ? arred(valor) : 0, x.fim, hojeISO()), nome = d.item.nome;
  if (novoDestino) f.somar.checked = s.somar;
  if (s.trava) f.somar.checked = false;
  rot.hidden = !!s.trava;
  const de = s.dia ? dataCurta(s.dia) : s.mesRef ? mesCurtoPat(s.mesRef) : '';
  rot.querySelector('span').textContent = f.somar.checked || !de ? 'Somar ao saldo' : `Somar ao saldo: marque se o saldo de ${de} ainda não inclui este valor`;
  if (!tem) return;
  nota.hidden = false;
  nota.textContent = semQuebra(s.trava === 'semInicio' ? `Fica anotado só o destino. Para o app somar, informe antes o valor inicial e a data de início de ${nome}.`
    : s.trava === 'comecou' ? `${nome} começou em ${dataBR(d.item.inicio)} e já conta com o valor inicial dele. O saldo não muda.`
    : s.trava === 'registrado' ? `Este aporte já está registrado em ${nome}. O saldo não muda.`
    : f.somar.checked ? `Saldo ${moeda(s.saldo)} + ${moeda(valor)} = ${moeda(arred(s.saldo + valor))}` : `O saldo de ${nome} não muda: ${moeda(s.saldo)}`);
}

async function salvarVenc(e) {
  e.preventDefault();
  const f = $('#formVenc'), falha = (m, c) => { $('#vcErro').textContent = m; $('#vcErro').hidden = false; c?.focus(); };
  const x = itemPat(vencCtx.id), itens = st.prefs.patrimonio.itens;
  if (!x) { $('#dlgVenc').close(); return; }
  const valor = parseValorBR(f.valor.value);
  if (!(valor >= 0)) { falha('Informe quanto você recebeu, como 10.500,00.', f.valor); return; }
  if (vencCtx.modo === 'ficha') {
    $('#dlgVenc').close();
    await salvarPatrimonio(itens.map(i => (i.id === x.id ? { ...i, final: { para: '', paraId: '', ...i.final, valor: arred(valor) } } : i)), `Valor final de "${x.nome}" salvo`);
    return;
  }
  const d = destinoVenc();
  if (!d || (d.tipo === 'item' && !d.item)) { falha('Escolha para onde foi o dinheiro.', f.querySelector('[name=destino]')); return; }
  if (d.tipo !== 'item') {
    if (!d.nome) { falha(d.tipo === 'conta' ? 'Dê um nome à conta.' : 'Dê um nome ao investimento.', f.nome); return; }
    const g = d.tipo === 'conta' ? 'conta' : 'investimento';
    if (itens.some(i => i.id !== x.id && i.grupo === g && !vencidoEm(i, mesISO()) && semAcento(i.nome) === semAcento(d.nome))) { falha(`"${d.nome}" já existe. Escolha na lista.`, f.nome); return; }
  }
  const id = d.tipo === 'item' ? d.item.id : gerarId(), nome = d.tipo === 'item' ? d.item.nome : d.nome;
  const novos = encerrarVencido(itens, x.id, valor, d.tipo === 'item' ? { tipo: 'item', id, somar: f.somar.checked } : { tipo: d.tipo, nome, id });
  $('#dlgVenc').close();
  await salvarPatrimonio(novos, `"${x.nome}" foi para o histórico. Destino: ${nome}`);
  // investimento novo: abre para completar vencimento e taxa; os outros avisos vêm depois
  if (d.tipo === 'investimento') abrirPat(itemPat(id)); else avisarVencidos();
}

/** Ficha de um investimento vencido: só consulta, com o valor final. */
function abrirFichaVencido(id) {
  const x = arquivados(st.prefs.patrimonio.itens, '9999-12').find(a => a.item.id === id);
  if (!x) return;
  vencCtx = { id, modo: 'ficha' };
  const i = x.item, l = (a, b) => (b ? `<div><dt>${a}</dt><dd>${b}</dd></div>` : '');
  $('#formVenc').innerHTML = `${cabVenc(esc(i.nome))}
    <p class="vc-arq"><span class="etq etq-cinza">arquivado</span> só para consulta, não soma nos totais</p>
    <dl class="cc-lido">${l('Banco e classe', esc([i.instituicao, i.classe].filter(Boolean).join(' · ')))}${l('Início', i.inicio && dataBR(i.inicio))}${l('Vencimento', dataBR(i.fim))}
      ${l(i.aportes?.some(a => a.valor > 0) ? 'Investido, com aportes' : 'Valor investido', x.aplicado ? moeda(x.aplicado) : '')}${l(x.ultimo ? `Último saldo (${mesCurtoPat(x.ultimo.mesRef)})` : '', x.ultimo && moeda(x.ultimo.valor))}${l('Foi para', esc(x.final?.para || ''))}</dl>
    ${x.pendente ? `<button type="button" class="btn btn-prim vc-ok" data-vc="informar">Informar valor recebido e destino</button>`
    : `<label class="campo campo-valor"><span>Valor final recebido</span><div class="valor-wrap"><span class="valor-rs">R$</span><input name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${x.final ? esc(formatarValorCampo(x.final.valor)) : ''}"></div></label>
      <div id="vcGanho" aria-live="polite"></div>
      <p class="erro-campo" id="vcErro" role="alert" hidden></p>
      <button type="submit" class="btn btn-prim vc-ok">Salvar valor final</button>`}
    <p class="vc-pe vc-pe2"><button type="button" class="link" data-vc="corrigir">Corrigir o vencimento</button><button type="button" class="link" data-vc="excluir">Excluir</button></p>`;
  if (!x.pendente) mostrarGanhoVenc();
  const d = $('#dlgVenc');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
function tempoEntre(a, b) {
  const dias = diasEntre(a, b), meses = Math.round(dias / 30.44);
  if (meses < 1) return dias === 1 ? '1 dia' : `${numero(dias)} dias`;
  const an = Math.floor(meses / 12), me = meses % 12, p = (n, s, pl) => (n ? `${n} ${n === 1 ? s : pl}` : '');
  return [p(an, 'ano', 'anos'), p(me, 'mês', 'meses')].filter(Boolean).join(' e ');
}
function mostrarGanhoVenc() {
  const i = itemPat(vencCtx.id), valor = parseValorBR($('#formVenc').valor.value), g = ganhoFinal(i, valor), mudou = i.final?.para && Number.isFinite(valor) && Math.abs(valor - i.final.valor) >= 0.005;
  $('#vcGanho').innerHTML = `${g.ganho === null ? `<p class="nota">${g.aplicado ? 'O que caiu na conta, já sem o imposto. O app calcula o ganho.' : 'O que caiu na conta, já sem o imposto. Sem o valor inicial, o app não calcula o ganho.'}</p>`
    : `<div class="alerta alerta-${g.ganho < 0 ? 'crit' : 'ok'}"><span>${g.ganho < 0 ? 'Perda' : 'Ganho'} de <b>${semQuebra(moedaSinal(g.ganho))}</b> (${g.ganho > 0 ? '+' : ''}${numero(g.pct * 100, 1)}%)${i.inicio ? ` em ${tempoEntre(i.inicio, i.fim)}` : ''}.</span></div>`}
    ${mudou ? `<p class="nota">Muda só o histórico. Se precisar, corrija também o saldo de ${esc(i.final.para)}.</p>` : ''}`;
}
function ligarVencidos() {
  const d = $('#dlgVenc'), f = $('#formVenc');
  f.addEventListener('submit', salvarVenc);
  f.addEventListener('input', () => { if (vencCtx.modo === 'ficha') mostrarGanhoVenc(); else atualizarVenc(); });
  f.addEventListener('change', e => { if (vencCtx.modo === 'aviso' && ['destino', 'inv'].includes(e.target.name)) { atualizarVenc(true); if (!$('#vcNomeWrap').hidden) f.nome.focus(); } });
  const depois = () => { const aviso = vencCtx.modo === 'aviso'; if (aviso) adiarVencido(); d.close(); if (aviso) avisarVencidos(); };
  d.addEventListener('cancel', e => { e.preventDefault(); depois(); });
  f.addEventListener('click', e => {
    const o = e.target.closest('[data-vc]')?.dataset.vc;
    if (!o) return;
    const item = itemPat(vencCtx.id);
    if (o === 'informar') { abrirVencido(item.id); return; }
    if (o === 'fechar' || o === 'depois') { depois(); return; }
    d.close();
    if (o === 'excluir') excluirPat(item);
    if (o === 'corrigir') { abrirPat(item); $('#formPat').fim.focus(); }
  });
}

/** Avisos no topo do Patrimônio: o que falta informar e o que venceu no mês. */
function avisosVencidosHTML(arq, m) {
  const pend = arq.filter(x => x.pendente), doMes = arq.filter(x => x.final?.para && x.item.fim.startsWith(m));
  return pend.map(x => `<div class="alerta alerta-lim"><span><b>${esc(x.item.nome)}</b> venceu em ${dataBR(x.item.fim)} e não soma mais aqui. <button class="link" data-acao="venc-informar" data-id="${esc(x.item.id)}">Informar quanto recebeu e para onde foi</button></span></div>`).join('')
    + doMes.map(x => `<div class="alerta alerta-neutro"><span><b>${esc(x.item.nome)}</b> venceu e foi para o histórico. Recebido: <b>${semQuebra(moeda(x.final.valor))}</b>. Destino: <b>${esc(x.final.para)}</b>.</span></div>`).join('');
}
function historicoInvHTML(arq) {
  if (!arq.length) return '';
  const com = arq.filter(x => x.final), g = com.filter(x => x.ganho !== null), soma = (l, f) => arred(l.reduce((s, x) => s + f(x), 0)), ganho = soma(g, x => x.ganho);
  return `<section class="card pat-lista pat-hist" id="patHistorico">
      <div class="sec-linha"><h2 class="sec">Histórico de investimentos</h2><span class="nota" style="margin:0">${numero(arq.length)} ${arq.length === 1 ? 'vencido' : 'vencidos'}</span></div>
      <p class="nota" style="margin-top:0">Já venceram e não somam em nenhum total. Toque para consultar.</p>
      ${com.length ? `<div class="vc-res"><div>Recebido<b>${moeda(soma(com, x => x.final.valor))}</b></div>${g.length ? `<div>Ganho<b class="${clsValor(ganho)}">${moedaSinal(ganho)}</b></div>` : ''}</div>` : ''}
      ${arq.map(x => `<button class="item" data-acao="venc-ver" data-id="${esc(x.item.id)}">
        <span class="item-ic" aria-hidden="true">${esc(x.item.classe.slice(0, 2))}</span>
        <span class="item-meio"><span class="item-tit" style="display:block">${esc(x.item.nome)}</span>
          <span class="item-sub" style="display:block">venceu ${dataBR(x.item.fim)}</span>
          ${x.final ? (x.final.para ? `<span class="item-sub" style="display:block">foi para ${esc(x.final.para)}</span>` : '') : '<span class="item-sub" style="display:block"><span class="etq etq-amb">falta o valor final</span></span>'}</span>
        <span class="item-val">${x.final ? `${moeda(x.final.valor)}${x.ganho === null ? '' : `<span class="pat-ganho ${clsValor(x.ganho)}">${moedaSinal(x.ganho).replace(/R\$\s*/, '')} (${x.ganho > 0 ? '+' : ''}${numero(x.pct * 100, 1)}%)</span>`}` : `—${x.ultimo ? `<span class="pat-ganho pat-am">último ${moeda(x.ultimo.valor)}</span>` : ''}`}</span>
      </button>`).join('')}
    </section>`;
}

// ------------------------------------------------------------ formulário

let formCtx = null;

/** Categoria inicial de um lançamento novo sem descrição. */
const categoriaPadrao = tipo => tipo === 'entrada' ? (st.prefs.categoriasEntrada[0] || 'Outros') : 'Outros';

/** Entrada na conta de um cartão é estorno: as categorias são as de saída, para abater do lugar certo. */
function tipoCategoria() {
  const f = $('#formTx'), conta = f.tipo.value === 'entrada' ? contaDoForm() : '';
  return conta && cartaoPorChave(chaveCartao(conta)) ? 'saida' : f.tipo.value;
}

function preencherCategorias(sel, atual, tipo = 'saida') {
  const cats = categoriasDoTipo(st.prefs, tipo);
  if (atual && !cats.includes(atual)) cats.push(atual);
  sel.innerHTML = cats.map(c => `<option ${c === atual ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

// forma de pagamento: a última usada vira a sugestão do próximo lançamento
const LS_PAG = 'fin:pagamento:v1';
const PAG_CURTO = { credito: 'Crédito', dinheiro: 'Dinheiro' };
function ultimoPagamento() { try { return localStorage.getItem(LS_PAG) || 'dinheiro'; } catch { return 'dinheiro'; } }
function marcarPagamento(v) {
  $('#formTx').querySelectorAll('input[name=pagamento]').forEach(x => { x.checked = x.value === v; });
  atualizarPagamento();
}
/** Saída no crédito pede o cartão (no lugar do campo Conta); dinheiro e entrada ficam com a conta opcional. */
function atualizarPagamento() {
  const f = $('#formTx');
  const saida = f.tipo.value === 'saida', cred = saida && f.pagamento.value === 'credito';
  $('#pagWrap').hidden = !saida;
  $('#cartaoWrap').hidden = !cred;
  $('#contaWrap').hidden = cred || !saida;
  $('#contaEntWrap').hidden = saida;
}
// entrada: a conta vem das contas do filtro Dinheiro , com "Sem conta informada" e "+ Adicionar conta"
const LS_CONTA_ENT = 'fin:contaEntrada:v1';
function ultimaContaEntrada() { try { return localStorage.getItem(LS_CONTA_ENT) || ''; } catch { return ''; } }
/** Preenche a lista de contas da entrada e escolhe a conta (pelo texto; '' = sem conta). */
function preencherContaEntForm(conta) {
  const sel = $('#formTx').contaEnt, k = chaveConta(conta);
  const cs = contasDinheiro().filter(c => !c.sem);
  const atual = String(conta || '').trim();
  const extra = k !== 'sem' && !cs.some(c => c.k === k) ? [{ k, conta: atual, nome: atual }] : [];
  sel.innerHTML = [...cs, ...extra].map(c => `<option value="${esc(c.conta)}" ${c.k === k ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')
    + `<option value="" ${k === 'sem' ? 'selected' : ''}>Sem conta informada</option><option value="__nova">＋ Adicionar conta…</option>`;
  sel.dataset.ant = sel.value;
}
function preencherCartaoForm(k) {
  const sel = $('#formTx').cartao;
  sel.innerHTML = opcoesCartao(k);
  sel.dataset.ant = sel.value;
}
/** Conta que vai no lançamento: no crédito, a do cartão escolhido. */
function contaDoForm() {
  const f = $('#formTx');
  if (f.tipo.value === 'saida' && f.pagamento.value === 'credito') return cartaoPorChave(f.cartao.value)?.conta || '';
  if (f.tipo.value === 'entrada') return f.contaEnt.value === '__nova' ? '' : f.contaEnt.value.trim();
  return f.conta.value.trim();
}

function abrirForm({ t = null, previaCap = null, captura = null, foto = null } = {}) {
  const f = $('#formTx');
  formCtx = { t, captura, foto, catManual: !!t || !!captura, pagManual: !!t };
  f.reset();
  $('#txErro').hidden = true;
  const base = t || previaCap || {};
  const tipo = t ? (t.valor > 0 ? 'entrada' : 'saida') : (previaCap?.tipo || 'saida');
  f.tipo.value = tipo;
  const v = t ? Math.abs(t.valor) : previaCap?.valor;
  f.valor.value = v ? formatarValorCampo(v) : '';
  f.descricao.value = base.descricao || '';
  f.data.value = base.data || (st.mes === mesISO() ? hojeISO() : `${st.mes}-01`);
  f.conta.value = base.conta || '';
  // cartão: o do lançamento; novo lançamento → o do aviso/foto (se for um cartão do app) ou o último usado
  const kBase = String(base.conta || '').trim() ? chaveCartao(base.conta) : '';
  preencherCartaoForm(t ? kBase : (kBase && cartaoPorChave(kBase) ? kBase : ultimoCartao()));
  // entrada: a conta do lançamento; nova → a do aviso/foto ou a última usada numa entrada (se ainda existir)
  { const ult = ultimaContaEntrada(); preencherContaEntForm(t || String(base.conta || '').trim() ? base.conta : (contasDinheiro().some(c => !c.sem && c.conta === ult) ? ult : '')); }
  const cat = t?.categoria || (previaCap ? categorizar(previaCap.descricao, previaCap.tipo, st.prefs.regras, captura?.texto || foto || '') : categoriaPadrao(tipo));
  preencherCategorias(f.categoria, cat, tipoCategoria());
  { const ks = chavesCartao(); $('#listaContas').innerHTML = [...new Set([...contasDinheiro().filter(c => !c.sem).map(c => c.conta), ...st.tx.map(x => x.conta).filter(c => c && !ks.has(chaveCartao(c)))])].slice(0, 30).map(c => `<option value="${esc(c)}">`).join(''); }
  $('#txTitulo').textContent = t ? 'Editar lançamento' : captura ? 'Conferir aviso' : foto !== null ? 'Conferir foto' : 'Novo lançamento';
  $('#txExcluir').hidden = !t;
  $('#txRepetir').hidden = !t || !!(t.serie_id && t.recorrencia !== 'mensal'); // parcela: as próximas já vêm da compra
  // repetição só ao criar um lançamento manual; escopo só ao editar parte de uma série
  // lançamento antigo sem forma de pagamento fica sem nada marcado
  const textoCap = captura?.texto || foto;
  marcarPagamento(t ? t.pagamento : textoCap ? inferirPagamento(textoCap, tipo) || ultimoPagamento() : ultimoPagamento());
  atualizarPagamento();
  $('#repWrap').hidden = !!(t || captura || foto !== null);
  f.rep.value = 'nao'; f.repN.value = '2'; f.repBase.value = 'total';
  formCtx.repNManual = false;
  atualizarRepeticao();
  const emSerie = !!(t?.serie_id && t.parcelas);
  $('#escopoWrap').hidden = !emSerie;
  f.escopo.value = 'esta';
  if (emSerie) {
    const seguintes = estaEProximas(t, st.tx, hojeISO()).length - 1;
    $('#escopoRot').textContent = `${t.recorrencia === 'mensal' ? 'Repetição' : 'Parcela'} ${t.parcela} de ${t.parcelas}${seguintes ? ` (${seguintes} ${seguintes === 1 ? 'próxima' : 'próximas'})` : ''}.${t.recorrencia === 'mensal' ? ' Aplicar a:' : ' A categoria e o cartão valem também para as próximas parcelas; as que já passaram não mudam. O resto vale para:'}`;
    $('#escopoWrap').querySelector('input[value=seguintes]').disabled = !seguintes;
    $('#escopoWrap').querySelector('input[value=agendadas]').disabled = !agendadasDaSerie(t, st.tx, hojeISO()).length;
  }
  const origem = $('#txOrigem');
  const capTexto = captura?.texto || (t?.captura_id && st.caps.find(c => c.id === t.captura_id)?.texto);
  origem.hidden = !capTexto && !foto;
  origem.textContent = foto ? `Texto lido da imagem: ${foto.replace(/\s+/g, ' ').slice(0, 400)}` : capTexto ? `Aviso original: ${capTexto}` : '';
  atualizarLembrar();
  $('#fotoTxWrap').hidden = !!(t || captura);
  if (foto === null) mostrarStatusFoto(null);
  const dlg = $('#dlgTx');
  if (!dlg.open) dlg.showModal();
  // foco na hora (sem atraso): um foco atrasado roubava o cursor de quem já estava digitando em outro campo
  if (!t && !captura && !(foto !== null && previaCap?.valor)) f.valor.focus();
}

// ---- foto ou print dentro do formulário: lê o texto no aparelho e preenche os campos
const LS_OCR_PRONTO = 'fin:ocr-baixado:v1';

function mostrarStatusFoto(html, tom = '') {
  const el = $('#fotoTxStatus');
  if (!el) return;
  el.hidden = !html;
  el.className = `foto-tx-status ${tom}`;
  el.innerHTML = html || '';
}

async function lerFoto(arquivo) {
  const btns = [$('#fotoBtnCamera'), $('#fotoBtnArquivo')];
  btns.forEach(b => { b.disabled = true; });
  let baixado = false;
  try { baixado = !!localStorage.getItem(LS_OCR_PRONTO); } catch { /* ignora */ }
  const barra = (etapa, pct) => mostrarStatusFoto(`<div class="foto-prog-cab"><span>${esc(etapa)}…</span><span class="foto-pct">${numero(Math.round(pct * 100))}%</span></div>
    <span class="foto-trilha"><span class="foto-fill" style="width:${Math.round(pct * 100)}%"></span></span>
    ${baixado ? '' : '<p class="nota" style="margin:6px 0 0">Na primeira vez o app baixa o leitor de texto (cerca de 5 MB). Depois funciona sem internet.</p>'}`);
  barra('Abrindo a imagem', 0);
  try {
    const { lerTextoDaImagem } = await import('./ocr.js');
    const r = await lerTextoDaImagem(arquivo, p => barra(p.etapa, p.pct || 0));
    try { localStorage.setItem(LS_OCR_PRONTO, '1'); } catch { /* ignora */ }
    if (!$('#dlgTx').open) return;
    const lido = interpretarImagem(r.texto);
    // preenche o formulário aberto com o que foi lido; quem salva é a pessoa
    abrirForm({ previaCap: { tipo: lido.tipo, valor: lido.valor, descricao: lido.descricao, data: lido.data, conta: lido.conta }, foto: r.texto });
    const fraco = !r.texto || r.confianca < 45;
    if (!r.texto) mostrarStatusFoto('Não achei texto nesta imagem. Tente uma foto reta, com boa luz e sem reflexo, ou digite os dados.', 'foto-tx-lim');
    else if (lido.valor === null) mostrarStatusFoto('Li a imagem, mas não achei o valor: digite abaixo. O texto lido está no fim do formulário.', 'foto-tx-lim');
    else mostrarStatusFoto(`Preenchido com o que li${fraco ? ', mas a leitura ficou fraca' : ''}. Confira os campos antes de salvar.`, fraco ? 'foto-tx-lim' : 'foto-tx-ok');
  } catch (ex) {
    mostrarStatusFoto(esc(ex.message || 'Não consegui ler a imagem.'), 'foto-tx-crit');
  } finally {
    btns.forEach(b => { b.disabled = false; });
  }
}

/** Lê as opções de repetição do formulário e devolve a série que seria criada (ou null). */
function serieDoFormulario() {
  const f = $('#formTx');
  const modo = f.rep.value;
  if (modo === 'nao' || $('#repWrap').hidden) return null;
  const v = parseValorBR(f.valor.value);
  const n = Number(f.repN.value);
  if (!Number.isFinite(v) || v <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(f.data.value)) return { erro: '' };
  if (!Number.isInteger(n) || n < 2 || n > 120) return { erro: `Informe de 2 a 120 ${modo === 'parcelada' ? 'parcelas' : 'meses'}.` };
  const base = {
    data: f.data.value, descricao: f.descricao.value.trim(), categoria: f.categoria.value, conta: contaDoForm(),
    valor: f.tipo.value === 'saida' ? -v : v, origem: 'manual', captura_id: null,
    pagamento: f.tipo.value === 'saida' ? (f.pagamento.value || null) : null,
  };
  return { serie: gerarSerie(base, { modo, n, valorEhTotal: f.repBase.value === 'total' }) };
}

function atualizarRepeticao() {
  const f = $('#formTx');
  const modo = f.rep.value;
  // compra parcelada costuma ser no cartão
  if (modo === 'parcelada' && formCtx && !formCtx.pagManual && f.tipo.value === 'saida') marcarPagamento('credito');
  $('#repOpts').hidden = modo === 'nao' || $('#repWrap').hidden;
  $('#repBaseWrap').hidden = modo !== 'parcelada';
  $('#repNRot').textContent = modo === 'parcelada' ? 'Parcelas' : 'Por quantos meses';
  const r = serieDoFormulario();
  $('#repPrevia').textContent = !r ? '' : r.erro !== undefined ? (r.erro || 'Preencha valor e data para ver as parcelas.') : descreverSerie(r.serie);
}

function atualizarLembrar() {
  const f = $('#formTx');
  const d = f.descricao.value.trim();
  $('#txLembrarWrap').hidden = !d;
  $('#txLembrarTxt').textContent = `Usar sempre ${f.categoria.value} para “${d.slice(0, 40)}”`;
}

async function salvarForm(e) {
  e.preventDefault();
  const f = $('#formTx');
  const err = $('#txErro');
  const v = parseValorBR(f.valor.value);
  if (!Number.isFinite(v) || v <= 0) { err.textContent = 'Informe um valor maior que zero, como 45,90.'; err.hidden = false; f.valor.focus(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data.value)) { err.textContent = 'Escolha a data.'; err.hidden = false; return; }
  const tipo = f.tipo.value;
  // toda compra no crédito fica ligada a um cartão
  if (tipo === 'saida' && f.pagamento.value === 'credito' && !cartaoPorChave(f.cartao.value)) {
    err.textContent = 'Escolha o cartão desta compra. Se ele não está na lista, escolha "Adicionar cartão".'; err.hidden = false; f.cartao.focus(); return;
  }
  const { t: antigo, captura, foto } = formCtx || {};
  const t = {
    ...(antigo || {}),
    id: antigo?.id || gerarId(),
    data: f.data.value,
    descricao: f.descricao.value.trim(),
    valor: arred(tipo === 'saida' ? -Math.abs(v) : Math.abs(v)),
    categoria: f.categoria.value,
    conta: contaDoForm(),
    pagamento: tipo === 'saida' ? (f.pagamento.value || null) : null,
    origem: antigo?.origem || (captura ? 'captura' : 'manual'),
    captura_id: antigo?.captura_id || captura?.id || null,
  };
  // série nova (parcelado / todo mês)
  const rs = !antigo && !captura && foto == null ? serieDoFormulario() : null;
  if (rs?.erro) { err.textContent = rs.erro; err.hidden = false; f.repN.focus(); return; }
  // edição de série: "esta e as próximas" e "todas as agendadas" levam descrição, valor, categoria, conta e
  // pagamento; a data muda só nesta. As que já aconteceram ficam como estão, a não ser a que está aberta em "esta e as próximas".
  let lote = [t];
  if (antigo?.serie_id && (f.escopo.value === 'seguintes' || f.escopo.value === 'agendadas')) {
    const alvo = f.escopo.value === 'agendadas' ? agendadasDaSerie(antigo, st.tx, hojeISO()) : estaEProximas(antigo, st.tx, hojeISO());
    lote = alvo.map(x => x.id === antigo.id ? t
      : { ...x, descricao: t.descricao, valor: t.valor, categoria: t.categoria, conta: t.conta, pagamento: t.pagamento });
  }
  // compra parcelada reclassificada: a categoria vale para esta e para as próximas parcelas; as que já passaram não mudam
  let estendidas = 0;
  if (antigo?.serie_id && antigo.recorrencia !== 'mensal' && t.categoria !== antigo.categoria) {
    const noLote = new Set(lote.map(x => x.id));
    for (const x of agendadasDaSerie(antigo, st.tx, hojeISO())) {
      if (noLote.has(x.id)) continue;
      if (x.categoria !== t.categoria) { lote.push({ ...x, categoria: t.categoria }); estendidas++; }
    }
    lote = lote.map(x => ({ ...x, categoria: t.categoria }));
  }
  // compra parcelada: esta e as próximas parcelas no mesmo cartão, qualquer que seja o "Aplicar a"; as que já passaram não mudam
  let cartaoEstendido = 0;
  if (antigo?.serie_id && antigo.recorrencia !== 'mensal' && t.pagamento === 'credito') {
    const noLote = new Set(lote.map(x => x.id));
    for (const x of agendadasDaSerie(antigo, st.tx, hojeISO())) {
      if (noLote.has(x.id)) continue;
      if (x.conta !== t.conta || x.pagamento !== 'credito') { lote.push({ ...x, conta: t.conta, pagamento: 'credito' }); cartaoEstendido++; }
    }
    lote = lote.map(x => ({ ...x, conta: t.conta, pagamento: 'credito' }));
  }
  // lançamento novo (ou parcelamento novo) que parece já estar no app: pergunta antes de salvar
  if (!antigo) {
    const novos = rs?.serie || [t];
    const achados = novos.map(x => ({ x, d: acharDuplicado(x, st.tx) })).filter(a => a.d);
    if (achados.length) {
      const a = achados[0];
      const quem = `"${a.d.t.descricao || a.d.t.categoria}" em ${dataCurta(a.d.t.data)} de ${a.d.t.data.slice(0, 4)}, ${moedaSinal(a.d.t.valor)}`;
      const msg = novos.length > 1
        ? `${achados.length === 1 ? 'Uma das parcelas parece' : `${numero(achados.length)} das parcelas parecem`} já estar no app (por exemplo, ${quem}: ${a.d.motivo}). Salvar mesmo assim?`
        : `Parece que este lançamento já está no app: ${quem} (${a.d.motivo}). Salvar mesmo assim?`;
      if (!confirmar(msg)) return;
    }
  }
  const btn = $('#txSalvar');
  btn.disabled = true;
  try {
    // foto ou print: guarda o texto lido como captura, já ligada ao lançamento
    let capFoto = null;
    if (foto != null && !antigo) {
      capFoto = await store.adicionarCaptura({ texto: foto.slice(0, 2000) || '(imagem sem texto)', origem: 'foto' });
      t.origem = 'captura'; t.captura_id = capFoto.id;
    }
    if (rs?.serie) await store.salvarTransacoes(rs.serie);
    else if (antigo) await store.salvarTransacoes(lote);
    else await store.salvarTransacao(t);
    if (captura) await store.atualizarCaptura(captura.id, { status: 'lancada', transacao_id: t.id, motivo: null });
    if (capFoto) await store.atualizarCaptura(capFoto.id, { status: 'lancada', transacao_id: t.id, motivo: null });
    if (f.lembrar.checked && t.descricao) {
      const termo = semAcento(t.descricao).trim();
      st.prefs.regras = [{ termo, categoria: t.categoria }, ...st.prefs.regras.filter(r => r.termo !== termo)];
      await salvarPrefs();
    }
    $('#dlgTx').close();
    if (t.pagamento) try { localStorage.setItem(LS_PAG, t.pagamento); } catch { /* ignora */ }
    if (t.pagamento === 'credito' && t.conta) try { localStorage.setItem(LS_CARTAO, chaveCartao(t.conta)); } catch { /* ignora */ }
    if (t.valor > 0) try { localStorage.setItem(LS_CONTA_ENT, String(t.conta || '').trim()); } catch { /* ignora */ }
    if (t.pagamento && store.semPagamento) toast('Salvo, mas sem a forma de pagamento: rode o schema.sql atualizado no SQL Editor do Supabase para guardá-la.', true);
    else toast(rs?.serie ? `${numero(rs.serie.length)} lançamentos criados, de ${dataCurta(rs.serie[0].data)} a ${dataCurta(rs.serie.at(-1).data)} de ${rs.serie.at(-1).data.slice(0, 4)}`
      : estendidas ? `Categoria ${t.categoria} aplicada a ${numero(lote.length)} parcelas, desta em diante`
      : cartaoEstendido ? `Cartão ${rotuloCartao(nomeCartao(t.conta))} aplicado a ${numero(lote.length)} parcelas, desta em diante` : lote.length > 1 ? `${numero(lote.length)} lançamentos atualizados` : antigo ? 'Lançamento atualizado' : 'Lançamento salvo');
    if (!antigo && !t.data.startsWith(st.mes)) st.mes = t.data.slice(0, 7);
    await carregar({ silencioso: true });
  } catch (ex) {
    err.textContent = ex.message || 'Não foi possível salvar. Tente de novo.'; err.hidden = false;
  } finally { btn.disabled = false; }
}

async function excluirForm() {
  const t = formCtx?.t;
  if (!t) return;
  const escopo = t.serie_id ? $('#formTx').escopo.value : 'esta';
  const hoje = hojeISO();
  const alvo = escopo === 'seguintes' ? estaEProximas(t, st.tx, hoje) : escopo === 'agendadas' ? agendadasDaSerie(t, st.tx, hoje) : [t];
  if (!alvo.length) { toast('Esta série não tem lançamentos agendados.', true); return; }
  const ficam = escopo === 'agendadas' ? agendadasDaSerie(t, st.tx, '0000').length - alvo.length : 0; // as que já aconteceram
  const periodo = `de ${dataCurta(alvo[0].data)} de ${alvo[0].data.slice(0, 4)} a ${dataCurta(alvo.at(-1).data)} de ${alvo.at(-1).data.slice(0, 4)}`;
  const pergunta = escopo === 'agendadas'
    ? `Excluir ${alvo.length === 1 ? 'o lançamento agendado' : `os ${numero(alvo.length)} lançamentos agendados`} de "${t.descricao || t.categoria}" (${alvo.length === 1 ? dataCurta(alvo[0].data) + ' de ' + alvo[0].data.slice(0, 4) : periodo})?${ficam ? ` ${ficam === 1 ? 'O que já aconteceu continua' : `Os ${numero(ficam)} que já aconteceram continuam`} no app.` : ''}`
    : alvo.length > 1
    ? `Excluir "${t.descricao || t.categoria}" ${rotuloParcela(t)} e as ${alvo.length - 1} seguintes (${numero(alvo.length)} lançamentos)?`
    : `Excluir "${t.descricao || t.categoria}"${rotuloParcela(t) ? ` ${rotuloParcela(t)}` : ''} (${moedaSinal(t.valor)})?`;
  if (!confirmar(pergunta)) return;
  try {
    await store.excluirTransacoes(alvo.map(x => x.id));
    $('#dlgTx').close();
    toast(escopo === 'agendadas' ? `${numero(alvo.length)} ${alvo.length === 1 ? 'agendado excluído' : 'agendados excluídos'}` : alvo.length > 1 ? `${numero(alvo.length)} lançamentos excluídos` : 'Lançamento excluído');
    await carregar({ silencioso: true });
  } catch (ex) { toast(ex.message, true); }
}

// ------------------------------------------------------------ ações

async function copiar(txt, msg = 'Copiado') {
  try { await navigator.clipboard.writeText(txt); toast(msg); }
  catch { prompt('Copie o texto:', txt); }
}

function baixar(nome, conteudo, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Junta preferências vindas de fora (backup ou dados deste aparelho a caminho da nuvem) com as atuais.
 * Patrimônio, categorias, regras, importações e "não é duplicidade" se somam; orçamento de fora vale para as
 * categorias que traz; o nome e as colunas de CSV lembradas só entram onde ainda não há.
 */
function mesclarPrefs(o) {
  if (!o || typeof o !== 'object') return;
  const patImp = normalizarPatrimonio(o.patrimonio);
  if (patImp.itens.length) {
    // itens novos entram; para os que já existem, valores de fora preenchem os meses que faltam
    const atuais = new Map(st.prefs.patrimonio.itens.map(i => [i.id, i]));
    for (const i of patImp.itens) {
      const a = atuais.get(i.id);
      atuais.set(i.id, a ? { ...a, valores: { ...i.valores, ...a.valores }, ...(i.final && !a.final && a.fim ? { final: i.final } : {}) } : i);
    }
    st.prefs.patrimonio = { ...st.prefs.patrimonio, itens: [...atuais.values()] };
  }
  st.prefs.agenda = juntarAgendas(st.prefs.agenda, o.agenda);
  const imp = migrarCategorias(o);
  st.prefs.categoriasEntrada = [...new Set([...st.prefs.categoriasEntrada, ...imp.categoriasEntrada])];
  st.prefs.categorias = [...new Set([...st.prefs.categorias, ...imp.categorias])].filter(c => !st.prefs.categoriasEntrada.includes(c));
  const termos = new Set(st.prefs.regras.map(r => r.termo));
  st.prefs.regras = [...st.prefs.regras, ...(Array.isArray(o.regras) ? o.regras : []).filter(r => r?.termo && !termos.has(r.termo))];
  if (o.orcamento && typeof o.orcamento === 'object') {
    for (const [c, v] of Object.entries(o.orcamento)) if (Number(v) > 0) st.prefs.orcamento[c] = arred(Number(v));
  }
  if (o.orcamentoMes && typeof o.orcamentoMes === 'object') {
    for (const [m, vals] of Object.entries(o.orcamentoMes)) {
      if (!/^\d{4}-\d{2}$/.test(m) || !vals || typeof vals !== 'object') continue;
      const limpo = {};
      for (const [c, v] of Object.entries(vals)) if (Number(v) > 0) limpo[c] = arred(Number(v));
      if (Object.keys(limpo).length) st.prefs.orcamentoMes = { ...st.prefs.orcamentoMes, [m]: limpo };
    }
  }
  if (o.importacao && typeof o.importacao === 'object') st.prefs.importacao = { ...o.importacao, ...st.prefs.importacao };
  if (Array.isArray(o.estornosOk)) st.prefs.estornosOk = [...new Set([...(st.prefs.estornosOk || []), ...o.estornosOk])];
  if (Array.isArray(o.naoDuplicados)) st.prefs.naoDuplicados = [...new Set([...st.prefs.naoDuplicados, ...o.naoDuplicados])];
  if (Array.isArray(o.importacoes)) {
    const ids = new Set(st.prefs.importacoes.map(x => x.id));
    st.prefs.importacoes = [...st.prefs.importacoes, ...o.importacoes.filter(x => x && x.id && Array.isArray(x.ids) && !ids.has(x.id))];
  }
  if (!metaPoupancaValida(st.prefs.metaPoupanca) && metaPoupancaValida(o.metaPoupanca)) st.prefs.metaPoupanca = o.metaPoupanca;
  if (!st.prefs.nome && typeof o.nome === 'string' && o.nome.trim()) st.prefs.nome = o.nome.trim().slice(0, 30);
  if (Array.isArray(o.cartoes)) {
    const ks = new Set((st.prefs.cartoes || []).map(c => chaveCartao(contaDoCartao(c))));
    for (const c of o.cartoes) {
      if (!c || typeof c.nome !== 'string' || !c.nome.trim()) continue;
      const novo = { nome: c.nome.trim().slice(0, 30), final: /^\d{4}$/.test(c.final || '') ? c.final : '' };
      const k = chaveCartao(contaDoCartao(novo));
      if (!ks.has(k)) { ks.add(k); st.prefs.cartoes = [...(st.prefs.cartoes || []), novo]; }
    }
  }
  if (o.regra503020 && typeof o.regra503020 === 'object') st.prefs.regra503020 = normalizarRegra(o.regra503020);
  if (Array.isArray(o.contas)) {
    const ks = new Set((st.prefs.contas || []).map(c => chaveConta(c.nome)));
    for (const c of o.contas) {
      if (!c || typeof c.nome !== 'string' || !c.nome.trim()) continue;
      const nome = c.nome.trim().slice(0, 60), k = chaveConta(nome);
      if (!ks.has(k)) { ks.add(k); st.prefs.contas = [...(st.prefs.contas || []), { nome }]; }
    }
  }
}

/** Botão de Ajustes que leva para a nuvem o que ficou neste aparelho (vazio se não há nada). */
function botaoMigrar(d) {
  const n = d.transacoes.length, aj = temAjustes(d.prefs);
  if (!n && !aj) return '';
  const rot = n ? `Enviar ${numero(n)} ${n === 1 ? 'lançamento' : 'lançamentos'}${aj ? ' e os ajustes' : ''} deste aparelho para a nuvem` : 'Enviar os ajustes deste aparelho para a nuvem';
  return `<button class="btn btn-peq" data-acao="migrar">${rot}</button>`;
}

/**
 * Este aparelho guarda algo além dos lançamentos que valha levar para a nuvem? Categorias iguais às de fábrica
 * e o nome sozinho não contam (o nome vai para a nuvem no primeiro acesso).
 */
function temAjustes(p) {
  if (!p || typeof p !== 'object') return false;
  const cheio = x => !!x && typeof x === 'object' && Object.keys(x).length > 0;
  const fab = migrarCategorias({}), cat = migrarCategorias(p);
  const mudouCat = cat.categorias.join('|') !== fab.categorias.join('|') || cat.categoriasEntrada.join('|') !== fab.categoriasEntrada.join('|');
  return cheio(p.orcamento) || cheio(p.orcamentoMes) || (p.patrimonio?.itens || []).length > 0 || (p.agenda?.itens || []).length > 0 || (p.regras || []).length > 0
    || mudouCat || (p.importacoes || []).length > 0 || (p.cartoes || []).length > 0;
}

async function importarBackup(e) {
  const arq = e.target.files?.[0];
  if (!arq) return;
  try {
    const j = JSON.parse(await arq.text());
    const lista = (j.transacoes || []).filter(t => t && t.id && t.data && Number.isFinite(Number(t.valor)))
      .map(t => ({ id: t.id, data: t.data, descricao: t.descricao || '', valor: Number(t.valor), categoria: t.categoria || 'Outros', conta: t.conta || '', pagamento: PAGAMENTOS[t.pagamento] ? t.pagamento : null, origem: ['manual', 'captura', 'importado'].includes(t.origem) ? t.origem : 'importado', captura_id: null,
        ...(t.serie_id && t.parcela && t.parcelas ? { serie_id: t.serie_id, parcela: Number(t.parcela), parcelas: Number(t.parcelas), recorrencia: t.recorrencia === 'mensal' ? 'mensal' : 'parcelada' } : {}) }));
    if (!lista.length && !j.prefs) throw new Error('O arquivo não tem lançamentos.');
    await store.salvarTransacoes(lista);
    if (j.prefs) {
      mesclarPrefs(j.prefs);
      await salvarPrefs();
    }
    toast(`${numero(lista.length)} lançamentos restaurados`);
    await carregar({ silencioso: true });
  } catch (ex) {
    toast(`Não consegui ler o backup: ${ex.message}`, true);
  }
  e.target.value = '';
}

const acoes = {
  'ag-nova': b => abrirItemAg(b.dataset.tipo),
  'ag-editar': b => abrirItemAg(agItem(b.dataset.id)?.tipo, b.dataset.id, b.dataset.m),
  'ag-baixa': b => abrirBaixaAg(b.dataset),
  'ag-cartao': b => abrirCartaoAg(b.dataset.k),
  'ag-desfazer': b => desfazerBaixaAg(b.dataset),
  ir: b => irPara(b.dataset.aba),
  'orc-editar': () => { st.orcEditando = true; gravarRascunhoOrc(null); renderOrcamento(); window.scrollTo({ top: 0 }); },
  'orc-usar-padrao': async () => {
    if (!confirmar(`Apagar o orçamento próprio de ${nomeMes(st.mes)} e usar o padrão?`)) return;
    const meses = { ...(st.prefs.orcamentoMes || {}) };
    delete meses[st.mes];
    st.prefs.orcamentoMes = meses;
    await salvarPrefs();
    toast(`${nomeMes(st.mes)} voltou ao orçamento padrão`);
    renderOrcamento();
  },
  'orc-cancelar': () => { st.orcEditando = false; gravarRascunhoOrc(null); renderOrcamento(); },
  'orc-media': () => {
    const { media } = mediaTresMeses(st.mes);
    document.querySelectorAll('[data-orc-cat]').forEach(i => {
      if (!i.value.trim() && media.get(i.dataset.orcCat)) i.value = formatarValorCampo(media.get(i.dataset.orcCat));
    });
    gravarRascunhoOrc({ mes: st.mes, valores: rascunhoOrcAtual() }); atualizarSomaOrc();
  },
  'orc-salvar': async b => {
    const novo = {};
    for (const [c, txt] of Object.entries(rascunhoOrcAtual())) {
      if (!txt.trim()) continue;
      const v = parseValorBR(txt);
      if (!Number.isFinite(v) || v < 0) {
        const e = $('#orcErro'); e.textContent = `Valor inválido em ${c}: use números, como 450 ou 1.200,50.`; e.hidden = false;
        document.querySelector(`[data-orc-cat="${CSS.escape(c)}"]`)?.focus();
        return;
      }
      if (v > 0) novo[c] = arred(v);
    }
    await gravarOrcamento(novo, b.dataset.escopo);
  },
  'orc-sugerir': () => abrirSugestao(),
  'orc-sug-dispensar': () => { dispensarSug(); renderOrcamento(); toast('A sugestão continua em Editar orçamento'); },
  'pat-novo': () => abrirPat(),
  'cc-nova': () => abrirPat(null, true),
  'cc-extrato': () => pedirExtratoConta(),
  'cc-editar': b => { const i = st.prefs.patrimonio.itens.find(x => x.id === b.dataset.id); if (i) abrirPat(i, true); },
  'cc-usar': async b => {
    const c = contasCorrentes(st.prefs.patrimonio.itens, st.mes).contas.find(x => x.item.id === b.dataset.id);
    if (!c) return;
    const { estimado } = movDesdeSaldo(c, st.mes), dia = st.mes < mesISO() ? diaDoSaldo({ dias: {} }, st.mes) : hojeISO();
    await salvarPatrimonio(st.prefs.patrimonio.itens.map(i => (i.id === c.item.id ? definirValor(i, st.mes, estimado, dia) : i)), `${c.item.nome}: saldo ${moeda(estimado)}. Dá para desfazer com Voltar.`);
  },
  'inv-abrir': () => { const d = $('#dlgInv'); if (!d.open) d.showModal(); pintarConsultor(); d.scrollTop = 0; },
  'inv-tentar': () => { taxasEstado = ''; carregarTaxas(); pintarConsultor(); },
  'venc-ver': b => abrirFichaVencido(b.dataset.id),
  'venc-informar': b => abrirVencido(b.dataset.id),
  'pat-editar': b => { const i = st.prefs.patrimonio.itens.find(x => x.id === b.dataset.id); if (i) abrirPat(i); },
  'pat-atualizar': () => { st.patEditando = true; gravarRascunhoPat(null); renderPatrimonio(); window.scrollTo({ top: 0 }); },
  'pat-cancelar': () => { st.patEditando = false; gravarRascunhoPat(null); render(); },
  'pat-salvar-saldos': async () => {
    const vals = rascunhoPatAtual();
    const erro = $('#patSaldosErro');
    const ruins = Object.entries(vals).filter(([id, t]) => t.trim() && !(parseValorBR(t) >= 0 || (parseValorBR(t) < 0 && ehContaCorrente(st.prefs.patrimonio.itens.find(i => i.id === id)))));
    if (ruins.length) {
      const nome = st.prefs.patrimonio.itens.find(i => i.id === ruins[0][0])?.nome;
      erro.textContent = `Valor inválido em "${nome}". Use números, como 12.500,00.`; erro.hidden = false;
      document.querySelector(`[data-pat-id="${ruins[0][0]}"]`)?.focus(); return;
    }
    let n = 0;
    const itens = st.prefs.patrimonio.itens.map(i => {
      const t = (vals[i.id] || '').trim();
      if (!t) return i;
      n++; return definirValor(i, st.mes, parseValorBR(t), hojeISO());
    });
    st.patEditando = false; gravarRascunhoPat(null);
    await salvarPatrimonio(itens, n ? `${numero(n)} ${n === 1 ? 'saldo salvo' : 'saldos salvos'} em ${nomeMes(st.mes)}` : 'Nada alterado');
    window.scrollTo({ top: 0 });
  },
  'busca-todos': () => { st.recorte = null; st.filtro = 'todos'; st.filtroCat = ''; st.cartao = ''; st.contaDin = ''; render(); },
  'ir-mes': b => { if (recorte()) { st.recorte = null; st.filtro = 'todos'; } st.mes = b.dataset.mes; render(); window.scrollTo({ top: 0 }); },
  'ver-agendados': () => { st.filtro = 'agendados'; st.filtroCat = ''; irPara('lancamentos'); },
  'pz-outras': b => {
    const r = document.getElementById(b.dataset.alvo);
    if (!r) return;
    r.hidden = !r.hidden;
    for (const it of document.querySelectorAll(`.pz-item[data-alvo="${b.dataset.alvo}"]`)) it.setAttribute('aria-expanded', String(!r.hidden));
  },
  'importar-arquivo': () => {
    if ($('#dlgTx').open) $('#dlgTx').close();
    const inp = $('#arqImportar'); inp.value = ''; inp.click();
  },
  'est-acertar': async () => {
    const l = estornosParaAcertar();
    if (!l.length) return;
    try {
      await store.salvarTransacoes(l.map(({ t, compra }) => ({ ...t, categoria: compra.categoria })));
      await carregar({ silencioso: true });
      toast(l.length === 1 ? 'Estorno passou para a categoria da compra' : `${numero(l.length)} estornos passaram para a categoria da compra`);
    } catch (ex) { toast(ex.message, true); }
  },
  'est-manter': async () => {
    st.prefs.estornosOk = [...new Set([...(st.prefs.estornosOk || []), ...estornosParaAcertar().map(x => x.t.id)])].slice(-1000);
    await salvarPrefs(); render();
  },
  'sel-excluir': () => excluirSelecionados(),
  'sel-repetir': () => repetirProximoMes(st.tx.filter(t => st.sel.has(t.id))),
  // marca todos menos um em cada grupo: fica o lançado à mão (ou o mais antigo)
  'dup-juntar': async b => {
    const g = duplicadosDoMes()[Number(b.dataset.g)], p = parParaJuntar(g);
    if (!p) return;
    const { m, fat } = p, seu = { descricao: m.descricao || fat.descricao, categoria: m.categoria || fat.categoria };
    // compra parcelada: as outras parcelas seguem o mesmo nome e a mesma categoria
    const irmas = fat.serie_id ? st.tx.filter(t => t.serie_id === fat.serie_id && t.id !== fat.id).map(t => ({ ...t, ...seu })) : [];
    try {
      await store.salvarTransacoes([{ ...fat, ...seu, captura_id: fat.captura_id || m.captura_id || null }, ...irmas]);
      await store.excluirTransacoes([m.id]);
      await carregar({ silencioso: true });
      if (!duplicadosDoMes().length) st.filtro = 'todos';
      renderLancamentos();
      toast(`Juntei os dois em "${seu.descricao || seu.categoria}", ${moedaSinal(fat.valor)}. Dá para desfazer com Voltar.`);
    } catch (ex) { toast(ex.message, true); }
  },
  'dup-repetidos': b => {
    const g = duplicadosDoMes()[Number(b.dataset.g)];
    if (!g) return;
    const fica = g.txs.find(t => t.origem === 'manual') || g.txs[0];
    marcarSel(g.txs.filter(t => t.id !== fica.id).map(t => t.id), true);
  },
  'dup-ignorar': async b => {
    const g = duplicadosDoMes()[Number(b.dataset.g)];
    if (!g) return;
    const pares = [];
    for (let i = 0; i < g.ids.length; i++) for (let j = i + 1; j < g.ids.length; j++) pares.push(chavePar(g.ids[i], g.ids[j]));
    st.prefs.naoDuplicados = [...new Set([...(st.prefs.naoDuplicados || []), ...pares])].slice(-2000);
    await salvarPrefs();
    if (!duplicadosDoMes().length) st.filtro = 'todos';
    renderLancamentos();
    toast('Certo, esse grupo não aparece mais como duplicidade');
  },
  'sel-limpar': () => marcarSel([...st.sel], false),
  'imp-excluir-dup': async () => {
    const ids = duplicadosImp().flatMap(g => g.txs).filter(t => imp.excluir.has(t.id)).map(t => t.id);
    if (!ids.length) return;
    if (!confirmar(`Excluir ${ids.length === 1 ? 'o lançamento repetido' : `os ${numero(ids.length)} lançamentos repetidos`} do app? Fica um de cada. Dá para desfazer com Voltar.`)) return;
    try {
      await store.excluirTransacoes(ids);
      for (const id of ids) imp.excluir.delete(id);
      await carregar({ silencioso: true });
      await montarImp(); renderImp();
      toast(`${numero(ids.length)} ${ids.length === 1 ? 'lançamento repetido excluído' : 'lançamentos repetidos excluídos'}`);
    } catch (ex) { toast(ex.message, true); }
  },
  'imp-nao-dup': async b => {
    const g = duplicadosImp()[Number(b.dataset.g)];
    if (!g) return;
    const pares = [];
    for (let i = 0; i < g.ids.length; i++) for (let j = i + 1; j < g.ids.length; j++) pares.push(chavePar(g.ids[i], g.ids[j]));
    st.prefs.naoDuplicados = [...new Set([...(st.prefs.naoDuplicados || []), ...pares])].slice(-2000);
    for (const t of g.txs) imp.excluir.delete(t.id);
    await salvarPrefs(); renderImp();
  },
  'imp-talvez': b => { for (const r of imp.rows) if (r.talvezFatura) r.marcado = b.dataset.v === '1'; renderImp(); },
  'imp-todos': b => { for (const r of imp.rows) if (r.status !== 'existe' && !(r.parc && imp.semParceladas)) r.marcado = b.dataset.v === '1' && !foraImp(r); renderImp(); },
  'filtrar-cat': b => { st.filtroCat = b.dataset.cat; st.filtroDia = ''; st.filtro = 'saidas'; irPara('lancamentos'); },
  'pn-dia': b => { st.filtroDia = b.dataset.dia; st.filtroCat = ''; st.busca = ''; st.cartao = ''; st.contaDin = ''; st.filtro = 'saidas'; irPara('lancamentos'); },
  'limpar-dia': () => { st.filtroDia = ''; renderLancamentos(); },
  'limpar-cat': () => { st.filtroCat = ''; renderLancamentos(); },
  'dash-ano': b => { st.anoDash = Number(b.dataset.ano); renderDashboard(); },
  'dash-padrao': async () => { st.prefs.regra503020 = normalizarRegra(null); await salvarPrefs(); renderDashboard(); toast('Regra 50/30/20 de volta ao padrão'); },
  'dash-ver': b => verRecorte({ per: b.dataset.per, tipo: b.dataset.tipo, cats: b.dataset.cats ? JSON.parse(b.dataset.cats) : null }),
  'rec-voltar': () => { const y = st.dashY || 0; sairRecorte(); irPara('dashboard'); window.scrollTo({ top: y }); },
  'rec-limpar': () => { st.recorte = null; st.filtro = 'todos'; render(); },
  'rec-tipo': b => { st.recorte.tipo = st.filtro = b.dataset.tipo; renderLancamentos(); },
  filtro: b => { const era = recorte(); st.recorte = null; if (era) setTimeout(render); st.filtro = b.dataset.f; st.filtroDia = ''; st.cartao = ''; st.contaDin = ''; renderLancamentos(); },
  'cartao-novo': async () => {
    const c = await pedirCartao();
    if (!c) return;
    st.cartao = ''; renderLancamentos();
    // o cartão novo (zerado) fica no fim da fileira: traz para a vista
    const r = document.querySelector('.cartoes'), el = r && [...r.querySelectorAll('.cartao')].find(x => x.dataset.k === c.k);
    if (el && el.offsetLeft + el.offsetWidth > r.scrollLeft + r.clientWidth) r.scrollLeft = el.offsetLeft - (parseFloat(getComputedStyle(r).paddingLeft) || 0);
  },
  'cartao-mover': async () => {
    const origem = cartoesDoMes().find(c => c.k === st.cartao);
    const destino = cartaoPorChave(document.querySelector('[data-cartao-destino]')?.value);
    if (!origem) return;
    if (!destino) { toast('Escolha o cartão de destino.', true); document.querySelector('[data-cartao-destino]')?.focus(); return; }
    const lista = txDoCartao(origem);
    if (!lista.length) return;
    const qt = `${numero(lista.length)} ${lista.length === 1 ? 'compra' : 'compras'}`;
    if (!confirmar(`${origem.sem ? 'Vincular' : 'Mover'} ${qt} ao cartão ${rotuloCartao(destino)}? As parcelas de cada compra vão juntas.`)) return;
    try {
      await store.salvarTransacoes(lista.map(t => ({ ...t, conta: destino.conta, ...(t.valor < 0 ? { pagamento: 'credito' } : {}) })));
      // a próxima fatura que ia para o cartão de origem já vem no de destino
      if (!origem.sem) {
        const mem = Object.entries(st.prefs.importacao || {});
        if (mem.some(([, v]) => v?.conta && chaveCartao(v.conta) === origem.k)) {
          st.prefs.importacao = Object.fromEntries(mem.map(([k, v]) => [k, v?.conta && chaveCartao(v.conta) === origem.k ? { ...v, conta: destino.conta } : v]));
          await salvarPrefs();
        }
      }
      st.cartao = destino.k; st.sel.clear();
      toast(`${qt} ${origem.sem ? (lista.length === 1 ? 'vinculada a' : 'vinculadas a') : (lista.length === 1 ? 'movida para' : 'movidas para')} ${rotuloCartao(destino)}`);
      await carregar({ silencioso: true });
    } catch (ex) { toast(ex.message, true); }
  },
  'cartao-remover': async () => {
    const c = cartaoPorChave(st.cartao);
    if (!c || txDoCartao(c).length) return;
    if (!confirmar(`Remover o cartão ${rotuloCartao(c)}?`)) return;
    st.prefs.cartoes = (st.prefs.cartoes || []).filter(p => chaveCartao(contaDoCartao(p)) !== c.k);
    st.cartao = ''; await salvarPrefs(); renderLancamentos(); toast('Cartão removido');
  },
  'nota-nova': async () => {
    const c = await pedirConta();
    if (!c) return;
    st.contaDin = ''; renderLancamentos();
  },
  // da barra fixa de seleção até a escolha da conta, que fica acima da lista
  'sel-passar': () => { $('#contaMover')?.scrollIntoView({ block: 'center' }); document.querySelector('[data-conta-destino]')?.focus({ preventScroll: true }); },
  'nota-mover': async () => {
    const origem = contasDinheiro().find(c => c.k === st.contaDin);
    const dest = contasDinheiro().find(c => c.k === document.querySelector('[data-conta-destino]')?.value) || (document.querySelector('[data-conta-destino]')?.value === 'sem' ? { k: 'sem', conta: '', nome: 'Sem conta informada', sem: true } : null);
    if (!origem) return;
    if (!dest) { toast('Escolha a conta de destino.', true); document.querySelector('[data-conta-destino]')?.focus(); return; }
    const { modo, lista } = alvoMover();
    if (!lista.length) return;
    const qt = qtTipo(lista.length, st.tipoDin), fica = origem.k;
    const quais = modo === 'todos' ? `, só ${lista.length === 1 ? 'a programada' : 'as programadas'} daqui para frente,` : modo === 'mes' ? `, só de ${nomeMes(st.mes)},` : '';
    if (!confirmar(`Passar ${qt} ${origem.sem ? 'sem conta' : `de ${origem.nome}`}${quais} para ${dest.nome}? Dá para desfazer com Voltar.`)) return;
    try {
      const ids = new Set(lista.map(t => t.id));
      // ainda sobram lançamentos desta conta no mês: continua nela, para passar os outros
      const sobra = txDaConta(origem, st.tipoDin).some(t => t.data.slice(0, 7) === st.mes && !ids.has(t.id));
      await store.salvarTransacoes(lista.map(t => ({ ...t, conta: dest.conta })));
      st.contaDin = sobra ? fica : dest.k; st.sel.clear();
      toast(`${qt} ${lista.length === 1 ? 'passou' : 'passaram'} para ${dest.nome}`);
      await carregar({ silencioso: true });
    } catch (ex) { toast(ex.message, true); }
  },
  // exclui exatamente o que o texto ao lado diz: as marcadas, as do mês ou as programadas para frente
  'nota-excluir': async () => {
    const origem = contasDinheiro().find(c => c.k === st.contaDin), { modo, lista } = alvoMover();
    if (!origem || !lista.length) return;
    const n = lista.length, qt = qtTipo(n, st.tipoDin), ms = lista.map(t => t.data.slice(0, 7)).sort(), lig = ligados(st.prefs.agenda);
    const parcial = modo === 'mes' && (st.busca.trim() || st.filtroCat || diaFiltrado()) ? ' da lista' : '';
    const quais = modo === 'todos' ? `, só ${n === 1 ? 'a programada' : 'as programadas'} para frente (${ms[0] === ms.at(-1) ? nomeMes(ms[0]) : `${nomeMes(ms[0])} a ${nomeMes(ms.at(-1))}`})` : modo === 'mes' ? `, só de ${nomeMes(st.mes)}` : n === 1 ? ' marcada' : ' marcadas';
    const ag = lista.filter(t => lig.has(t.id)).length;
    if (!confirmar(`Excluir ${modo === 'sel' ? `${qt}${quais}` : `${qt}${parcial} ${origem.sem ? 'sem conta' : `de ${origem.nome}`}${quais}`}? Total: ${moeda(Math.abs(lista.reduce((s, t) => s + t.valor, 0)))}.${modo === 'todos' ? ' O que já aconteceu não é excluído.' : ''}${ag ? ` ${numero(ag)} ${ag === 1 ? 'está ligada' : 'estão ligadas'} a Contas a pagar ou Recebimentos e ${ag === 1 ? 'volta' : 'voltam'} a ficar em aberto.` : ''} Dá para desfazer com Voltar.`)) return;
    try {
      await store.excluirTransacoes(lista.map(t => t.id));
      st.sel.clear();
      await carregar({ silencioso: true });
      toast(`${qt} ${n === 1 ? 'excluída' : 'excluídas'}`, false, { rot: 'Desfazer', fn: () => desfazer() });
    } catch (ex) { toast(ex.message, true); }
  },
  'nota-remover': async () => {
    const c = contasDinheiro().find(x => x.k === st.contaDin);
    if (!c || txDaConta(c).length) return;
    if (!confirmar(`Remover a conta ${c.nome}?`)) return;
    st.prefs.contas = (st.prefs.contas || []).filter(p => chaveConta(p.nome) !== c.k);
    st.contaDin = ''; await salvarPrefs(); renderLancamentos(); toast('Conta removida');
  },
  nota: b => {
    if (st.filtro === 'todos') { st.filtro = 'dinheiro'; st.cartao = ''; st.contaDin = ''; }
    const mesma = st.contaDin === b.dataset.k && st.tipoDin === b.dataset.t;
    st.contaDin = mesma ? '' : b.dataset.k; st.tipoDin = b.dataset.t;
    renderLancamentos();
  },
  'consultor-abrir': () => {
    const d = $('#dlgConsultor');
    if (!d.open) d.showModal();
    renderConsultor($('#csCorpo'), st.csSaldo ?? null);
    if (!$('#csCorpo').innerHTML.trim()) $('#csCorpo').innerHTML = '<p class="vazio">Lance entradas e saídas para o consultor prever o mês.</p>';
  },
  'pn-cartao': b => { st.filtro = 'credito'; st.contaDin = ''; st.cartao = b.dataset.k; st.filtroCat = ''; st.busca = ''; irPara('lancamentos'); },
  'pn-dinheiro': () => { st.filtro = 'dinheiro'; st.contaDin = ''; st.cartao = ''; st.filtroCat = ''; st.busca = ''; irPara('lancamentos'); },
  cartao: b => {
    if (st.filtro === 'todos') { st.filtro = 'credito'; st.contaDin = ''; st.cartao = ''; }
    st.cartao = st.cartao === b.dataset.k ? '' : b.dataset.k;
    const x = document.querySelector('.cartoes')?.scrollLeft || 0;
    renderLancamentos();
    const r = document.querySelector('.cartoes'); if (!r) return;
    r.scrollLeft = x;
    // o cartão escolhido inteiro à vista: se não couber, alinha no começo da fileira (que é um ponto de encaixe)
    const c = r.querySelector('.cartao.on');
    if (c) { const pad = parseFloat(getComputedStyle(r).paddingLeft) || 0;
      if (c.offsetLeft - 6 < r.scrollLeft || c.offsetLeft + c.offsetWidth + 6 > r.scrollLeft + r.clientWidth) r.scrollLeft = c.offsetLeft - pad; }
  },
  editar: b => { const t = st.tx.find(x => x.id === b.dataset.id); if (t) abrirForm({ t }); },


  'salvar-conexao': () => {
    const url = $('#cfUrl').value.trim(), chave = $('#cfChave').value.trim();
    if (!/^https:\/\/.+/.test(url)) { toast('A URL deve começar com https:// (ex.: https://xxxx.supabase.co)', true); return; }
    if (chave.length < 20) { toast('Cole a chave pública completa.', true); return; }
    limparRascunhos('cfUrl', 'cfChave');
    trocarStore({ ...conf, modo: 'nuvem', url, chave }).then(() => toast('Conexão salva. Agora entre ou crie sua conta.'));
  },
  entrar: async () => {
    try {
      await store.entrar($('#lgEmail').value.trim(), $('#lgSenha').value);
      limparRascunhos('lgEmail');
      toast('Conectado'); await carregar();
    } catch (ex) { toast(ex.message, true); }
  },
  cadastrar: async () => {
    try {
      const ok = await store.cadastrar($('#lgEmail').value.trim(), $('#lgSenha').value);
      if (ok) { toast('Conta criada'); await carregar(); }
      else toast('Conta criada. Confirme pelo link no seu e-mail e depois toque em Entrar.');
    } catch (ex) { toast(ex.message, true); }
  },
  sair: () => { store.sair(); esquecerHist(); st.token = ''; carregar(); },

  'apagar-token': async () => {
    if (!confirmar('Apagar a chave do Atalho? Os Atalhos que ainda usam essa chave param de funcionar.')) return;
    try {
      await store.apagarToken();
      st.token = ''; toast('Chave do Atalho apagada'); render();
    } catch (ex) { toast(ex.message, true); }
  },

  'add-regra': async () => {
    const termo = semAcento($('#rgTermo').value).trim();
    if (termo.length < 2) { toast('Escreva um termo com pelo menos 2 letras.', true); return; }
    st.prefs.regras = [{ termo, categoria: $('#rgCat').value }, ...st.prefs.regras.filter(r => r.termo !== termo)];
    limparRascunhos('rgTermo');
    await salvarPrefs(); render();
  },
  'rem-regra': async b => { st.prefs.regras.splice(Number(b.dataset.i), 1); await salvarPrefs(); render(); },
  'add-cat': async () => {
    const n = $('#ctNova').value.trim();
    if (!n) return;
    if ([...st.prefs.categorias, ...st.prefs.categoriasEntrada].some(c => semAcento(c) === semAcento(n))) { toast('Essa categoria já existe.', true); return; }
    const entrada = $('#ctTipo').value === 'entrada';
    (entrada ? st.prefs.categoriasEntrada : st.prefs.categorias).push(n);
    limparRascunhos('ctNova'); await salvarPrefs(); render();
    toast(`"${n}" adicionada às categorias de ${entrada ? 'entrada' : 'saída'}.`);
  },
  'rem-cat': async b => {
    const lista = b.dataset.lista === 'entrada' ? st.prefs.categoriasEntrada : st.prefs.categorias;
    const c = lista[Number(b.dataset.i)];
    const usados = st.tx.filter(t => t.categoria === c).length;
    if (usados && !confirmar(`${numero(usados)} lançamentos usam "${c}". Eles continuam com essa categoria. Remover da lista?`)) return;
    lista.splice(Number(b.dataset.i), 1); await salvarPrefs(); render();
  },

  'exportar-csv': () => {
    const linhas = [['data', 'descricao', 'valor', 'categoria', 'conta', 'pagamento', 'origem', 'parcela']];
    for (const t of [...st.tx].sort((a, b) => a.data.localeCompare(b.data))) {
      linhas.push([t.data, t.descricao, String(t.valor).replace('.', ','), t.categoria, t.conta, PAGAMENTOS[t.pagamento] || '', t.origem, rotuloParcela(t)]);
    }
    const csv = '﻿' + linhas.map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    baixar(`trex-finance-${hojeISO()}.csv`, csv, 'text/csv;charset=utf-8');
  },
  'exportar-json': () => baixar(`trex-finance-backup-${hojeISO()}.json`,
    JSON.stringify({ app: 'financas-pessoais', versao: VERSAO, exportado_em: new Date().toISOString(), transacoes: st.tx, prefs: st.prefs }, null, 2),
    'application/json'),
  migrar: async () => {
    const local = new LocalStore();
    const d = local._ler();
    const lista = d.transacoes, ajustes = temAjustes(d.prefs);
    if (!lista.length && !ajustes) return;
    const oque = [lista.length ? `${numero(lista.length)} ${lista.length === 1 ? 'lançamento' : 'lançamentos'}` : '', ajustes ? 'os ajustes (orçamento, patrimônio, regras e categorias)' : ''].filter(Boolean).join(' e ');
    if (!confirmar(`Enviar ${oque} deste aparelho para a nuvem?`)) return;
    try {
      if (lista.length) await store.salvarTransacoes(lista);
      if (ajustes) { mesclarPrefs(d.prefs); await store.salvarPrefs(st.prefs); }
      local._gravar({ ...local._ler(), transacoes: [], prefs: {} });
      toast(`${lista.length ? 'Lançamentos' : 'Ajustes'}${lista.length && ajustes ? ' e ajustes' : ''} enviados para a nuvem`); await carregar();
    } catch (ex) { toast(ex.message, true); }
  },
  'apagar-local': async () => {
    if (!confirmar('Apagar todos os lançamentos, capturas e ajustes deste aparelho? Baixe um backup antes, se quiser guardar.')) return;
    await new LocalStore().apagarTudo(); esquecerHist(); st.kpiAnt = {}; await carregar(); toast('Dados apagados');
  },
};

// ------------------------------------------------------------ Importar arquivo: fatura ou extrato (PDF / CSV / OFX)

let imp = null;

/**
 * Abre o arquivo na janela de importação. Com { direto: true } a fatura entra sem perguntar quando dá para confiar: cartão
 * reconhecido, leitura conferida e nada parecido com o que já está no app. Extrato de conta sempre abre a janela. Devolve o que aconteceu: importada, repetida (tudo já estava
 * no app), aberta (a janela ficou para a pessoa conferir) ou erro.
 */
async function abrirExtrato(arq, opts = {}) {
  const falha = m => { toast(m, true); return { status: 'erro', motivo: m }; };
  if (!arq) return { status: 'erro', motivo: 'sem arquivo' };
  if (arq.size > 8 * 1024 * 1024) return falha('Arquivo grande demais (mais de 8 MB).');
  let texto, buf;
  try { buf = await arq.arrayBuffer(); } catch { return falha('Não consegui abrir o arquivo.'); }
  // fatura em PDF: vira as mesmas linhas do CSV da fatura (Data;Estabelecimento;Portador;Valor;Parcela) e segue o caminho do CSV
  const ehPDF = /\.pdf$/i.test(arq.name) || arq.type === 'application/pdf' || new TextDecoder().decode(new Uint8Array(buf.slice(0, 5))) === '%PDF-';
  let pdf = null;
  if (ehPDF) {
    toast(opts.lote ? `Lendo o arquivo ${opts.lote}…` : 'Lendo o PDF…');
    try {
      const { lerPDF } = await import('./leitorpdf.js');
      const lido = await lerPDF(buf);
      // extrato de conta (tabela com a coluna Saldo) ou fatura de cartão
      const ext = lerExtratoPDF(lido.paginas, lido.linhas);
      pdf = ext ? { ...ext, tipo: 'extrato' } : { ...lerFaturaPDF(lido.linhas), tipo: 'fatura' };
    } catch (ex) {
      if (ex.code === 'senha') { $('#toast').classList.remove('on'); $('#dlgSenhaPdf').dataset.para = ''; $('#dlgSenhaPdf').showModal(); return { status: 'erro', motivo: 'PDF com senha' }; }
      return falha(ex.message || 'Não consegui ler este PDF.');
    }
    if (pdf.linhas.length < 2) return falha('Não encontrei lançamentos neste PDF. Ele precisa ser o extrato ou a fatura gerada pelo banco (com texto), não uma foto ou digitalização. Se não der, use o CSV ou OFX.');
    if (pdf.tipo === 'fatura') pdf.soma = somaLida(pdf.linhas, ehPagamentoFatura);
  } else {
    // o seletor mostra qualquer arquivo: foto, planilha do Excel e outros binários (têm byte zero) param aqui
    if (/^(image|video|audio)\//.test(arq.type) || new Uint8Array(buf.slice(0, 4000)).includes(0) || /\.(xlsx?|zip|docx?)$/i.test(arq.name)) return falha('Este arquivo não é uma fatura ou extrato. Escolha o PDF, CSV ou OFX que o banco gera.');
    try { texto = decodificar(buf); } catch { return falha('Não consegui abrir o arquivo.'); }
  }
  const memoria = st.prefs.importacao || {};
  if (!pdf && ehOFX(texto)) {
    const r = lerOFX(texto);
    if (!r.itens.length) return falha('Nenhum lançamento encontrado neste OFX.');
    const lembr = memoria[`ofx|${r.banco}|${r.conta}`] || {};
    const contaArq = [r.banco, r.conta && `final ${r.conta.replace(/\D/g, '').slice(-4)}`].filter(Boolean).join(' ');
    imp = { nome: arq.name, tipo: 'ofx', ofx: r, chave: `ofx|${r.banco}|${r.conta}`, ignoradas: r.ignorados, contaArq,
      conta: lembr.conta ?? contaArq,
      pagamento: lembr.pagamento ?? (r.cartao ? 'credito' : 'dinheiro'), semParceladas: !!lembr.semParceladas, lancarFuturas: lembr.lancarFuturas !== false };
    // cartão certo: a mesma conta do OFX já importada num cartão, ou o final do número dela
    if (r.cartao) {
      const num = r.conta.replace(/\D/g, '');
      if (num.length >= 4) imp.finais = [num.slice(-4)];
      const c = (r.conta && lembr.pagamento === 'credito' && cartaoPorChave(chaveCartao(lembr.conta || ''))) || cartaoPeloFinal(imp.finais);
      if (c) { imp.conta = c.conta; imp.pagamento = 'credito'; imp.cartaoCerto = true; }
    }
  } else {
    const linhas = pdf ? pdf.linhas : lerCSV(texto);
    if (linhas.length < 2) return falha('Não encontrei linhas neste arquivo. Use um CSV, OFX ou a fatura em PDF do banco.');
    const iCab = linhaCabecalho(linhas);
    const cab = linhas[iCab];
    // extrato em PDF: lembra por banco e conta (o cabeçalho é o mesmo para todos os bancos)
    const chave = pdf?.tipo === 'extrato' ? `pdfext|${pdf.banco}|${pdf.conta}` : `csv|${assinatura(cab)}`;
    const lembr = memoria[chave] || {};
    // a mesma conta já importada por OFX: usa o nome que ficou lembrado lá
    const doOFX = pdf?.tipo === 'extrato' && pdf.conta && Object.entries(memoria).find(([k, v]) => k.startsWith('ofx|') && v.conta && k.split('|').at(-1).replace(/\D/g, '').endsWith(pdf.conta.slice(-6)))?.[1].conta;
    const contaPDF = pdf?.tipo === 'extrato' ? doOFX || [pdf.banco, pdf.conta && `final ${pdf.conta.slice(-4)}`].filter(Boolean).join(' ') || 'Conta' : null;
    const mapa = lembr.mapa && lembr.mapa.data < cab.length ? { ...lembr.mapa } : adivinharMapa(cab);
    if (mapa.parcela === undefined) mapa.parcela = adivinharMapa(cab).parcela; // mapeamentos lembrados de antes da coluna de parcela
    imp = { nome: arq.name, tipo: 'csv', pdf, linhas, iCab, cab, mapa, chave, sep: mapa.valor < 0 && (mapa.entrada >= 0 || mapa.saida >= 0),
      conta: lembr.conta ?? contaPDF ?? arq.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 40),
      pagamento: lembr.pagamento ?? (mapa.inverter ? 'credito' : 'dinheiro'), semParceladas: !!lembr.semParceladas, lancarFuturas: lembr.lancarFuturas !== false };
    // fatura de cartão em CSV na primeira vez: o nome do arquivo não diz qual é o cartão; a pessoa escolhe
    imp.contaArq = imp.conta;
    if (imp.pagamento === 'credito' && (lembr.conta == null || !cartaoPorChave(chaveCartao(lembr.conta)))) imp.conta = '';
    imp.lembrado = !!lembr.mapa;
    // o final do cartão impresso na fatura em PDF (ou numa coluna do CSV) diz qual é, quando bate com um só cartão
    imp.finais = pdf ? (pdf.tipo === 'fatura' ? pdf.finais : []) : imp.pagamento === 'credito' ? finaisDoCSV(cab, linhas.slice(iCab + 1)) : [];
    const doFinal = cartaoPeloFinal(imp.finais);
    if (doFinal) { imp.conta = doFinal.conta; imp.pagamento = 'credito'; imp.cartaoCerto = true; }
  }
  imp.direto = !!opts.direto;
  // titular: o que já está guardado mais o nome do cabeçalho do extrato em PDF
  imp.titulares = juntarTitulares(st.prefs.titulares || [], pdf?.titular || []);
  imp.titularNovo = !!pdf?.titular && !(st.prefs.titulares || []).length;
  await montarImp();
  renderImp();
  if (opts.direto && !faltaConferir()) {
    if (importaSozinho()) {
      const n = await salvarImp($('#formImp [data-acao=imp-salvar]'));
      if (n) return { status: 'importada', n };
    } else if (jaEstaNoApp()) {
      toast(`Fatura ${imp.conta}: tudo já estava no app, nada a importar.`);
      return { status: 'repetida' };
    }
  }
  const dlg = $('#dlgImp');
  if (!dlg.open) dlg.showModal();
  return { status: 'aberta' };
}

// neste aparelho: abrir a janela sempre, mesmo com a fatura conferida
const LS_CONFERIR = 'fin:conferir';
const sempreConferir = () => { try { return localStorage.getItem(LS_CONFERIR) === '1'; } catch { return false; } };

let filaImp = Promise.resolve(), impSalvando = null;
/** Um lote por vez: arquivo escolhido enquanto o anterior termina espera a vez, nunca é ignorado. */
const importarArquivos = arqs => (filaImp = filaImp.then(() => importarLote(arqs)).catch(e => toast(e.message || 'Não consegui importar.', true)));

/**
 * Botão "Importar arquivo": uma ou várias faturas e extratos (PDF, CSV ou OFX), lidos no aparelho. A fatura conferida entra direto;
 * o resto abre a janela, e o próximo espera ela fechar. No fim, um aviso só, com Desfazer quando nada passou pela janela.
 */
async function importarLote(arqs) {
  if (!arqs.length) return;
  const cont = { importada: 0, repetida: 0, n: 0, pulada: 0, erros: [] };
  let janela = false;
  arqs.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
  abrirPasso();
  for (const [i, arq] of arqs.entries()) {
    hist.ate = Date.now() + 30000; // o lote inteiro é um passo só do Voltar
    impSalvando = null;
    let r;
    try { r = await abrirExtrato(arq, { direto: !sempreConferir(), lote: arqs.length > 1 ? `${i + 1} de ${arqs.length}` : '' }); }
    catch (e) { r = { status: 'erro', motivo: e.message || 'Arquivo inválido' }; }
    // só as janelas da importação: abrir o Lançar logo em seguida não prende o próximo arquivo
    const aberta = () => document.querySelector('#dlgImp[open], #dlgSenhaPdf[open]');
    if (aberta()) {
      janela = true;
      while (aberta()) await new Promise(ok => setTimeout(ok, 150));
      const n = await impSalvando;
      if (r.status === 'aberta') r = n ? { status: 'importada', n } : { status: 'pulada' };
      abrirPasso();
    }
    if (r.status === 'erro') cont.erros.push({ nome: arq.name, motivo: r.motivo }); else cont[r.status]++;
    cont.n += r.n || 0;
  }
  if (arqs.length === 1) {
    if (cont.erros.length && cont.erros[0].motivo !== 'PDF com senha') toast(cont.erros[0].motivo, true);
    return;
  }
  const f = (n, um, varios) => n && `${numero(n)} ${n === 1 ? um : varios}`;
  toast([cont.importada && `${f(cont.importada, 'arquivo importado', 'arquivos importados')} (${f(cont.n, 'lançamento', 'lançamentos')})`,
    f(cont.repetida, 'já estava no app', 'já estavam no app'), f(cont.pulada, 'cancelada', 'canceladas'),
    cont.erros.length && `não consegui ler ${cont.erros.map(e => e.nome).join(', ')}`].filter(Boolean).join('; '),
  cont.erros.length > 0, cont.importada && !janela ? { rot: 'Desfazer', fn: () => desfazer() } : null);
}

/**
 * Cartão da fatura pelos finais impressos nela: um único cartão cadastrado com um deles; ou o cartão que a pessoa já
 * escolheu antes para todos esses finais (se algum final é novo ou eles apontam para cartões diferentes, pergunta).
 */
function cartaoPeloFinal(finais) {
  if (!finais?.length) return null;
  const achados = cartoesAtivos().filter(c => c.final && finais.includes(c.final));
  if (achados.length === 1) return { conta: achados[0].conta, final: achados[0].final };
  if (achados.length) return null;
  const lembrados = finais.map(x => cartaoPorChave(chaveCartao(st.prefs.importacao?.[`final|${x}`]?.conta || '')));
  return lembrados.every(c => c && c.k === lembrados[0].k) ? { conta: lembrados[0].conta, final: finais[0] } : null;
}

/** Finais de cartão numa coluna própria do CSV ("Final do Cartão", "Cartão"). */
function finaisDoCSV(cab, linhas) {
  const i = cab.findIndex(c => /^((n[uú]mero|final) d[oe] )?cart[aã]o$/i.test(String(c).trim()));
  if (i < 0) return [];
  return [...new Set(linhas.map(l => String(l[i] ?? '').trim().match(/(?:^|\D)(\d{4})$/)?.[1]).filter(Boolean))];
}

/** CSV sem o final do cartão: é do cartão escolhido se só existe um, ou se as linhas e parcelas já lançadas são dele. */
function cartaoPelasLinhas() {
  const k = chaveCartao(imp.conta || '');
  if (!cartaoPorChave(k)) return false;
  if (cartoesAtivos().length === 1) return true;
  if (imp.rows.some(r => r.status === 'existe' && !r.alvo)) return true; // a mesma linha já importada neste cartão
  const alvos = imp.rows.filter(r => r.alvo && r.parc).map(r => chaveCartao(r.alvo.conta || ''));
  return alvos.length > 0 && alvos.every(x => x === k);
}

/** Linhas do arquivo que têm cara de lançamento e não foram lidas (data sem valor legível, valor sem data). */
function linhasIlegiveis() {
  if (imp.tipo === 'ofx') return imp.ignoradas;
  const m = imp.mapa;
  return imp.linhas.slice(imp.iCab + 1).filter(l => {
    const txt = String(l[m.valor] ?? '').trim(), v = numeroLivre(txt);
    return dataLivre(l[m.data]) ? !Number.isFinite(v) && !!txt : Number.isFinite(v) && v !== 0 && !/total|saldo/i.test(l.join(' '));
  }).length;
}

/** O arquivo é de conta (extrato), não de cartão. */
const ehExtrato = () => imp.pdf ? imp.pdf.tipo === 'extrato' : imp.pagamento !== 'credito';

/** O que impede a fatura de entrar direto (cartão, leitura ou total); '' quando está conferida. */
function faltaConferir() {
  if (ehExtrato()) return 'É um extrato de conta.';
  if (imp.pdf) {
    if (!imp.cartaoCerto) return imp.finais.length ? `O final do cartão (${imp.finais.join(', ')}) não bate com um único cartão cadastrado: escolha o cartão.` : 'Não achei o final do cartão no PDF: escolha o cartão.';
    return imp.pdf.total === null || Math.abs(imp.pdf.soma - imp.pdf.total) > 0.005 ? 'A soma lida não bateu com o total impresso.' : '';
  }
  // CSV e OFX não trazem o total impresso: só entram direto com formato, cartão, linhas e sinal sem dúvida
  if (imp.tipo === 'csv' && (!imp.lembrado || imp.sep)) return 'É a primeira vez deste formato de CSV: confira as colunas e o cartão. Na próxima ele já vem lembrado.';
  if (!imp.cartaoCerto && (imp.tipo === 'ofx' || imp.finais.length || !cartaoPelasLinhas())) return imp.finais?.length ? `O final do cartão (${imp.finais.join(', ')}) não bate com um único cartão cadastrado: escolha o cartão.` : 'O arquivo não diz de qual cartão é: confira o cartão.';
  const n = linhasIlegiveis();
  if (n) return `${numero(n)} ${n === 1 ? 'linha do arquivo não foi lida' : 'linhas do arquivo não foram lidas'}.`;
  const compras = imp.rows.filter(r => r.status !== 'fatura');
  if (compras.filter(r => r.valor < 0).length * 2 <= compras.length) return 'A maior parte das linhas entrou como crédito, não como gasto: confira o sinal dos valores.';
  return '';
}

/** Por que a fatura não entrou direto. */
function motivoConferir() {
  const falta = faltaConferir();
  if (falta) return falta;
  if (imp.rows.some(r => r.status === 'parecido' || r.status === 'repetido' || r.dupArq)) return 'Há lançamentos parecidos com os que já estão no app.';
  if (imp.rows.some(r => r.estorno)) return 'Há estorno de compra parcelada para decidir.';
  return 'Nada novo para importar.';
}

/** Conferida e sem nada para a pessoa decidir: pode entrar direto. */
const importaSozinho = () => !imp.rows.some(r => r.status === 'parecido' || r.status === 'repetido' || r.dupArq || r.estorno) && imp.rows.some(r => r.marcado && r.status !== 'existe');
/** A mesma fatura de novo: todas as linhas (fora o pagamento da anterior) já estão no app. */
const jaEstaNoApp = () => imp.rows.some(r => r.status === 'existe') && imp.rows.every(r => r.status === 'existe' || r.status === 'fatura') && !futurasImp().length && !removerImp().length;

/** Conferência do extrato em PDF pelo saldo: linha a linha e saldo inicial + entradas − saídas = saldo final impresso. */
function confExtratoHTML(e) {
  const fecha = e.saldoInicial !== null && Math.abs(e.saldoInicial + e.entradas - e.saidas - e.saldoFinal) < 0.005;
  const bateImp = (e.impresso.final === null || Math.abs(e.impresso.final - e.saldoFinal) < 0.005) && (e.impresso.inicial === null || Math.abs(e.impresso.inicial - e.saldoInicial) < 0.005);
  const n = e.linhas.length - 1;
  if (e.saldoFinal === null) return `<p class="imp-pdf-conf dif">Este extrato não traz o saldo em cada linha, então não deu para conferir a leitura. Confira os ${numero(n)} lançamentos abaixo antes de importar.</p>`;
  if (!e.quebras && fecha && bateImp) {
    return `<p class="imp-pdf-conf ok">Conferido pelo saldo: ${moeda(e.saldoInicial)} de saldo inicial + ${moeda(e.entradas)} de entradas − ${moeda(e.saidas)} de saídas = ${moeda(e.saldoFinal)}, o saldo final do extrato. ${numero(e.linhasOk + 1)} lançamentos lidos, todos fechando com o saldo da linha.</p>`;
  }
  // o saldo antes do primeiro lançamento lido não é o saldo inicial impresso: falta um pedaço do extrato
  const falta = !e.quebras && e.impresso.inicial !== null && Math.abs(e.impresso.inicial - e.saldoInicial) >= 0.005;
  if (falta) return `<p class="imp-pdf-conf dif">Atenção: faltam lançamentos deste extrato. O saldo inicial impresso é ${moeda(e.impresso.inicial)}, mas a leitura começa em ${moeda(e.saldoInicial)}. Não importe assim: use o OFX ou CSV desta conta.</p>`;
  return `<p class="imp-pdf-conf dif">Atenção: ${e.quebras ? `${numero(e.quebras)} ${e.quebras === 1 ? 'linha não fecha' : 'linhas não fecham'} com o saldo do extrato` : 'o saldo lido não bate com o impresso'}${e.impresso.final !== null && !bateImp ? ` (saldo final impresso ${moeda(e.impresso.final)}, lido ${moeda(e.saldoFinal)})` : ''}. Algum lançamento pode ter sido lido errado; confira a lista ou use o OFX/CSV desta conta.</p>`;
}

/** Parcela k/n desta compra já lançada no app como parte de uma série (criada à mão, por outra fatura ou agendada). */
function parcelaNaSerie(it, parc, usados, dataMes = it.data) {
  let melhor = null, dm = Infinity;
  for (const t of st.tx) {
    if (!t.serie_id || usados.has(t.id) || t.parcela !== parc.parcela || t.parcelas !== parc.parcelas) continue;
    // em centavos (246,68 − 246,66 em ponto flutuante passa de 0,02); a loja pode jogar o resto da divisão numa parcela
    if (Math.sign(t.valor) !== Math.sign(it.valor) || difCentavos(t.valor, it.valor) > folgaParcela(parc.parcelas)) continue;
    // a fatura pode repetir a data da compra em todas as parcelas (XP: 20/07 na 3/3 de setembro): vale a mais próxima entre
    // a data do arquivo e a mesma data já no mês da fatura
    const d = Math.min(...[it.data, dataMes].map(x => Math.abs(Date.parse(t.data) - Date.parse(x)) / 86400000));
    if (d > 45 || !((semelhanca(t.descricao, it.descricao) ?? 1) >= 0.5)) continue;
    if (d < dm) { melhor = t; dm = d; }
  }
  return melhor;
}

/** Nome do arquivo sem extensão nem " (1)" do navegador: o mesmo arquivo baixado de novo tem o mesmo nome-base. */
const nomeBaseArq = n => String(n || '').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/\s*\(\d+\)$/, '').trim();
/**
 * Lançamento que veio de OUTRA fatura (outro arquivo, guardado em outro mês) com a mesma linha.
 * Ex.: um crédito de R$ 10,00 "FARMACIA MODELO 12/03" que o banco repete em cada fatura da compra parcelada.
 * Importar o mesmo arquivo de novo (em qualquer mês) continua reconhecendo a linha, sem duplicar.
 */
function deOutraFatura(t) {
  const m = t.data.slice(0, 7);
  if (m === imp.mes || imp.manterDatas) return false; // extrato com as datas mantidas: cada linha no seu mês, sem "outra fatura"
  const rec = (st.prefs.importacoes || []).find(r => r.mes === m && r.ids.includes(t.id));
  return !!rec && nomeBaseArq(rec.nome) !== nomeBaseArq(imp.nome);
}

/**
 * Série que já existe para esta compra, mas sem esta parcela (ela foi excluída, ou a série veio de outra fatura):
 * mesma compra (descrição parecida, mesmo número de parcelas, valor na folga do arredondamento) com outra parcela
 * no mês certo (j meses antes ou depois). A parcela reimportada volta para a série, em vez de abrir outra.
 */
function serieDaCompra(it, parc, dataMes, conta) {
  const mesNum = d => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const alvoMes = mesNum(dataMes);
  let melhor = null, dm = Infinity;
  for (const t of st.tx) {
    if (!t.serie_id || t.recorrencia === 'mensal' || t.parcelas !== parc.parcelas || t.parcela === parc.parcela) continue;
    if (conta && chaveCartao(t.conta) !== chaveCartao(conta)) continue;
    if (Math.sign(t.valor) !== Math.sign(it.valor) || difCentavos(t.valor, it.valor) > folgaParcela(parc.parcelas)) continue;
    if (mesNum(t.data) - alvoMes !== t.parcela - parc.parcela) continue;
    if (!((semelhanca(t.descricao, it.descricao) ?? 1) >= 0.5)) continue;
    if (st.tx.some(x => x.serie_id === t.serie_id && x.parcela === parc.parcela)) continue;
    const d = Math.abs(Number(t.data.slice(8)) - Number(dataMes.slice(8)));
    if (d < dm) { melhor = t; dm = d; }
  }
  return melhor;
}

/** Lê os itens com o mapeamento atual e marca o que já existe. */
/** Totais, em centavos, das faturas de cartão importadas: servem para reconhecer o pagamento delas no extrato. */
function totaisDeFaturas() {
  const porId = new Map(st.tx.map(t => [t.id, t]));
  return new Set(importacoesVivas().filter(x => x.linhas && x.ids.some(id => porId.get(id)?.pagamento === 'credito'))
    .flatMap(x => [conferencia(x).total, Number(x.banco) || 0]).filter(v => v > 0).map(v => Math.round(v * 100)));
}

async function montarImp() {
  let itens;
  if (imp.tipo === 'ofx') itens = imp.ofx.itens;
  else {
    const m = imp.mapa;
    const ok = m.data >= 0 && (m.valor >= 0 || m.entrada >= 0 || m.saida >= 0);
    const r = ok ? converterLinhas(imp.linhas.slice(imp.iCab + 1), m) : { itens: [], ignoradas: imp.linhas.length - imp.iCab - 1 };
    itens = r.itens; imp.ignoradas = r.ignoradas;
  }
  // extrato de conta: só entradas e saídas de dinheiro; as linhas que informam o saldo não viram lançamento
  const deConta = imp.pagamento !== 'credito';
  imp.saldos = 0;
  if (deConta) { const n = itens.length; itens = itens.filter(it => !ehLinhaDeSaldo(it.descricao)); imp.saldos = n - itens.length; }
  const faturas = deConta ? totaisDeFaturas() : new Set();
  itens = itens.map(it => ({ ...it, parc: it.valor < 0 ? (it.parc || detectarParcela(it.descricao)) : null }));
  const ks = chaves(itens, { conta: imp.conta });
  const ids = await Promise.all(ks.map(uuidDe));
  const kp = chavesParcelas(itens, { conta: imp.conta });
  // mês em que as despesas ficam: a pessoa escolhe; começa no mês da maior parte das linhas
  if (!imp.mes) imp.mes = mesSugerido(itens.map(it => it.data)) || mesISO();
  // extrato de conta com vários meses: cada lançamento fica na sua data; fatura vai toda para um mês
  // (padrão só quando o arquivo é com certeza um extrato de conta: PDF de extrato ou OFX de conta; no CSV, a pessoa escolhe)
  const ehExtratoConta = imp.pdf?.tipo === 'extrato' || (imp.tipo === 'ofx' && !imp.ofx.cartao);
  if (imp.manterDatas === undefined) imp.manterDatas = ehExtratoConta && imp.pagamento !== 'credito' && new Set(itens.map(it => it.data.slice(0, 7))).size > 1;
  const mesAlvo = imp.manterDatas ? '' : imp.mes;
  const porId = new Map(st.tx.map(t => [t.id, t]));
  const usados = new Set(), daAgenda = new Set();
  const anteriores = [];
  imp.rows = [];
  for (const [i, it] of itens.entries()) {
    const tipo = it.valor > 0 ? 'entrada' : 'saida';
    const parc = it.parc;
    let id = ids[i], alvo = null, serie = null, fut = null, outra = null;
    if (parc) {
      // cada parcela tem identidade fixa (conta, loja, valor, k/n): a mesma parcela em outra fatura ou num arquivo repetido cai no mesmo id
      id = await uuidDe(kp[i].parcela(parc.parcela));
      alvo = [porId.get(id), porId.get(ids[i])].find(t => t && !usados.has(t.id)) || parcelaNaSerie(it, parc, usados, fixarNoMes(it.data, mesAlvo));
      if (alvo) usados.add(alvo.id);
      serie = alvo?.serie_id || serieDaCompra(it, parc, fixarNoMes(it.data, mesAlvo), imp.pagamento === 'credito' ? imp.conta : '')?.serie_id || await uuidDe(kp[i].serie);
      fut = [];
      for (let j = parc.parcela + 1; j <= parc.parcelas; j++) fut.push({ j, id: await uuidDe(kp[i].parcela(j)) });
    } else if (porId.has(id)) {
      const t = porId.get(id);
      // a mesma linha numa fatura diferente é outra cobrança: ganha um id próprio deste mês
      if (deOutraFatura(t)) { outra = t; id = await uuidDe(`${ks[i]}|${imp.mes}`); alvo = porId.get(id) || null; }
      else alvo = t;
    }
    // a data vai para o mês escolhido, mantendo o dia; a do arquivo fica guardada para mostrar e comparar
    const base = { ...it, data: fixarNoMes(it.data, mesAlvo), dataArq: it.data, ordem: i, id, parc };
    let status;
    if (alvo) {
      // já está no app: mesmo valor → nada a fazer; parcela com outro valor (ou importada antes sem série) → a fatura acerta.
      // A data dela fica onde está: importar o mesmo arquivo de novo, por engano, em outro mês não espalha a série.
      const igual = Math.abs(alvo.valor - it.valor) < 0.005 && (!parc || alvo.serie_id);
      status = igual ? 'existe' : 'agendada';
    } else status = ehPagamentoFatura(it.descricao) ? 'fatura' : 'novo';
    // boleto pago a um banco: é a fatura quando o valor é o total de uma fatura importada no app; senão, só avisa
    const aoBanco = deConta && status === 'novo' && it.valor < 0 && !parc && pagoAoBanco(it.descricao);
    if (aoBanco && faturas.has(Math.round(-it.valor * 100))) status = 'fatura';
    // Pix ou transferência entre contas do titular: só muda de conta. No extrato, é mostrado e fica fora da importação
    const titular = !alvo && status !== 'fatura' && !parc && ehMesmaTitularidade(it.descricao, imp.titulares || []);
    if (titular && deConta) status = 'titular';
    const talvezFatura = aoBanco && status === 'novo';
    // duplicidade com o que já está no app (de qualquer origem) e com as linhas anteriores do próprio arquivo
    let dup = null, dupArq = null;
    if (status === 'novo') {
      const doApp = outra ? st.tx.filter(x => x.id !== outra.id) : st.tx;
      dup = (deConta && lancadoPelaAgenda({ ...base, data: it.data }, imp.conta, daAgenda)) || acharDuplicado(base, doApp) || (base.data !== it.data ? acharDuplicado({ ...base, data: it.data }, doApp) : null);
      if (dup) status = 'parecido';
      else {
        dupArq = acharDuplicado(base, anteriores);
        // no mesmo arquivo, duas compras iguais no mesmo dia podem ser reais (dois cafés); a mesma parcela duas vezes não
        if (dupArq && parc) status = 'repetido';
      }
    }
    anteriores.push({ ...base, data: it.data });
    const desc = parc && !store.semSerie ? (alvo?.descricao || descBase(it.descricao)) : it.descricao; // sem as colunas de série, a parcela fica escrita na descrição
    imp.rows.push({ ...base, tipo, desc, alvo, serie, fut,
      cat: alvo?.categoria || (titular ? CAT_TRANSF : categorizar(it.descricao, tipo, st.prefs.regras)), titular, talvezFatura, status, dup, dupArq,
      marcado: (status === 'novo' || status === 'agendada') && !(parc && imp.semParceladas) });
  }
  // crédito de benefício e a reversão dele: os dois se anulam e ficam fora (contam como entrada e saída que não existiram)
  if (deConta) for (const x of imp.rows.filter(r => r.status === 'novo' && r.valor < 0 && ehReversaoDeCredito(r.descricao))) {
    const dist = r => Math.abs(Date.parse(r.dataArq) - Date.parse(x.dataArq)) / 86400000;
    const par = imp.rows.filter(r => r.status === 'novo' && Math.abs(r.valor + x.valor) < 0.005 && dist(r) <= 5).sort((a, b) => dist(a) - dist(b))[0];
    if (par) for (const r of [x, par]) { r.status = 'anulado'; r.marcado = false; }
  }
  // em ordem cronológica, já com as datas no mês escolhido
  imp.rows.sort((a, b) => a.data.localeCompare(b.data) || a.dataArq.localeCompare(b.dataArq) || a.ordem - b.ordem);
  // próximas parcelas: a parcela do arquivo fica no mês escolhido e as seguintes vão uma por mês depois dele.
  // As que já estão no app (outra série parecida, lançamento à mão) não são criadas de novo.
  for (const r of imp.rows) {
    for (const f of r.fut || []) {
      const t = { id: f.id, data: somarMesesData(r.alvo?.serie_id ? r.alvo.data : r.data, f.j - r.parc.parcela), descricao: r.desc, valor: r.valor, parcela: f.j, parcelas: r.parc.parcelas, serie_id: r.serie }; // série que já existe: segue as datas dela
      f.data = t.data;
      f.ja = porId.has(f.id) || st.tx.some(x => x.serie_id === r.serie && x.parcela === f.j) || !!acharDuplicado(t, st.tx);
    }
  }
  ligarManuais();
  acharEstornos();
  categoriasDosEstornos();
}

/** Gasto lançado à mão que a fatura também trouxe: vem marcado para juntar (fica um só, com o nome e a categoria da pessoa). */
function ligarManuais() {
  if (imp.pagamento !== 'credito' || !imp.conta.trim()) return;
  const k = chaveCartao(imp.conta), ja = new Set(imp.rows.flatMap(r => [r.alvo?.id, r.dup?.t.id]).filter(Boolean));
  const serve = t => t.valor < 0 && t.origem !== 'importado' && t.pagamento === 'credito' && !t.serie_id && chaveCartao(t.conta) === k;
  const novas = imp.rows.filter(r => r.status === 'novo' && r.valor < 0);
  const linhas = novas.map(r => ({ ...r, categoria: r.cat, row: r }));
  for (const p of paresManualFatura(st.tx.filter(t => serve(t) && !ja.has(t.id)), linhas, new Set(st.prefs.naoDuplicados || []))) {
    p.f.row.dup = { t: p.m, nivel: p.nivel, motivo: p.motivo }; p.f.row.status = 'parecido'; p.f.row.dupArq = null;
  }
  const usados = new Set();
  for (const r of imp.rows) {
    if (r.status !== 'parecido' || !r.dup || !serve(r.dup.t) || usados.has(r.dup.t.id)) continue;
    usados.add(r.dup.t.id);
    r.podeJuntar = true; r.descArq = r.desc; r.catArq = r.cat;
    juntarLinha(r, true);
  }
}
function juntarLinha(r, sim) {
  r.juntar = sim; r.marcado = true;
  r.desc = sim ? r.dup.t.descricao || r.descArq : r.descArq;
  r.cat = sim ? r.dup.t.categoria || r.catArq : r.catArq;
}

/** Crédito lançado num cartão devolve uma compra: usa as categorias de saída, já na categoria da compra quando dá para reconhecê-la. */
const ehEstornoImp = r => imp.pagamento === 'credito' && r.valor > 0;
function categoriasDosEstornos() {
  const creditos = imp.rows.filter(r => ehEstornoImp(r) && r.status !== 'fatura' && r.status !== 'existe');
  if (!creditos.length) return;
  const k = imp.conta.trim() ? chaveCartao(imp.conta) : '', noArq = new Set(imp.rows.map(r => r.alvo?.id || r.id));
  const doArq = imp.rows.filter(r => r.valor < 0).map(r => ({ id: r.id, data: r.dataArq, valor: r.valor, descricao: r.descricao, categoria: r.cat, parc: r.parc, fitid: r.fitid, row: r }));
  const doApp = st.tx.filter(t => t.valor < 0 && t.pagamento === 'credito' && !noArq.has(t.id) && (!k || chaveCartao(t.conta) === k));
  const usadas = new Set();
  for (const r of creditos) {
    const m = compraDoEstorno({ ...r, data: r.dataArq }, [...doArq, ...doApp], usadas);
    r.devolve = m?.compra || null;
    if (m) usadas.add(m.compra.id);
    r.cat = m?.compra.categoria || categorizar(r.descricao, 'saida', st.prefs.regras);
  }
}

/**
 * Estorno de compra parcelada: crédito do mesmo lugar, em até 45 dias, no valor de j parcelas.
 *  - j = parcelas já cobradas (k), e k < n: a compra foi cancelada e as próximas parcelas não vêm mais → não agendar e
 *    tirar as que já estão agendadas;
 *  - j = n (valor total): o banco devolveu tudo de uma vez e as parcelas seguintes continuam na fatura → mantém.
 * A compra pode estar no próprio arquivo ou já no app (importada antes).
 */
function acharEstornos() {
  const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
  const compras = imp.rows.filter(r => r.parc && r.valor < 0).map(r => ({ serie: r.serie, v: -r.valor, k: r.parc.parcela, n: r.parc.parcelas, desc: r.descricao, data: r.data, row: r }));
  const noArq = new Set(compras.map(c => c.serie));
  const porSerie = new Map();
  for (const t of st.tx) if (t.serie_id && t.recorrencia !== 'mensal' && t.valor < 0 && !noArq.has(t.serie_id)) porSerie.set(t.serie_id, [...(porSerie.get(t.serie_id) || []), t]);
  const usadas = new Set();
  for (const c of imp.rows) {
    c.estorno = null;
    if (c.valor <= 0 || c.status === 'fatura') continue;
    // parcelas já cobradas até o mês do crédito, nas séries que estão no app
    const doApp = [...porSerie.values()].map(ts => {
      const ate = ts.filter(t => t.data.slice(0, 7) <= c.data.slice(0, 7)).sort((a, b) => a.parcela - b.parcela);
      const ult = ate.at(-1);
      return ult && { serie: ult.serie_id, v: -ult.valor, k: ult.parcela, n: ult.parcelas, desc: ult.descricao, data: ult.data };
    }).filter(Boolean);
    let melhor = null;
    for (const p of [...compras, ...doApp]) {
      if (usadas.has(p.serie) || dias(p.data, c.data) > 45 || !((semelhanca(p.desc, c.descricao) ?? 0) >= 0.5)) continue;
      const j = Math.round(c.valor / p.v);
      if (j < 1 || j > p.n || difCentavos(c.valor, j * p.v) > 2 * j) continue;
      if (j !== p.n && j !== p.k) continue;
      if (!melhor || dias(p.data, c.data) < dias(melhor.p.data, c.data)) melhor = { p, j };
    }
    if (!melhor) continue;
    const { p, j } = melhor;
    usadas.add(p.serie);
    const cancela = j === p.k && p.k < p.n;
    c.estorno = { serie: p.serie, desc: descBase(p.desc), k: p.k, n: p.n, total: j === p.n, cancela,
      remover: cancela ? st.tx.filter(t => t.serie_id === p.serie && t.parcela > p.k).map(t => t.id) : [] };
    if (c.cancelar === undefined) c.cancelar = true;
  }
}

/** Séries de compras estornadas (canceladas) que esta importação não deve agendar. */
function seriesCanceladas() {
  return new Set(imp.rows.filter(c => c.estorno?.cancela && c.cancelar && (c.marcado || c.status === 'existe')).map(c => c.estorno.serie));
}
const removerImp = () => { const fora = seriesCanceladas(); return [...new Set(imp.rows.filter(c => c.estorno && fora.has(c.estorno.serie)).flatMap(c => c.estorno.remover))]; };

/** Parcelas futuras que a importação vai agendar, com a categoria escolhida na linha. */
function futurasImp() {
  if (!imp.lancarFuturas || imp.semParceladas || store.semSerie) return [];
  const conta = imp.conta.trim();
  const vale = r => r.marcado || r.status === 'existe';
  const ja = new Set(imp.rows.filter(vale).map(r => r.id));
  const tem = new Set(imp.rows.filter(r => vale(r) && r.parc).map(r => `${r.serie}|${r.parc.parcela}`));
  const out = [];
  const canceladas = seriesCanceladas();
  for (const r of imp.rows) {
    if (!r.parc || !vale(r) || canceladas.has(r.serie)) continue;
    for (const f of r.fut) {
      if (f.ja || ja.has(f.id) || tem.has(`${r.serie}|${f.j}`)) continue;
      ja.add(f.id); tem.add(`${r.serie}|${f.j}`);
      out.push({ id: f.id, data: f.data, descricao: r.desc, valor: r.valor, categoria: r.cat, conta: imp.pagamento === 'credito' && conta ? conta : (r.alvo?.conta || conta),
        pagamento: imp.pagamento || null, origem: 'importado', captura_id: null,
        serie_id: r.serie, parcela: f.j, parcelas: r.parc.parcelas, recorrencia: 'parcelada' });
    }
  }
  return out;
}

/** Reconhecidos mas não lançados: não são receita nem despesa. A pessoa ainda pode marcar um a um. */
const foraImp = r => r.status === 'fatura' || r.status === 'titular' || r.status === 'anulado';
const IMP_TAG = { existe: 'já importado', agendada: 'parcela já lançada', fatura: 'pagamento de fatura', parecido: 'possível duplicidade', repetido: 'repetido no arquivo', anulado: 'crédito revertido' };
const IMP_TAG_PL = { existe: 'já importados', agendada: 'parcelas já lançadas', fatura: 'pagamentos de fatura', parecido: 'possíveis duplicidades', repetido: 'repetidos no arquivo', anulado: 'linhas que se anulam (crédito e reversão)' };
const descDup = d => `${esc(d.t.descricao || d.t.categoria || 'sem descrição')} · ${dataCurta(d.t.data)} · ${moedaSinal(d.t.valor)}`;

/** Opções do mês: do mais antigo do arquivo (ou 12 meses antes) até 3 meses depois do mais recente. */
function mesesImp() {
  const ms = imp.rows.map(r => r.dataArq.slice(0, 7)).concat(imp.mes, mesISO()).sort();
  const out = [];
  for (let m = somarMes(ms[0] < somarMes(imp.mes, -12) ? ms[0] : somarMes(imp.mes, -12), 0), fim = somarMes(ms.at(-1), 3); m <= fim; m = somarMes(m, 1)) out.push(m);
  return out.reverse();
}

/** Importação no crédito: de qual cartão é esta fatura (um cartão do app, o do arquivo como novo, ou adicionar). */
function cartaoImpHTML() {
  const k = imp.conta.trim() ? chaveCartao(imp.conta) : '';
  const existe = k && cartaoPorChave(k);
  return `<label class="campo"><span>Cartão</span><select data-imp="cartao">
      <option value="" ${k ? '' : 'selected'}>Escolha o cartão desta fatura</option>
      ${cartoesAtivos().map(c => `<option value="${esc(c.k)}" ${c.k === k ? 'selected' : ''}>${esc(rotuloCartao(c))}</option>`).join('')}
      ${k && !existe ? `<option value="__arq" selected>${esc(rotuloCartao(nomeCartao(imp.conta)))} (novo, deste arquivo)</option>` : ''}
      <option value="__novo">＋ Adicionar cartão…</option></select>
    ${imp.erroCartao ? '<span class="erro-campo" role="alert">Escolha o cartão desta fatura. Se ele não está na lista, escolha "Adicionar cartão".</span>' : ''}</label>`;
}

function renderImp() {
  const f = $('#formImp');
  const rows = imp.rows;
  const marc = rows.filter(r => r.marcado);
  const n = k => rows.filter(r => r.status === k).length;
  const datas = rows.map(r => r.data).sort();
  const colOpts = (sel, vazio) => `${vazio ? `<option value="-1">${vazio}</option>` : ''}${imp.cab.map((c, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(c || `coluna ${i + 1}`)}</option>`).join('')}`;
  const m = imp.mapa || {};
  const separadas = imp.tipo === 'csv' && imp.sep;
  const parcs = rows.filter(r => r.parc && r.status !== 'existe');
  const nParc = parcs.length, somaParc = arred(-parcs.reduce((s, r) => s + r.valor, 0));
  const somaE = arred(marc.filter(r => r.valor > 0).reduce((s, r) => s + r.valor, 0));
  const somaS = arred(-marc.filter(r => r.valor < 0).reduce((s, r) => s + r.valor, 0));
  // parcelas desta fatura que já estão lançadas no app (de faturas anteriores): não entram de novo, mas contam no total do mês
  const jaParc = jaNoAppImp();
  const somaJa = arred(-jaParc.reduce((s, x) => s + x.t.valor, 0));
  const soParc = jaParc.every(x => x.r.parc);
  const totalImp = arred(somaE - somaS - somaJa);
  const nFora = rows.filter(r => r.dataArq && r.dataArq !== r.data).length;
  const futs = futurasImp();
  const futPor = new Map();
  for (const t of futs) futPor.set(t.serie_id, [...(futPor.get(t.serie_id) || []), t]);
  const nNovos = marc.filter(r => r.status !== 'agendada').length, nAtual = marc.length - nNovos;
  const nRem = removerImp().length;
  const tits = rows.filter(r => r.titular), nTit = tits.length;
  const talvez = rows.filter(r => r.talvezFatura), nTalvez = talvez.filter(r => r.marcado).length;
  const podeFut = rows.some(r => r.fut?.length) && !store.semSerie;
  const botao = [nNovos && `${numero(nNovos)} ${nNovos === 1 ? 'lançamento' : 'lançamentos'}`, futs.length && `${numero(futs.length)} ${futs.length === 1 ? 'parcela futura' : 'parcelas futuras'}`,
    nAtual && `${numero(nAtual)} ${nAtual === 1 ? 'parcela atualizada' : 'parcelas atualizadas'}`].filter(Boolean);
  const botaoRem = nRem ? ` e excluir ${numero(nRem)} ${nRem === 1 ? 'parcela cancelada' : 'parcelas canceladas'}` : '';
  f.innerHTML = `
    <div class="sheet-cab"><h2 id="impTitulo">${ehExtrato() ? 'Importar extrato' : 'Importar fatura'}</h2><button type="button" class="btn-icone" data-acao="imp-fechar" aria-label="Fechar">×</button></div>
    <p class="imp-arq"><b>${esc(imp.nome)}</b> · ${imp.tipo === 'ofx' ? `OFX${imp.ofx.cartao ? ' de cartão' : ''}` : imp.pdf?.tipo === 'extrato' ? `PDF do extrato${imp.pdf.banco ? ` ${esc(imp.pdf.banco)}` : ''}` : imp.pdf ? `PDF da fatura${imp.pdf.banco ? ` ${esc(imp.pdf.banco)}` : ''}${imp.pdf.vencimento ? `, vencimento ${dataCurta(imp.pdf.vencimento)}` : ''}` : 'CSV'}${rows.length ? ` · ${numero(rows.length)} ${rows.length === 1 ? 'lançamento' : 'lançamentos'} de ${dataCurta(datas[0])} a ${dataCurta(datas.at(-1))}${datas.at(-1).slice(0, 4) !== hojeISO().slice(0, 4) ? ` de ${datas.at(-1).slice(0, 4)}` : ''}` : ''}</p>
    ${imp.direto && ehExtrato() ? `<p class="nota imp-conferir">Reconhecido como extrato de conta. Confira a lista e toque em Importar.${imp.pdf ? '' : ' Se for fatura de cartão, mude a forma de pagamento para Crédito.'}</p>` : imp.direto ? `<div class="alerta alerta-lim imp-conferir"><span>Esta fatura precisa da sua conferência. ${esc(motivoConferir())} Confira e toque em Importar.</span></div>` : ''}
    ${imp.pdf?.tipo === 'extrato' ? confExtratoHTML(imp.pdf) : ''}
    ${imp.pdf?.tipo === 'fatura' && imp.pdf.total !== null ? `<p class="imp-pdf-conf ${imp.pdf.soma === imp.pdf.total ? 'ok' : 'dif'}">${imp.pdf.soma === imp.pdf.total ? `Conferido: os lançamentos lidos somam ${moeda(imp.pdf.soma)}, o mesmo total impresso na fatura.` : `Atenção: os lançamentos lidos somam ${moeda(imp.pdf.soma)}, mas o total impresso na fatura é ${moeda(imp.pdf.total)} (diferença de ${moeda(Math.abs(arred(imp.pdf.total - imp.pdf.soma)))}). Confira se falta alguma linha; se puder, use o CSV ou OFX desta fatura.`} Pagamento da fatura anterior não entra na soma.</p>` : ''}
    <div class="imp-mes">
      <label class="campo"><span>Em qual mês estas despesas entram?</span><select data-imp="mes"><option value="datas" ${imp.manterDatas ? 'selected' : ''}>Cada lançamento na sua data (extrato)</option>${mesesImp().map(m => `<option value="${m}" ${!imp.manterDatas && m === imp.mes ? 'selected' : ''}>${esc(nomeMes(m))}</option>`).join('')}</select></label>
      <small>${imp.manterDatas ? (() => { const ms = [...new Set(rows.map(r => r.data.slice(0, 7)))].sort(); return `Cada lançamento fica na data do arquivo${ms.length > 1 ? `: ${numero(ms.length)} meses, de ${esc(nomeMes(ms[0]))} a ${esc(nomeMes(ms.at(-1)))}` : ''}. Use um mês só para fatura de cartão.`; })() : nFora ? `${numero(nFora)} ${nFora === 1 ? 'linha tem data de outro mês e passa' : 'linhas têm data de outro mês e passam'} para ${esc(nomeMes(imp.mes))}, no mesmo dia. ` : 'Todas as linhas já são deste mês. '}${imp.manterDatas ? '' : 'Compras parceladas: a parcela do arquivo fica neste mês e as seguintes vão para os meses depois.'}</small>
    </div>
    ${imp.tipo === 'csv' ? `<fieldset class="imp-mapa"><legend>Colunas do arquivo</legend>
      <label class="campo"><span>Data</span><select data-imp="data">${colOpts(m.data, 'escolha')}</select></label>
      <label class="campo"><span>Descrição</span><select data-imp="descricao">${colOpts(m.descricao, 'nenhuma')}</select></label>
      ${separadas ? `<label class="campo"><span>Entradas</span><select data-imp="entrada">${colOpts(m.entrada, 'nenhuma')}</select></label>
      <label class="campo"><span>Saídas</span><select data-imp="saida">${colOpts(m.saida, 'nenhuma')}</select></label>` : `<label class="campo"><span>Valor</span><select data-imp="valor">${colOpts(m.valor, 'escolha')}</select></label>`}
      <label class="campo"><span>Parcela (opcional)</span><select data-imp="parcela">${colOpts(m.parcela ?? -1, 'nenhuma')}</select></label>
      <label class="imp-chk"><input type="checkbox" data-imp="separadas" ${separadas ? 'checked' : ''}> Entradas e saídas em colunas separadas</label>
      <label class="imp-chk"><input type="checkbox" data-imp="inverter" ${m.inverter ? 'checked' : ''}> Valores positivos são gastos (fatura de cartão)</label>
    </fieldset>` : ''}
    <div class="imp-op">
      <label class="campo"><span>Forma de pagamento das saídas</span><select data-imp="pagamento">
        <option value="credito" ${imp.pagamento === 'credito' ? 'selected' : ''}>Crédito</option>
        <option value="dinheiro" ${imp.pagamento === 'dinheiro' ? 'selected' : ''}>Dinheiro, débito ou Pix</option>
        <option value="" ${!imp.pagamento ? 'selected' : ''}>Não informar</option></select></label>
      ${imp.pagamento === 'credito' ? cartaoImpHTML() : `<label class="campo"><span>Conta</span><input data-imp="conta" value="${esc(imp.conta)}" maxlength="60" placeholder="Ex.: Itaú conta corrente"></label>`}
    </div>
    ${imp.pagamento !== 'credito' ? `<div class="imp-tit">
      <label class="campo"><span>Titular das contas</span><input data-imp="titular" value="${esc((imp.titulares || []).join('; '))}" maxlength="200" placeholder="Seu nome como aparece no extrato" autocomplete="name"></label>
      <small>${(imp.titulares || []).length ? `${nTit ? `${numero(nTit)} ${nTit === 1 ? 'Pix ou transferência' : 'Pix e transferências'} com este nome (${[[arred(tits.filter(r => r.valor > 0).reduce((a, r) => a + r.valor, 0)), 'recebidos'], [arred(-tits.filter(r => r.valor < 0).reduce((a, r) => a + r.valor, 0)), 'enviados']].filter(([v]) => v).map(([v, k]) => `${moeda(v)} ${k}`).join(', ')}) ${nTit === 1 ? 'fica' : 'ficam'} fora da importação` : 'Nenhum Pix ou transferência com este nome neste arquivo'}. Dinheiro entre contas suas não é receita nem despesa. Se algum for, marque-o na lista.${imp.titularNovo ? ' O nome veio do cabeçalho do extrato.' : ''} Mais de um nome: separe com ponto e vírgula.` : 'Escreva o seu nome: sem ele, Pix e transferências entre contas suas entram como receita ou despesa.'}</small>
    </div>` : ''}
    <label class="imp-chk imp-parc-op"><input type="checkbox" data-imp="semParceladas" ${imp.semParceladas ? 'checked' : ''}>
      <span>Não importar compras parceladas <small>${nParc ? `${numero(nParc)} ${nParc === 1 ? 'parcela encontrada' : 'parcelas encontradas'}, ${moeda(somaParc)}` : `nenhuma parcela encontrada neste arquivo${imp.tipo === 'csv' ? '; se o banco põe a parcela numa coluna, escolha-a em "Parcela" acima' : ''}`}</small></span></label>
    ${podeFut ? `<label class="imp-chk imp-fut-op"><input type="checkbox" data-imp="lancarFuturas" ${imp.lancarFuturas && !imp.semParceladas ? 'checked' : ''} ${imp.semParceladas ? 'disabled' : ''}>
      <span>Lançar as próximas parcelas (agendadas) <small>${imp.semParceladas ? 'as parceladas estão fora desta importação' : futs.length ? `${numero(futs.length)} ${futs.length === 1 ? 'parcela futura' : 'parcelas futuras'}, ${moeda(-futs.reduce((s, t) => s + t.valor, 0))}. Quando a próxima fatura trouxer a parcela, ela é reconhecida e não entra de novo` : 'as próximas parcelas destas compras já estão no app'}</small></span></label>` : ''}
    ${rows.length ? `<div class="imp-resumo">
      <span>${numero(marc.length)} de ${numero(rows.length)} marcados · entradas <b class="pos">${moeda(somaE)}</b> · saídas <b class="neg">${moeda(somaS)}</b>${jaParc.length ? ` · ${soParc ? (jaParc.length === 1 ? 'parcela já lançada' : `${numero(jaParc.length)} parcelas já lançadas`) : `${numero(jaParc.length)} já no app`} <b class="${somaJa < 0 ? 'pos' : 'neg'}">${moeda(Math.abs(somaJa))}</b>` : ''} · total <b class="${totalImp < 0 ? 'neg' : totalImp > 0 ? 'pos' : ''}" title="Entradas − saídas${jaParc.length ? ' − o que desta fatura já estava no app (não entra de novo)' : ''}">${moedaSinal(totalImp)}</b></span>
      <span class="imp-tags">${['existe', 'agendada', 'fatura', 'parecido', 'repetido', 'anulado'].filter(k => n(k)).map(k => `<span class="etq imp-etq-${k === 'repetido' ? 'parecido' : k === 'anulado' ? 'tit' : k === 'agendada' ? 'existe' : k}">${numero(n(k))} ${n(k) === 1 ? IMP_TAG[k] : IMP_TAG_PL[k]}</span>`).join('')}${nParc ? `<span class="etq imp-etq-parc">${numero(nParc)} ${nParc === 1 ? 'parcelada' : 'parceladas'}${imp.semParceladas ? ', fora da importação' : ''}</span>` : ''}${nTit ? `<span class="etq imp-etq-tit">${numero(nTit)} de mesma titularidade</span>` : ''}${imp.saldos ? `<span class="etq imp-etq-existe">${numero(imp.saldos)} ${imp.saldos === 1 ? 'linha de saldo ignorada' : 'linhas de saldo ignoradas'}</span>` : ''}</span>
      <span><button type="button" class="link" data-acao="imp-todos" data-v="1">Marcar todos</button> · <button type="button" class="link" data-acao="imp-todos" data-v="0">Nenhum</button></span>
    </div>
    ${talvez.length ? `<div class="alerta alerta-lim imp-talvez"><span>${talvez.length === 1 ? '1 pagamento a banco pode ser fatura de cartão' : `${numero(talvez.length)} pagamentos a bancos podem ser faturas de cartão`} (${moeda(-talvez.reduce((s, r) => s + r.valor, 0))}). ${nTalvez ? 'Se você também importa essas faturas, deixe fora para não contar duas vezes.' : 'Estão fora da importação.'} <button type="button" class="link" data-acao="imp-talvez" data-v="${nTalvez ? 0 : 1}">${nTalvez ? 'Deixar fora' : 'Trazer de volta'}</button></span></div>` : ''}
    <div class="imp-lista">${rows.map((r, i) => `<div class="imp-l ${r.marcado ? '' : 'imp-off'}">
      <input type="checkbox" data-imp-i="${i}" ${r.marcado ? 'checked' : ''} ${r.status === 'existe' || (r.parc && imp.semParceladas) ? 'disabled' : ''} aria-label="Importar ${esc(r.descricao)} ${moeda(r.valor)}">
      <span class="imp-d">${dataCurta(r.data)}${r.dataArq && r.dataArq !== r.data ? `<small class="imp-d-arq" title="Data no arquivo">era ${dataCurta(r.dataArq)}</small>` : ''}</span>
      <span class="imp-desc">${esc(r.descricao || '(sem descrição)')}${r.parc ? `<span class="etq imp-etq-parc" title="Compra parcelada">parcela ${r.parc.parcela}/${r.parc.parcelas}</span>` : ''}${r.titular ? '<span class="etq imp-etq-tit" title="Pix ou transferência entre contas suas: fica fora de receitas e despesas">mesma titularidade</span>' : ''}${r.talvezFatura ? '<span class="etq imp-etq-aviso" title="Pago a um banco. Se for a fatura de um cartão que você também importa, desmarque para não contar duas vezes">pode ser fatura: confira</span>' : ''}${r.status !== 'novo' && r.status !== 'titular' ? `<span class="etq imp-etq-${r.status === 'repetido' ? 'parecido' : r.status === 'anulado' ? 'tit' : r.status === 'agendada' ? 'existe' : r.status}">${r.status === 'existe' && r.parc ? IMP_TAG.agendada : IMP_TAG[r.status]}</span>` : r.dupArq ? '<span class="etq imp-etq-aviso">igual a outra linha</span>' : ''}${r.status === 'agendada' ? `<small class="imp-fut">Lançada em ${dataCurta(r.alvo.data)} de ${r.alvo.data.slice(0, 4)}, ${moedaSinal(r.alvo.valor)}: ${Math.abs(r.alvo.valor - r.valor) < 0.005 ? 'liga à série desta compra' : 'acerta o valor pela fatura'}, sem lançar de novo</small>` : ''}${futPor.get(r.serie) && futPor.get(r.serie)[0].parcela === r.parc.parcela + 1 ? `<small class="imp-fut">Agenda ${futPor.get(r.serie).length === 1 ? `a parcela ${futPor.get(r.serie)[0].parcela}/${r.parc.parcelas} em ${dataCurta(futPor.get(r.serie)[0].data)}` : `as parcelas ${futPor.get(r.serie)[0].parcela}/${r.parc.parcelas} a ${futPor.get(r.serie).at(-1).parcela}/${r.parc.parcelas}, de ${dataCurta(futPor.get(r.serie)[0].data)} a ${dataCurta(futPor.get(r.serie).at(-1).data)} de ${futPor.get(r.serie).at(-1).data.slice(0, 4)}`}</small>` : ''}${r.estorno ? `<span class="etq imp-etq-estorno">estorno de compra parcelada</span>${r.estorno.cancela
        ? `<label class="imp-estorno"><input type="checkbox" data-imp-estorno="${i}" ${r.cancelar ? 'checked' : ''}> Compra cancelada: não lançar as próximas parcelas de ${esc(r.estorno.desc)} (${r.estorno.k + 1}/${r.estorno.n} a ${r.estorno.n}/${r.estorno.n})${r.estorno.remover.length ? ` e excluir ${r.estorno.remover.length === 1 ? 'a agendada' : `as ${numero(r.estorno.remover.length)} agendadas`}` : ''}</label>`
        : `<small class="imp-fut">Devolve o valor total de ${esc(r.estorno.desc)} (${r.estorno.n} parcelas). As próximas parcelas continuam vindo na fatura e ficam agendadas.</small>`}` : ''}${r.devolve && !r.estorno ? `<small class="imp-fut">Devolve ${esc(descBase(r.devolve.descricao))} de ${dataCurta(r.devolve.data)}${r.catManual ? '' : ': mesma categoria da compra'}</small>` : ''}${r.podeJuntar ? `<label class="imp-estorno imp-juntar"><input type="checkbox" data-imp-juntar="${i}" ${r.juntar && r.marcado ? 'checked' : ''}> <span>Juntar com o que você lançou: <b>${descDup(r.dup)}</b>. ${r.juntar && r.marcado ? 'Fica um só, com o seu nome e a sua categoria.' : r.marcado ? 'Desligado: ficam os dois, como compras diferentes.' : 'Esta linha não será importada: fica só o seu.'}</span></label>` : r.dup ? `<small class="imp-dup">Já existe: ${descDup(r.dup)} (${esc(r.dup.motivo)})</small>` : r.dupArq ? `<small class="imp-dup">Outra linha do arquivo: ${descDup(r.dupArq)}${r.status === 'repetido' ? '' : '. Se forem duas compras, deixe marcada.'}</small>` : ''}</span>
      <select data-imp-cat="${i}" aria-label="Categoria" ${r.status === 'existe' ? 'disabled' : ''}>${(l => l.concat(l.includes(r.cat) ? [] : [r.cat]))(categoriasDoTipo(st.prefs, ehEstornoImp(r) ? 'saida' : r.tipo)).map(c => `<option ${c === r.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <span class="imp-v ${clsValor(r.valor)}">${moedaSinal(r.valor)}</span>
    </div>`).join('')}</div>` : `<div class="alerta alerta-lim"><span>${imp.tipo === 'csv' ? 'Nenhuma linha virou lançamento com essas colunas. Escolha a coluna da data e a do valor acima.' : 'Nenhum lançamento no arquivo.'}</span></div>`}
    ${confImpHTML()}
    ${imp.ignoradas ? `<p class="nota">${numero(imp.ignoradas)} ${imp.ignoradas === 1 ? 'linha ficou de fora' : 'linhas ficaram de fora'} por não ter data ou valor (saldos, totais, linhas vazias).</p>` : ''}
    <p class="nota">${imp.pagamento !== 'credito' ? 'Só entram entradas e saídas de dinheiro. Pix e transferências entre contas suas, pagamentos de fatura' : 'Pagamentos de fatura'} e possíveis duplicidades (mesmo valor e lugar em datas próximas, ou a mesma parcela) vêm desmarcados, para não contar duas vezes.${imp.pagamento === 'credito' ? ' O que você lançou à mão no mesmo cartão vem marcado para juntar.' : ''} A parcela é lida da descrição do extrato (como "Parcela 2/6"). Cada parcela tem identidade própria (conta, loja, valor e número): importar de novo o mesmo extrato, ou a fatura seguinte, não duplica nada. Mudar a categoria de uma parcela muda a da compra inteira.</p>
    <div class="sheet-acoes imp-pe">
      <button type="button" class="btn" data-acao="imp-fechar">Cancelar</button>
      <button type="button" class="btn btn-prim" data-acao="imp-salvar" ${botao.length || nRem ? '' : 'disabled'}>${botao.length ? `Importar ${botao.join(' + ')}${botaoRem}` : nRem ? `Excluir ${numero(nRem)} ${nRem === 1 ? 'parcela cancelada' : 'parcelas canceladas'}` : 'Importar nada'}</button>
    </div>`;
}

/**
 * Repetidos que já estão no app no mês desta importação (no cartão da fatura, quando é crédito):
 * para cada grupo, sugere excluir todos menos um. Fica o que a fatura reconhece (a linha aponta para ele),
 * senão o lançado à mão, senão o mais antigo.
 */
function duplicadosImp() {
  const doCartao = imp.pagamento === 'credito' && imp.conta.trim() ? chaveCartao(imp.conta) : '';
  const base = st.tx.filter(t => t.data.startsWith(imp.mes) && (!doCartao || (t.pagamento === 'credito' && chaveCartao(t.conta) === doCartao)));
  const reconhecidos = new Set(imp.rows.flatMap(r => [r.alvo?.id, r.dup?.t.id, r.status === 'existe' ? r.id : null]).filter(Boolean));
  const porId = new Map(base.map(t => [t.id, t]));
  return gruposDuplicados(base, new Set(st.prefs.naoDuplicados || [])).map(g => {
    const txs = g.ids.map(id => porId.get(id)).sort((a, b) => a.data.localeCompare(b.data) || String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
    const fica = txs.find(t => reconhecidos.has(t.id)) || txs.find(t => t.origem === 'manual') || txs[0];
    return { ...g, txs, fica, chave: g.ids.slice().sort().join('|') };
  });
}

/**
 * Linhas da fatura que já estão no app e não serão importadas de novo: a mesma linha (ou parcela) importada antes
 * e a que parece já ter sido lançada (à mão ou por outra importação). Cada lançamento do app conta uma vez só.
 */
function jaNoAppImp() {
  const usados = new Set(imp.rows.filter(r => r.marcado && r.status === 'agendada').map(r => r.alvo.id));
  const out = [];
  for (const r of imp.rows) {
    if (r.marcado) continue;
    const t = r.status === 'existe' ? r.alvo || st.tx.find(x => x.id === r.id) : r.status === 'parecido' ? r.dup?.t : null;
    if (!t || usados.has(t.id)) continue;
    usados.add(t.id); out.push({ r, t });
  }
  return out;
}

/** Total da fatura como vai ficar no app (despesa positiva; créditos abatem), separado em já no app e importado agora. */
function totaisConfImp() {
  const marc = imp.rows.filter(r => r.marcado);
  const agora = arred(-marc.reduce((s, r) => s + r.valor, 0));
  const jl = jaNoAppImp();
  const ja = arred(-jl.reduce((s, x) => s + x.t.valor, 0));
  return { agora, ja, total: arred(agora + ja), nJa: jl.length, nAgora: marc.length };
}

/** Resultado da comparação com o total do banco: bate, ou a diferença com um palpite de qual linha explica. */
function confBancoImpHTML() {
  const banco = imp.banco;
  if (!(banco > 0)) return '<p class="conf-res" id="impBancoRes">Digite o total que aparece na fatura do banco para conferir antes de importar.</p>';
  const { total } = totaisConfImp();
  const dif = arred(total - banco);
  if (Math.abs(dif) < 0.005) return '<p class="conf-res conf-res-ok" id="impBancoRes"><b>✓ Bate com a fatura do banco.</b></p>';
  // falta despesa → alguma linha desmarcada; sobra → alguma marcada
  const cand = imp.rows.filter(r => dif < 0 ? !r.marcado && r.status !== 'existe' && !foraImp(r) : r.marcado);
  const uma = cand.find(r => Math.abs(Math.abs(r.valor) - Math.abs(dif)) < 0.015);
  // sobra despesa e nenhuma linha marcada explica: pode ser algo que já estava no app (lançado à mão e também na fatura?)
  const jaUma = !uma && dif > 0 ? jaNoAppImp().find(x => Math.abs(Math.abs(x.t.valor) - dif) < 0.015) : null;
  if (jaUma) return `<p class="conf-res conf-res-dif" id="impBancoRes"><b>Diferença de ${moeda(Math.abs(dif))}</b>: o app vai ter mais despesa que o banco. É o valor de "${esc(jaUma.r.descricao || '(sem descrição)')}", que já estava no app (${esc(jaUma.t.descricao || jaUma.t.categoria)}, ${dataCurta(jaUma.t.data)}): veja se essa compra é desta fatura.</p>`;
  const somaDesm = arred(-cand.filter(r => r.valor < 0).reduce((s, r) => s + r.valor, 0));
  const dica = uma ? ` É o valor de "${esc(uma.descricao || '(sem descrição)')}" (${dataCurta(uma.data)}, ${moedaSinal(uma.valor)}), que está ${uma.marcado ? 'marcada' : 'desmarcada'}${uma.juntar ? ' para juntar com o que você lançou à mão: veja se essa compra é desta fatura' : uma.status === 'parecido' ? ' por parecer já estar no app' : uma.status === 'repetido' ? ' por estar repetida no arquivo' : ''}.`
    : dif < 0 && cand.length > 1 && Math.abs(somaDesm + dif) < 0.015 ? ` É a soma das ${numero(cand.length)} linhas desmarcadas.` : '';
  return `<p class="conf-res conf-res-dif" id="impBancoRes"><b>Diferença de ${moeda(Math.abs(dif))}</b>: o app vai ter ${dif > 0 ? 'mais' : 'menos'} despesa que o banco.${dica}</p>`;
}

function confImpHTML() {
  if (!imp.rows.length) return '';
  const c = totaisConfImp();
  const valor = v => (v < 0 ? '−' : '') + moeda(Math.abs(v));
  const parecidas = imp.rows.map((r, i) => ({ r, i })).filter(({ r }) => (r.status === 'parecido' && r.dup && !r.podeJuntar) || r.status === 'repetido' || (r.dupArq && r.status === 'novo'));
  const grupos = duplicadosImp();
  imp.excluir ||= new Set();
  // sugestão: os que não ficam vêm marcados para excluir (a pessoa pode desmarcar)
  for (const g of grupos) if (!imp.vistos?.has(g.chave)) { for (const t of g.txs) if (t.id !== g.fica.id) imp.excluir.add(t.id); (imp.vistos ||= new Set()).add(g.chave); }
  const nExc = grupos.flatMap(g => g.txs).filter(t => imp.excluir.has(t.id)).length;
  const dups = parecidas.length || grupos.length ? `<div class="imp-dups">
      <h3 class="sec">Possíveis duplicidades</h3>
      ${parecidas.length ? `<p class="nota">No arquivo: ${parecidas.length === 1 ? 'esta linha vem desmarcada' : `estas ${numero(parecidas.length)} linhas vêm desmarcadas`} para não contar duas vezes. Se for outra compra, marque na lista acima.</p>
      <ul class="imp-dup-l">${parecidas.map(({ r }) => `<li><span class="conf-d">${dataCurta(r.data)}</span><span class="conf-t">${esc(r.descricao || '(sem descrição)')}<small>${r.status === 'parecido' ? `já no app: ${descDup(r.dup)} (${esc(r.dup.motivo)})` : 'repetida no próprio arquivo'}${r.marcado ? ' · marcada para importar' : ''}</small></span><span class="conf-v ${clsValor(r.valor)}">${moedaSinal(r.valor)}</span></li>`).join('')}</ul>` : ''}
      ${grupos.length ? `<p class="nota">Já no app em ${esc(nomeMes(imp.mes))}${imp.pagamento === 'credito' && imp.conta.trim() ? ` no cartão ${esc(rotuloCartao(nomeCartao(imp.conta)))}` : ''}: ${grupos.length === 1 ? 'um lançamento parece repetido' : `${numero(grupos.length)} grupos de lançamentos parecem repetidos`}. Sugestão: excluir os marcados e ficar com um de cada.</p>
      ${grupos.map((g, gi) => `<div class="imp-dup-g"><small class="imp-dup-mot">${esc(g.motivo)}</small>
        ${g.txs.map(t => `<label class="imp-dup-t"><input type="checkbox" data-imp-excluir="${esc(t.id)}" ${imp.excluir.has(t.id) ? 'checked' : ''}>
          <span class="conf-d">${dataCurta(t.data)}</span><span class="conf-t">${esc(t.descricao || t.categoria)}<small>${t.id === g.fica.id ? 'sugestão: manter' : 'sugestão: excluir'} · ${t.origem === 'importado' ? 'importado' : t.origem === 'captura' ? 'por foto' : 'lançado à mão'}${t.parcela ? ` · parcela ${t.parcela}/${t.parcelas}` : ''}</small></span>
          <span class="conf-v ${clsValor(t.valor)}">${moedaSinal(t.valor)}</span></label>`).join('')}
        <button type="button" class="link" data-acao="imp-nao-dup" data-g="${gi}">Não é duplicidade</button></div>`).join('')}
      <div class="btns"><button type="button" class="btn btn-peq btn-perigo" data-acao="imp-excluir-dup" ${nExc ? '' : 'disabled'}>Excluir ${nExc ? `${numero(nExc)} ${nExc === 1 ? 'marcado' : 'marcados'}` : 'marcados'}</button></div>` : ''}
    </div>` : '';
  return `<section class="imp-conf">
    <h3 class="sec">Conferência com a fatura</h3>
    <div class="imp-conf-tot"><span>Total de despesas desta fatura no app, depois de importar</span><b id="impConfTotal">${valor(c.total)}</b>
      <small>Já estavam no app: <b>${valor(c.ja)}</b> (${numero(c.nJa)} ${c.nJa === 1 ? 'linha' : 'linhas'}) · importado agora: <b>${valor(c.agora)}</b> (${numero(c.nAgora)} ${c.nAgora === 1 ? 'linha' : 'linhas'})</small></div>
    <div class="conf-banco">
      <label for="impBanco">Total da fatura no banco</label>
      <span class="orc-campo-in"><span class="valor-rs" aria-hidden="true">R$</span><input id="impBanco" data-imp-banco inputmode="decimal" autocomplete="off" placeholder="0,00" value="${imp.banco > 0 ? esc(formatarValorCampo(imp.banco)) : ''}"></span>
      ${confBancoImpHTML()}
    </div>
    ${dups}
  </section>`;
}

async function salvarImp(btn) {
  const marc = imp.rows.filter(r => r.marcado && r.status !== 'existe');
  const futs = futurasImp();
  const juntados = marc.filter(r => r.juntar);
  const remover = [...removerImp(), ...juntados.map(r => r.dup.t.id)];
  if (!marc.length && !futs.length && !remover.length) return;
  const conta = imp.conta.trim();
  if (imp.pagamento === 'credito' && !conta && marc.some(r => r.valor < 0)) {
    imp.erroCartao = true; renderImp(); $('#formImp [data-imp=cartao]')?.focus(); return;
  }
  const noCartao = imp.pagamento === 'credito' && !!conta;
  const serie = r => r.parc && !store.semSerie ? { serie_id: r.serie, parcela: r.parc.parcela, parcelas: r.parc.parcelas, recorrencia: r.alvo?.recorrencia || 'parcelada' } : {};
  const novos = marc.filter(r => r.status !== 'agendada').map(r => ({
    id: r.id, data: r.data, descricao: r.desc, valor: r.valor, categoria: r.cat, conta,
    pagamento: r.valor < 0 ? (imp.pagamento || null) : null, origem: 'importado', captura_id: (r.juntar && r.dup.t.captura_id) || null, ...serie(r),
  }));
  // parcela que já estava lançada: a fatura confirma o valor e liga à série; id, data e descrição ficam
  const atualizadas = marc.filter(r => r.status === 'agendada').map(r => ({ ...r.alvo, valor: r.valor, categoria: r.cat, ...serie(r), ...(noCartao ? { conta, pagamento: 'credito' } : {}) }));
  // a categoria escolhida vale para as próximas parcelas que já estão no app; as que já passaram não mudam.
  // No crédito, a compra parcelada inteira fica no cartão desta fatura (inclusive a que já estava no app).
  const lista = [...novos, ...atualizadas, ...futs];
  const noLote = new Set(lista.map(t => t.id));
  for (const r of imp.rows.filter(r => r.parc && r.serie && (r.marcado || r.status === 'existe'))) {
    const mudaCat = r.marcado && r.status !== 'existe';
    for (const t of st.tx) {
      if (t.serie_id !== r.serie || noLote.has(t.id)) continue;
      const cat = mudaCat && t.data > hojeISO() && t.categoria !== r.cat, car = noCartao && (t.conta !== conta || t.pagamento !== 'credito');
      if (cat || car) { lista.push({ ...t, ...(cat ? { categoria: r.cat } : {}), ...(car ? { conta, pagamento: 'credito' } : {}) }); noLote.add(t.id); }
    }
  }
  btn.disabled = true; btn.textContent = 'Importando…';
  const direto = imp.direto;
  const totalLido = direto && !imp.pdf && !ehExtrato() ? arred(-imp.rows.filter(r => r.status !== 'fatura').reduce((s, r) => s + r.valor, 0)) : null;
  try {
    if (lista.length) await store.salvarTransacoes(lista);
    // compra estornada: as parcelas que não vão mais vir saem do app
    if (remover.length) await store.excluirTransacoes(remover);
    // o que a pessoa importou mesmo parecendo repetido já foi decidido: não volta como duplicidade
    const decididos = [];
    for (const r of marc) {
      if (r.dup && !r.juntar) decididos.push(chavePar(r.id, r.dup.t.id));
      if (r.dupArq && marc.some(x => x.id === r.dupArq.t.id)) decididos.push(chavePar(r.id, r.dupArq.t.id));
    }
    if (decididos.length) st.prefs.naoDuplicados = [...new Set([...(st.prefs.naoDuplicados || []), ...decididos])].slice(-2000);
    // histórico para o filtro "Por importação": o que o arquivo trouxe, as parcelas que ele agendou e as que já estavam no app
    const idsImp = [...new Set([...novos, ...atualizadas, ...futs].map(t => t.id).concat(imp.rows.filter(r => r.status === 'existe').map(r => r.alvo?.id || r.id)))];
    // foto das linhas do arquivo, para a conferência "arquivo × app": valor, o que aconteceu e em qual lançamento virou
    const linhas = imp.rows.slice(0, 600).map(r => {
      const l = { d: r.data, v: r.valor, t: (r.descricao || '').slice(0, 48), s: r.status };
      if (r.dataArq && r.dataArq !== r.data) l.da = r.dataArq;
      if (r.status === 'existe') { l.id = r.alvo?.id || r.id; l.va = r.alvo?.valor ?? r.valor; }
      else if (r.marcado) { l.id = r.status === 'agendada' ? r.alvo.id : r.id; l.va = r.valor; }
      else { l.s = r.status === 'novo' ? 'desmarcada' : r.status; if (r.dup) l.dup = r.dup.t.id; }
      return l;
    });
    const registro = { id: gerarId(), nome: imp.nome, em: new Date().toISOString(), mes: imp.mes, conta, ids: idsImp.slice(0, 3000), linhas,
      futuras: futs.map(t => t.id), ...(imp.banco > 0 ? { banco: imp.banco } : {}) };
    st.prefs.importacoes = [registro, ...(st.prefs.importacoes || [])].slice(0, 30);
    if (imp.titulares && JSON.stringify(imp.titulares) !== JSON.stringify(st.prefs.titulares || [])) st.prefs.titulares = imp.titulares;
    st.prefs.importacao = { ...(st.prefs.importacao || {}), [imp.chave]: { conta, pagamento: imp.pagamento, semParceladas: !!imp.semParceladas, lancarFuturas: imp.lancarFuturas !== false, ...(imp.mapa ? { mapa: imp.mapa } : {}) } };
    // cartão escolhido para os finais desta fatura: a próxima já vem com ele
    if (noCartao) for (const x of imp.finais || []) st.prefs.importacao[`final|${x}`] = { conta };
    await salvarPrefs();
    $('#dlgImp').close();
    st.mes = imp.mes;
    st.filtro = 'importacao'; st.impSel = registro.id; st.impSelMes = st.mes; st.filtroCat = ''; st.busca = ''; st.sel.clear();
    await carregar({ silencioso: true });
    irPara('lancamentos');
    const nN = novos.length, nCanc = remover.length - juntados.length;
    toast((direto ? `${ehExtrato() ? 'Extrato' : 'Fatura'} ${conta}: ` : '') + [nN && `${numero(nN)} ${nN === 1 ? 'lançamento importado' : 'lançamentos importados'}`,
      futs.length && `${numero(futs.length)} ${futs.length === 1 ? 'parcela agendada' : 'parcelas agendadas'}`,
      atualizadas.length && `${numero(atualizadas.length)} ${atualizadas.length === 1 ? 'parcela já lançada foi atualizada' : 'parcelas já lançadas foram atualizadas'}`,
      juntados.length && `${numero(juntados.length)} ${juntados.length === 1 ? 'juntado com o que você lançou à mão' : 'juntados com os que você lançou à mão'}`,
      nCanc && `${numero(nCanc)} ${nCanc === 1 ? 'parcela de compra cancelada excluída' : 'parcelas de compra cancelada excluídas'}`].filter(Boolean).join(', ') + (totalLido === null ? '' : `. Total do arquivo: ${moeda(totalLido)} (confira com o banco)`), false, direto ? { rot: 'Desfazer', fn: () => desfazer() } : null);
    return nN + atualizadas.length + futs.length + remover.length;
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Importar';
    toast(e.message, true);
  }
}

function ligarImp() {
  $('#arqImportar').addEventListener('change', e => importarArquivos([...e.target.files]));
  const f = $('#formImp');
  // total do banco: confere enquanto digita, sem redesenhar a janela (o campo não perde o foco)
  f.addEventListener('input', e => {
    if (e.target.dataset.impBanco === undefined) return;
    const v = parseValorBR(e.target.value);
    imp.banco = Number.isFinite(v) && v !== 0 ? arred(Math.abs(v)) : 0;
    const r = $('#impBancoRes'); if (r) r.outerHTML = confBancoImpHTML();
  });
  f.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.impI !== undefined) { imp.rows[el.dataset.impI].marcado = el.checked; renderImp(); return; }
    if (el.dataset.impJuntar !== undefined) { juntarLinha(imp.rows[el.dataset.impJuntar], el.checked); renderImp(); return; }
    if (el.dataset.impEstorno !== undefined) { imp.rows[el.dataset.impEstorno].cancelar = el.checked; renderImp(); return; }
    if (el.dataset.impExcluir !== undefined) { imp.excluir[el.checked ? 'add' : 'delete'](el.dataset.impExcluir); renderImp(); return; }
    if (el.dataset.impBanco !== undefined) { const v = parseValorBR(el.value); el.value = Number.isFinite(v) && v !== 0 ? formatarValorCampo(Math.abs(v)) : ''; return; }
    if (el.dataset.impCat !== undefined) {
      // parcelas da mesma compra no arquivo seguem a mesma categoria
      const r = imp.rows[el.dataset.impCat];
      r.cat = el.value;
      let muda = false;
      if (r.devolve) { r.catManual = true; muda = true; }
      if (r.parc) for (const x of imp.rows) if (x !== r && x.serie === r.serie && x.status !== 'existe') { x.cat = el.value; muda = true; }
      // o estorno acompanha a categoria da compra que ele devolve, até a pessoa escolher outra nele
      for (const x of imp.rows) if (x.devolve?.row && !x.catManual && (x.devolve.row === r || (r.parc && x.devolve.row.serie === r.serie))) { x.cat = el.value; muda = true; }
      if (muda) renderImp();
      return;
    }
    const k = el.dataset.imp;
    if (!k) return;
    if (k === 'pagamento') {
      imp.pagamento = el.value; imp.erroCartao = false;
      if (imp.tipo === 'csv' && imp.pagamento === 'credito' && imp.conta.trim() && !cartaoPorChave(chaveCartao(imp.conta))) { imp.conta = ''; await montarImp(); }
      renderImp(); return;
    }
    if (k === 'cartao') {
      if (el.value === '__novo') {
        const c = await pedirCartao(imp.tipo === 'ofx' && imp.contaArq ? nomeCartao(imp.contaArq) : {});
        if (c) imp.conta = c.conta;
      } else if (el.value === '') imp.conta = '';
      else if (el.value !== '__arq') imp.conta = cartaoPorChave(el.value)?.conta || '';
      imp.erroCartao = false;
      await montarImp(); renderImp(); return;
    }
    if (k === 'mes') { if (el.value === 'datas') imp.manterDatas = true; else { imp.manterDatas = false; imp.mes = el.value; } await montarImp(); renderImp(); return; }
    if (k === 'lancarFuturas') { imp.lancarFuturas = el.checked; renderImp(); return; }
    if (k === 'titular') {
      imp.titulares = juntarTitulares(el.value.split(';')); imp.titularNovo = false;
      // a categoria muda só nas linhas que a pessoa não mexeu: as que estavam (ou vão) por causa do nome
      const antes = new Map(imp.rows.map(r => [r.id + '|' + r.ordem, r]));
      await montarImp();
      for (const r of imp.rows) { const a = antes.get(r.id + '|' + r.ordem); if (a && !a.titular && !r.titular && !r.podeJuntar && !a.podeJuntar) { r.cat = a.cat; r.marcado = a.marcado; } }
      renderImp(); return;
    }
    if (k === 'semParceladas') {
      imp.semParceladas = el.checked;
      for (const r of imp.rows) if (r.parc && r.status !== 'existe') r.marcado = !el.checked && r.status === 'novo';
      renderImp(); return;
    }
    if (k === 'conta') imp.conta = el.value;
    else if (k === 'inverter') imp.mapa.inverter = el.checked;
    else if (k === 'separadas') {
      imp.sep = el.checked;
      const g = adivinharMapa(imp.cab);
      if (el.checked) { imp.mapa.valor = -1; imp.mapa.entrada = g.entrada; imp.mapa.saida = g.saida; }
      else { imp.mapa.valor = g.valor; imp.mapa.entrada = imp.mapa.saida = -1; }
    } else imp.mapa[k] = Number(el.value);
    await montarImp();
    renderImp();
  });
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    if (b.dataset.acao === 'imp-fechar') $('#dlgImp').close();
    else if (b.dataset.acao === 'imp-salvar') impSalvando = salvarImp(b);
    else if (acoes[b.dataset.acao]) acoes[b.dataset.acao](b);
  });
  $('#dlgTx').addEventListener('click', e => { if (e.target.closest('[data-acao="importar-arquivo"]')) acoes['importar-arquivo'](); });
  // Consultor: abre por cima do Painel só quando a pessoa pede
  $('#dlgConsultor').addEventListener('click', e => {
    if (e.target.closest('[data-fechar-cs]') || e.target === $('#dlgConsultor')) $('#dlgConsultor').close();
    else { const b = e.target.closest('[data-acao]'); if (b && acoes[b.dataset.acao]) acoes[b.dataset.acao](b); }
  });
  $('#dlgInv').addEventListener('click', e => {
    if (e.target.closest('[data-fechar-inv]') || e.target === $('#dlgInv')) $('#dlgInv').close();
    else { const b = e.target.closest('[data-acao]'); if (b && acoes[b.dataset.acao]) acoes[b.dataset.acao](b); }
  });
  $('#dlgInv').addEventListener('close', () => { document.body.append($('#toast')); $('#consultorInv').innerHTML = ''; });
  // PDF com senha: passo a passo para salvar uma cópia sem senha pelo navegador
  $('#dlgSenhaPdf').addEventListener('click', e => {
    if (e.target.closest('[data-fechar-senha]') || e.target === $('#dlgSenhaPdf')) $('#dlgSenhaPdf').close();
    else if (e.target.closest('#spEscolher')) { const d = $('#dlgSenhaPdf'), conta = d.dataset.para === 'conta'; d.close(); if (conta) pedirExtratoConta(contaLida?.alvo); else acoes['importar-arquivo'](); }
  });
}

// ------------------------------------------------------------ inicialização

function iniciar() {
  aplicarTema();
  // "Igual ao aparelho": acompanha quando o celular troca entre claro e escuro
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (lerTema() === 'auto' && aplicarTema()) render(); }); } catch { /* navegador antigo */ }
  const h = location.hash.slice(1);
  if (ABAS.includes(h)) st.aba = h;

  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { sairRecorte(); irPara(b.dataset.aba); }));
  $('#mesAnt').addEventListener('click', () => { st.mes = somarMes(st.mes, -1); render(); });
  $('#mesProx').addEventListener('click', () => { st.mes = somarMes(st.mes, 1); render(); });
  $('#modoChip').addEventListener('click', () => irPara('ajustes'));
  $('#btnNovo').addEventListener('click', () => abrirForm());
  ligarImp();
  ligarCartao();
  ligarConta();
  ligarAgenda();
  $('#txFechar').addEventListener('click', () => $('#dlgTx').close());
  $('#fotoBtnCamera').addEventListener('click', () => $('#fotoCamera').click());
  $('#fotoBtnArquivo').addEventListener('click', () => $('#fotoArquivo').click());
  for (const id of ['#fotoCamera', '#fotoArquivo']) $(id).addEventListener('change', e => { const a = e.target.files?.[0]; e.target.value = ''; if (a) lerFoto(a); });
  $('#txExcluir').addEventListener('click', excluirForm);
  $('#txRepetir').addEventListener('click', async () => { const t = formCtx?.t; if (t && await repetirProximoMes([t])) $('#dlgTx').close(); });
  $('#btnVoltar').addEventListener('click', () => desfazer());
  $('#btnAvancar').addEventListener('click', () => refazer());
  document.addEventListener('click', e => { const b = e.target.closest('[data-inicio]'); if (b) { e.preventDefault(); acaoInicio(b.dataset.inicio); } });
  $('#iniNome').addEventListener('input', e => { st.nomeRascunho = e.target.value.replace(/\s+/g, ' ').trim().slice(0, 30); textosInicio(); });
  $('#iniNome').addEventListener('change', e => salvarNome(e.target.value));
  $('#iniNome').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  $('#dlgInicio').addEventListener('close', () => { salvarNome($('#iniNome').value).then(() => { if (st.aba === 'painel') render(); }); }); // o cartão de primeiros passos aparece ao fechar
  // cada gesto da pessoa abre um passo novo do Voltar (Voltar e Avançar não contam)
  for (const ev of ['pointerdown', 'click', 'change', 'submit', 'keydown']) {
    document.addEventListener(ev, e => { if (!e.target.closest?.('#btnVoltar, #btnAvancar, .toast')) abrirPasso(); }, true);
  }
  document.addEventListener('keydown', e => {
    const campo = e.target.closest?.('input, textarea, select, [contenteditable]');
    if (!(e.ctrlKey || e.metaKey) || campo || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); desfazer(); }
    else if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey)) { e.preventDefault(); refazer(); }
  });
  $('#formTx').addEventListener('submit', salvarForm);
  // sugere a categoria enquanto digita, até a pessoa escolher uma
  const sugerir = () => {
    const f = $('#formTx');
    if (formCtx && !formCtx.catManual && f.descricao.value.trim()) {
      preencherCategorias(f.categoria, categorizar(f.descricao.value, tipoCategoria(), st.prefs.regras), tipoCategoria());
    }
    atualizarLembrar();
  };
  // ao trocar entre saída e entrada, o seletor mostra as categorias daquele tipo
  const trocarTipo = () => {
    const f = $('#formTx');
    const tipo = tipoCategoria();
    const lista = categoriasDoTipo(st.prefs, tipo);
    const atual = f.categoria.value;
    const desc = f.descricao.value.trim();
    const sugerida = desc ? categorizar(desc, tipo, st.prefs.regras) : null;
    // escolha feita à mão vale se existir no novo tipo; senão sugere pela descrição ou usa o padrão do tipo
    const cat = formCtx?.catManual && lista.includes(atual) ? atual
      : sugerida && sugerida !== 'Outros' ? sugerida
      : categoriaPadrao(tipo);
    preencherCategorias(f.categoria, cat, tipo);
    atualizarLembrar();
    atualizarPagamento();
  };
  $('#formTx').descricao.addEventListener('input', sugerir);
  $('#formTx').querySelectorAll('input[name=tipo]').forEach(r => r.addEventListener('change', trocarTipo));
  $('#formTx').categoria.addEventListener('change', () => { if (formCtx) formCtx.catManual = true; atualizarLembrar(); });
  $('#formTx').querySelectorAll('input[name=pagamento]').forEach(x => x.addEventListener('change', () => { if (formCtx) formCtx.pagManual = true; atualizarPagamento(); }));
  $('#formTx').cartao.addEventListener('change', async e => {
    const sel = e.target;
    if (sel.value !== '__novo') { sel.dataset.ant = sel.value; $('#txErro').hidden = true; return; }
    const c = await pedirCartao();
    preencherCartaoForm(c ? c.k : sel.dataset.ant || '');
    if (c) $('#txErro').hidden = true;
  });
  $('#formTx').contaEnt.addEventListener('change', async e => {
    const sel = e.target;
    if (sel.value !== '__nova') { sel.dataset.ant = sel.value; trocarTipo(); return; } // cartão ou conta: a lista de categorias muda
    const c = await pedirConta();
    preencherContaEntForm(c ? c.conta : sel.dataset.ant || '');
  });
  // "Todo mês" começa em 12 meses e "Parcelado" em 2, até a pessoa digitar outro número
  $('#formTx').repN.addEventListener('input', () => { if (formCtx) formCtx.repNManual = true; });
  $('#formTx').querySelectorAll('input[name=rep]').forEach(x => x.addEventListener('change', () => {
    const f = $('#formTx');
    if (formCtx && !formCtx.repNManual) f.repN.value = f.rep.value === 'mensal' ? '12' : '2';
  }));
  for (const n of ['rep', 'repN', 'repBase', 'valor', 'data', 'tipo']) {
    const els = $('#formTx').elements[n];
    for (const el of (els.length !== undefined && !els.tagName ? [...els] : [els])) {
      el.addEventListener('input', atualizarRepeticao); el.addEventListener('change', atualizarRepeticao);
    }
  }
  $('#dlgTx').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  // botão Lançar: some enquanto a pessoa rola para baixo, para não ficar por cima dos números
  let yAnt = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY, fab = $('#btnNovo');
    const noFim = innerHeight + y >= document.documentElement.scrollHeight - 40;
    if (y < 60 || noFim || y < yAnt - 6) fab.classList.remove('fab-oculto');
    else if (y > yAnt + 6) fab.classList.add('fab-oculto');
    yAnt = y;
  }, { passive: true });

  // campos de valor: pontos de milhar enquanto digita; ao sair, vírgula e centavos ("1.500,00")
  const campoValor = el => el instanceof HTMLInputElement && el.inputMode === 'decimal' && el.dataset.taxa === undefined; // taxas (110, 13,5) não são dinheiro
  document.addEventListener('input', e => {
    const el = e.target;
    if (!campoValor(el)) return;
    let v = el.value;
    let pos = el.selectionStart ?? v.length;
    // colado ou preenchido de uma vez: lê o número e reescreve (aceita "12.50" e "R$ 1.234,56")
    if ((e.data && e.data.length > 1) || /^insertFrom|insertReplacement/.test(e.inputType || '')) {
      const n = parseValorBR(v);
      el.value = !Number.isFinite(n) ? mascararValor(v) : Number.isInteger(n) ? mascararValor(String(Math.abs(n))) : formatarValorCampo(Math.abs(n));
      return;
    }
    // no teclado com ponto, o ponto digitado vale como vírgula (se ainda não houver uma)
    if (e.data === '.' && pos > 0) {
      const temVirgula = (v.slice(0, pos - 1) + v.slice(pos)).includes(',');
      v = v.slice(0, pos - 1) + (temVirgula ? '' : ',') + v.slice(pos);
      if (temVirgula) pos--;
    }
    const noFim = pos >= v.length;
    const antes = v.slice(0, pos).replace(/[^\d,]/g, '').length;
    const novo = mascararValor(v);
    if (novo === el.value) return;
    el.value = novo;
    let p = novo.length;
    if (!noFim) { p = 0; for (let k = 0; p < novo.length && k < antes; p++) if (/[\d,]/.test(novo[p])) k++; }
    try { el.setSelectionRange(p, p); } catch { /* ignora */ }
  }, true);
  document.addEventListener('focusout', e => {
    const el = e.target;
    if (!campoValor(el) || !el.value.trim()) return;
    const n = parseValorBR(el.value);
    if (!Number.isFinite(n)) return;
    const fmt = formatarValorCampo(Math.abs(n));
    if (fmt !== el.value) { el.value = fmt; el.dispatchEvent(new Event('input', { bubbles: true })); }
  });

  const view = $('#view');
  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-acao]');
    if (!b || !acoes[b.dataset.acao]) return;
    e.preventDefault();
    await acoes[b.dataset.acao](b);
  });
  view.addEventListener('change', e => {
    const c = e.target;
    if (c.id === 'moverTodos') atualizarMover();
    else if (c.dataset.sel !== undefined) marcarSel([c.dataset.sel], c.checked);
    else if (c.dataset.selDia !== undefined) marcarSel([...c.closest('.dia').querySelectorAll('[data-sel]')].map(x => x.dataset.sel), c.checked);
    else if (c.dataset.selTodos !== undefined) marcarSel([...$('#lista').querySelectorAll('[data-sel]')].map(x => x.dataset.sel), c.checked);
    else if (c.dataset.recPer !== undefined) periodoRecorte(c.value);
    else if (c.dataset.impSel !== undefined) {
      // escolher um arquivo de outro mês leva para o mês das despesas dele, para o cabeçalho bater com a lista
      const x = importacoesVivas().find(i => i.id === c.value);
      st.impSel = x ? x.id : ''; st.sel.clear();
      if (x && mesDaImportacao(x) && mesDaImportacao(x) !== st.mes) { st.mes = mesDaImportacao(x); st.impSelMes = st.mes; render(); return; }
      st.impSelMes = st.mes; renderLancamentos();
    }
    else if (c.dataset.cartaoDestino !== undefined && c.value === '__novo') {
      pedirCartao().then(novo => { const s2 = document.querySelector('[data-cartao-destino]'); if (s2) s2.innerHTML = opcoesCartao(novo ? novo.k : '', { exceto: st.cartao }); });
    }
    else if (c.dataset.contaDestino !== undefined && c.value === '__nova') {
      // conta nova: volta para a lista com ela escolhida (cancelar deixa sem escolha)
      pedirConta().then(nova => { renderLancamentos(); const s2 = document.querySelector('[data-conta-destino]'); if (s2) s2.value = nova ? nova.k : ''; });
    }
    else if (c.dataset.confBanco !== undefined) {
      const ui = importacaoSel(); if (!ui) return;
      const v = parseValorBR(c.value);
      if (Number.isFinite(v) && v > 0) ui.banco = arred(Math.abs(v)); else delete ui.banco;
      salvarPrefs();
    }
  });
  // regras de categoria: o quadro lembra se a pessoa abriu (adicionar ou remover redesenha a tela)
  view.addEventListener('toggle', e => { if (e.target.id === 'dobraRegras') st.regrasAbertas = e.target.open; }, true);
  // aparência: troca na hora e redesenha (os gráficos usam tons próprios no escuro)
  view.addEventListener('change', e => {
    if (e.target.id === 'impConferir') { try { if (e.target.checked) localStorage.setItem(LS_CONFERIR, '1'); else localStorage.removeItem(LS_CONFERIR); } catch { /* sem armazenamento */ } return; }
    if (e.target.name !== 'tema') return;
    try { localStorage.setItem(LS_TEMA, e.target.value); } catch { /* ignora */ }
    aplicarTema(); render();
  });
  view.addEventListener('change', async e => {
    if (e.target.id !== 'cfNome') return;
    if (await salvarNome(e.target.value)) { e.target.value = nomeUsuario(); toast(nomeUsuario() ? 'Nome salvo' : 'Nome apagado'); }
  });
  view.addEventListener('input', e => {
    if (e.target.id === 'busca') { st.busca = e.target.value; renderLista(); }
    if (e.target.dataset.confBanco !== undefined) {
      const ui = importacaoSel(), r = $('#confBancoRes');
      if (ui?.linhas && r) { const v = parseValorBR(e.target.value); r.outerHTML = confBancoHTML(conferencia(ui), Number.isFinite(v) ? Math.abs(v) : 0); }
    }
    if (CAMPOS_RASCUNHO.includes(e.target.id)) guardarRascunho(e.target.id, e.target.value);
    if (e.target.dataset.orcCat !== undefined) { gravarRascunhoOrc({ mes: st.mes, valores: rascunhoOrcAtual() }); atualizarSomaOrc(); }
    if (e.target.dataset.patId !== undefined) gravarRascunhoPat({ mes: st.mes, valores: rascunhoPatAtual() });
  });
  view.addEventListener('change', async e => {
    if (e.target.id === 'patMeta') {
      st.prefs.patrimonio = { ...st.prefs.patrimonio, metaMeses: Number(e.target.value) };
      await salvarPrefs(); render();
    }
  });
  $('#formPat').addEventListener('submit', salvarPat);
  $('#patFechar').addEventListener('click', () => $('#dlgPat').close());
  $('#patExtratoBtn').addEventListener('click', () => { const id = patCtx?.item?.id || ''; $('#dlgPat').close(); pedirExtratoConta(id); });
  $('#arqConta').addEventListener('change', e => lerExtratoConta(e.target.files[0]));
  $('#formExtConta').addEventListener('submit', e => { e.preventDefault(); salvarContaLida(); });
  $('#formExtConta').addEventListener('input', e => { if (e.target.name === 'nome') contaLida.nome = e.target.value; });
  $('#formExtConta').addEventListener('change', e => { if (e.target.name === 'destino') { contaLida.destino = e.target.value; renderConta(); } });
  $('#formExtConta').addEventListener('click', e => {
    const o = e.target.closest('[data-cc]')?.dataset.cc, id = contaLida?.alvo || '';
    if (!o) return;
    $('#dlgExtConta').close();
    if (o === 'outro') pedirExtratoConta(id); else if (o === 'mao') abrirPat(st.prefs.patrimonio.itens.find(i => i.id === id) || null, true);
  });
  $('#patExcluir').addEventListener('click', () => excluirPat());
  ligarVencidos();
  ligarConsultorInv();
  ligarSugestao();
  $('#patAporteMais').addEventListener('click', () => { $('#patAportes').insertAdjacentHTML('beforeend', linhaAporte()); $('#patAportes').lastElementChild.querySelector('[data-ap=data]').focus(); });
  $('#patAportes').addEventListener('click', e => { if (e.target.closest('[data-ap=tirar]')) { e.target.closest('.aporte').remove(); $('#patAporteMais').focus(); somarAportes(); } });
  $('#patAportes').addEventListener('input', e => {
    const n = e.target.dataset.ap, l = e.target.closest('.aporte');
    if (!['conta', 'nova', 'somarConta'].includes(n)) return;
    e.stopImmediatePropagation();
    if (n === 'somarConta') l.dataset.contaEscolhida = '1';
    if (n === 'conta') { delete l.dataset.contaEscolhida; l.dataset.contaMudou = '1'; } // outra conta: volta à sugestão do app
    atualizarResgates();
    if (n === 'conta' && e.target.value === '__nova') l.querySelector('[data-ap=nova]').focus();
  });
  $('#patAportes').addEventListener('input', e => { if (e.target.dataset.ap === 'somar') e.target.closest('.aporte').dataset.escolhido = '1'; somarAportes(); });
  for (const n of ['indexador', 'imposto']) $('#formPat')[n].addEventListener('change', () => { if (n === 'imposto' && patCtx) patCtx.impManual = true; ajustarFormInv(); });
  // o imposto acompanha a classe e o nome (LCI, LCA…) até a pessoa escolher
  const sugerirImposto = () => { const f = $('#formPat'); if (patCtx && !patCtx.impManual) f.imposto.value = impostoPadrao(f.classe.value, f.nome.value); ajustarFormInv(); };
  $('#formPat').nome.addEventListener('input', sugerirImposto);
  $('#formPat').classe.addEventListener('change', sugerirImposto);
  $('#formPat').querySelectorAll('input[name=grupo]').forEach(x => x.addEventListener('change', sugerirImposto));
  $('#formPat').querySelectorAll('input[name=grupo]').forEach(x => x.addEventListener('change', () => {
    const f = $('#formPat');
    preencherClassesPat(f.grupo.value);
    if (patCtx && !patCtx.liqManual) f.liquidez.value = liquidezPadrao(f.classe.value);
  }));
  // a liquidez acompanha a classe até a pessoa escolher uma
  $('#formPat').classe.addEventListener('change', () => { const f = $('#formPat'); if (patCtx && !patCtx.liqManual) f.liquidez.value = liquidezPadrao(f.classe.value); });
  $('#formPat').liquidez.addEventListener('change', () => { if (patCtx) patCtx.liqManual = true; });
  $('#formPat').aplicado.addEventListener('input', e => { const f = $('#formPat'); if (e.isTrusted && patCtx && !patCtx.valorManual) { const v = parseValorBR(f.aplicado.value); f.valor.value = f.aplicado.value; patCtx.base = Number.isFinite(v) ? v : null; if (lerLinhasAporte().some(l => l.valor)) somarAportes(); } });
  $('#formPat').valor.addEventListener('input', e => { if (!patCtx || !e.isTrusted) return; patCtx.valorManual = true; patCtx.digitou = true; patCtx.somou = false; patCtx.diaSaldo = hojeISO(); patCtx.mesSaldo = st.mes; patCtx.base = null; somarAportes(false); });

  addEventListener('hashchange', () => {
    const a = location.hash.slice(1);
    if (a !== st.aba && acoes && ABAS.includes(a)) { st.aba = a; render(); }
  });

  // redesenha o gráfico com geometria própria quando a largura muda
  let larg = innerWidth;
  addEventListener('resize', () => {
    if (Math.abs(innerWidth - larg) < 8) return;
    larg = innerWidth;
    if (st.aba === 'painel' && st.pnDesenhar) st.pnDesenhar(false);
    if (st.aba === 'painel' && st.csDesenhar) st.csDesenhar();
    if (st.aba === 'dashboard' && st.dbDesenhar) st.dbDesenhar(false);
  });

  // novos avisos: ao voltar para o app e a cada 30 s com o app aberto
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && store.pronto()) carregar({ silencioso: true });
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && store instanceof NuvemStore && store.pronto() && !$('#dlgTx').open && !$('#dlgPat').open && !$('#dlgExtConta').open && !$('#dlgVenc').open && !$('#dlgAg').open) {
      carregar({ silencioso: true });
    }
  }, 30000);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // updateViaCache 'none': o navegador sempre confere se há sw.js novo, sem usar cópia guardada
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      // ao voltar para o app, procura versão nova
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // quando uma versão nova assume, recarrega uma vez para trocar o código que está na memória
    const tinhaControle = !!navigator.serviceWorker.controller;
    let recarregou = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!tinhaControle || recarregou) return;
      if ($('#dlgTx').open || $('#dlgPat').open || $('#dlgExtConta').open || $('#dlgVenc').open || $('#dlgAg').open) return; // não perde o que está sendo digitado
      recarregou = true;
      location.reload();
    });
  }

  render();
  carregar();
}

iniciar();
