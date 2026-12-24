import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerExtratoPDF, celulas, dinheiroCelula, conferir, qualBanco, CAB_EXTRATO } from './pdfextrato.js';
import { adivinharMapa, converterLinhas } from './importar.js';

// pedaços de texto com posição, como o leitor de PDF devolve (dados inventados)
const P = (x, y, str, w = str.length * 3.6) => ({ str, x, y, w });
const picado = (x, y, s) => s.split(/(?<=[/,:])|(?=[/,:])/).reduce((o, part) => { o.out.push(P(o.x, y, part, part.length * 4)); o.x += part.length * 4; return o; }, { x, out: [] }).out;

test('dinheiro com sinal antes ou depois do R$, ou D no fim', () => {
  assert.equal(dinheiroCelula('-R$ 432,19'), -432.19);
  assert.equal(dinheiroCelula('R$ -83,78'), -83.78);
  assert.equal(dinheiroCelula('R$ 9.300,00'), 9300);
  assert.equal(dinheiroCelula('1.234,56 D'), -1234.56);
  assert.equal(dinheiroCelula('100000000101'), null);
});

test('células: pedaços encostados viram um texto só (XP grava "10", "/", "12"…)', () => {
  const c = celulas([...picado(35, 600, '10/12/26 às 21:53'), P(131, 600, 'Pix recebido')]);
  assert.deepEqual(c.map(x => x.str), ['10/12/26 às 21:53', 'Pix recebido']);
});

// layout 1: uma linha por lançamento, mais novo primeiro (como a XP)
const XP = [[
  P(35, 780, 'Conta Digital Exemplo | Extrato'), P(35, 760, 'Banco Inter S.A | Agência: 0001 | Conta: 1234567'),
  P(35, 740, 'Saldo disponível no final do período filtrado: R$ 150,00'),
  P(35, 700, 'Data'), P(131, 700, 'Descrição'), P(420, 700, 'Valor'), P(516, 700, 'Saldo'),
  ...picado(35, 680, '10/12/26 às 21:53'), P(131, 680, 'PAGAMENTO DE FATURA'), P(420, 680, '-R$ 50,00'), P(516, 680, 'R$ 150,00'),
  ...picado(35, 660, '09/12/26 às 10:00'), P(131, 660, 'Pix recebido de Fulano'), P(420, 660, 'R$ 200,00'), P(516, 660, 'R$ 200,00'),
  P(35, 600, 'Extrato simples para conferência.'),
]];

test('extrato de uma linha por lançamento: data, descrição, sinal e saldo; conferência pelo saldo', () => {
  const r = lerExtratoPDF(XP, ['Banco Inter S.A | Agência: 0001 | Conta: 1234567', 'Saldo disponível no final do período filtrado: R$ 150,00']);
  assert.deepEqual(r.linhas[0], CAB_EXTRATO);
  assert.deepEqual(r.linhas[1], ['10/12/2026', 'PAGAMENTO DE FATURA', 'R$ -50,00', 'R$ 150,00']);
  assert.deepEqual(r.linhas[2], ['09/12/2026', 'Pix recebido de Fulano', 'R$ 200,00', 'R$ 200,00']);
  assert.equal(r.ordem, 'desc');
  assert.equal(r.quebras, 0);
  assert.deepEqual([r.saldoInicial, r.entradas, r.saidas, r.saldoFinal], [0, 200, 50, 150]);
  assert.equal(r.impresso.final, 150);
  assert.equal(r.banco, 'Inter');
  assert.equal(r.conta, '1234567');
});

// layout 2: descrição em 2 ou 3 linhas em volta da data, mais antigo primeiro (como o Mercado Pago)
const MP = [[
  P(44, 519, 'Saldo inicial: R$ 1.000,00'), P(220, 519, 'Saldo final: R$ 905,00'),
  P(40, 442, 'Data'), P(89, 442, 'Descrição'), P(197, 442, 'ID da operação'), P(312, 442, 'Valor'), P(383, 442, 'Saldo'),
  P(89, 416.7, 'Transferência Pix enviada'), P(40, 409.9, '21-12-2025'), P(197, 409.9, '100000000101'), P(300, 409.9, 'R$ -100,00'), P(368, 409.9, 'R$ 900,00'), P(89, 404.7, 'Fulana de Tal'),
  // data e descrição numa célula só (alguns bancos encostam as duas colunas)
  P(40, 377.3, '22-12-2025 Rendimentos', 92), P(197, 377.3, '1000000000303'), P(306, 377.3, 'R$ 5,00'), P(370, 377.3, 'R$ 905,00'),
  P(89, 351.5, 'Compra de Coisa'), P(40, 344.7, '23-12-2025'), P(89, 344.7, 'Muito Comprida'), P(197, 344.7, '100000000202'), P(297, 344.7, 'R$ -20,00'), P(366, 344.7, 'R$ 885,00'), P(89, 339.5, 'Loja Exemplo'),
  P(40, 300, '24-12-2025'), P(89, 300, 'Transferência Pix recebida'), P(197, 300, '100000000203'), P(297, 300, 'R$ 20,00'), P(366, 300, 'R$ 905,00'),
  P(397, 13.5, '1/1'),
]];

