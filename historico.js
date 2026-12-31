// Histórico do botão Voltar: o que cada ação mudou, comparações e a cópia guardada no aparelho (IndexedDB).
// Guarda só o que a ação mexeu, e não os ajustes inteiros: desfazer uma ação antiga não apaga o que mudou em outro lugar depois.

export const MAX_PASSOS = 15;
// listas em que cada item é comparado e desfeito sozinho
const POR_ITEM = ['patrimonio', 'agenda'];
const COLUNAS = ['id', 'data', 'descricao', 'valor', 'categoria', 'conta', 'captura_id', 'serie_id', 'parcela', 'parcelas', 'recorrencia', 'pagamento'];

/** Texto igual para conteúdo igual, sem depender da ordem dos campos (a nuvem reordena). solto: vazio, zero e "não" valem como ausente. */
export function canon(v, solto = false) {
  const vazio = x => x === undefined || (solto && (x === null || x === '' || x === false || x === 0 || x === '{}' || x === '[]'));
  if (Array.isArray(v)) return `[${v.map(x => canon(x, solto)).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter(k => !vazio(v[k])).map(k => [k, canon(v[k], solto)]).filter(([, c]) => !(solto && (c === '{}' || c === '[]'))).map(([k, c]) => `${JSON.stringify(k)}:${c}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}
/** Marca curta de um conteúdo (cyrb53): só para saber se ele mudou. */
function marca(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x9e3779b1); b = Math.imul(b ^ c, 0x5f356495); }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
  b = Math.imul(b ^ (b >>> 16), 0x85ebca6b) ^ Math.imul(a ^ (a >>> 13), 0xc2b2ae35);
  return (0x100000000 * (0x1fffff & b) + (a >>> 0)).toString(36);
}
export const marcaTx = t => (t ? marca(canon(Object.fromEntries(COLUNAS.map(k => [k, t[k]])), true)) : '');
const marcaValor = v => (v === undefined ? '' : marca(canon(v, true)));

/** Ajustes em partes: caminho → { v, i }. i = posição do item na lista dele. */
export function achatar(prefs) {
  const m = new Map();
  for (const [k, v] of Object.entries(prefs || {})) {
    if (v === undefined) continue;
    if (!POR_ITEM.includes(k) || !Array.isArray(v?.itens)) { m.set(k, { v }); continue; }
    const { itens, ...resto } = v;
    m.set(`${k}.*`, { v: resto });
    itens.forEach((x, i) => m.set(`${k}.${x.id}`, { v: x, i }));
  }
  return m;
}
export const chaveDe = caminho => caminho.split('.')[0];

/** Anota no passo o que muda de `antes` para `depois`. A primeira versão anterior vale; a marca do depois acompanha a última. */
export function anotarPrefs(passo, antes, depois) {
  const a = achatar(antes), d = achatar(depois);
  passo.prefs ||= new Map();
  for (const c of new Set([...a.keys(), ...d.keys()])) {
    const x = a.get(c), y = d.get(c);
    if ((x && canon(x.v)) === (y && canon(y.v))) continue;
    if (!passo.prefs.has(c)) passo.prefs.set(c, { a: x ? JSON.stringify(x.v) : null, i: x?.i });
    passo.prefs.get(c).d = marcaValor(y?.v);
  }
  if (!passo.prefs.size) delete passo.prefs;
}
/** Partes dos ajustes em que o passo ainda faz diferença. */
export function prefsDiferentes(passo, atual) {
  if (!passo.prefs) return [];
  const m = achatar(atual);
  return [...passo.prefs].filter(([c, { a }]) => (a === null ? m.has(c) : !m.has(c) || canon(m.get(c).v) !== canon(JSON.parse(a)))).map(([c]) => c);
}
/** O que mudou depois do passo, em outro aparelho ou pelo próprio app: { tx: [ids], prefs: [caminhos] }. */
export function mudouDepois(passo, txPorId, prefs) {
  const m = achatar(prefs);
  return { tx: [...passo.dep].filter(([id, d]) => marcaTx(txPorId(id)) !== d).map(([id]) => id),
    prefs: [...(passo.prefs || [])].filter(([c, { d }]) => marcaValor(m.get(c)?.v) !== d).map(([c]) => c) };
}
/** Ajustes atuais com as partes do passo de volta à versão anterior. */
export function voltarPrefs(passo, atual) {
  const p = JSON.parse(JSON.stringify(atual));
  const itens = [];
  for (const [c, { a, i }] of passo.prefs || []) {
    const k = chaveDe(c), v = a === null ? undefined : JSON.parse(a);
    if (c === k) { if (v === undefined) delete p[k]; else p[k] = v; }
    else if (c === `${k}.*`) p[k] = { ...(v || {}), itens: p[k]?.itens || [] };
    else itens.push({ k, id: c.slice(k.length + 1), v, i });
  }
  for (const { k, id, v, i } of itens.sort((x, y) => (x.i ?? 0) - (y.i ?? 0))) {
    p[k] = { ...p[k], itens: [...(p[k]?.itens || [])] };
    const l = p[k].itens, j = l.findIndex(x => String(x.id) === id);
    if (v === undefined) { if (j >= 0) l.splice(j, 1); } else if (j >= 0) l[j] = v; else l.splice(Math.min(i ?? l.length, l.length), 0, v);
  }
  return p;
}

export const guardar = passos => passos.map(p => ({ tx: [...p.tx], dep: [...p.dep], desc: p.desc, prefs: p.prefs ? [...p.prefs] : null }));
export function abrir(l) {
  try { return (Array.isArray(l) ? l : []).map(p => ({ tx: new Map(p.tx), dep: new Map(p.dep), ...(p.desc ? { desc: String(p.desc) } : {}), ...(p.prefs ? { prefs: new Map(p.prefs) } : {}) })).slice(-MAX_PASSOS); } catch { return []; }
}

// ---- cópia no aparelho. Sem IndexedDB (ou se demorar), o Voltar funciona só enquanto o app está aberto.
const ate = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('demorou')), ms))]);
let banco = null;
function abrirBanco() {
  return banco ||= new Promise((ok, no) => {
    const r = indexedDB.open('fin-historico', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }).catch(e => { banco = null; throw e; });
}
const pedir = async (modo, fn) => {
  const db = await abrirBanco();
  return new Promise((ok, no) => { const t = db.transaction('h', modo), r = fn(t.objectStore('h')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
};
/** Passos do Voltar e do Avançar guardados para este lugar de dados (neste aparelho ou nesta conta da nuvem). */
export async function lerPassos(chave) {
  const nada = { passos: [], refazer: [] };
  try { const x = await ate(pedir('readonly', s => s.get('v')), 1500); return x?.chave === chave ? { passos: abrir(x.passos), refazer: abrir(x.refazer) } : nada; } catch { return nada; }
}
export async function gravarPassos(chave, passos, refazer) {
  try { await pedir('readwrite', s => (passos.length || refazer.length ? s.put({ chave, passos: guardar(passos), refazer: guardar(refazer) }, 'v') : s.delete('v'))); } catch { /* sem espaço ou sem suporte: fica só na memória */ }
}
