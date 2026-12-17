import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretar } from './parser.js';
import { categorizar } from './categorias.js';
import { parseValorBR } from './format.js';

const ctx = { recebidoEm: '2026-12-15T14:40:00' };

const casos = [
  ['Nubank compra', 'Compra de R$ 45,90 APROVADA em IFOOD *RESTAURANTE para o cartão com final 1234.',
    { tipo: 'saida', valor: 45.9, descricao: 'Ifood *Restaurante', conta: 'final 1234' }],
  ['Nubank Pix recebido', 'Você recebeu uma transferência de R$ 150,00 de Fulano de Tal.',
    { tipo: 'entrada', valor: 150, descricao: 'Fulano de Tal' }],
  ['Pix enviado', 'Pix enviado: R$ 50,00 para Maria Silva',
    { tipo: 'saida', valor: 50, descricao: 'Maria Silva' }],
  ['Pix enviado com data', 'Você enviou um Pix de R$ 1.250,00 para JOAO PEREIRA em 14/12.',
    { tipo: 'saida', valor: 1250, descricao: 'Joao Pereira', data: '2026-12-14' }],
  ['Itaú SMS', 'Itau: Compra aprovada no cartao final 9876 de R$ 89,90 em 15/12 as 14:32 SUPERMERCADO BOM DIA.',
    { tipo: 'saida', valor: 89.9, descricao: 'Supermercado Bom Dia', conta: 'Itaú final 9876', data: '2026-12-15' }],
  ['Inter', 'Compra aprovada no valor de R$ 32,00 em POSTO SHELL.',
    { tipo: 'saida', valor: 32, descricao: 'Posto Shell' }],
  ['C6', 'C6 Bank: Compra aprovada no seu cartão final 4321: R$ 25,00 em UBER *TRIP.',
    { tipo: 'saida', valor: 25, descricao: 'Uber *Trip', conta: 'C6 Bank final 4321' }],
  ['Bradesco', 'BRADESCO CARTOES: COMPRA APROVADA NO CARTAO FINAL 1111 EM 15/12/2026 14:32. VALOR DE R$ 120,00 MERCADO BOM PRECO.',
    { tipo: 'saida', valor: 120, descricao: 'Mercado Bom Preco', conta: 'Bradesco final 1111' }],
  ['Santander', 'Santander: compra de R$ 30,00 aprovada no cartão final 2222, em PADARIA ESTRELA, 15/12 10:01.',
    { tipo: 'saida', valor: 30, descricao: 'Padaria Estrela' }],
  ['Apple Pay (atalho Wallet)', 'Apple Pay: compra de R$ 12,50 em Starbucks',
    { tipo: 'saida', valor: 12.5, descricao: 'Starbucks', conta: 'Apple Pay' }],
  ['Wallet com ponto decimal', 'Apple Pay: compra de R$12.50 em Padaria Real',
    { tipo: 'saida', valor: 12.5, descricao: 'Padaria Real' }],
  ['Estorno', 'Estorno de R$ 19,90 referente a AMAZON.COM.BR foi creditado no seu cartão.',
    { tipo: 'entrada', valor: 19.9 }],
  ['Salário', 'Você recebeu R$ 4.800,00 de EMPRESA XYZ LTDA. Salário caiu!',
    { tipo: 'entrada', valor: 4800, descricao: 'Empresa Xyz Ltda' }],
  ['Compra + limite', 'Compra aprovada de R$ 60,00 em FARMACIA SAO JOAO. Limite disponível: R$ 2.340,00.',
    { tipo: 'saida', valor: 60, descricao: 'Farmacia Sao Joao' }],
  ['Data em janeiro de compra de dezembro', 'Compra de R$ 10,00 aprovada em LOJA X em 30/12',
    { data: '2025-12-30' }, { recebidoEm: '2026-01-02T09:00:00' }],
];

for (const [nome, texto, esperado, c] of casos) {
  test(nome, () => {
    const r = interpretar(texto, c || ctx);
    assert.equal(r.ignorar, false, JSON.stringify(r));
    assert.equal(r.confianca, 'alta', JSON.stringify(r));
    for (const [k, v] of Object.entries(esperado)) {
      if (k === 'conta') assert.ok(r.conta.includes(v), `conta "${r.conta}" deveria conter "${v}"`);
      else assert.equal(r[k], v, `${k}: ${JSON.stringify(r)}`);
    }
  });
}

