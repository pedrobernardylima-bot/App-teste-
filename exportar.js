// Exportação em CSV e OFX: datas e valores como nos extratos dos bancos, todos os meses num arquivo só, em ordem cronológica.
// Sem DOM, testável no Node.

const PAG = { credito: 'Crédito', dinheiro: 'Dinheiro' };

/** Do mais antigo para o mais novo; no mesmo dia, mantém a ordem em que estavam. */
export function emOrdem(txs) {
  return txs.map((t, i) => [t, i]).sort((a, b) => a[0].data.localeCompare(b[0].data) || a[1] - b[1]).map(x => x[0]);
}

/** 2026-11-28 → 28/11/2026 */
export const dataBanco = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** -89.9 → "-89,90" (sempre 2 casas, vírgula, sem separador de milhar: abre igual no Excel e no Numbers). */
export const valorBanco = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');

const parcelaTxt = t => (t.serie_id && t.parcela && t.parcelas ? `${t.parcela}/${t.parcelas}` : '');

/** Planilha CSV (separador ;) com Data, Descrição, Valor, Categoria, Conta, Pagamento, Origem e Parcela. */
export function gerarCSV(txs) {
  const q = c => `"${String(c ?? '').replace(/"/g, '""')}"`;
  const origem = { manual: 'Lançado à mão', captura: 'Por foto', importado: 'Importado' };
  const linhas = [['Data', 'Descrição', 'Valor', 'Categoria', 'Conta', 'Pagamento', 'Origem', 'Parcela']];
  for (const t of emOrdem(txs)) {
    linhas.push([dataBanco(t.data), t.descricao, valorBanco(t.valor), t.categoria, t.conta, PAG[t.pagamento] || '', origem[t.origem] || t.origem || '', parcelaTxt(t)]);
  }
  return '\ufeff' + linhas.map(l => l.map(q).join(';')).join('\r\n') + '\r\n';
}

const xml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Extrato OFX 1.0 (o formato que os bancos baixam). FITID = id do lançamento, para reimportar sem duplicar. */
export function gerarOFX(txs, { conta = 'Financas', agora = new Date() } = {}) {
  const l = emOrdem(txs);
  const d = iso => iso.replace(/-/g, '');
  const ini = l.length ? d(l[0].data) : d(agora.toISOString().slice(0, 10));
  const fim = l.length ? d(l.at(-1).data) : ini;
  const ts = agora.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const trn = l.map(t => {
    const p = parcelaTxt(t);
    const memo = [t.descricao || t.categoria, p && `Parcela ${p}`].filter(Boolean).join(' - ');
    return `<STMTTRN>
<TRNTYPE>${t.valor < 0 ? 'DEBIT' : 'CREDIT'}
<DTPOSTED>${d(t.data)}
<TRNAMT>${(Math.round(t.valor * 100) / 100).toFixed(2)}
<FITID>${xml(t.id)}
<MEMO>${xml(memo)}
</STMTTRN>`;
  }).join('\n');
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:UTF-8
CHARSET:NONE
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>${ts}<LANGUAGE>POR</SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS>
<STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>FINANCAS<ACCTID>${xml(conta)}<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>${ini}<DTEND>${fim}
${trn}
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>
`;
}
