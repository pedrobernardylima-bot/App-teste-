// Leitura de texto de fotos e prints (OCR) no próprio aparelho, com o Tesseract em vendor/tesseract.
// A imagem não sai do aparelho. Na primeira vez baixa ~5 MB (motor + português); depois fica em cache.

const BASE = new URL('./vendor/tesseract/', import.meta.url).href;
let workerP = null;
let aoProgresso = () => {};

function carregarScript(src) {
  return new Promise((ok, erro) => {
    if (window.Tesseract) return ok();
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => ok();
    s.onerror = () => erro(new Error('Não consegui baixar o leitor de texto. Confira a internet e tente de novo (só a primeira vez precisa de internet).'));
    document.head.appendChild(s);
  });
}

async function obterWorker() {
  if (!workerP) {
    workerP = (async () => {
      await carregarScript(BASE + 'tesseract.min.js');
      const w = await window.Tesseract.createWorker('por', 1, {
        workerPath: BASE + 'worker.min.js', corePath: BASE.replace(/\/$/, ''), langPath: BASE + 'lang',
        workerBlobURL: false, gzip: true,
        logger: m => aoProgresso(m),
      });
      // bloco de texto único: notificações e cupons são uma coluna
      await w.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
      return w;
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

/** Abre a imagem respeitando a rotação da câmera. */
function abrirImagem(arquivo) {
  return new Promise((ok, erro) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => { ok({ img, url }); };
    img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não consegui abrir esta imagem. Tente outra foto ou um print (JPG ou PNG).')); };
    img.src = url;
  });
}

/**
 * Prepara a imagem para o OCR: reduz para no máximo 2200 px, cinza, contraste esticado
 * e, se o fundo for escuro (modo escuro), inverte para texto escuro em fundo claro.
 * @returns {HTMLCanvasElement}
 */
export function prepararImagem(img) {
  const maxLado = 2200;
  const esc = Math.min(1, maxLado / Math.max(img.naturalWidth, img.naturalHeight));
  // texto pequeno lê melhor ampliado: fotos pequenas sobem até 1400 px de largura
  const amp = img.naturalWidth < 900 ? Math.min(2, 1400 / img.naturalWidth) : 1;
  const k = esc * amp;
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  const px = d.data;
  const hist = new Uint32Array(256);
  let soma = 0;
  for (let i = 0; i < px.length; i += 4) {
    const y = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000 | 0;
    px[i] = y; hist[y]++; soma += y;
  }
  const n = px.length / 4;
  const escuro = soma / n < 110;
  // corta 1% de cada ponta para esticar o contraste
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255 && (acc += hist[lo]) < n * 0.01; lo++);
  acc = 0;
  for (; hi > 0 && (acc += hist[hi]) < n * 0.01; hi--);
  const faixa = Math.max(1, hi - lo);
  for (let i = 0; i < px.length; i += 4) {
    let y = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / faixa));
    if (escuro) y = 255 - y;
    px[i] = px[i + 1] = px[i + 2] = y;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

/**
 * Lê o texto de uma foto ou print.
 * @param {File|Blob} arquivo
 * @param {(p:{etapa:string, pct:number})=>void} progresso
 * @returns {Promise<{texto:string, confianca:number, miniatura:string}>}
 */
export async function lerTextoDaImagem(arquivo, progresso = () => {}) {
  if (!arquivo || !/^image\//.test(arquivo.type || 'image/')) throw new Error('Escolha uma imagem (foto ou print).');
  const { img, url } = await abrirImagem(arquivo);
  try {
    const canvas = prepararImagem(img);
    aoProgresso = m => {
      if (m.status === 'recognizing text') progresso({ etapa: 'Lendo o texto', pct: m.progress });
      else if (/load|download|initializ/i.test(m.status)) progresso({ etapa: 'Preparando o leitor de texto', pct: m.progress || 0 });
    };
    progresso({ etapa: 'Preparando o leitor de texto', pct: 0 });
    const w = await obterWorker();
    const { data } = await w.recognize(canvas);
    // miniatura pequena para mostrar na tela (não é guardada)
    const t = document.createElement('canvas');
    const k = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight));
    t.width = Math.round(img.naturalWidth * k); t.height = Math.round(img.naturalHeight * k);
    t.getContext('2d').drawImage(img, 0, 0, t.width, t.height);
    return { texto: (data.text || '').trim(), confianca: data.confidence || 0, miniatura: t.toDataURL('image/jpeg', 0.7) };
  } finally {
    URL.revokeObjectURL(url);
    aoProgresso = () => {};
  }
}
