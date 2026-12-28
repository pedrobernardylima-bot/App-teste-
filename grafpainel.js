// Gráficos da aba Painel (SVG): barras agrupadas por mês e linha com referência.
// Geometria própria em tela estreita; tooltip ao lado do ponto em tela larga e bloco abaixo no celular.

import { compacto } from './format.js';
import { marcas } from './grafico.js';

/** Cor do tema (variável do CSS), com reserva para quando a página ainda não tem estilo. */
const corVar = (n, reserva) => (typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue(n).trim()) || reserva;

const NS = 'http://www.w3.org/2000/svg';

function base(el, W, H, aria) {
  el.innerHTML = '';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('height', H);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', aria);
  const add = (tag, attrs, pai = svg) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    pai.appendChild(n); return n;
  };
  el.appendChild(svg);
  return { svg, add };
}

function tooltip(el, svg, W, estreito) {
  const tip = document.createElement('div');
  tip.className = 'graf-tip' + (estreito ? ' graf-tip-bloco' : '');
  tip.hidden = true;
  el.appendChild(tip);
  return {
    tip,
    mostrar(html, xSvg, ySvg) {
      tip.innerHTML = html;
      tip.hidden = false;
      if (estreito) return;
      const r = svg.getBoundingClientRect();
      const esc = r.width / W;
      const tw = tip.offsetWidth;
      let left = xSvg * esc + 14;
      if (left + tw > r.width) left = xSvg * esc - tw - 14;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${Math.max(0, Math.min(ySvg * esc - 20, r.height - tip.offsetHeight))}px`;
    },
    esconder() { if (!estreito) tip.hidden = true; },
  };
}

function escala(vals, incluirZero = true) {
  let min = Math.min(...vals, incluirZero ? 0 : Infinity), max = Math.max(...vals, incluirZero ? 0 : -Infinity);
  if (min === max) { max = min + (Math.abs(min) || 100); if (!incluirZero) min -= Math.abs(min) * 0.1 || 1; }
  const ticks = marcas(min, max, 4);
  return { ticks, min: Math.min(min, ticks[0]), max: Math.max(max, ticks.at(-1)) };
}

/**
 * Barras agrupadas por período.
 * @param {{rotulos:string[], series:{nome:string, cls:string, valores:number[]}[], parcial?:boolean[], previsto?:boolean[],
 *   linhaRef?:number|null, tip:(i:number)=>string, aria:string, animar?:boolean, clique?:(i:number, j:number)=>void}} o
 */
export function desenharBarras(el, o) {
  const W = Math.max(el.clientWidth, 260);
  const estreito = W < 520;
  const H = estreito ? 220 : 200, fonte = estreito ? 12 : 11;
  const padL = estreito ? 44 : 50, padR = 8, padT = 14, padB = 24;
  const n = o.rotulos.length, ns = o.series.length;
  const { ticks, min, max } = escala(o.series.flatMap(s => s.valores).concat(o.linhaRef ? [o.linhaRef] : []));
  const y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const larg = (W - padL - padR) / n;
  const gap = Math.max(2, larg * 0.22);
  const bw = Math.max(3, (larg - gap) / ns - (ns > 1 ? 1.5 : 0));
  const { svg, add } = base(el, W, H, o.aria);
  for (const t of ticks) {
    if (t !== 0) add('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: 'graf-grade' });
    add('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'graf-eixo', 'font-size': fonte }).textContent = compacto(t);
  }
  const passoRot = n > 8 && estreito ? 2 : 1;
  const grupos = [];
  for (let i = 0; i < n; i++) {
    const x0 = padL + i * larg + gap / 2;
    const g = add('g', { class: `pn-barra-g${o.parcial?.[i] ? ' pn-parcial' : ''}${o.previsto?.[i] ? ' pn-previsto' : ''}`, style: `--i:${i}` });
    o.series.forEach((s, j) => {
      const v = s.valores[i];
      const y1 = y(Math.max(0, v)), y2 = y(Math.min(0, v));
      add('rect', { x: x0 + j * (bw + 1.5), y: y1, width: bw, height: Math.max(v ? 1.5 : 0, y2 - y1), rx: Math.min(3, bw / 3), class: `pn-barra pn-${s.cls}` }, g);
    });
    grupos.push(g);
    if ((n - 1 - i) % passoRot === 0) add('text', { x: x0 + (larg - gap) / 2, y: H - 6, 'text-anchor': 'middle', class: 'graf-eixo', 'font-size': fonte }).textContent = o.rotulos[i];
  }
  add('line', { x1: padL, x2: W - padR, y1: y(0), y2: y(0), class: 'pn-eixo0' });
  if (o.linhaRef) add('line', { x1: padL, x2: W - padR, y1: y(o.linhaRef), y2: y(o.linhaRef), class: 'pn-ref' });
  if (o.animar) el.classList.add('pn-anim'); else el.classList.remove('pn-anim');
  const t = tooltip(el, svg, W, estreito);
  const sel = add('rect', { y: padT - 4, height: H - padT - padB + 4, width: larg, class: 'pn-sel', visibility: 'hidden' });
  svg.insertBefore(sel, svg.firstChild);
  const mostrar = cx => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.floor(((cx - r.left) * (W / r.width) - padL) / larg)));
    sel.setAttribute('x', padL + i * larg); sel.setAttribute('visibility', 'visible');
    const topo = Math.min(...o.series.map(s => y(Math.max(0, s.valores[i]))));
    t.mostrar(o.tip(i), padL + (i + 1) * larg, topo);
  };
  svg.addEventListener('pointermove', e => mostrar(e.clientX));
  svg.addEventListener('pointerdown', e => mostrar(e.clientX));
  svg.addEventListener('pointerleave', () => { t.esconder(); if (!estreito) sel.setAttribute('visibility', 'hidden'); });
  // clique: o período e a barra; no toque, com colunas estreitas demais para acertar uma barra, só o período (j = -1)
  if (o.clique) {
    svg.style.cursor = 'pointer';
    svg.addEventListener('click', e => {
      const r = svg.getBoundingClientRect(), p = (e.clientX - r.left) * (W / r.width) - padL, i = Math.floor(p / larg);
      if (p < 0 || i >= n) return;
      o.clique(i, larg >= (matchMedia('(hover: hover)').matches ? 20 : 44) ? Math.min(ns - 1, Math.floor((p - i * larg) / larg * ns)) : -1);
    });
  }
}

/**
 * Linha por período, com linha de referência opcional (meta) e o último ponto parcial (vazado, tracejado).
 * @param {{rotulos:string[], valores:(number|null)[], ref?:{valor:number, rotulo?:string}, fmtEixo:(v:number)=>string,
 *   fmtFim:(v:number)=>string, tip:(i:number)=>string, aria:string, ultimoParcial?:boolean, incluirZero?:boolean, animar?:boolean}} o
 */
export function desenharLinha(el, o) {
  const W = Math.max(el.clientWidth, 260);
  const estreito = W < 520;
  const H = estreito ? 220 : 200, fonte = estreito ? 12 : 11;
  const padR = estreito ? 16 : 20, padT = 26, padB = 24;
  let padL = estreito ? 48 : 54;
  const n = o.rotulos.length;
  const idx = o.valores.map((v, i) => (v === null ? -1 : i)).filter(i => i >= 0);
  if (!idx.length) { el.innerHTML = ''; return; }
  const vals = idx.map(i => o.valores[i]).concat(o.ref ? [o.ref.valor] : []);
  const { ticks, min, max } = escala(vals, o.incluirZero !== false);
  // rótulo do eixo mais largo (ex.: "100 mil") não pode ser cortado na borda
  padL = Math.max(padL, Math.ceil(Math.max(...ticks.map(t => o.fmtEixo(t).length)) * fonte * 0.62) + 10);
  const x = i => padL + (n === 1 ? (W - padL - padR) / 2 : (i / (n - 1)) * (W - padL - padR));
  const y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const { svg, add } = base(el, W, H, o.aria);
  const defs = add('defs', {});
  const gid = `g${Math.random().toString(36).slice(2, 8)}`;
  const grad = add('linearGradient', { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
  add('stop', { offset: '0', 'stop-color': corVar('--serie', '#575054'), 'stop-opacity': '.18' }, grad);
  add('stop', { offset: '1', 'stop-color': corVar('--serie', '#575054'), 'stop-opacity': '0' }, grad);
  for (const t of ticks) {
    if (t !== 0) add('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: 'graf-grade' });
    add('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'graf-eixo', 'font-size': fonte }).textContent = o.fmtEixo(t);
  }
  if (min < 0) add('rect', { x: padL, y: y(0), width: W - padL - padR, height: y(min) - y(0), class: 'graf-neg' });
  if (min <= 0 && max >= 0) add('line', { x1: padL, x2: W - padR, y1: y(0), y2: y(0), class: 'graf-zero' });
  if (o.ref) {
    add('line', { x1: padL, x2: W - padR, y1: y(o.ref.valor), y2: y(o.ref.valor), class: 'pn-ref' });
    if (o.ref.rotulo) add('text', { x: padL + 4, y: y(o.ref.valor) - 5, class: 'pn-ref-rot', 'font-size': fonte - 1 }).textContent = o.ref.rotulo;
  }
  const passoRot = n > 20 && estreito ? 5 : n > 8 && estreito ? 2 : 1;
  for (let i = 0; i < n; i++) if ((n - 1 - i) % passoRot === 0) {
    add('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', class: 'graf-eixo', 'font-size': fonte }).textContent = o.rotulos[i];
  }
  // passado em linha cheia; o último ponto, se parcial, tracejado e vazado
  // previstoDesde (opcional): do índice dado em diante, a linha é previsão (tracejada, com divisor e a palavra "previsto")
  const prevD = Number.isInteger(o.previstoDesde) && o.previstoDesde < idx.at(-1) ? o.previstoDesde : null;
  const cheios = prevD !== null ? idx.filter(i => i <= prevD) : o.ultimoParcial && idx.length > 1 ? idx.slice(0, -1) : idx;
  const d = cheios.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(o.valores[i]).toFixed(1)}`).join('');
  const b0 = y(Math.max(min, Math.min(0, max)));
  if (cheios.length > 1) add('path', { d: `${d}L${x(cheios.at(-1))},${b0}L${x(cheios[0])},${b0}Z`, fill: `url(#${gid})`, class: 'graf-area' });
  const linha = add('path', { d, class: 'graf-linha' });
  if (cheios !== idx && cheios.length) {
    const resto = idx.filter(i => i >= cheios.at(-1));
    add('path', { d: resto.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(o.valores[i]).toFixed(1)}`).join(''), class: 'graf-linha pn-tracejado' });
    if (prevD !== null) {
      add('line', { x1: x(prevD), x2: x(prevD), y1: padT - 6, y2: H - padB, class: 'pn-ref' });
      add('text', { x: x(prevD) + 4, y: padT - 10, class: 'pn-ref-rot', 'font-size': fonte - 1 }).textContent = 'previsto';
    }
  }
  if (o.marca && o.valores[o.marca.i] !== null && o.valores[o.marca.i] !== undefined) {
    add('circle', { cx: x(o.marca.i), cy: y(o.valores[o.marca.i]), r: 6, class: 'pn-marca' });
    add('text', { x: x(o.marca.i), y: y(o.valores[o.marca.i]) + 20, 'text-anchor': o.marca.i < n / 2 ? 'start' : 'end', class: 'pn-marca-rot', 'font-size': fonte }).textContent = o.marca.rotulo;
  }
  if (!o.semPontos) for (const i of cheios) add('circle', { cx: x(i), cy: y(o.valores[i]), r: 3, class: 'graf-ponto' });
  const z = idx.at(-1), vz = o.valores[z];
  add('circle', { cx: x(z), cy: y(vz), r: 4.5, class: cheios !== idx ? 'pn-ponto-vazio' : 'graf-ponto' });
  const fim = add('text', { x: x(z), y: y(vz) - 11, 'text-anchor': 'end', class: 'graf-fim', 'font-size': fonte + 1 });
  fim.setAttribute('fill', vz < 0 ? corVar('--neg', '#B8122B') : vz > 0 ? corVar('--pos', '#047857') : corVar('--fg', '#0B0B0D'));
  fim.textContent = o.fmtFim(vz);
  if (o.animar && linha.getTotalLength) { el.style.setProperty('--len', linha.getTotalLength()); el.classList.add('anim'); } else el.classList.remove('anim');

  const cursor = add('line', { y1: padT - 6, y2: H - padB, class: 'graf-cursor', visibility: 'hidden' });
  const t = tooltip(el, svg, W, estreito);
  const mostrar = cx => {
    const r = svg.getBoundingClientRect();
    const px = (cx - r.left) * (W / r.width);
    let best = idx[0];
    for (const i of idx) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    cursor.setAttribute('x1', x(best)); cursor.setAttribute('x2', x(best)); cursor.setAttribute('visibility', 'visible');
    t.mostrar(o.tip(best), x(best), y(o.valores[best]));
  };
  svg.addEventListener('pointermove', e => mostrar(e.clientX));
  svg.addEventListener('pointerdown', e => mostrar(e.clientX));
  svg.addEventListener('pointerleave', () => { t.esconder(); if (!estreito) cursor.setAttribute('visibility', 'hidden'); });
}

/**
 * Várias linhas no mesmo eixo (ex.: entradas e saídas acumuladas). Cada série tem a sua cor (cls: pos | neg).
 * Do índice previstoDesde em diante as linhas são previsão (tracejadas); sem previsão, ultimoParcial traceja o último trecho.
 * @param {{rotulos:string[], series:{nome:string, cls:string, valores:(number|null)[]}[], fmtEixo:(v:number)=>string,
 *   fmtFim:(v:number)=>string, tip:(i:number)=>string, aria:string, previstoDesde?:number|null, ultimoParcial?:boolean, animar?:boolean}} o
 */
export function desenharLinhas(el, o) {
  const W = Math.max(el.clientWidth, 260);
  const estreito = W < 520;
  const H = estreito ? 230 : 210, fonte = estreito ? 12 : 11;
  const padR = estreito ? 16 : 20, padT = 30, padB = 24;
  const n = o.rotulos.length;
  const idxDe = s => s.valores.map((v, i) => (v === null || v === undefined ? -1 : i)).filter(i => i >= 0);
  const todas = o.series.flatMap(s => idxDe(s).map(i => s.valores[i]));
  if (!todas.length) { el.innerHTML = ''; return; }
  const { ticks, min, max } = escala(todas, true);
  const padL = Math.max(estreito ? 48 : 54, Math.ceil(Math.max(...ticks.map(t => o.fmtEixo(t).length)) * fonte * 0.62) + 10);
  const x = i => padL + (n === 1 ? (W - padL - padR) / 2 : (i / (n - 1)) * (W - padL - padR));
  const y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const { svg, add } = base(el, W, H, o.aria);
  for (const t of ticks) {
    if (t !== 0) add('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: 'graf-grade' });
    add('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'graf-eixo', 'font-size': fonte }).textContent = o.fmtEixo(t);
  }
  if (min <= 0 && max >= 0) add('line', { x1: padL, x2: W - padR, y1: y(0), y2: y(0), class: 'graf-zero' });
  const passoRot = n > 8 && estreito ? 2 : 1;
  for (let i = 0; i < n; i++) if ((n - 1 - i) % passoRot === 0) {
    add('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', class: 'graf-eixo', 'font-size': fonte }).textContent = o.rotulos[i];
  }
  const caminho = (s, is) => is.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.valores[i]).toFixed(1)}`).join('');
  let prevMostrado = false;
  const fins = [];
  const linhas = [];
  for (const s of o.series) {
    const idx = idxDe(s);
    if (!idx.length) continue;
    const prevD = Number.isInteger(o.previstoDesde) && o.previstoDesde < idx.at(-1) ? o.previstoDesde : null;
    const cheios = prevD !== null ? idx.filter(i => i <= prevD) : o.ultimoParcial && idx.length > 1 ? idx.slice(0, -1) : idx;
    if (cheios.length) linhas.push(add('path', { d: caminho(s, cheios), class: `graf-linha db-l-${s.cls}` }));
    if (cheios !== idx && cheios.length) {
      add('path', { d: caminho(s, idx.filter(i => i >= cheios.at(-1))), class: `graf-linha pn-tracejado db-l-${s.cls}` });
      if (prevD !== null && !prevMostrado) {
        prevMostrado = true;
        add('line', { x1: x(prevD), x2: x(prevD), y1: padT - 6, y2: H - padB, class: 'pn-ref' });
        add('text', { x: x(prevD) + 5, y: H - padB - 7, class: 'pn-ref-rot', 'font-size': fonte - 1 }).textContent = 'previsto';
      }
    }
    for (const i of cheios) add('circle', { cx: x(i), cy: y(s.valores[i]), r: 3, class: `graf-ponto db-p-${s.cls}` });
    const z = idx.at(-1);
    add('circle', { cx: x(z), cy: y(s.valores[z]), r: 4.5, class: cheios !== idx ? `pn-ponto-vazio db-v-${s.cls}` : `graf-ponto db-p-${s.cls}` });
    fins.push({ s, z, yv: y(s.valores[z]) });
  }
  // rótulos no fim de cada linha: o da linha mais alta fica acima dela, os outros abaixo (longe da linha de cima)
  fins.sort((a, b) => a.yv - b.yv);
  fins.forEach((f, k) => {
    let yt = k === 0 ? f.yv - 11 : f.yv + fonte + 9;
    if (k > 0 && yt > H - padB - 4) yt = f.yv - 11;
    if (k > 0 && Math.abs(yt - fins[k - 1].yt) < fonte + 4) yt = fins[k - 1].yt + fonte + 6;
    f.yt = yt;
    const t = add('text', { x: x(f.z) - 2, y: yt, 'text-anchor': 'end', class: `graf-fim db-t-${f.s.cls}`, 'font-size': fonte + 1 });
    t.textContent = o.fmtFim(f.s.valores[f.z]);
  });
  if (o.animar && linhas[0]?.getTotalLength) { el.style.setProperty('--len', Math.max(...linhas.map(l => l.getTotalLength()))); el.classList.add('anim'); } else el.classList.remove('anim');

  const cursor = add('line', { y1: padT - 6, y2: H - padB, class: 'graf-cursor', visibility: 'hidden' });
  const tt = tooltip(el, svg, W, estreito);
  const comValor = [...new Set(o.series.flatMap(idxDe))].sort((a, b) => a - b);
  const mostrar = cx => {
    const r = svg.getBoundingClientRect();
    const px = (cx - r.left) * (W / r.width);
    let best = comValor[0];
    for (const i of comValor) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    const ys = o.series.map(s => s.valores[best]).filter(v => v !== null && v !== undefined);
    cursor.setAttribute('x1', x(best)); cursor.setAttribute('x2', x(best)); cursor.setAttribute('visibility', 'visible');
    tt.mostrar(o.tip(best), x(best), y(Math.max(...ys)));
  };
  svg.addEventListener('pointermove', e => mostrar(e.clientX));
  svg.addEventListener('pointerdown', e => mostrar(e.clientX));
  svg.addEventListener('pointerleave', () => { tt.esconder(); if (!estreito) cursor.setAttribute('visibility', 'hidden'); });
}

/**
 * Ritmo do mês: gasto somado dia a dia, com o mês anterior ao fundo. Usa a altura que o quadro tiver.
 * @param {{atual:number[], anterior:number[]|null, corrente:boolean, fmt:(v:number)=>string, tip:(i:number)=>string, aria:string, animar?:boolean}} o
 */
export function desenharRitmo(el, o) {
  const W = Math.max(el.clientWidth, 260), H = Math.max(el.clientHeight, 180), fonte = W < 520 ? 12 : 11;
  const n = Math.max(o.atual.length, o.anterior?.length || 0, 28), fim = o.atual.length - 1;
  const { ticks, min, max } = escala([...o.atual, ...(o.anterior || [])]);
  const padL = Math.max(44, Math.ceil(Math.max(...ticks.map(t => compacto(t).length)) * fonte * 0.62) + 10), padR = 12, padT = 26, padB = 24;
  const x = i => padL + i / (n - 1) * (W - padL - padR);
  const y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const { svg, add } = base(el, W, H, o.aria);
  for (const t of ticks) {
    add('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: 'graf-grade' });
    add('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'graf-eixo', 'font-size': fonte }).textContent = compacto(t);
  }
  for (const d of [1, 5, 10, 15, 20, 25, n]) add('text', { x: x(d - 1), y: H - 6, 'text-anchor': d === n ? 'end' : 'middle', class: 'graf-eixo', 'font-size': fonte }).textContent = d;
  const linha = a => a.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  add('path', { d: `${linha(o.atual)}L${x(fim)},${y(0)}L${x(0)},${y(0)}Z`, class: 'ritmo-area graf-area' });
  if (o.corrente) add('line', { x1: x(fim), x2: x(fim), y1: padT, y2: y(min), class: 'pn-ref' });
  if (o.anterior) add('path', { d: linha(o.anterior), class: 'graf-linha ritmo-ant' });
  const l = add('path', { d: linha(o.atual), class: 'graf-linha db-l-neg' });
  const ia = o.anterior ? Math.min(fim, o.anterior.length - 1) : -1;
  if (ia >= 0) add('circle', { cx: x(ia), cy: y(o.anterior[ia]), r: 4, class: 'graf-ponto ritmo-p-ant' });
  add('circle', { cx: x(fim), cy: y(o.atual[fim]), r: 5, class: 'graf-ponto db-p-neg' });
  // as linhas só sobem para a direita: o valor fica acima e à esquerda da linha mais alta, abaixo e à direita da mais baixa,
  // que são os lados livres; sem espaço, o valor do mês anterior fica só no toque
  const rot = (i, v, cima, cls) => {
    const esq = cima ? x(i) - padL > 110 : W - padR - x(i) < 84;
    let yt = y(v) + (cima ? -10 : fonte + 10);
    if (yt > y(min) - 4) yt = y(v) - 10;
    add('text', { x: x(i) + (esq ? -6 : 8), y: yt, 'text-anchor': esq ? 'end' : 'start', class: `graf-fim ritmo-rot ${cls}`, 'font-size': fonte + 1 }).textContent = o.fmt(v);
    return yt;
  };
  const cima = ia < 0 || o.atual[fim] >= o.anterior[ia];
  const y1 = rot(fim, o.atual[fim], cima, 'ritmo-t');
  if (ia >= 0) {
    const yp = y(o.anterior[ia]) + (cima ? fonte + 10 : -10);
    if (yp <= y(min) - 4 && (!cima || W - padR - x(ia) >= 84) && Math.abs(yp - y1) > fonte + 3) rot(ia, o.anterior[ia], !cima, 'ritmo-t-ant'); // sem espaço, fica só no toque
  }
  if (o.animar) { el.style.setProperty('--len', Math.max(...[...svg.querySelectorAll('.graf-linha')].map(z => z.getTotalLength?.() || 0))); el.classList.add('anim'); } else el.classList.remove('anim');
  const cursor = add('line', { y1: padT, y2: y(min), class: 'graf-cursor', visibility: 'hidden' });
  const tt = tooltip(el, svg, W, false);
  const mostrar = cx => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(Math.max(fim, (o.anterior?.length || 0) - 1), Math.round(((cx - r.left) * (W / r.width) - padL) / (W - padL - padR) * (n - 1))));
    cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); cursor.setAttribute('visibility', 'visible');
    tt.mostrar(o.tip(i), x(i), padT + 10);
  };
  svg.addEventListener('pointermove', e => mostrar(e.clientX));
  svg.addEventListener('pointerdown', e => mostrar(e.clientX));
  svg.addEventListener('pointerleave', e => { if (e.pointerType !== 'mouse') return; tt.esconder(); cursor.setAttribute('visibility', 'hidden'); });
}
