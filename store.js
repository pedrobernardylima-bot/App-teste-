// Armazenamento. Dois modos com a mesma interface:
//  - LocalStore: tudo no aparelho (localStorage). Funciona sem conta, mas o Atalho do iPhone não alcança.
//  - NuvemStore: Supabase (PostgREST + Auth via fetch, sem bibliotecas). Necessário para a captura automática.

import { gerarId } from './format.js';

const LS_DADOS = 'fin:dados:v1';
const LS_CONF = 'fin:conf:v1';
const LS_SESSAO = 'fin:sessao:v1';

export function lerConf() {
  try { return { modo: 'local', url: '', chave: '', ...JSON.parse(localStorage.getItem(LS_CONF) || '{}') }; }
  catch { return { modo: 'local', url: '', chave: '' }; }
}
export function salvarConf(c) { localStorage.setItem(LS_CONF, JSON.stringify(c)); }

const vazio = () => ({ transacoes: [], capturas: [], prefs: {} });

export class LocalStore {
  constructor() { this.tipo = 'local'; }
  pronto() { return true; }
  _ler() {
    try { return { ...vazio(), ...JSON.parse(localStorage.getItem(LS_DADOS) || '{}') }; }
    catch { return vazio(); }
  }
  _gravar(d) { localStorage.setItem(LS_DADOS, JSON.stringify(d)); }

  async listarTransacoes() { return this._ler().transacoes; }
  async salvarTransacao(t) {
    const d = this._ler();
    const i = d.transacoes.findIndex(x => x.id === t.id);
    const novo = { criado_em: new Date().toISOString(), ...t };
    if (i >= 0) d.transacoes[i] = { ...d.transacoes[i], ...t }; else d.transacoes.push(novo);
    this._gravar(d);
  }
  async salvarTransacoes(lista) { for (const t of lista) await this.salvarTransacao(t); }
  async excluirTransacao(id) { await this.excluirTransacoes([id]); }
  async excluirTransacoes(ids) {
    const fora = new Set(ids);
    const d = this._ler();
    d.transacoes = d.transacoes.filter(x => !fora.has(x.id));
    this._gravar(d);
  }

  async listarCapturas() {
    return this._ler().capturas.sort((a, b) => b.recebido_em.localeCompare(a.recebido_em));
  }
  async adicionarCaptura({ texto, origem = 'manual', remetente = null }) {
    const d = this._ler();
    const c = { id: gerarId(), texto, origem, remetente, recebido_em: new Date().toISOString(), status: 'pendente', motivo: null, transacao_id: null };
    d.capturas.push(c);
    d.capturas = d.capturas.slice(-500);
    this._gravar(d);
    return c;
  }
  /** Atualiza; com seStatus só altera se o status atual for esse (evita lançar duas vezes). */
  async atualizarCaptura(id, patch, seStatus) {
    const d = this._ler();
    const c = d.capturas.find(x => x.id === id);
    if (!c || (seStatus && c.status !== seStatus)) return false;
    Object.assign(c, patch);
    this._gravar(d);
    return true;
  }

  async lerPrefs() { return this._ler().prefs || {}; }
  async salvarPrefs(p) { const d = this._ler(); d.prefs = p; this._gravar(d); }

  async apagarTudo() { localStorage.removeItem(LS_DADOS); }
}

const COLUNA_FALTANDO = /column .*(serie_id|parcela|recorrencia|pagamento).* does not exist|Could not find the '(serie_id|parcela|parcelas|recorrencia|pagamento)' column/i;

export class ErroNuvem extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

export class NuvemStore {
  constructor(conf) {
    this.tipo = 'nuvem';
    this.url = (conf.url || '').trim().replace(/\/+$/, '');
    this.chave = (conf.chave || '').trim();
    try { this.sessao = JSON.parse(localStorage.getItem(LS_SESSAO) || 'null'); } catch { this.sessao = null; }
  }
  pronto() { return !!(this.url && this.chave && this.sessao?.access_token); }
  get email() { return this.sessao?.user?.email || ''; }
  get userId() { return this.sessao?.user?.id || ''; }

  _guardarSessao(s) {
    if (s && s.expires_in && !s.expires_at) s.expires_at = Math.floor(Date.now() / 1000) + s.expires_in;
    this.sessao = s;
    if (s) localStorage.setItem(LS_SESSAO, JSON.stringify(s)); else localStorage.removeItem(LS_SESSAO);
  }

