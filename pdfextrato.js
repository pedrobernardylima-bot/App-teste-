// Extrato de conta em PDF → as mesmas linhas de um CSV de extrato (Data;Descrição;Valor;Saldo).
// Lê pela posição na página: o cabeçalho da tabela (Data · Descrição · Valor · Saldo) diz onde fica cada coluna; cada
// lançamento é uma linha com data na coluna Data; pedaços de descrição quebrada em várias linhas (acima ou abaixo da
// data, como no Mercado Pago) vão para o lançamento mais próximo. O saldo de cada linha confere a leitura.
import { semAcento } from './format.js';
import { titularDoCabecalho } from './titular.js';
import { ehLinhaDeSaldo } from './importar.js';

export const CAB_EXTRATO = ['Data', 'Descrição', 'Valor', 'Saldo'];

const N = s => semAcento(String(s || '')).toLowerCase().trim();
const RE_DATA = /^(\d{2})[/.-](\d{2})(?:[/.-](\d{4}|\d{2}))?\b/;
const RE_DINHEIRO = /^([-+]?)\s?(?:R\$\s?)?([-+]?)\s?(\d{1,3}(?:\.\d{3})*,\d{2})\s?([DC])?$/i;

/** Valor de uma célula de dinheiro ("-R$ 432,19", "R$ -83,78", "1.234,56 D"); null se não for dinheiro. */
export function dinheiroCelula(s) {
  const m = String(s).replace(/\u00a0/g, ' ').trim().match(RE_DINHEIRO);
  if (!m) return null;
  const v = Number(m[3].replace(/\./g, '').replace(',', '.'));
  const neg = m[1] === '-' || m[2] === '-' || /d/i.test(m[4] || '');
  return Math.round((neg ? -v : v) * 100) / 100;
}

/**
 * Células de uma página: pedaços de texto na mesma altura e encostados (até 5 pontos) viram uma célula só.
 * Bancos como a XP gravam "10", "/", "12"… em pedaços separados.
 * @param {{str:string, x:number, y:number, w:number}[]} itens
 * @returns {{x:number, x2:number, y:number, str:string}[]}
 */
