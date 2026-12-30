import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ehMesmaTitularidade, ehDoTitular, juntarTitulares, titularDoCabecalho, partesNome, ehEntreContas, definirTitulares } from './titular.js';
import { totais } from './painel.js';

const T = ['Ana Beatriz Moreira da Costa'];

test('reconhece o nome do titular na descrição, inteiro ou cortado', () => {
  for (const d of ['Pix recebido de Ana Beatriz Moreira da Costa', 'Transferência Pix enviada ANA BEATRIZ MOREIRA',
    'ANA COSTA', 'Pix enviado Ana Beatriz Moreira Da', 'TED RECEBIDA - ANA MOREIRA DA COSTA', 'Transferência Pix recebida Âna Beatriz'])
    assert.equal(ehDoTitular(d, T), true, d);
});

test('parentes e outras pessoas com parte do nome não contam', () => {
  for (const d of ['Pix enviado Carla Moreira da Costa', 'Pix recebido Ana Paula Souza', 'Pix enviado Joana Beatriz Costa',
    'Pagamento com QR Pix Costa Supermercados', 'Ana', 'Mercado Ana', 'Pix enviado Beatriz Moreira'])
    assert.equal(ehDoTitular(d, T), false, d);
  assert.equal(ehDoTitular('Pix recebido Ana Costa', []), false);
  assert.equal(ehDoTitular('Pix recebido Ana Costa', ['Ana']), false, 'nome de uma palavra só não basta');
});

test('juntarTitulares tira repetidos e nomes curtos', () => {
  assert.deepEqual(juntarTitulares(['Ana Beatriz Moreira da Costa'], ['ANA BEATRIZ MOREIRA DA COSTA', ' Rui ', 'Rui  Lopes']),
    ['Ana Beatriz Moreira da Costa', 'Rui Lopes']);
  assert.deepEqual(partesNome('Ana de Souza e Silva'), ['ana', 'souza', 'silva']);
});

test('titular no cabeçalho do extrato', () => {
  assert.equal(titularDoCabecalho(['Conta Digital Extrato', 'Data da consulta: 01/02/2026', 'ANA BEATRIZ MOREIRA   Banco Exemplo S.A | Agência: 0001']), 'ANA BEATRIZ MOREIRA');
  assert.equal(titularDoCabecalho(['EXTRATO DE CONTA', 'Ana Beatriz Moreira', 'CPF: 00000000000 Agência: 1']), 'Ana Beatriz Moreira');
  assert.equal(titularDoCabecalho(['Extrato da conta corrente', 'Nome: Rui Lopes', 'Período 01/01 a 31/01']), 'Rui Lopes');
  assert.equal(titularDoCabecalho(['Extrato de Conta', 'Saldo Disponível', 'Detalhe dos movimentos']), '');
});

test('totais deixam de fora as transferências entre contas do titular', () => {
  const tx = [
    { valor: 5000, categoria: 'Salário', descricao: 'Salário' },
    { valor: 2000, categoria: 'Transferências', descricao: 'Pix recebido Ana Beatriz Moreira' },
    { valor: -2000, categoria: 'Transferências', descricao: 'Pix enviado ANA BEATRIZ MOREIRA DA COSTA', pagamento: 'dinheiro' },
    { valor: -300, categoria: 'Transferências', descricao: 'Pix enviado Carla Moreira', pagamento: 'dinheiro' },
    { valor: -150, categoria: 'Outros', descricao: 'Pix enviado Ana Beatriz Moreira', pagamento: 'dinheiro' }, // a pessoa trocou a categoria: conta
  ];
  definirTitulares([]);
  assert.equal(totais(tx).ent, 7000);
  definirTitulares(T);
  const r = totais(tx);
  assert.equal(r.ent, 5000);
  assert.equal(r.sai, 450);
  assert.deepEqual(r.entreContas, { ent: 2000, sai: 2000 });
  assert.equal(ehEntreContas(tx[1]), true);
  assert.equal(ehEntreContas(tx[3]), false);
  definirTitulares([]);
});

test('mesma titularidade dita pelo banco vale sem nome; "entre contas" sozinho não', async () => {
  const { ehMesmaTitularidade } = await import('./titular.js');
  for (const d of ['TED mesma titularidade', 'Transferência entre minhas contas', 'TRANSF CONTA PRÓPRIA']) assert.ok(ehMesmaTitularidade(d), d);
  for (const d of ['Transferência entre contas Joana', 'Pix enviado Carla']) assert.ok(!ehMesmaTitularidade(d), d);
});

test('cooperativas: "Associado" é o titular, e o Pix para ele mesmo é entre contas', () => {
  const t = titularDoCabecalho(['Associado: ANA BEATRIZ MOREIRA', 'Cooperativa: 0456', 'Conta: 45678-9']);
  assert.equal(t, 'ANA BEATRIZ MOREIRA');
  assert.equal(titularDoCabecalho(['Associada: Ana Beatriz Moreira   Cooperativa: 0456']), 'Ana Beatriz Moreira');
  assert.equal(titularDoCabecalho(['Cooperado(a): Rui Lopes']), 'Rui Lopes');
  assert.equal(titularDoCabecalho(['Associado:', 'Cooperativa: 0456']), '');
  // o banco põe o CPF antes do nome e corta o fim dele
  assert.ok(ehMesmaTitularidade('PAGAMENTO PIX 00000000000 Ana Beatriz Morei', [t]));
  assert.ok(!ehMesmaTitularidade('PAGAMENTO PIX 00000000000 Carlos Moreira', [t]));
});