test('descrição em várias linhas vai para o lançamento mais próximo; ordem cronológica e saldos impressos', () => {
  const r = lerExtratoPDF(MP, ['Saldo inicial: R$ 1.000,00   Saldo final: R$ 905,00', 'Mercado Pago Instituição de Pagamento Ltda.']);
  assert.deepEqual(r.linhas.slice(1).map(l => l[1]), ['Transferência Pix enviada Fulana de Tal', 'Rendimentos', 'Compra de Coisa Muito Comprida Loja Exemplo', 'Transferência Pix recebida']);
  assert.equal(r.linhas[1][0], '21/12/2025');
  assert.equal(r.ordem, 'asc');
  assert.equal(r.quebras, 0);
  assert.deepEqual([r.saldoInicial, r.saldoFinal], [1000, 905]);
  assert.deepEqual(r.impresso, { inicial: 1000, final: 905 });
  assert.equal(r.banco, 'Mercado Pago');
});

test('uma linha com valor lido errado aparece como quebra na conferência', () => {
  const c = conferir([{ valor: 10, saldo: 10 }, { valor: 5, saldo: 15 }, { valor: -3, saldo: 99 }]);
  assert.equal(c.quebras, 1);
});

test('PDF sem tabela de extrato (fatura, contrato) não é extrato', () => {
  assert.equal(lerExtratoPDF([[P(35, 700, 'Data'), P(131, 700, 'Descrição'), P(420, 700, 'R$'), P(500, 700, 'US$')]]), null);
});

test('banco pelo nome: o primeiro reconhecido', () => {
  assert.equal(qualBanco('banco xp s.a | agencia'), 'XP');
  assert.equal(qualBanco('mercado pago instituicao de pagamento'), 'Mercado Pago');
});

test('as linhas seguem o caminho do CSV de extrato: entradas positivas, saídas negativas', () => {
  const r = lerExtratoPDF(MP, []);
  const mapa = adivinharMapa(r.linhas[0]);
  assert.equal(mapa.inverter, false);
  const { itens } = converterLinhas(r.linhas.slice(1), mapa);
  assert.deepEqual(itens.map(i => i.valor), [-100, 5, -20, 20]);
});

test('descrição que começa no pé da página continua no primeiro lançamento da seguinte; titular do cabeçalho', () => {
  const cab = y => [P(40, y, 'Data'), P(89, y, 'Descrição'), P(197, y, 'ID da operação'), P(312, y, 'Valor'), P(383, y, 'Saldo')];
  const pags = [[
    P(40, 560, 'EXTRATO DE CONTA'), P(40, 545, 'Fulana de Tal Souza'), P(40, 530, 'CPF: 00000000000 Agência: 1 Conta: 12345678'),
    ...cab(442),
    P(89, 416.7, 'Pix enviado Beltrano'), P(40, 409.9, '21-12-2025'), P(197, 409.9, '100000000101'), P(300, 409.9, 'R$ -100,00'), P(368, 409.9, 'R$ 900,00'), P(89, 404.7, 'da Silva'),
    P(40, 377.3, '22-12-2025 Rendimentos', 92), P(197, 377.3, '1000000000303'), P(306, 377.3, 'R$ 5,00'), P(370, 377.3, 'R$ 905,00'),
    P(89, 351.5, 'Pix recebido Fulana de'), P(397, 330, '1/2'),
  ], [
    ...cab(442),
    P(40, 416, '23-12-2025 Tal Souza', 92), P(197, 416, '100000000202'), P(297, 416, 'R$ 95,00'), P(366, 416, 'R$ 1.000,00'),
    P(40, 380, '24-12-2025 Rendimentos', 92), P(197, 380, '1000000000304'), P(306, 380, 'R$ 1,00'), P(370, 380, 'R$ 1.001,00'),
    P(397, 13.5, '2/2'),
  ]];
  const r = lerExtratoPDF(pags, ['EXTRATO DE CONTA', 'Fulana de Tal Souza', 'CPF: 00000000000 Agência: 1 Conta: 12345678']);
  assert.deepEqual(r.linhas.slice(1).map(l => l[1]), ['Pix enviado Beltrano da Silva', 'Rendimentos', 'Pix recebido Fulana de Tal Souza', 'Rendimentos']);
  assert.equal(r.quebras, 0);
  assert.equal(r.titular, 'Fulana de Tal Souza');
});