export function celulas(itens) {
  const grupos = [];
  for (const it of itens.filter(i => i.str && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const g = grupos.find(x => Math.abs(x.y - it.y) <= 1.5);
    if (g) g.itens.push(it); else grupos.push({ y: it.y, itens: [it] });
  }
  const out = [];
  for (const g of grupos) {
    let c = null;
    // o mesmo texto gravado duas vezes no mesmo lugar (cabeçalho do Mercado Pago) conta uma vez só
    const unicos = g.itens.filter((it, i) => !g.itens.slice(0, i).some(o => o.str === it.str && Math.abs(o.x - it.x) < 1));
    for (const it of unicos.sort((a, b) => a.x - b.x)) {
      const fim = it.x + (it.w || 0);
      if (c && it.x - c.x2 < 5) { c.str += (it.x - c.x2 > 0.8 ? ' ' : '') + it.str; c.x2 = Math.max(c.x2, fim); } else {
        if (c) out.push(c);
        c = { x: it.x, x2: fim, y: g.y, str: it.str };
      }
    }
    if (c) out.push(c);
  }
  return out.map(c => ({ ...c, str: c.str.replace(/\s+/g, ' ').trim() }));
}

/** Cabeçalho da tabela na página: Data, Descrição/Histórico e Saldo (é o Saldo que separa extrato de fatura). */
function cabecalho(cels) {
  const porY = new Map();
  for (const c of cels) { const k = Math.round(c.y); porY.set(k, [...(porY.get(k) || []), c]); }
  for (const linha of [...porY.values()].sort((a, b) => b[0].y - a[0].y)) {
    const data = linha.find(c => /^data( do lancamento| mov\w*)?$/.test(N(c.str)));
    const desc = linha.find(c => /descri|historico|lancamento|transacao/.test(N(c.str)) && c !== data);
    const saldo = linha.find(c => /^saldo\b/.test(N(c.str)));
    if (!data || !desc || !saldo) continue;
    const depois = linha.filter(c => c.x > desc.x + 1).sort((a, b) => a.x - b.x);
    const col = re => linha.find(c => re.test(N(c.str)));
    return { y: linha[0].y, dataX: data.x, descX: desc.x, limDesc: depois[0]?.x ?? Infinity,
      debito: col(/^(debito|saida)s?\b/), credito: col(/^(credito|entrada)s?\b/), saldo };
  }
  return null;
}

/**
 * Lê um extrato de conta. Devolve null se o PDF não tiver a tabela de extrato (Data · Descrição · … · Saldo).
 * @param {{str:string, x:number, y:number, w:number}[][]} paginas pedaços de texto com posição, página a página
 * @param {string[]} texto linhas de texto (para banco, conta, período e saldos impressos)
 */
export function lerExtratoPDF(paginas, texto = []) {
  const tudo = texto.join('\n'), nTudo = N(tudo);
  // páginas antes do primeiro cabeçalho reconhecido usam as colunas dele: nenhuma página com lançamentos é pulada
  const lidas = paginas.map(itens => { const cels = celulas(itens); return { cels, cab: cabecalho(cels) }; });
  let geo = lidas.find(p => p.cab)?.cab || null;
  if (!geo) return lerPorDia(lidas.map(p => p.cels), texto);
  const lanc = [];
  let pend = []; // começo de descrição no pé da página anterior, que continua no primeiro lançamento desta
  for (const { cels, cab } of lidas) {
    if (cab) geo = cab;
    const topo = cab ? cab.y - 1 : Infinity;
    const corpo = cels.filter(c => c.y < topo);
    const linhas = corpo.filter(c => c.x < geo.descX - 2 && c.x >= geo.dataX - 8 && RE_DATA.test(c.str)).sort((a, b) => b.y - a.y);
    if (!linhas.length) continue;
    const gaps = linhas.slice(1).map((l, i) => linhas[i].y - l.y).sort((a, b) => a - b);
    const passo = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 30;
    const lim = Math.max(8, Math.min(passo * 0.62, 26));
    const desc = new Map(linhas.map(l => [l, []]));
    const naLinha = c => linhas.find(l => Math.abs(l.y - c.y) <= 2.5);
    // valor mais largo que o título da coluna (alinhado à direita) começa antes dela: célula só de dinheiro nunca é descrição
    const ehValor = c => c.x < geo.limDesc - 2 && c.x > geo.descX + 2 && dinheiroCelula(c.str) !== null && !!naLinha(c);
    const ultima = linhas.at(-1), soltos = [];
    let quebradas = false;
    for (const c of corpo) {
      if (c.x < geo.descX - 2 || c.x >= geo.limDesc - 2 || ehValor(c)) continue;
      let alvo = naLinha(c);
      if (!alvo) {
        let d = Infinity;
        for (const l of linhas) { const dd = Math.abs(l.y - c.y); if (dd < d) { d = dd; alvo = l; } }
        if (d > lim) { if (c.y < ultima.y && ultima.y - c.y <= passo * 2 && !/^[\d\s/|.-]+$/.test(c.str)) soltos.push(c); continue; }
        quebradas = true;
      }
      desc.get(alvo).push(c);
    }
    // a descrição que começou no pé da página anterior: vai na frente da do primeiro lançamento desta,
    // se nada acima dele já for dele (só em extratos de descrição em várias linhas, como o do Mercado Pago)
    const prim = linhas[0];
    if (pend.length && !desc.get(prim).some(c => c.y > prim.y + 2.5)) desc.get(prim).push(...pend.map(c => ({ ...c, y: prim.y + 1000 + c.y })));
    pend = quebradas ? soltos : [];
    for (const l of linhas) {
      const resto = corpo.filter(c => Math.abs(c.y - l.y) <= 2.5 && (c.x >= geo.limDesc - 2 || ehValor(c))).sort((a, b) => a.x - b.x);
      const din = resto.map(c => ({ c, v: dinheiroCelula(c.str) })).filter(x => x.v !== null);
      if (!din.length) continue;
      let valor, saldo = null;
      const perto = (c, col) => col && Math.abs(c.x2 - col.x2) < Math.abs(c.x2 - geo.saldo.x2);
      if (geo.debito && geo.credito && din.length >= 1) {
        // colunas Débito e Crédito separadas: o lado diz o sinal
        const mov = din.filter(x => perto(x.c, geo.debito) || perto(x.c, geo.credito));
        if (!mov.length) continue;
        const x = mov[0];
        valor = Math.abs(x.v) * (perto(x.c, geo.debito) && !perto(x.c, geo.credito) ? -1 : Math.abs(x.c.x2 - geo.debito.x2) < Math.abs(x.c.x2 - geo.credito.x2) ? -1 : 1);
        if (din.length > mov.length) saldo = din.at(-1).v;
      } else {
        valor = din[0].v;
        if (din.length >= 2) saldo = din.at(-1).v;
      }
      // data colada na descrição numa célula só ("22-12-2025 Rendimentos"): o resto, sem a hora, é descrição
      const colada = l.str.replace(RE_DATA, '').replace(/^\s*(?:às\s*)?\d{1,2}:\d{2}(?::\d{2})?/i, '').trim();
      if (colada) desc.get(l).push({ ...l, str: colada });
      const partes = desc.get(l).sort((a, b) => b.y - a.y || a.x - b.x).map(c => c.str);
      const md = l.str.match(RE_DATA);
      lanc.push({ dd: md[1], mm: md[2], aa: md[3] || '', descricao: partes.join(' ').replace(/\s+/g, ' ').trim(), valor, saldo });
    }
  }
  if (!lanc.length) return null;

  // ano que falta (dd/mm): pelo fim do período impresso
  const per = [...tudo.matchAll(/(\d{2})[/.-](\d{2})[/.-](\d{4})/g)].map(m => `${m[3]}-${m[2]}-${m[1]}`).sort();
  const fim = per.at(-1) || '';
  const iso = x => {
    let a = x.aa ? (x.aa.length === 2 ? `20${x.aa}` : x.aa) : fim.slice(0, 4);
    if (!x.aa && fim && Number(x.mm) > Number(fim.slice(5, 7))) a = String(Number(a) - 1);
    return `${a}-${x.mm}-${x.dd}`;
  };
  const itens = lanc.filter(x => x.valor !== 0 && !ehLinhaDeSaldo(x.descricao))
    .map(x => ({ ...x, data: iso(x) }));

  // ordem do extrato e conferência pelo saldo de cada linha
  const conf = conferir(itens);
  const imp = v => { const m = v && v.match(/R\$\s?-?\s?[\d.]+,\d{2}|-?R\$\s?[\d.]+,\d{2}/); return m ? dinheiroCelula(m[0]) : null; };
  const impresso = {
    inicial: imp(tudo.match(/saldo (inicial|anterior)[^\n]{0,40}/i)?.[0]),
    final: imp(tudo.match(/saldo (final|dispon[ií]vel no final[^\n:]*|atual)[^\n]{0,40}/i)?.[0]),
  };
  // banco: pelo cabeçalho e pelo rodapé do extrato, não pelas descrições (um Pix "para MERCADO PAGO" num extrato da XP)
  const semLanc = texto.filter(l => !RE_DATA.test(l.trim()));
  const nT = [N(semLanc.slice(0, 12).join(' ')), N(semLanc.slice(-14).join(' ')), nTudo].find(t => qualBanco(t)) || '';
  const banco = qualBanco(nT);
  const conta = (tudo.match(/conta(?: corrente)?:?\s*([\d.-]{4,})/i)?.[1] || '').replace(/\D/g, '');
  const fmt = v => `R$ ${v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const linhas = [CAB_EXTRATO.slice(), ...itens.map(x => [`${x.dd}/${x.mm}/${x.data.slice(0, 4)}`, x.descricao, fmt(x.valor), x.saldo === null ? '' : fmt(x.saldo)])];
  // titular: o nome de pessoa no cabeçalho (para reconhecer Pix entre contas da mesma pessoa)
  const titular = titularDoCabecalho(semLanc.slice(0, 12));
  return { linhas, banco, conta, titular, inicio: per[0] || '', fim, ...conf, impresso };
}

// ---- extrato sem tabela, com a data como título (cartões de benefício, como a Pluxee):
//   17 dezembro 2026
//     Nome do lugar                         -R$ 50,00
//     Compra no Alimentação · 12:42
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const RE_TITULO = /^(\d{1,2})(?:\s+de)?\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s+de)?\s+(\d{4})$/;

/** Só aceita quando todo valor abaixo das datas tem sinal (+ ou −): sem ele não dá para saber se entrou ou saiu. */
function lerPorDia(paginas, texto) {
  const itens = [];
  let data = null; // a data no pé de uma página vale para o começo da seguinte
  for (const cels of paginas) {
    const ord = [...cels].sort((a, b) => b.y - a.y || a.x - b.x);
    for (const c of ord) {
      const t = N(c.str).match(RE_TITULO);
      if (t) { data = `${t[1].padStart(2, '0')}/${String(MESES.indexOf(t[2]) + 1).padStart(2, '0')}/${t[3]}`; continue; }
      const valor = data ? dinheiroCelula(c.str) : null;
      if (valor === null) continue;
      if (!/^[-+]/.test(c.str) && !/^R\$\s?[-+]/i.test(c.str)) return null;
      const nome = ord.filter(o => o !== c && o.x < c.x && Math.abs(o.y - c.y) <= 4 && /[a-z]/i.test(o.str)).sort((a, b) => a.x - b.x);
      if (!nome.length) return null;
      // linha de baixo: numa compra só repete o tipo; num crédito diz qual benefício é ("Alimentação", "Gift")
      const baixo = ord.filter(o => Math.abs(o.x - nome[0].x) <= 3 && c.y - o.y > 4 && c.y - o.y <= 22)[0];
      const tipo = (baixo?.str || '').split(/\d{1,2}:\d{2}/)[0].replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
      const desc = nome.map(o => o.str).join(' ');
      itens.push({ data, valor, saldo: null, descricao: tipo && !/^compra\b/i.test(tipo) ? `${desc} (${tipo})` : desc });
    }
  }
  const uteis = itens.filter(x => x.valor !== 0 && !ehLinhaDeSaldo(x.descricao));
  if (!uteis.length) return null;
  const fmt = v => `R$ ${v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isos = uteis.map(x => x.data.split('/').reverse().join('-')).sort();
  return { linhas: [CAB_EXTRATO.slice(), ...uteis.map(x => [x.data, x.descricao, fmt(x.valor), ''])], banco: qualBanco(N(texto.slice(0, 12).join(' '))) || qualBanco(N(texto.join(' '))),
    conta: '', titular: '', inicio: isos[0], fim: isos.at(-1), ...conferir(uteis), impresso: { inicial: null, final: null } };
}

const BANCOS = [[/banco xp|conta digital xp|cartao xp|\bxp investimentos\b/, 'XP'], [/mercado ?pago/, 'Mercado Pago'], [/nubank|nu pagamentos/, 'Nubank'],
  [/itau/, 'Itaú'], [/bradesco/, 'Bradesco'], [/santander/, 'Santander'], [/caixa economica/, 'Caixa'], [/banco do brasil/, 'Banco do Brasil'],
  [/banco inter\b|\binter\b/, 'Inter'], [/banco c6|\bc6 bank\b/, 'C6'], [/picpay/, 'PicPay'], [/sicoob/, 'Sicoob'], [/sicredi/, 'Sicredi'], [/pagbank|pagseguro/, 'PagBank'], [/\bpluxee\b/, 'Pluxee']];
/** Nome curto do banco no texto (o primeiro da lista que aparecer). */
export function qualBanco(n) { return BANCOS.find(([re]) => re.test(n))?.[1] || ''; }

/**
 * Confere a leitura pelo saldo: em ordem cronológica, saldo anterior + valor = saldo da linha.
 * A ordem do extrato (mais antigo ou mais novo primeiro) é a que fecha mais linhas.
 */
export function conferir(itens) {
  const r = arr => {
    let ok = 0, quebras = 0;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].saldo === null || arr[i - 1].saldo === null) continue;
      if (Math.abs(arr[i - 1].saldo + arr[i].valor - arr[i].saldo) < 0.005) ok++; else quebras++;
    }
    return { ok, quebras };
  };
  const asc = r(itens), desc = r([...itens].reverse());
  const cron = desc.ok > asc.ok ? [...itens].reverse() : itens;
  const { ok, quebras } = desc.ok > asc.ok ? desc : asc;
  const comSaldo = cron.filter(x => x.saldo !== null);
  const entradas = Math.round(cron.filter(x => x.valor > 0).reduce((s, x) => s + x.valor, 0) * 100) / 100;
  const saidas = Math.round(-cron.filter(x => x.valor < 0).reduce((s, x) => s + x.valor, 0) * 100) / 100;
  const saldoInicial = comSaldo.length ? Math.round((comSaldo[0].saldo - comSaldo[0].valor) * 100) / 100 : null;
  const saldoFinal = comSaldo.length ? comSaldo.at(-1).saldo : null;
  return { ordem: cron === itens ? 'asc' : 'desc', linhasOk: ok, quebras, entradas, saidas, saldoInicial, saldoFinal };
}
