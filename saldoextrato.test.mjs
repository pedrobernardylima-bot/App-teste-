import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contaDoOFX, contaDoTexto, contaDoCSV, mesmaConta } from './saldoextrato.js';
import { lerCSV } from './importar.js';
const H = '2026-12-28';
const ofx = (de, sal = '<LEDGERBAL><BALAMT>1234.56<DTASOF>20261220</LEDGERBAL><AVAILBAL><BALAMT>9999.00<DTASOF>20261220</AVAILBAL>', raiz = 'BANKMSGSRSV1') => `OFXHEADER:100\n<OFX><FI><ORG>Banco Teste</FI><${raiz}><BANKACCTFROM>${de}</BANKACCTFROM>${sal}</${raiz}></OFX>`;
const DE = '<BANKID>341\n<BRANCHID>0123\n<ACCTID>45678-9\n<ACCTTYPE>CHECKING\n';

test('OFX: agência, conta e saldo contábil', () => {
  const r = contaDoOFX(ofx(DE), H);
  assert.deepEqual([r.banco, r.agencia, r.numero, r.saldo, r.dia, r.faltam.length], ['Itaú', '0123', '45678-9', 1234.56, '2026-12-20', 0]);
  assert.equal(contaDoOFX(ofx(DE, '<LEDGERBAL><BALAMT>-50.10<DTASOF>20270105</LEDGERBAL>'), H).saldo, -50.1);
  assert.equal(contaDoOFX(ofx(DE, '<LEDGERBAL><BALAMT>1<DTASOF>20270105</LEDGERBAL>'), H).dia, H);
});
test('OFX sem um dos três é recusado; cartão e poupança também', () => {
  assert.deepEqual(contaDoOFX(ofx(DE.replace(/<BRANCHID>.*\n/, '')), H).faltam, ['agência']);
  assert.deepEqual(contaDoOFX(ofx(DE.replace(/<ACCTID>.*\n/, '')), H).faltam, ['número da conta']);
  assert.deepEqual(contaDoOFX(ofx(DE, ''), H).faltam, ['saldo']);
  // só o saldo disponível (com limite) não serve
  assert.deepEqual(contaDoOFX(ofx(DE, '<AVAILBAL><BALAMT>9999.00<DTASOF>20261220</AVAILBAL>'), H).faltam, ['saldo']);
  assert.equal(contaDoOFX(ofx(DE, undefined, 'CREDITCARDMSGSRSV1'), H).recusa, 'cartao');
  assert.equal(contaDoOFX(ofx(DE.replace('CHECKING', 'SAVINGS')), H).recusa, 'poupanca');
});
test('texto do PDF: rótulos na mesma linha, juntos ou em colunas', () => {
  const v = l => { const r = contaDoTexto(l, H); return [r.agencia, r.numero, r.saldo, r.dia, r.faltam.join()]; };
  assert.deepEqual(v(['Extrato', 'Banco Teste | Agência: 0123 | Conta: 456789', 'De: 01/11/2026 Até: 30/11/2026', 'Saldo disponível no final do período filtrado: R$ 1.234,56', '30/11/26 às 10:00   Pagamento de conta 99999   -R$ 10,00   R$ 1.234,56']), ['0123', '456789', 1234.56, '2026-11-30', '']);
  assert.deepEqual(v(['EXTRATO DE CONTA', 'CPF/CNPJ: 111222 Agência: 1 Conta: 987654', 'Periodo: De 01-11-2026 al 30-11-2026', 'Saldo inicial: R$ 5,00   Saldo final: R$ -20,00']), ['1', '987654', -20, '2026-11-30', '']);
  assert.deepEqual(v(['Extrato', 'Agência/Conta: 0123 / 45678-9', '01/12/2026 a 15/12/2026', 'Saldo atual 300,00 D']), ['0123', '45678-9', -300, '2026-12-15', '']);
  assert.deepEqual(v(['Extrato', 'Agência   Conta', '0123   45678-X', '01/12/2026 a 15/12/2026', 'Saldo em conta R$ 300,00']), ['0123', '45678-X', 300, '2026-12-15', '']);
});
test('texto: nada é deduzido', () => {
  assert.deepEqual(contaDoTexto(['Extrato', 'Conta: 456789', 'Saldo final: R$ 10,00', '01/12/2026 a 15/12/2026'], H).faltam, ['agência']);
  assert.deepEqual(contaDoTexto(['Extrato', 'Agência: 0123 Conta: 456789', '01/12/2026 a 15/12/2026', 'Saldo anterior: R$ 10,00'], H).faltam, ['saldo']);
  assert.deepEqual(contaDoTexto(['Extrato', 'Agência: 0123 Conta: 456789', '01/12/2026 a 15/12/2026', 'Saldo disponível com limite: R$ 5.000,00'], H).faltam, ['saldo']);
  // o número da conta de quem recebeu, dentro de um lançamento, não conta
  assert.ok(contaDoTexto(['Extrato', '10/12/2026 Pix agência 0123 conta 456789 -10,00 90,00'], H).faltam.length >= 2);
  assert.equal(contaDoTexto(['Fatura do cartão', 'Agência: 0123 Conta: 456789', 'Pagamento mínimo: R$ 10,00'], H).recusa, 'cartao');
});
test('CSV: cabeçalho com agência e conta; saldo impresso ou da última linha', () => {
  const cab = 'Extrato\nAgência;0123\nConta;45678-9\n';
  const a = contaDoCSV(lerCSV(`${cab}Período;01/12/2026 a 15/12/2026\nSaldo;1.300,00\nData;Histórico;Valor;Saldo\n10/12/2026;Teste;-10,00;1.300,00`), H);
  assert.deepEqual([a.agencia, a.numero, a.saldo, a.dia, a.faltam.length], ['0123', '45678-9', 1300, '2026-12-15', 0]);
  const desc = contaDoCSV(lerCSV(`${cab}Data;Histórico;Valor;Saldo\n12/12/2026;B;50,00;140,00\n10/12/2026;A;-10,00;90,00`), H);
  assert.deepEqual([desc.saldo, desc.dia], [140, '2026-12-12']);
  // saldo que não fecha com os valores não é usado
  assert.deepEqual(contaDoCSV(lerCSV(`${cab}Data;Histórico;Valor;Saldo\n12/12/2026;B;50,00;999,00\n10/12/2026;A;-10,00;90,00`), H).faltam, ['saldo']);
  assert.ok(contaDoCSV(lerCSV('Data;Valor;Identificador;Descrição\n10/12/2026;-10,00;x;Teste'), H).faltam.length === 3);
});
test('mesma conta: zeros e hífen não contam; sem número nunca casa', () => {
  assert.ok(mesmaConta({ agencia: '0001', numero: '12345-6' }, { agencia: '1', numero: '0123456' }));
  assert.ok(!mesmaConta({ agencia: '1', numero: '123456' }, { agencia: '2', numero: '123456' }));
  assert.ok(!mesmaConta({ agencia: '', numero: '' }, { agencia: '', numero: '' }));
});
test('cooperativa de crédito: o número da cooperativa é a agência', () => {
  const v = l => { const r = contaDoTexto(l, H); return [r.banco, r.agencia, r.numero, r.saldo, r.dia, r.faltam.join()]; };
  const pe = ['Extrato (Período de 01/12/2026 a 15/12/2026)', '10/12/2026 TESTE -10,00 90,00', 'Saldo Atual R$ 90,00', 'Limite cheque especial R$ 500,00', 'Sicredi Fone'];
  assert.deepEqual(v(['Associado: FULANO DE TAL', 'Cooperativa: 0456', 'Conta: 45678-9', ...pe]), ['Sicredi', '0456', '45678-9', 90, '2026-12-15', '']);
  assert.deepEqual(v(['Cooperativa/Conta: 0456 / 45678-9', ...pe]).slice(1, 3), ['0456', '45678-9']);
  assert.deepEqual(v(['Cooperativa   Conta', '0456   45678-9', ...pe]).slice(1, 3), ['0456', '45678-9']);
  // com as duas no extrato, vale a agência; nome de cooperativa sem número não serve
  assert.deepEqual(v(['Cooperativa: 0456 Agência: 12 Conta: 45678-9', ...pe]).slice(1, 3), ['12', '45678-9']);
  assert.equal(v(['Cooperativa de Crédito Exemplo', 'Conta: 45678-9', ...pe])[5], 'agência');
});