// Mercado Pago, às vezes: o cabeçalho da primeira página vem gravado duas vezes no mesmo lugar e a segunda página não tem cabeçalho
const cabMP = y => [P(41, y, 'Data'), P(89, y, 'Descrição'), P(197, y, 'ID da operação'), P(312, y, 'Valor'), P(384, y, 'Saldo')];
const linMP = (y, d, desc, v, s) => [P(41, y, d, 38), P(89, y + 0.9, desc), P(197, y, '1000000000404', 55), P(305, y, v, 28), P(361, y, s, 44)];
const TXT = ['EXTRATO DE CONTA', 'Periodo: De 01-09-2026 al 30-09-2026', 'Saldo inicial: R$ 100,00   Saldo final: R$ 135,00', 'Mercado Pago'];

test('cabeçalho gravado duas vezes no mesmo lugar não faz pular páginas', () => {
  const pag = [
    [...cabMP(440), ...cabMP(440), ...linMP(410, '01-09-2026', 'Rendimentos', 'R$ 10,00', 'R$ 110,00'), ...linMP(380, '02-09-2026', 'Pix enviado Fulano', 'R$ -5,00', 'R$ 105,00')],
    [...linMP(550, '09-09-2026', 'Rendimentos', 'R$ 10,00', 'R$ 115,00'), ...linMP(520, '10-09-2026', 'Rendimentos', 'R$ 10,00', 'R$ 125,00')],
    [...cabMP(584), ...linMP(550, '17-09-2026', 'Rendimentos', 'R$ 10,00', 'R$ 135,00')],
  ];
  const r = lerExtratoPDF(pag, TXT);
  assert.equal(r.linhas.length - 1, 5);
  assert.deepEqual([r.quebras, r.saldoInicial, r.impresso.inicial, r.saldoFinal], [0, 100, 100, 135]);
  // mesmo que o cabeçalho da primeira página não seja reconhecido, ela é lida com as colunas da seguinte
  pag[0] = pag[0].filter(i => !cabMP(440).some(c => c.str === i.str));
  assert.equal(lerExtratoPDF(pag, TXT).linhas.length - 1, 5);
});

const cartao = (y, nome, sub, v) => [P(95, y, nome), P(95, y - 15, sub), P(500, y, v)];
const BENEF = [
  [P(95, 800, 'Pluxee'), P(50, 740, 'Saldo total'), P(50, 720, 'R$ 90,00'), P(400, 725, 'Extrato atualizado em 20/11/2026 08:00'),
    P(33, 640, '18 novembro 2026'), ...cartao(605, 'Crédito Disponibilizado', 'Gift • 00:10', '+R$ 90,00'),
    P(33, 540, '7 de novembro de 2026'), ...cartao(505, 'Superm. Exemplo', 'Compra no Alimentação • 12:42 • Cartão virtual', '-R$ 1.040,50'),
    P(33, 100, '1 março 2026'), P(230, 30, 'PDF gerado em 20/11/2026 08:00')],
  [...cartao(790, 'Padaria Modelo', 'Compra no Alimentação • 18:05', '-R$ 12,30'), ...cartao(700, 'Disponibilizacao De Valor', 'Alimentação • 00:00', '+R$ 500,00')],
];
test('extrato com a data como título (cartão de benefício): data do pé da página vale na seguinte', () => {
  const r = lerExtratoPDF(BENEF, ['Pluxee', 'Saldo total']);
  assert.equal(r.banco, 'Pluxee');
  assert.deepEqual(r.linhas.slice(1).map(l => l.slice(0, 3)), [
    ['18/11/2026', 'Crédito Disponibilizado (Gift)', 'R$ 90,00'], ['07/11/2026', 'Superm. Exemplo', 'R$ -1.040,50'],
    ['01/03/2026', 'Padaria Modelo', 'R$ -12,30'], ['01/03/2026', 'Disponibilizacao De Valor (Alimentação)', 'R$ 500,00']]);
  assert.equal(r.saldoFinal, null); assert.equal(r.inicio, '2026-03-01'); assert.equal(r.fim, '2026-11-18');
});
test('datas como título, mas valor sem sinal: não adivinha', () => {
  assert.equal(lerExtratoPDF([[P(33, 640, '18 novembro 2026'), ...cartao(605, 'Loja', 'Compra', 'R$ 90,00')]], []), null);
});
