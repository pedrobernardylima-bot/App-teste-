// Gráfico de saldo acumulado no mês (SVG). Geometria própria em tela estreita e redesenho no resize.

import { compacto, moedaSinal, dataCurta, numero } from './format.js';

/** Cor do tema (variável do CSS), com reserva para quando a página ainda não tem estilo. */
const corVar = (n, reserva) => (typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue(n).trim()) || reserva;

export function marcas(min, max, n = 4) {
  const span = max - min || Math.max(Math.abs(max), 1);
  const passoBruto = span / (n - 1);
  const mag = 10 ** Math.floor(Math.log10(passoBruto));
  const passo = [1, 2, 2.5, 5, 10].map(f => f * mag).find(p => p >= passoBruto) || 10 * mag;
  const ini = Math.floor(min / passo) * passo;
  const out = [];
  for (let v = ini; v <= max + passo * 0.001; v += passo) out.push(Math.round(v * 100) / 100);
  if (out.length < 2) out.push(ini + passo);
  return out;
}

/**
 * @param {HTMLElement} el
 * @param {{iso:string, saldo:number, mov:number, n:number}[]} pontos
 * @param {{animar?:boolean}} opt
 */
export function desenharSaldo(el, pontos, opt = {}) {
  el.innerHTML = '';
  if (!pontos.length) return;
  const W = Math.max(el.clientWidth, 260);
  const estreito = W < 520;
  const H = estreito ? 230 : 210;
  const fonte = estreito ? 12 : 11;
  const padL = estreito ? 44 : 50, padR = estreito ? 14 : 18, padT = 26, padB = 26;

  const vals = pontos.map(p => p.saldo);
  let min = Math.min(0, ...vals), max = Math.max(0, ...vals);
  if (min === max) max = min + 100;
  const ticks = marcas(min, max, 4);
  min = Math.min(min, ticks[0]); max = Math.max(max, ticks[ticks.length - 1]);

  const total = pontos.length;
  const x = i => padL + (total === 1 ? (W - padL - padR) / 2 : (i / (total - 1)) * (W - padL - padR));
  const y = v => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('height', H);
  svg.setAttribute('role', 'img');
  const ult = pontos[pontos.length - 1];
  svg.setAttribute('aria-label', `Saldo acumulado no mês, terminando em ${moedaSinal(ult.saldo)}`);
  const add = (tag, attrs, pai = svg) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    pai.appendChild(n); return n;
  };

  const defs = add('defs', {});
  const grad = add('linearGradient', { id: 'gArea', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
  add('stop', { offset: '0', 'stop-color': corVar('--accent', '#11694F'), 'stop-opacity': '.18' }, grad);
  add('stop', { offset: '1', 'stop-color': corVar('--accent', '#11694F'), 'stop-opacity': '0' }, grad);

  for (const t of ticks) {
    if (t !== 0) add('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), class: 'graf-grade' });
    const tx = add('text', { x: padL - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'graf-eixo', 'font-size': fonte });
    tx.textContent = compacto(t);
  }
  // área negativa pintada
  if (min < 0) add('rect', { x: padL, y: y(0), width: W - padL - padR, height: y(min) - y(0), class: 'graf-neg' });
  add('line', { x1: padL, x2: W - padR, y1: y(0), y2: y(0), class: 'graf-zero' });

  // eixo x: dias 1, ~meio, último
  const idxX = [...new Set([0, Math.floor((total - 1) / 3), Math.floor(2 * (total - 1) / 3), total - 1])];
  for (const i of idxX) {
    const tx = add('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === total - 1 ? 'end' : 'middle', class: 'graf-eixo', 'font-size': fonte });
    tx.textContent = dataCurta(pontos[i].iso);
  }

  const d = pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`).join('');
  const base = y(Math.max(min, Math.min(0, max)));
  add('path', { d: `${d}L${x(total - 1)},${base}L${x(0)},${base}Z`, fill: 'url(#gArea)', class: 'graf-area' });
  const linha = add('path', { d, class: 'graf-linha' });

  const ex = x(total - 1), ey = y(ult.saldo);
  add('circle', { cx: ex, cy: ey, r: 4.5, class: 'graf-ponto' });
  const fim = add('text', { x: ex, y: ey - 11, 'text-anchor': 'end', class: `graf-fim ${ult.saldo < 0 ? 'neg' : ult.saldo > 0 ? 'pos' : ''}`, 'font-size': fonte + 1 });
  fim.setAttribute('fill', ult.saldo < 0 ? corVar('--neg', '#BE123C') : ult.saldo > 0 ? corVar('--pos', '#3F7D20') : corVar('--fg', '#1D2430'));
  fim.textContent = moedaSinal(ult.saldo);

  const cursor = add('line', { x1: 0, x2: 0, y1: padT - 6, y2: H - padB, class: 'graf-cursor', visibility: 'hidden' });
  const marca = add('circle', { r: 4, class: 'graf-ponto', visibility: 'hidden' });

  el.appendChild(svg);
  if (opt.animar) {
    const len = linha.getTotalLength();
    el.style.setProperty('--len', len);
    el.classList.add('anim');
  } else el.classList.remove('anim');

  // tooltip: ao lado do ponto em tela larga; bloco abaixo em tela estreita
  const tip = document.createElement('div');
  tip.className = 'graf-tip' + (estreito ? ' graf-tip-bloco' : '');
  tip.hidden = true;
  el.appendChild(tip);

  const mostrar = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = (clientX - r.left) * (W / r.width);
    const i = Math.max(0, Math.min(total - 1, Math.round(((px - padL) / (W - padL - padR)) * (total - 1))));
    const p = pontos[i];
    cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); cursor.setAttribute('visibility', 'visible');
    marca.setAttribute('cx', x(i)); marca.setAttribute('cy', y(p.saldo)); marca.setAttribute('visibility', 'visible');
    const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
    tip.innerHTML = `<b>${dataCurta(p.iso)}</b> · saldo <span class="${cls(p.saldo)}">${moedaSinal(p.saldo)}</span><br>`
      + (p.n ? `No dia: <span class="${cls(p.mov)}">${moedaSinal(p.mov)}</span> em ${numero(p.n)} ${p.n === 1 ? 'lançamento' : 'lançamentos'}` : 'Sem lançamentos no dia');
    tip.hidden = false;
    if (!estreito) {
      const escala = r.width / W;
      const pxTela = x(i) * escala, pyTela = y(p.saldo) * escala;
      const tw = tip.offsetWidth;
      let left = pxTela + 14;
      if (left + tw > r.width) left = pxTela - tw - 14;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${Math.max(0, Math.min(pyTela - 20, r.height - tip.offsetHeight))}px`;
    }
  };
  const esconder = () => {
    if (estreito) return; // no celular o bloco fica até o próximo toque
    tip.hidden = true; cursor.setAttribute('visibility', 'hidden'); marca.setAttribute('visibility', 'hidden');
  };
  svg.addEventListener('pointermove', e => mostrar(e.clientX));
  svg.addEventListener('pointerdown', e => mostrar(e.clientX));
  svg.addEventListener('pointerleave', esconder);
}
