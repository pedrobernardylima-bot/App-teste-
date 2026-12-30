// Mesma titularidade: Pix, TED e transferências entre contas da própria pessoa.
// Não são receita nem despesa: o dinheiro só muda de conta. O importador põe esses lançamentos em Transferências
// e os totais (Resumo e Dashboard) deixam de fora os de Transferências que levam o nome do titular.
// O nome vem do cabeçalho do extrato em PDF (o OFX não traz) e fica guardado nas preferências.
import { semAcento } from './format.js';

export const CAT_TRANSF = 'Transferências';
const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'd']);
const palavras = s => semAcento(String(s || '')).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);

/** Partes do nome que identificam a pessoa (sem "de", "da", "dos"...). */
export const partesNome = nome => palavras(nome).filter(p => !PARTICULAS.has(p) && p.length > 1);

/**
 * A descrição traz o nome do titular? Pede o primeiro nome e, logo em seguida, ao menos mais uma parte do nome
 * na mesma ordem (pode pular as do meio): "ANA MOREIRA" e "Ana Beatriz Moreira Da" valem para
 * "Ana Beatriz Moreira da Costa"; "Teresa Moreira da Costa" e "Ana Paula" não.
 */
export function ehDoTitular(descricao, titulares = []) {
  const d = palavras(descricao).filter(p => !PARTICULAS.has(p));
  for (const nome of titulares) {
    const t = partesNome(nome);
    if (t.length < 2) continue;
    for (let i = 0; i < d.length; i++) {
      if (d[i] !== t[0]) continue;
      const pos = t.indexOf(d[i + 1], 1);
      if (pos > 0) return true;
    }
  }
  return false;
}

// o próprio banco diz que a transferência é entre contas da mesma pessoa ("entre contas" sozinho não garante)
const PROPRIA = /mesma titularidade|mesmo titular|\bcontas? proprias?\b|entre (as )?(minhas|suas) contas|entre contas (do mesmo|da mesma)/;

/** Transferência para a própria pessoa: pelo nome do titular ou porque a descrição do banco diz. */
export const ehMesmaTitularidade = (descricao, titulares = []) =>
  PROPRIA.test(semAcento(String(descricao || '')).toLowerCase()) || ehDoTitular(descricao, titulares);

/** Lista de nomes sem repetidos (pela forma normalizada), na ordem em que vieram. */
export function juntarTitulares(...listas) {
  const vistos = new Set(), out = [];
  for (const n of listas.flat()) {
    const nome = String(n || '').replace(/\s+/g, ' ').trim();
    const k = partesNome(nome).join(' ');
    if (partesNome(nome).length < 2 || vistos.has(k)) continue;
    vistos.add(k); out.push(nome);
  }
  return out;
}

// palavras que nunca fazem parte do nome da pessoa no cabeçalho de um extrato
const NAO_NOME = /\b(extrato|conta|contas|digital|corrente|poupanca|banco|bank|saldo|periodo|agencia|data|consulta|disponivel|detalhe|movimentos?|movimentacoes|entradas|saidas|inicial|final|anterior|pagamentos?|instituicao|ltda|sa|cpf|cnpj|documento|cliente|titular|nome|pagina|valor|descricao|lancamentos?|total|resumo|mercado|pago|xp|investimentos|nubank|itau|bradesco|santander|caixa|inter|sicoob|sicredi|picpay|pagbank|ouvidoria|sac|atendimento|central|limite|cheque|especial|rendimentos?)\b/;

/**
 * Nome do titular no cabeçalho do extrato: a primeira célula, antes da tabela, que é só um nome de pessoa
 * (2 a 8 palavras, só letras). Aceita "Nome: Fulano", "Titular: Fulano", "Cliente: Fulano" e, nas cooperativas, "Associado: Fulano". '' se não achar.
 * @param {string[]} linhas linhas do texto antes da tabela (células separadas por 3 espaços)
 */
export function titularDoCabecalho(linhas = []) {
  for (const l of linhas) {
    for (let cel of String(l).split(/\s{3,}|\s\|\s/)) {
      cel = cel.replace(/^\s*(nome|titular|cliente|correntista|associad[oa]|cooperad[oa])(?:\(a\))?\s*:\s*/i, '').trim();
      if (!/^[A-Za-zÀ-ÿ' ]+$/.test(cel)) continue;
      const ws = cel.split(/\s+/);
      if (ws.length < 2 || ws.length > 8 || partesNome(cel).length < 2) continue;
      if (NAO_NOME.test(semAcento(cel).toLowerCase())) continue;
      return cel.replace(/\s+/g, ' ');
    }
  }
  return '';
}

// nomes em uso no app (das preferências); app.js atualiza quando elas mudam
let atuais = [];
export function definirTitulares(lista) { atuais = juntarTitulares(lista || []); }
export const titularesAtuais = () => atuais.slice();

/** Transferência entre contas da própria pessoa: fica fora de receitas e despesas. */
export const ehEntreContas = (t, titulares = atuais) => t.categoria === CAT_TRANSF && ehMesmaTitularidade(t.descricao, titulares);
