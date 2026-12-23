/**
 * Trava de publicação: procura dados pessoais no que vai para o repositório público.
 *   node checar-dados.mjs [--hist] [pasta-com-documentos ...]
 * Sem pastas: CPF, CNPJ, e-mail, telefone, cartão e números longos. Com pastas: também compara com o conteúdo delas
 * (números, valores, descrições e nomes). --hist confere todo o histórico do git, não só os arquivos atuais.
 * Sai com código 1 se achar algo ou se não conseguir ler um documento. Nunca grava nem envia nada.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const FORA = [':!vendor', ':!taxas.json'];
const git = (...a) => execFileSync('git', a, { maxBuffer: 1 << 30 }).toString('utf8');
export const normal = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ \t\u00a0]+/g, ' ');

// inventados de propósito: zeros, sequências e domínios de exemplo
const inventado = n => /0{5}/.test(n) || /^(\d)\1+$/.test(n) || '01234567890123456789'.includes(n) || '98765432109876543210'.includes(n);
const PADROES = [
  ['CPF', /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g],
  ['CNPJ', /(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g],
  ['e-mail', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['telefone', /\(\d{2}\) ?9?\d{4}-?\d{4}(?!\d)/g],
  ['cartão', /(?<!\d)\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}(?!\d)/g],
  ['número longo', /(?<![\d.,#\w])\d{9,}(?![\d\w])/g],
];
const EMAIL_OK = /@(?:users\.noreply\.github\.com|anthropic\.com|github\.com|(?:[\w-]+\.)*exemplo?\.com(?:\.br)?|example\.(?:com|org)|teste?\.com)$|^git@/i;

export function procurarPadroes(texto) {
  const achados = [];
  texto = texto.replace(/\d+\+[\w-]+@users\.noreply\.github\.com/g, '');
  for (const [tipo, re] of PADROES) for (const [v] of texto.matchAll(re)) {
    if (tipo === 'e-mail' ? EMAIL_OK.test(v) : inventado(v.replace(/\D/g, ''))) continue;
    achados.push([tipo, v]);
  }
  return achados;
}

/** O que identifica alguém nos documentos: números, valores quebrados, descrições e nomes de pessoas. */
export function extrairDados(texto) {
  const t = normal(texto), d = { numero: new Set(), final: new Set(), valor: new Set(), descricao: new Set(), nome: new Set() };
  for (const [n] of t.matchAll(/(?<!\d)\d{7,}(?!\d)/g)) if (!inventado(n) && !/^(19|20)\d{6}(\d{6})?$/.test(n)) d.numero.add(n);
  for (const [, a, b] of t.matchAll(/(\d{4})?[ *•x.]*[*•]{2,}[ *•x.]*(\d{4})(?!\d)/g)) for (const x of [a, b]) if (x && !inventado(x)) d.final.add(x);
  for (const [, x] of t.matchAll(/final (\d{4})(?!\d)/g)) d.final.add(x);
  for (const [v] of t.matchAll(/(?<![\d.,])\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)|(?<![\d.,])\d+\.\d{2}(?![\d.])/g)) {
    const n = v.includes(',') ? v.replace(/\./g, '') : v.replace('.', ',');
    if (n.length > 5 && !/,(00|90|99|50)$/.test(n)) d.valor.add(n);
  }
  const desc = [...t.matchAll(/"(?:descricao|estabelecimento|title|conta|nome|portador)" ?: ?"([^"]{5,})"/g), ...t.matchAll(/<(?:memo|name)>([^<\r\n]{5,})/g),
    ...t.matchAll(/^"?\d{2}\/\d{2}\/\d{4}"?[;,]"?([^;,"\r\n]{5,})/gm), ...t.matchAll(/^\d{4}-\d{2}-\d{2},([^,\r\n]{5,})/gm)];
  for (const [, x] of desc) d.descricao.add(x.trim());
  for (const [, x] of texto.matchAll(/(?:[Pp][Ii][Xx]|[Tt]ransfer[êe]ncia|TRANSFERENCIA)[^\n"<;,]{0,40}?((?:[A-ZÀ-Ú][A-Za-zÀ-ú]{2,} ?(?:d[aeo]s? |D[AEO]S? )?){2,})/g)) d.nome.add(normal(x).trim());
  return d;
}

export function compararComDocumentos(texto, d) {
  const t = normal(texto), achados = [], inteiro = x => new RegExp(`(?<![\\w.,])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(t);
  const nums = new Set(t.match(/\d{7,}/g) || []);
  for (const x of d.numero) if (nums.has(x)) achados.push(['número de documento', x]);
  for (const x of d.final) if (new RegExp(`(?:[*•]{2,} ?|final |ex\\.: ?|'|")${x}(?!\\d)|(?<!\\d)${x} ?[*•]{2}`).test(t)) achados.push(['final de cartão', x]);
  const vals = new Set([...t.matchAll(/(?<![\d.,])\d+(?:\.\d{3})*,\d{2}(?!\d)|(?<![\d.,])\d+\.\d{2}(?![\d.])/g)].map(([v]) => v.includes(',') ? v.replace(/\./g, '') : v.replace('.', ',')));
  for (const x of d.valor) if (vals.has(x)) achados.push(['valor de documento', x]);
  for (const x of d.descricao) if (inteiro(x)) achados.push(['descrição de documento', x]);
  for (const x of d.nome) if (inteiro(x)) achados.push(['nome de documento', x]);
  return achados;
}

const IMAGENS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic']);
const BINARIOS = new Set([...IMAGENS, '.pdf', '.zip', '.xlsx']);
function lerPasta(p, falhas, imgs) {
  if (statSync(p).isDirectory()) return readdirSync(p).map(f => lerPasta(join(p, f), falhas, imgs)).join('\n');
  const e = extname(p).toLowerCase();
  if (e === '.pdf') {
    try { const t = execFileSync('pdftotext', ['-layout', p, '-'], { maxBuffer: 1 << 28 }).toString('utf8'); if (t.trim().length > 40) return t; } catch { /* abaixo */ }
    falhas.push(p); return '';
  }
  if (IMAGENS.has(e)) { imgs.push(p); return ''; }
  if (BINARIOS.has(e)) { falhas.push(p); return ''; }
  const b = readFileSync(p), u = b.toString('utf8');
  return u.includes('\ufffd') ? b.toString('latin1') : u;
}

function principal(args) {
  const hist = args.includes('--hist'), pastas = args.filter(a => a !== '--hist');
  // termos comuns já conferidos por uma pessoa: um por linha, com o motivo depois de "#"
  let liberados = new Set();
  try { liberados = new Set(readFileSync('checar-dados.ok', 'utf8').split('\n').map(l => normal(l.split('#')[0]).trim()).filter(Boolean)); } catch { /* sem lista */ }
  const partes = hist
    ? [['histórico', git('log', '--all', '-p', '--format=%an %ae %cn %ce%n%B', '--', '.', ...FORA).split('\n').filter(l => !/^(index |@@ )/.test(l)).map(l => l.replace(/^@@.*@@/, '')).join('\n')]]
    : git('ls-files', '-co', '--exclude-standard', '--', '.', ...FORA).split('\n').filter(f => f && !BINARIOS.has(extname(f).toLowerCase())).map(f => [f, readFileSync(f, 'utf8')]);
  const falhas = [], imgs = [], docs = pastas.length ? extrairDados(pastas.map(p => lerPasta(p, falhas, imgs)).join('\n')) : null;
  let n = 0;
  for (const [nome, texto] of partes) {
    const vistos = new Set();
    for (const [tipo, v] of [...procurarPadroes(texto), ...(docs ? compararComDocumentos(texto, docs) : [])]) {
      if (vistos.has(tipo + v) || liberados.has(normal(v))) continue;
      vistos.add(tipo + v); n++; console.log(`${nome}: ${tipo}: ${v}`);
    }
  }
  const imagens = git('ls-files', '-co', '--exclude-standard', '--', '.', ...FORA).split('\n').filter(f => BINARIOS.has(extname(f).toLowerCase()));
  if (imagens.length) console.log(`Conferir com os olhos: ${imagens.join(', ')}`);
  for (const f of falhas) console.log(`Não consegui ler: ${basename(f)}`);
  if (imgs.length) console.log(`Documentos em imagem, sem comparação automática: ${imgs.map(p => basename(p)).join(', ')}`);
  if (docs) console.log(`Comparado com ${docs.numero.size} números, ${docs.final.size} finais, ${docs.valor.size} valores, ${docs.descricao.size} descrições e ${docs.nome.size} nomes.`);
  console.log(n ? `PARAR: ${n} achado(s).` : 'Nenhum dado pessoal encontrado.');
  process.exitCode = n || falhas.length ? 1 : 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) principal(process.argv.slice(2));