  async _auth(caminho, corpo) {
    let r;
    try {
      r = await fetch(`${this.url}/auth/v1/${caminho}`, {
        method: 'POST', headers: { apikey: this.chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
      });
    } catch { throw new ErroNuvem('Sem conexão com o Supabase. Confira a URL do projeto e a internet.', 0); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ErroNuvem(traduzirErroAuth(j), r.status);
    return j;
  }

  async entrar(email, senha) {
    const s = await this._auth('token?grant_type=password', { email, password: senha });
    this._guardarSessao(s);
  }
  /** Devolve true se já entrou; false se o Supabase pediu confirmação por e-mail. */
  async cadastrar(email, senha) {
    const s = await this._auth('signup', { email, password: senha });
    if (s.access_token) { this._guardarSessao(s); return true; }
    return false;
  }
  sair() { this._guardarSessao(null); }

  async _renovar() {
    if (!this.sessao?.refresh_token) throw new ErroNuvem('Sessão expirada. Entre de novo em Ajustes.', 401);
    try {
      const s = await this._auth('token?grant_type=refresh_token', { refresh_token: this.sessao.refresh_token });
      this._guardarSessao(s);
    } catch (e) {
      if (e.status && e.status < 500) this._guardarSessao(null);
      throw new ErroNuvem('Sessão expirada. Entre de novo em Ajustes.', 401);
    }
  }

  async _req(caminho, { method = 'GET', body, headers = {}, tentou = false } = {}) {
    if (!this.sessao?.access_token) throw new ErroNuvem('Entre na sua conta em Ajustes para usar a nuvem.', 401);
    if (this.sessao.expires_at && this.sessao.expires_at - 60 < Date.now() / 1000) await this._renovar();
    let r;
    try {
      r = await fetch(`${this.url}/rest/v1/${caminho}`, {
        method,
        headers: {
          apikey: this.chave, Authorization: `Bearer ${this.sessao.access_token}`,
          'Content-Type': 'application/json', ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch { throw new ErroNuvem('Sem conexão com o Supabase agora. Seus dados continuam lá; tente de novo.', 0); }
    if (r.status === 401 && !tentou) { await this._renovar(); return this._req(caminho, { method, body, headers, tentou: true }); }
    const txt = await r.text();
    const j = txt ? JSON.parse(txt) : null;
    if (!r.ok) {
      const msg = j?.message || `Erro ${r.status}`;
      if (/relation .* does not exist|Could not find the table/i.test(msg)) {
        throw new ErroNuvem('As tabelas não existem no Supabase. Rode o arquivo schema.sql no SQL Editor do projeto.', r.status);
      }
      throw new ErroNuvem(msg, r.status);
    }
    return j;
  }

  /** Lê tudo paginando (o Supabase devolve no máximo 1000 linhas por vez). */
  async _todos(caminho) {
    const tudo = [];
    for (let de = 0; ; de += 1000) {
      const parte = await this._req(caminho, { headers: { Range: `${de}-${de + 999}`, 'Range-Unit': 'items' } });
      tudo.push(...parte);
      if (parte.length < 1000) return tudo;
    }
  }

  async listarTransacoes() {
    const base = 'id,data,descricao,valor,categoria,conta,origem,captura_id,criado_em';
    // colunas que vieram depois: um banco criado antes funciona sem elas até rodar o schema.sql atualizado
    const extras = { serie: 'serie_id,parcela,parcelas,recorrencia', pagamento: 'pagamento' };
    const faltam = new Set();
    for (;;) {
      const sel = [base, ...Object.entries(extras).filter(([k]) => !faltam.has(k)).map(([, v]) => v)].join(',');
      try {
        const l = await this._todos(`transacoes?select=${sel}&order=data.desc,criado_em.desc`);
        this.semSerie = faltam.has('serie'); this.semPagamento = faltam.has('pagamento');
        return l.map(t => ({ ...t, valor: Number(t.valor) }));
      } catch (e) {
        if (!COLUNA_FALTANDO.test(e.message)) throw e;
        const k = /pagamento/.test(e.message) ? 'pagamento' : 'serie';
        if (faltam.has(k)) throw e;
        faltam.add(k);
      }
    }
  }
  async salvarTransacao(t) { await this.salvarTransacoes([t]); }
  async salvarTransacoes(lista) {
    if (!lista.length) return;
    if (this.semSerie && lista.some(t => t.serie_id)) {
      throw new ErroNuvem('Para salvar parcelas e repetições na nuvem, rode o arquivo schema.sql atualizado no SQL Editor do Supabase (pode rodar de novo, não apaga nada).', 400);
    }
    const linhas = lista.map(({ id, data, descricao, valor, categoria, conta, origem, captura_id, serie_id, parcela, parcelas, recorrencia, pagamento }) => {
      const l = { id, data, descricao, valor, categoria, conta: conta || '', origem: origem || 'manual', captura_id: captura_id || null };
      if (!this.semSerie) Object.assign(l, { serie_id: serie_id || null, parcela: parcela || null, parcelas: parcelas || null, recorrencia: recorrencia || null });
      if (!this.semPagamento) l.pagamento = pagamento || null;
      return l;
    });
    for (let i = 0; i < linhas.length; i += 500) {
      await this._req('transacoes?on_conflict=id', {
        method: 'POST', body: linhas.slice(i, i + 500),
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      });
    }
  }
  async excluirTransacao(id) { await this.excluirTransacoes([id]); }
  async excluirTransacoes(ids) {
    for (let i = 0; i < ids.length; i += 100) {
      const lote = ids.slice(i, i + 100).map(encodeURIComponent).join(',');
      await this._req(`transacoes?id=in.(${lote})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    }
  }

  async listarCapturas() {
    return this._req('capturas?select=id,texto,origem,remetente,recebido_em,status,motivo,transacao_id&order=recebido_em.desc&limit=300');
  }
  async adicionarCaptura({ texto, origem = 'manual', remetente = null }) {
    const [c] = await this._req('capturas', {
      method: 'POST', body: { id: gerarId(), texto, origem, remetente },
      headers: { Prefer: 'return=representation' },
    });
    return c;
  }
  async atualizarCaptura(id, patch, seStatus) {
    const filtro = `id=eq.${encodeURIComponent(id)}` + (seStatus ? `&status=eq.${encodeURIComponent(seStatus)}` : '');
    const linhas = await this._req(`capturas?${filtro}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } });
    return Array.isArray(linhas) && linhas.length > 0;
  }

  async lerPrefs() {
    const l = await this._req('preferencias?select=dados');
    return l?.[0]?.dados || {};
  }
  async salvarPrefs(p) {
    await this._req('preferencias?on_conflict=user_id', {
      method: 'POST', body: { user_id: this.userId, dados: p },
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
  }

  async lerToken() {
    const l = await this._req('tokens_captura?select=token');
    return l?.[0]?.token || '';
  }
  /** Apaga a chave usada pelos Atalhos do iPhone: a função capturar deixa de aceitar avisos desta conta. */
  async apagarToken() {
    await this._req(`tokens_captura?user_id=eq.${encodeURIComponent(this.userId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  }
  /**
   * Faturas em PDF que o Atalho "Importar fatura" mandou e o app ainda não leu (só id e nome; o PDF vem à parte).
   * Sem a tabela no Supabase (schema.sql antigo), devolve null: o app avisa em Ajustes, sem erro a cada abertura.
   */
  async listarFaturasRecebidas() {
    try { return await this._req('faturas_recebidas?select=id,nome,recebido_em&status=eq.pendente&order=recebido_em.asc&limit=10') || []; }
    catch (e) { if (/tabelas não existem|faturas_recebidas/i.test(e.message)) return null; throw e; }
  }
  async lerFaturaRecebida(id) {
    const l = await this._req(`faturas_recebidas?select=pdf&id=eq.${encodeURIComponent(id)}`);
    return l?.[0]?.pdf || '';
  }
  /** Depois de ler: guarda o que aconteceu e apaga o PDF da nuvem. */
  async marcarFaturaRecebida(id, status, motivo = null) {
    await this._req(`faturas_recebidas?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', body: { status, motivo: motivo ? String(motivo).slice(0, 300) : null, pdf: '' }, headers: { Prefer: 'return=minimal' },
    });
  }
  async salvarToken(token) {
    await this._req('tokens_captura?on_conflict=user_id', {
      method: 'POST', body: { user_id: this.userId, token },
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
  }
}

function traduzirErroAuth(j) {
  const m = `${j.error_description || j.msg || j.message || j.error || ''}`;
  if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/email not confirmed/i.test(m)) return 'Confirme seu e-mail (veja a caixa de entrada) e entre de novo.';
  if (/already registered|already exists/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar".';
  if (/password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/invalid api key|no api key/i.test(m)) return 'Chave do Supabase inválida. Copie a "anon public" (ou "publishable") em Project Settings → API.';
  if (/rate limit/i.test(m)) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  return m || 'Não foi possível entrar. Confira URL, chave, e-mail e senha.';
}

export function criarStore(conf = lerConf()) {
  return conf.modo === 'nuvem' && conf.url && conf.chave ? new NuvemStore(conf) : new LocalStore();
}