const ignorados = [
  ['Recusada', 'Compra de R$ 300,00 em LOJA Y foi recusada por saldo insuficiente.'],
  ['Código', 'Seu código de verificação Nubank é 482913. Não compartilhe.'],
  ['Fatura fechou', 'Sua fatura fechou! Valor total da fatura: R$ 1.234,56. Vencimento em 20/12.'],
  ['Pagamento de fatura', 'Pagamento da fatura de R$ 1.234,56 recebido. Obrigado!'],
  ['Agendado', 'Pix agendado de R$ 200,00 para Ana em 20/12.'],
  ['Limite', 'Seu limite disponível agora é de R$ 3.000,00.'],
  ['Propaganda sem valor', 'Aproveite: cashback em dobro no fim de semana!'],
];
for (const [nome, texto] of ignorados) {
  test(`ignora: ${nome}`, () => {
    const r = interpretar(texto, ctx);
    assert.equal(r.ignorar, true, JSON.stringify(r));
  });
}

test('sem direção clara fica para revisar', () => {
  const r = interpretar('Movimentação de R$ 80,00 na sua conta.', ctx);
  assert.equal(r.ignorar, false);
  assert.equal(r.confianca, 'baixa');
});

test('remetente define o banco', () => {
  const r = interpretar('Compra de R$ 5,00 aprovada em CAFE', { ...ctx, remetente: 'Nubank' });
  assert.ok(r.conta.startsWith('Nubank'));
});

test('categorias padrão', () => {
  assert.equal(categorizar('Ifood *Restaurante', 'saida'), 'Alimentação');
  assert.equal(categorizar('Mercado Livre', 'saida'), 'Compras');
  assert.equal(categorizar('Supermercado Bom Dia', 'saida'), 'Mercado');
  assert.equal(categorizar('Posto Shell', 'saida'), 'Transporte');
  assert.equal(categorizar('Maria Silva', 'saida', [], 'Pix enviado: R$ 50,00 para Maria Silva'), 'Transferências');
  assert.equal(categorizar('Loja do Zé', 'saida', [{ termo: 'loja do ze', categoria: 'Lazer' }]), 'Lazer');
});

test('parseValorBR', () => {
  assert.equal(parseValorBR('1.234,56'), 1234.56);
  assert.equal(parseValorBR('R$ 45,9'), 45.9);
  assert.equal(parseValorBR('12.50'), 12.5);
  assert.equal(parseValorBR('1.000'), 1000);
  assert.equal(parseValorBR('-10,00'), -10);
  assert.ok(Number.isNaN(parseValorBR('abc')));
});

test('categorias de entrada', async () => {
  const { categoriasDoTipo, migrarCategorias } = await import('./categorias.js');
  assert.equal(categorizar('Pagamento de salário', 'entrada'), 'Salário');
  assert.equal(categorizar('Décimo terceiro salário', 'entrada'), 'Décimo terceiro');
  assert.equal(categorizar('Adiantamento 13º salário', 'entrada'), 'Décimo terceiro');
  assert.equal(categorizar('Férias + 1/3', 'entrada'), 'Férias');
  assert.equal(categorizar('Rendimento poupança', 'entrada'), 'Rendimentos');
  assert.equal(categorizar('EMPRESA XYZ', 'entrada', [], 'Crédito de salário EMPRESA XYZ R$ 4.800,00'), 'Salário');
  // numa saída, essas palavras não puxam categoria de entrada
  assert.equal(categorizar('Juros cheque especial', 'saida'), 'Outros');
  assert.equal(categorizar('Pacote de férias', 'saida'), 'Outros');
  const antigas = migrarCategorias({ categorias: ['Mercado', 'Salário', 'Pets', 'Outros'] });
  assert.deepEqual(antigas.categorias, ['Mercado', 'Pets', 'Outros']);
  assert.deepEqual(antigas.categoriasEntrada, ['Salário', 'Rendimentos', 'Décimo terceiro', 'Férias']);
  const prefs = { categorias: ['Mercado', 'Outros'], categoriasEntrada: ['Salário', 'Bônus'] };
  assert.deepEqual(migrarCategorias(prefs), prefs);
  assert.deepEqual(categoriasDoTipo(prefs, 'entrada'), ['Salário', 'Bônus', 'Transferências', 'Outros']);
  assert.deepEqual(categoriasDoTipo(prefs, 'saida'), ['Mercado', 'Outros']);
});

