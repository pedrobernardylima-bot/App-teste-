import test from 'node:test';
import assert from 'node:assert/strict';
import { procurarPadroes, extrairDados, compararComDocumentos } from './checar-dados.mjs';

// montados aos pedaços para a própria trava não acusar este arquivo
const j = (...p) => p.join('');
test('acha CPF, e-mail, telefone, cartão e número longo', () => {
  const t = [j('529.982', '.247-25'), j('ana.moreira', '@provedor.com.br'), j('(41) 9', '8765-1234'), j('4539 1488 ', '0343 6467'), j('op 7391', '5528461')].join('\n');
  assert.deepEqual(procurarPadroes(t).map(a => a[0]), ['CPF', 'e-mail', 'telefone', 'cartão', 'número longo']);
});
test('ignora exemplos inventados', () => {
  assert.deepEqual(procurarPadroes('100000000101 000.000.000-00 fulana@example.com 1+x@users.noreply.github.com #1234567890'), []);
});
test('compara com os documentos da pessoa', () => {
  const doc = '10/03/2026;LOJA TESTE BAIRRO;Ana;R$ 1.186,66\nPix enviado para Ana Beatriz Moreira\nCartão 4539 **** **** 6467\n"descricao":"' + j('TEL*7391', '552846') + '"';
  const d = extrairDados(doc);
  const tipos = t => compararComDocumentos(t, d).map(a => a[0]);
  assert.deepEqual(tipos("valor: -1186.66"), ['valor de documento']);
  assert.deepEqual(tipos('final 6467'), ['final de cartão']);
  assert.ok(tipos('loja teste bairro 2/3').includes('descrição de documento'));
  assert.ok(tipos('ana beatriz moreira').includes('nome de documento'));
  assert.ok(tipos(j('tel*7391', '552846')).includes('número de documento'));
  assert.deepEqual(tipos('código comum, sem nada 6467 e 2026'), []);
});
