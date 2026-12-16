import { test } from 'node:test';
import assert from 'node:assert/strict';
import { somarMesesData, dividirEmParcelas, gerarSerie, rotuloParcela, estaEProximas, descreverSerie } from './recorrencia.js';

test('somarMesesData mantém o dia e ajusta fim de mês', () => {
  assert.equal(somarMesesData('2026-12-16', 1), '2027-01-16');
  assert.equal(somarMesesData('2026-01-31', 1), '2026-02-28');
  assert.equal(somarMesesData('2028-01-31', 1), '2028-02-29');
  assert.equal(somarMesesData('2026-01-31', 2), '2026-03-31');
  assert.equal(somarMesesData('2026-12-05', 13), '2028-01-05');
});

test('dividirEmParcelas soma exatamente o total', () => {
  assert.deepEqual(dividirEmParcelas(100, 3), [33.34, 33.33, 33.33]);
  assert.deepEqual(dividirEmParcelas(1200, 10), Array(10).fill(120));
  for (const [tot, n] of [[999.99, 7], [0.1, 3], [12345.67, 24]]) {
    const p = dividirEmParcelas(tot, n);
    assert.equal(Math.round(p.reduce((s, v) => s + v, 0) * 100), Math.round(tot * 100));
  }
});

test('gerarSerie parcelada pelo total', () => {
  const s = gerarSerie({ data: '2026-12-10', descricao: 'TV', valor: -1000, categoria: 'Compras', conta: '' }, { modo: 'parcelada', n: 3, valorEhTotal: true });
  assert.equal(s.length, 3);
  assert.deepEqual(s.map(t => t.valor), [-333.34, -333.33, -333.33]);
  assert.deepEqual(s.map(t => t.data), ['2026-12-10', '2027-01-10', '2027-02-10']);
  assert.ok(s.every(t => t.serie_id === s[0].serie_id && t.parcelas === 3 && t.recorrencia === 'parcelada'));
  assert.equal(new Set(s.map(t => t.id)).size, 3);
  assert.equal(rotuloParcela(s[1]), '2/3');
});

test('gerarSerie com valor da parcela e mensal de entrada', () => {
  const p = gerarSerie({ data: '2026-12-10', descricao: 'Celular', valor: -150, categoria: 'Compras' }, { modo: 'parcelada', n: 4, valorEhTotal: false });
  assert.ok(p.every(t => t.valor === -150));
  const m = gerarSerie({ data: '2026-12-05', descricao: 'Aluguel recebido', valor: 900, categoria: 'Outros' }, { modo: 'mensal', n: 12 });
  assert.ok(m.every(t => t.valor === 900));
  assert.equal(m[11].data, '2027-11-05');
  assert.match(descreverSerie(m), /^12 meses de R\$ 900,00 \(total R\$ 10\.800,00\), de dez\/2026 a nov\/2027\.$/);
});

test('gerarSerie recusa quantidade inválida', () => {
  assert.throws(() => gerarSerie({ data: '2026-12-10', valor: -10 }, { modo: 'mensal', n: 1 }));
  assert.throws(() => gerarSerie({ data: '2026-12-10', valor: -10 }, { modo: 'mensal', n: 500 }));
});

test('estaEProximas', () => {
  const s = gerarSerie({ data: '2026-12-10', valor: -10 }, { modo: 'mensal', n: 5 });
  const outra = gerarSerie({ data: '2026-12-10', valor: -20 }, { modo: 'mensal', n: 2 });
  const todas = [...outra, ...s].reverse();
  assert.deepEqual(estaEProximas(s[2], todas).map(t => t.parcela), [3, 4, 5]);
  const avulso = { id: 'x', data: '2026-12-10', valor: -5 };
  assert.deepEqual(estaEProximas(avulso, todas), [avulso]);
});

test('série inteira, a partir de qualquer parcela', async () => {
  const { serieInteira } = await import('./recorrencia.js');
  const s = gerarSerie({ data: '2026-11-10', descricao: 'TV', valor: -300, categoria: 'Compras', conta: '' }, { modo: 'parcelada', n: 3, valorEhTotal: true });
  const outra = { id: 'x', serie_id: 'outra', parcela: 1 };
  const todas = [s[2], outra, s[0], s[1]];
  assert.deepEqual(serieInteira(s[1], todas).map(t => t.parcela), [1, 2, 3]);
  const avulso = { id: 'y' };
  assert.deepEqual(serieInteira(avulso, todas), [avulso]);
});

test('agendadas da série: só as com data depois de hoje', async () => {
  const { agendadasDaSerie } = await import('./recorrencia.js');
  const s = gerarSerie({ data: '2026-11-10', descricao: 'Sofá', valor: -1200, categoria: 'Compras', conta: '' }, { modo: 'parcelada', n: 4, valorEhTotal: true });
  assert.deepEqual(agendadasDaSerie(s[0], s, '2026-12-16').map(t => t.parcela), [3, 4]);
  assert.deepEqual(agendadasDaSerie(s[3], s, '2027-03-01').map(t => t.parcela), []);
});