test('forma de pagamento pelo texto do aviso', async () => {
  const { inferirPagamento, montarTransacao } = await import('./processamento.js');
  assert.equal(inferirPagamento('Compra de R$ 32,50 aprovada em PADARIA REAL para o cartão final 1234', 'saida'), 'credito');
  assert.equal(inferirPagamento('Compra no crédito de R$ 89,90 em LOJA X', 'saida'), 'credito');
  assert.equal(inferirPagamento('Apple Pay: compra de R$ 32,50 em Padaria Real', 'saida'), 'credito');
  assert.equal(inferirPagamento('Compra no débito de R$ 20,00 em MERCADO', 'saida'), 'dinheiro');
  assert.equal(inferirPagamento('Compra aprovada no cartão de débito final 9999', 'saida'), 'dinheiro');
  assert.equal(inferirPagamento('Pix enviado: R$ 50,00 para Maria Silva', 'saida'), 'dinheiro');
  assert.equal(inferirPagamento('Pagamento de R$ 10,00 realizado', 'saida'), null);
  assert.equal(inferirPagamento('Crédito de salário R$ 4.800,00', 'entrada'), null);
  const t = montarTransacao({ tipo: 'saida', valor: 12, descricao: 'Padaria', data: '2026-12-10', conta: '' }, { regras: [] }, 'c1', 'Compra no crédito R$ 12,00 Padaria');
  assert.equal(t.pagamento, 'credito');
});

test('descrição não leva "cartão final 1234" junto do nome da loja', () => {
  const quando = new Date('2026-12-16T12:00:00');
  for (const [txt, esperado] of [
    ['Compra aprovada no crédito: R$ 32,50 em UBER TRIP cartão final 1234', 'Uber Trip'],
    ['Compra no crédito de R$ 89,90 em LOJA ABC cartão final 4321', 'Loja Abc'],
    ['Compra de R$ 15,00 em PADARIA REAL final 9876', 'Padaria Real'],
    ['Compra de R$ 40,00 aprovada em CARTOLA BAR', 'Cartola Bar'],
  ]) assert.equal(interpretar(txt, quando).descricao, esperado, txt);
});

test('foto ou print: cupom, notificação, comprovante de Pix e erros do OCR', async () => {
  const { interpretarImagem, limparOCR } = await import('./parser.js');
  const ctx = { recebidoEm: '2026-12-17T12:00:00' };
  assert.equal(limparOCR('Compra de RS 45 ,90'), 'Compra de R$ 45,90');
  const cupom = interpretarImagem(`SUPERMERCADO BOM PRECO LTDA\nCNPJ: 12.345.678/0001-90\nRua das Flores, 123\nDOCUMENTO AUXILIAR DA NFC-e\n001 ARROZ 5KG 1 UN X 24,90 24,90\nQTD. TOTAL DE ITENS 3\nVALOR TOTAL R$ 41,90\nDesconto R$ 0,00\nVALOR A PAGAR R$ 41,90\nEmissao: 15/12/2026 14:32`, ctx);
  assert.deepEqual([cupom.ok, cupom.tipo, cupom.valor, cupom.descricao, cupom.data, cupom.fonte], [true, 'saida', 41.9, 'Supermercado Bom Preco', '2026-12-15', 'comprovante']);
  const notif = interpretarImagem('NUBANK agora\nCompra aprovada\nCompra de RS 45,90 APROVADA em IFOOD para o cartão final 1234.', ctx);
  assert.deepEqual([notif.valor, notif.descricao, notif.conta, notif.fonte], [45.9, 'Ifood', 'Nubank final 1234', 'aviso']);
  const pix = interpretarImagem('Comprovante de transferência\nPix enviado\nValor\nR$ 1.150,00\nData 16/12/2026\nPara\nMaria da Silva\nInstituição Banco Inter', ctx);
  assert.deepEqual([pix.tipo, pix.valor, pix.descricao, pix.data], ['saida', 1150, 'Maria da Silva', '2026-12-16']);
  const rec = interpretarImagem('Pix recebido\nVocê recebeu R$ 300,00 de JOAO PEREIRA', ctx);
  assert.deepEqual([rec.tipo, rec.valor], ['entrada', 300]);
  const sem = interpretarImagem('foto de um gato', ctx);
  assert.equal(sem.ok, false); assert.equal(sem.valor, null);
  assert.equal(interpretarImagem('', ctx).ok, false);
});
