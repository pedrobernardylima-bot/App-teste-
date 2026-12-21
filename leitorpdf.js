// Texto de um PDF no próprio aparelho, com o pdf.js em vendor/pdfjs (carregado só quando a pessoa abre um PDF).
// O arquivo não sai do aparelho.
import { linhasDaPagina } from './pdffatura.js';

const BASE = new URL('./vendor/pdfjs/', import.meta.url).href;
let libP = null;

function carregar() {
  if (!libP) {
    libP = import(BASE + 'pdf.min.mjs').then(lib => {
      lib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs';
      return lib;
    }).catch(e => { libP = null; throw new Error('Não consegui abrir o leitor de PDF. Confira a internet e tente de novo (só a primeira vez precisa de internet).', { cause: e }); });
  }
  return libP;
}

/**
 * Texto de todas as páginas, em ordem: as linhas e, página a página, os pedaços com a posição (para ler por colunas).
 * Erro com code 'senha' para PDF protegido.
 * @returns {Promise<{linhas:string[], paginas:{str:string, x:number, y:number, w:number}[][]}>}
 */
export async function lerPDF(buf) {
  const lib = await carregar();
  let doc;
  try { doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; } catch (e) {
    if (e?.name === 'PasswordException') throw Object.assign(new Error('Este PDF tem senha.'), { code: 'senha' });
    throw new Error('Não consegui ler este PDF.');
  }
  const linhas = [], paginas = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      const itens = tc.items.map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));
      paginas.push(itens);
      linhas.push(...linhasDaPagina(itens));
    }
  } finally { doc.destroy(); }
  return { linhas, paginas };
}
