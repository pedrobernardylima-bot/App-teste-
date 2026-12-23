// Baixa as taxas oficiais e grava taxas.json, usado pelo consultor de investimentos.
// Roda todo dia útil no GitHub (.github/workflows/taxas.yml). Manual: node atualizar-taxas.mjs
// Só consulta dados públicos (Banco Central e Tesouro Nacional); nada do usuário sai daqui.
import { readFile, writeFile } from 'node:fs/promises';

const ARQ = new URL('./taxas.json', import.meta.url);
const SGS = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs';
const TESOURO = 'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv';
const FOCUS = "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoInflacao12Meses?$top=1&$filter=Indicador%20eq%20'IPCA'%20and%20Suavizada%20eq%20'S'%20and%20baseCalculo%20eq%200&$orderby=Data%20desc&$format=json&$select=Data,Mediana";

const iso = br => br.split('/').reverse().join('-');
const espera = ms => new Promise(r => setTimeout(r, ms));
async function baixar(url, tipo = 'json') {
  let erro;
  for (let i = 0; i < 4; i++) {
    if (i) await espera(3000 * i);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return tipo === 'json' ? await r.json() : new TextDecoder('latin1').decode(await r.arrayBuffer());
    } catch (e) { erro = e; }
  }
  throw new Error(`${url.slice(0, 70)}: ${erro.message}`);
}
function exigir(ok, msg) { if (!ok) throw new Error(`dado fora do esperado: ${msg}`); }
const serie = async (n, q) => (await baixar(`${SGS}.${n}/dados?formato=json&${q}`)).map(x => ({ data: iso(x.data), valor: Number(x.valor) }));

/** CDI diário compacto: dias entre um dia útil e o próximo + taxas agrupadas [quantos dias, taxa % ao dia]. */
export function compactarCDI(l) {
  const dia = d => Date.parse(`${d}T00:00:00Z`) / 864e5;
  let saltos = '';
  const taxas = [];
  l.forEach((x, i) => {
    if (i) { const s = dia(x.data) - dia(l[i - 1].data); exigir(s >= 1 && s <= 9, `intervalo no CDI em ${x.data}`); saltos += s; }
    if (taxas.length && taxas.at(-1)[1] === x.valor) taxas.at(-1)[0]++; else taxas.push([1, x.valor]);
  });
  return { ini: l[0].data, saltos, taxas };
}

/** Títulos à venda no último dia do arquivo do Tesouro: Selic, Prefixado e IPCA+ sem juros semestrais. */
export function lerTesouro(csv) {
  const TIPOS = { 'Tesouro Selic': 'selic', 'Tesouro Prefixado': 'pre', 'Tesouro IPCA+': 'ipca' };
  let data = '', titulos = [];
  for (const linha of csv.split(/\r?\n/).slice(1)) {
    const [nome, venc, base, compra] = linha.split(';');
    const t = TIPOS[nome?.trim()];
    if (!t || !base) continue;
    const d = iso(base), taxa = Number(String(compra).replace(',', '.'));
    if (d < data) continue;
    if (d > data) { data = d; titulos = []; }
    if (Number.isFinite(taxa) && (taxa > 0 || t === 'selic')) titulos.push({ t, venc: iso(venc), taxa });
  }
  return { data, titulos: titulos.sort((a, b) => a.t.localeCompare(b.t) || a.venc.localeCompare(b.venc)) };
}

async function principal() {
  const agora = new Date(), hoje = agora.toISOString().slice(0, 10), br = d => d.split('-').reverse().join('/');
  const de = `01/01/${agora.getUTCFullYear() - 9}`, q = `dataInicial=${de}&dataFinal=${br(hoje)}`;
  const antes = await readFile(ARQ, 'utf8').then(JSON.parse).catch(() => ({}));
  const [cdi, ipca, poup, selic, cdiAno] = await Promise.all([serie(12, q), serie(433, q), serie(195, q), serie(432, `dataInicial=${br(hoje)}&dataFinal=${br(hoje)}`), serie(4389, `dataInicial=${br(new Date(agora - 20 * 864e5).toISOString().slice(0, 10))}&dataFinal=${br(hoje)}`)]);
  exigir(cdi.length > 1500 && cdi.every(x => x.valor > 0 && x.valor < 0.2), 'CDI');
  exigir(ipca.length > 90 && ipca.every(x => Math.abs(x.valor) < 5), 'IPCA');
  exigir(poup.length > 2500 && poup.every(x => x.valor >= 0 && x.valor < 3), 'poupança');
  exigir(selic.at(-1)?.valor > 0 && selic.at(-1).valor < 50 && cdiAno.at(-1)?.valor > 0, 'Selic');
  const dia1 = poup.filter(x => x.data.endsWith('-01'));
  // Focus e Tesouro podem falhar sem travar o resto: fica o último valor bom, com a data dele
  const tentar = async (nome, f, velho) => { try { return await f(); } catch (e) { console.warn(`${nome} manteve o anterior: ${e.message}`); return velho ?? null; } };
  const [focus, tesouro] = await Promise.all([
    tentar('Focus', async () => { const v = (await baixar(FOCUS)).value[0]; exigir(v.Mediana > -5 && v.Mediana < 50, 'Focus'); return { data: v.Data, ipca12: Math.round(v.Mediana * 100) / 100 }; }, antes.focus),
    tentar('Tesouro', async () => { const t = lerTesouro(await baixar(TESOURO, 'csv')); exigir(['selic', 'pre', 'ipca'].every(k => t.titulos.some(x => x.t === k)) && t.titulos.every(x => x.taxa < 40), 'Tesouro'); return t; }, antes.tesouro),
  ]);
  const novo = { data: cdi.at(-1).data, selic: selic.at(-1).valor, cdiAno: cdiAno.at(-1).valor, cdi: compactarCDI(cdi),
    ipca: { ini: ipca[0].data.slice(0, 7), v: ipca.map(x => x.valor) }, poup: { ini: dia1[0].data.slice(0, 7), v: dia1.map(x => x.valor), hoje: poup.at(-1).valor }, focus, tesouro };
  const txt = `${JSON.stringify(novo)}\n`;
  if (txt === `${JSON.stringify(antes)}\n`) { console.log('Sem novidade.'); return; }
  await writeFile(ARQ, txt);
  console.log(`taxas.json de ${novo.data}: Selic ${novo.selic}, CDI ${novo.cdiAno}, ${tesouro?.titulos.length ?? 0} títulos do Tesouro, ${txt.length} bytes`);
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) principal().catch(e => { console.error(e.message); process.exit(1); });
