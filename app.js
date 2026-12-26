/* Vida Fitness — app de registro de treinos (fase 1: offline, dados no celular).
   O app NÃO cria nem altera treinos: só importa o plano e registra a execução. */
'use strict';

const VERSAO_APP = '1.5.0';
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const CONFIG_PADRAO = {
  incrementos: { 'Barra': 5, 'Barra T': 2.5, 'Halteres <10 kg': 1, 'Halteres ≥10 kg': 2, 'Máquina': 5, 'Polia': 5, 'Peso corporal': 2.5 },
  descanso: { ativacao: 45, trabalhoBloco: 75, trabalhoSimples: 150 }
};

/* ---------- utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
const isoDe = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dataDe = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const hojeISO = () => isoDe(new Date());
const somaDias = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
const segundaDe = (iso) => { const d = dataDe(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDe(d); };
const ddmm = (iso) => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };
const diaSem = (iso) => DIAS[dataDe(iso).getDay()];
const fmtNum = (n) => (n === null || n === undefined || n === '') ? '' : String(Math.round(n * 100) / 100).replace('.', ',');
const lerNum = (v) => { if (v === null || v === undefined) return null; const s = String(v).trim().replace(',', '.'); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const fmtSeg = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${pad2(s % 60)}`; };
const fmtTempo = (s) => { if (s == null) return ''; s = Math.round(s); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60; return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; };
const lerTempo = (t) => { if (!t) return null; const p = String(t).trim().split(':').map((x) => Number(x)); if (p.some((x) => !Number.isFinite(x))) return null; if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2]; if (p.length === 2) return p[0] * 60 + p[1]; if (p.length === 1) return p[0] * 60; return null; };
const ehPorTempo = (z) => /\d\s*(s|seg|segundos)\b/i.test(String(z ?? ''));
const zonaDe = (z) => { const n = String(z ?? '').match(/\d+/g); if (!n) return null; return [Number(n[0]), Number(n[n.length - 1])]; };

function toast(msg, ms = 2500) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('oculto');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('oculto'), ms);
}

/* ---------- banco local (IndexedDB) ---------- */
const DB = {
  _db: null,
  abrir() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open('vida-fitness', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this._db = r.result; ok(); };
      r.onerror = () => erro(r.error);
    });
  },
  ler(chave) {
    return new Promise((ok, erro) => {
      const r = this._db.transaction('kv').objectStore('kv').get(chave);
      r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
    });
  },
  gravar(chave, valor) {
    return new Promise((ok, erro) => {
      const tx = this._db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(valor, chave);
      tx.oncomplete = () => ok(); tx.onerror = () => erro(tx.error);
    });
  }
};

const E = { plano: null, config: null, regMusc: {}, sessoes: {}, regCorrida: {}, ultimoBackup: null, drive: null };

async function carregar() {
  await DB.abrir();
  E.plano = (await DB.ler('plano')) || null;
  E.config = Object.assign({}, structuredClone(CONFIG_PADRAO), (await DB.ler('config')) || {});
  E.config.incrementos = Object.assign({}, CONFIG_PADRAO.incrementos, E.config.incrementos);
  E.config.descanso = Object.assign({}, CONFIG_PADRAO.descanso, E.config.descanso);
  E.regMusc = (await DB.ler('regMusc')) || {};
  E.sessoes = (await DB.ler('sessoes')) || {};
  E.regCorrida = (await DB.ler('regCorrida')) || {};
  E.peso = (await DB.ler('peso')) || {};
  E.dieta = (await DB.ler('dieta')) || null;
  E.ultimoBackup = (await DB.ler('ultimoBackup')) || null;
  E.drive = Object.assign({ clientId: '', pastaId: null, arquivos: {}, pendenteDesde: null, ultimoEnvio: null, ultimoErro: null }, (await DB.ler('drive')) || {});
}
const CHAVES_DADOS = ['plano', 'config', 'regMusc', 'sessoes', 'regCorrida', 'peso', 'dieta'];
const salvar = (chave) => DB.gravar(chave, E[chave]).then(() => { if (CHAVES_DADOS.includes(chave)) Drive.marcarPendente(); }).catch((e) => { alert('Erro ao salvar: ' + e.message); });


/* ---------- backup automático no Google Drive ----------
   O app só enxerga os arquivos que ele mesmo criou (escopo drive.file).
   Pasta "Vida Fitness - Backups": um arquivo sempre atualizado + uma cópia por dia. */
const Drive = {
  ESCOPO: 'https://www.googleapis.com/auth/drive.file',
  PASTA: 'Vida Fitness - Backups',
  ARQ_ATUAL: 'vida-fitness-backup-atual.txt',
  _gis: null, _cliente: null, _enviando: false,
  configurado() { return !!(E.drive && E.drive.clientId); },
  pendente() { return !!(E.drive && E.drive.pendenteDesde); },
  gravarEstado() { return DB.gravar('drive', E.drive).catch(() => {}); },
  marcarPendente() { if (!E.drive || E.drive.pendenteDesde) return; E.drive.pendenteDesde = new Date().toISOString(); this.gravarEstado(); },
  tokenValido() {
    try { const t = JSON.parse(localStorage.getItem('vf-drive-token') || 'null'); if (t && t.exp > Date.now() + 60e3) return t.token; } catch (e) { /* */ }
    return null;
  },
  guardarToken(token, segundos) { try { localStorage.setItem('vf-drive-token', JSON.stringify({ token, exp: Date.now() + (segundos || 3600) * 1000 })); } catch (e) { /* */ } },
  esquecerToken() { try { localStorage.removeItem('vf-drive-token'); } catch (e) { /* */ } },
  carregarGIS() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (this._gis) return this._gis;
    this._gis = new Promise((ok, erro) => {
      const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
      sc.onload = () => ok(); sc.onerror = () => { this._gis = null; erro(new Error('Não consegui carregar o login do Google (sem internet?)')); };
      document.head.appendChild(sc);
    });
    return this._gis;
  },
  // Pede um token. Sem token válido, abre a janela do Google (precisa vir de um toque).
  pedirToken() {
    return new Promise((ok, erro) => {
      this._cliente = google.accounts.oauth2.initTokenClient({
        client_id: E.drive.clientId, scope: this.ESCOPO,
        callback: (r) => {
          if (r.error) return erro(new Error(r.error_description || r.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, this.ESCOPO)) { this._pedirConsentimento = true; return erro(new Error('O acesso ao Drive não foi marcado na janela do Google')); }
          this._pedirConsentimento = false; this.guardarToken(r.access_token, r.expires_in); ok(r.access_token);
        },
        error_callback: (e) => erro(new Error(e.type === 'popup_closed' ? 'Janela do Google fechada' : e.type === 'popup_failed_to_open' ? 'O celular bloqueou a janela do Google' : (e.message || e.type)))
      });
      this._cliente.requestAccessToken({ prompt: this._pedirConsentimento ? 'consent' : '' });
    });
  },
  async api(token, metodo, url, corpo, tipo) {
    const r = await fetch(url, { method: metodo, headers: Object.assign({ Authorization: 'Bearer ' + token }, tipo ? { 'Content-Type': tipo } : {}), body: corpo });
    if (r.status === 401) { this.esquecerToken(); const e = new Error('Permissão do Google expirou'); e.status = 401; throw e; }
    if (!r.ok) {
      let motivo = '', msg = '';
      try { const j = await r.json(); motivo = j.error?.errors?.[0]?.reason || j.error?.status || ''; msg = j.error?.message || ''; } catch (x) { /* */ }
      let texto = `Drive respondeu ${r.status}${motivo ? ' (' + motivo + ')' : ''}`;
      if (/accessNotConfigured|SERVICE_DISABLED/i.test(motivo + msg)) texto = 'A Google Drive API não está ativada no projeto do Google Cloud';
      else if (/insufficient|SCOPE/i.test(motivo + msg)) { texto = 'O acesso ao Drive não foi marcado na janela do Google'; this.esquecerToken(); this._pedirConsentimento = true; }
      const e = new Error(texto); e.status = r.status; e.motivo = motivo; throw e;
    }
    return r.json();
  },
  async garantirPasta(token) {
    if (E.drive.pastaId) {
      try { const f = await this.api(token, 'GET', `https://www.googleapis.com/drive/v3/files/${E.drive.pastaId}?fields=id,trashed`); if (!f.trashed) return E.drive.pastaId; } catch (e) { if (e.status === 401) throw e; }
    }
    const f = await this.api(token, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', JSON.stringify({ name: this.PASTA, mimeType: 'application/vnd.google-apps.folder' }), 'application/json');
    E.drive.pastaId = f.id; E.drive.arquivos = {}; await this.gravarEstado();
    return f.id;
  },
  async gravarArquivo(token, pasta, nome, conteudo) {
    const id = E.drive.arquivos[nome];
    if (id) {
      try { await this.api(token, 'PATCH', `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=id`, conteudo, 'text/plain; charset=UTF-8'); return id; }
      catch (e) { if (e.status === 401) throw e; if (e.status !== 404) throw e; }
    }
    const lim = 'vf' + Math.random().toString(36).slice(2);
    const corpo = `--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nome, parents: [pasta], mimeType: 'text/plain' })}\r\n--${lim}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${conteudo}\r\n--${lim}--`;
    const f = await this.api(token, 'POST', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', corpo, `multipart/related; boundary=${lim}`);
    E.drive.arquivos[nome] = f.id; await this.gravarEstado();
    return f.id;
  },
  // interativo = veio de um toque, pode abrir a janela do Google se precisar.
  async enviar({ interativo = false, avisar = true } = {}) {
    if (!this.configurado() || this._enviando) return false;
    if (!navigator.onLine) { if (avisar && interativo) toast('Sem internet. O backup vai para o Drive depois.', 3000); return false; }
    this._enviando = true;
    const marcaInicio = E.drive.pendenteDesde;
    try {
      let token = this.tokenValido();
      if (!token) {
        if (!interativo) return false;
        await this.carregarGIS(); token = await this.pedirToken();
      }
      const conteudo = JSON.stringify(dadosBackup());
      let pasta;
      try { pasta = await this.garantirPasta(token); }
      catch (e) { if (e.status === 401 && interativo) { await this.carregarGIS(); token = await this.pedirToken(); pasta = await this.garantirPasta(token); } else throw e; }
      await this.gravarArquivo(token, pasta, this.ARQ_ATUAL, conteudo);
      await this.gravarArquivo(token, pasta, `vida-fitness-backup-${hojeISO()}.txt`, conteudo);
      const agora = new Date().toISOString();
      E.drive.ultimoEnvio = agora; E.drive.ultimoErro = null;
      if (E.drive.pendenteDesde === marcaInicio) E.drive.pendenteDesde = null;
      await this.gravarEstado();
      E.ultimoBackup = agora; await DB.gravar('ultimoBackup', agora).catch(() => {});
      if (avisar) toast('Backup salvo no Drive ☁️');
      return true;
    } catch (e) {
      E.drive.ultimoErro = e.message; await this.gravarEstado();
      if (avisar) toast('Backup no Drive falhou: ' + e.message, 4000);
      return false;
    } finally { this._enviando = false; }
  },
  // Depois de concluir treino / salvar corrida: envia sem perguntar.
  aoRegistrar() { if (this.configurado()) this.enviar({ interativo: true }); },
  // Ao abrir o app: só envia se já tiver permissão válida (sem abrir janela).
  emSegundoPlano() { if (this.configurado() && this.pendente()) this.enviar({ interativo: false, avisar: false }); }
};


/* ---------- plano publicado (plano.json no GitHub Pages) ----------
   A conversa de treinos publica plano.json no repositório. Ao abrir com internet,
   o app compara "atualizadoEm" com o plano atual e oferece a troca (registros ficam). */
const PlanoRemoto = {
  _checando: false,
  marcaAtual() { return E.plano ? (E.plano.atualizadoEm || E.plano.importadoEm || '') : ''; },
  validar(j) {
    if (!j || j.app !== 'vida-fitness' || j.tipo !== 'plano') throw new Error('plano.json sem app "vida-fitness" / tipo "plano"');
    if (!j.atualizadoEm || isNaN(new Date(j.atualizadoEm))) throw new Error('plano.json sem "atualizadoEm" válido');
    if (!j.exercicios || !Array.isArray(j.musc) || !Array.isArray(j.corrida)) throw new Error('plano.json sem exercicios/musc/corrida');
    const erros = [];
    j.musc.forEach((r, i) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.data || '')) erros.push(`musc[${i}]: data inválida`);
      if (!j.exercicios[r.id]) erros.push(`musc[${i}]: ID ${r.id} não existe em exercicios`);
      if (!r.sessao) erros.push(`musc[${i}]: sem sessao`);
    });
    j.corrida.forEach((r, i) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(r.data || '')) erros.push(`corrida[${i}]: data inválida`); });
    if (erros.length) throw new Error(erros.slice(0, 5).join('\n'));
    return { importadoEm: new Date().toISOString(), atualizadoEm: j.atualizadoEm, nota: j.nota || '', arquivo: 'plano.json', exercicios: j.exercicios, musc: j.musc, corrida: j.corrida };
  },
  async verificar({ manual = false } = {}) {
    if (this._checando || location.protocol === 'file:') return;
    if (!navigator.onLine) { if (manual) toast('Sem internet'); return; }
    this._checando = true;
    try {
      const r = await fetch('plano.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.status === 404) { if (manual) toast('Nenhum plano publicado ainda'); return; }
      if (!r.ok) throw new Error('servidor respondeu ' + r.status);
      const j = await r.json();
      const novo = this.validar(j);
      if (new Date(novo.atualizadoEm) <= new Date(this.marcaAtual() || 0)) { if (manual) toast('O plano já está atualizado'); return; }
      let recusado = null; try { recusado = localStorage.getItem('vf-plano-recusado'); } catch (x) { /* */ }
      if (!manual && recusado === novo.atualizadoEm) return;
      const nS = new Set(novo.musc.map((x) => `${x.data}_${x.sessao}`)).size;
      const msg = `Plano novo disponível (${new Date(novo.atualizadoEm).toLocaleString('pt-BR')}).${novo.nota ? '\n\n' + novo.nota : ''}\n\n${Object.keys(novo.exercicios).length} exercícios, ${nS} treinos de musculação, ${novo.corrida.length} corridas.\n\nAtualizar agora? Seus registros continuam.`;
      if (!confirm(msg)) { try { localStorage.setItem('vf-plano-recusado', novo.atualizadoEm); } catch (x) { /* */ } if (manual) toast('Mantido o plano atual'); return; }
      E.plano = novo; await salvar('plano');
      toast('Plano atualizado', 3000); rota();
    } catch (e) {
      if (manual) alert('Não consegui buscar o plano publicado:\n\n' + e.message);
    } finally { this._checando = false; }
  }
};


/* ---------- dieta (dieta.json publicado) e peso ----------
   As metas vêm de dieta.json (publicado pela conversa de nutrição). O app troca sozinho
   quando atualizadoEm é mais novo. A comida continua no MyFitnessPal. */
const DIAS_CHAVE = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const DietaRemota = {
  _checando: false,
  validar(j) {
    if (!j || j.app !== 'vida-fitness' || j.tipo !== 'dieta') throw new Error('dieta.json sem app/tipo');
    if (!j.atualizadoEm || isNaN(new Date(j.atualizadoEm)) || !Array.isArray(j.semanas)) throw new Error('dieta.json incompleto');
    j.semanas.forEach((w, i) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(w.inicio || '') || !/^\d{4}-\d{2}-\d{2}$/.test(w.fim || '') || !(w.kcal > 0)) throw new Error(`semanas[${i}] inválida`); });
    return j;
  },
  async verificar() {
    if (this._checando || location.protocol === 'file:' || !navigator.onLine) return;
    this._checando = true;
    try {
      const r = await fetch('dieta.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = this.validar(await r.json());
      if (E.dieta && new Date(j.atualizadoEm) <= new Date(E.dieta.atualizadoEm)) return;
      const tinha = !!E.dieta; E.dieta = j; await salvar('dieta');
      if (tinha) toast('Metas da dieta atualizadas', 3000);
      if (location.hash === '' || location.hash === '#hoje') telaHoje();
    } catch (e) { /* sem internet ou arquivo inválido: mantém o que tem */ } finally { this._checando = false; }
  }
};
function metaDietaDe(iso) {
  const d = E.dieta; if (!d) return null;
  const w = d.semanas.find((x) => iso >= x.inicio && iso <= x.fim); if (!w) return null;
  const aj = (d.carboDia || {})[DIAS_CHAVE[dataDe(iso).getDay()]] || 0;
  return { w, aj, carboDia: w.c != null ? w.c + aj : null };
}
const diasPesagem = () => (E.dieta && Array.isArray(E.dieta.diasPesagem) && E.dieta.diasPesagem.length ? E.dieta.diasPesagem : ['seg', 'qua', 'sex']);
const ehDiaPesar = (iso) => diasPesagem().includes(DIAS_CHAVE[dataDe(iso).getDay()]);
const nomesPesagem = () => diasPesagem().map((k) => DIAS[DIAS_CHAVE.indexOf(k)]).join(', ');
function proximaPesagem(iso) { for (let i = 1; i <= 7; i++) { const d = somaDias(iso, i); if (ehDiaPesar(d)) return d; } return null; }
function htmlDietaSemana(segunda) {
  const m = metaDietaDe(segunda) || metaDietaDe(somaDias(segunda, 6));
  if (!m) return E.dieta ? '' : '<div class="card"><p class="mini">Metas da dieta chegam ao abrir o app com internet.</p></div>';
  const w = m.w; const mfp = E.dieta.mfp;
  const pesos = []; for (let i = 0; i < 7; i++) { const x = E.peso[somaDias(segunda, i)]; if (x && x.kg) pesos.push(x.kg); }
  const media = pesos.length ? pesos.reduce((a, b) => a + b, 0) / pesos.length : null;
  return `<div class="card"><div class="linha entre"><b>Dieta da semana</b>${w.rotulo ? `<span class="tag${w.deload ? ' laranja' : ''}">${esc(w.rotulo)}</span>` : ''}</div>
    <p style="margin:6px 0"><b>${w.kcal.toLocaleString('pt-BR')} kcal/dia</b></p>
    ${w.p != null ? `<table class="tabela"><tr><td>Proteína</td><td><b>${fmtNum(w.p)} g</b></td><td class="mini">${mfp ? mfp.p + '%' : ''}</td></tr><tr><td>Carboidrato (média)</td><td><b>${fmtNum(w.c)} g</b></td><td class="mini">${mfp ? mfp.c + '%' : ''}</td></tr><tr><td>Gordura</td><td><b>${fmtNum(w.g)} g</b></td><td class="mini">${mfp ? mfp.g + '%' : ''}</td></tr></table>` : ''}
    <p class="mini">Ajuste de cada dia (kcal e carbo) aparece em cada dia abaixo. A média da semana fica igual. ${w.obs ? esc(w.obs) : ''}</p>
    <p class="mini">⚖️ Pesar ao acordar: <b>${nomesPesagem()}</b>${media !== null ? ` · média da semana ${fmtNum(Math.round(media * 10) / 10)} kg (${pesos.length})` : ''}</p></div>`;
}
function textoMFP(aj, curto) {
  if (!aj) return curto ? 'MFP: bater a meta' : 'Feche o dia <b>na meta</b> (kcal e carbo).';
  const k = Math.abs(aj * 4), g = Math.abs(aj);
  if (curto) return aj < 0 ? `MFP: sobrar ${k} kcal` : `MFP: passar ${k} kcal`;
  return aj < 0 ? `Feche o dia com <b>${k} kcal e ${g} g de carbo sobrando</b>. "Restante" do MFP ≈ +${k} kcal / +${g} g.`
    : `Feche o dia <b>${k} kcal e ${g} g de carbo acima</b> da meta. "Restante" do MFP ≈ −${k} kcal / −${g} g. Normal o aviso vermelho.`;
}
function htmlDietaDia(d) {
  const m = metaDietaDe(d); const partes = [];
  if (m && m.carboDia != null) partes.push(`🍽 ${(m.w.kcal + m.aj * 4).toLocaleString('pt-BR')} kcal · Carbo ${fmtNum(m.carboDia)} g${m.aj ? ` (${m.aj > 0 ? '+' : '−'}${Math.abs(m.aj)})` : ''} · ${textoMFP(m.aj, true)}`);
  const pz = E.peso[d];
  if (pz && pz.naoPesou) partes.push('⚖️ <span style="color:var(--vermelho)">✗ não pesou</span>');
  else if (ehDiaPesar(d)) partes.push(pz ? `⚖️ ${fmtNum(pz.kg)} kg ✓` : '⚖️ Pesar');
  else if (pz) partes.push(`⚖️ ${fmtNum(pz.kg)} kg`);
  return partes.length ? `<div class="mini" style="padding:2px 0 4px">${partes.join(' · ')}</div>` : '';
}
function mediaPeso(fim, dias) {
  const v = []; for (let i = 0; i < dias; i++) { const x = E.peso[somaDias(fim, -i)]; if (x && x.kg) v.push(x.kg); }
  return v.length ? { media: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null;
}
function htmlDietaHoje(hoje) {
  const m = metaDietaDe(hoje);
  const pesoHoje = E.peso[hoje]?.kg; const naoPesouHoje = !!E.peso[hoje]?.naoPesou;
  const a = mediaPeso(hoje, 7); const b = mediaPeso(somaDias(hoje, -7), 7);
  const dif = a && b ? a.media - b.media : null;
  let h = `<h2>Dieta</h2><div class="card">`;
  if (m) {
    const w = m.w; const mfp = E.dieta.mfp;
    h += `<div class="linha entre"><b>${(w.kcal + m.aj * 4).toLocaleString("pt-BR")} kcal hoje</b>${w.rotulo ? `<span class="tag${w.deload ? ' laranja' : ''}">${esc(w.rotulo)}</span>` : ''}</div>
      ${w.p != null ? `<p class="suave">Proteína ${fmtNum(w.p)} g · Carbo <b>${fmtNum(m.carboDia)} g</b>${m.aj ? ` (${m.aj > 0 ? "+" : "−"}${Math.abs(m.aj)} g hoje)` : ''} · Gordura ${fmtNum(w.g)} g</p>` : ''}
      ${m.aj ? `<p class="mini">Ajuste do dia: ${m.aj > 0 ? '+' : '−'}${Math.abs(m.aj)} g de carbo (${m.aj > 0 ? '+' : '−'}${Math.abs(m.aj * 4)} kcal) sobre a média da semana.</p>` : ''}
      ${mfp ? `<div class="card" style="margin:8px 0 0;padding:10px"><b>MyFitnessPal hoje</b><p class="mini" style="margin:4px 0">Meta fixa: ${w.kcal.toLocaleString("pt-BR")} kcal · P${mfp.p} / C${mfp.c} / G${mfp.g} (não mexa)</p><p class="suave" style="margin:0">${textoMFP(m.aj)}</p></div>` : ''}
      ${w.obs ? `<p class="obs-plano">${esc(w.obs)}</p>` : ''}`;
    const ac = ajustesCardapio(hoje);
    if (ac && (ac.sem || ac.dia)) h += `<p class="mini" style="margin-top:8px">🍽 No cardápio hoje: ${[ac.sem, ac.dia].filter(Boolean).map(mdInline).join(' · ')}</p>`;
    if (E.dieta.cardapio) h += `<button class="btn-peq" data-ir="dieta">Ver cardápio e substituições</button>`;
  } else {
    h += `<p class="suave">${E.dieta ? 'Sem meta de dieta para hoje.' : 'Metas da dieta chegam ao abrir o app com internet.'}</p>`;
  }
  const prox = proximaPesagem(hoje);
  const faltas = [];
  for (let i = 6; i >= 1; i--) { const d = somaDias(hoje, -i); if (ehDiaPesar(d) && !E.peso[d]) faltas.push(d); }
  if (faltas.length) h += `<div style="height:8px"></div><p class="mini" style="margin:0 0 4px">Dias de pesar sem registro:</p>${faltas.map((d) => `<div class="linha entre" style="margin:4px 0"><span class="mini">${diaSem(d)} ${ddmm(d)}</span><button class="btn-peq" data-naopesou="${d}">Não pesei</button></div>`).join('')}`;
  h += ehDiaPesar(hoje)
    ? `<div style="height:8px"></div><p>${pesoHoje ? '⚖️ Pesagem de hoje feita ✓' : naoPesouHoje ? '⚖️ <span style="color:var(--vermelho)">✗ Hoje não deu para pesar</span> <button class="btn-peq" id="p-desfazer">Desfazer</button>' : '<b class="alerta-txt">⚖️ Hoje é dia de pesar</b> <span class="mini">(ao acordar, depois do banheiro)</span> <button class="btn-peq" data-naopesou="' + hoje + '">Não consegui</button>'}</p>`
    : `<div style="height:8px"></div><p class="mini">⚖️ Próxima pesagem: ${prox ? `${DIAS_LONGOS[dataDe(prox).getDay()]} ${ddmm(prox)}` : '—'} · dias: ${nomesPesagem()}</p>`;
  h += `<label for="p-kg">Peso em jejum hoje (kg)</label>
    <div class="linha"><input id="p-kg" inputmode="decimal" placeholder="ex.: 95,4" value="${pesoHoje ? fmtNum(pesoHoje) : ''}"><button class="btn-peq" id="p-salvar">${pesoHoje ? 'Corrigir' : 'Salvar'}</button></div>
    <p class="mini">${a ? `Média 7 dias: <b>${fmtNum(Math.round(a.media * 10) / 10)} kg</b> (${a.n} pesagens)` : 'Pese-se ao acordar, 3× por semana ou mais.'}${dif !== null ? ` · ${dif <= 0 ? '' : '+'}${fmtNum(Math.round(dif * 10) / 10)} kg vs. semana anterior` : ''}</p></div>`;
  return h;
}
function ligarPeso(hoje) {
  $$('[data-naopesou]').forEach((b) => b.addEventListener('click', async () => {
    E.peso[b.dataset.naopesou] = { naoPesou: true, ts: new Date().toISOString() }; await salvar('peso');
    toast('Registrado: não pesou'); telaHoje(); Drive.aoRegistrar();
  }));
  const dz = $('#p-desfazer'); dz && dz.addEventListener('click', async () => { delete E.peso[hoje]; await salvar('peso'); telaHoje(); });
  const bt = $('#p-salvar'); if (!bt) return;
  bt.addEventListener('click', async () => {
    const kg = lerNum($('#p-kg').value);
    if (kg === null) { if (E.peso[hoje] && E.peso[hoje].kg) { delete E.peso[hoje]; await salvar('peso'); toast('Peso de hoje apagado'); telaHoje(); } return; }
    if (kg < 40 || kg > 200) { toast('Peso fora do esperado'); return; }
    E.peso[hoje] = { kg, ts: new Date().toISOString() }; await salvar('peso');
    toast('Peso salvo'); telaHoje(); Drive.aoRegistrar();
  });
}


/* ----- dieta: cardápio e substituições (markdown dentro de dieta.json) ----- */
function mdInline(t) {
  return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<i>$1</i>')
    .replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
function mdHtml(md) {
  const L = String(md || '').split(/\r?\n/); let h = ''; let i = 0;
  while (i < L.length) {
    const l = L[i];
    if (/^\s*$/.test(l)) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { const n = Math.min(m[1].length + 1, 4); h += `<h${n}>${mdInline(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*\|/.test(l)) {
      const rows = []; while (i < L.length && /^\s*\|/.test(L[i])) { rows.push(L[i]); i++; }
      const cel = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const corpo = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      h += `<div class="tabela-rolar"><table class="tabela">${corpo.map((r, k) => `<tr>${cel(r).map((c) => k === 0 ? `<th>${mdInline(c)}</th>` : `<td>${mdInline(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ord = /^\s*\d+\./.test(l); const it = [];
      while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) { it.push(L[i].replace(/^\s*([-*]|\d+\.)\s+/, '')); i++; }
      h += `<${ord ? 'ol' : 'ul'} class="lista">${it.map((x) => `<li>${mdInline(x)}</li>`).join('')}</${ord ? 'ol' : 'ul'}>`;
      continue;
    }
    const par = []; while (i < L.length && L[i].trim() && !/^(#|\s*\||\s*([-*]|\d+\.)\s)/.test(L[i])) { par.push(L[i]); i++; }
    h += `<p>${mdInline(par.join(' '))}</p>`;
  }
  return h;
}
function ajustesCardapio(iso) {
  const m = metaDietaDe(iso); const d = E.dieta; if (!m || !d) return null;
  const sem = (d.ajusteSemanaTexto || {})[String(m.w.kcal)] || '';
  const dia = (d.ajusteDiaTexto || {})[DIAS_CHAVE[dataDe(iso).getDay()]] || '';
  return { m, sem, dia };
}
function htmlAjustesCardapio(iso, titulo) {
  const a = ajustesCardapio(iso); if (!a || (!a.sem && !a.dia)) return '';
  return `<div class="card"><b>${titulo}</b>
    ${a.sem ? `<p class="suave" style="margin:6px 0 0">Semana (${a.m.w.kcal.toLocaleString('pt-BR')} kcal): <b>${mdInline(a.sem)}</b></p>` : ''}
    ${a.dia ? `<p class="suave" style="margin:4px 0 0">${DIAS_LONGOS[dataDe(iso).getDay()]}${a.m.aj ? ` (${a.m.aj > 0 ? '+' : '−'}${Math.abs(a.m.aj)} g carbo)` : ''}: <b>${mdInline(a.dia)}</b></p>` : ''}</div>`;
}
function telaDieta(aba) {
  aba = aba === 'subst' ? 'subst' : 'cardapio';
  const d = E.dieta; const hoje = hojeISO();
  let h = `<h1>Dieta</h1><div class="chips"><button class="chip ${aba === 'cardapio' ? 'ativo' : ''}" data-ir="dieta/cardapio">Cardápio</button><button class="chip ${aba === 'subst' ? 'ativo' : ''}" data-ir="dieta/subst">Substituições</button></div>`;
  if (!d || !(d.cardapio || d.substituicoes)) {
    h += '<div class="card"><p class="suave">O cardápio chega ao abrir o app com internet.</p></div>';
  } else {
    if (aba === 'cardapio') h += htmlAjustesCardapio(hoje, 'Ajuste de hoje no cardápio');
    h += `<div class="md">${mdHtml(aba === 'cardapio' ? d.cardapio : d.substituicoes)}</div>`;
  }
  app().innerHTML = h; ligar();
}


/* ---------- importar corrida do Garmin (.zip/.fit do Garmin Connect) ---------- */
const ImportGarmin = {
  pendente: {}, // dataPlano -> resumo ainda não salvo
  SENSACAO: { 0: 'Muito fraca', 25: 'Fraca', 50: 'Normal', 75: 'Forte', 100: 'Muito forte' },
  extras(x) {
    const o = { fonte: 'garmin' };
    for (const k of ['arquivo', 'inicio', 'cadencia', 'subida', 'descida', 'calorias', 'rpe', 'sensacao', 'efeitoTreino', 'temperatura', 'voltas']) if (x[k] != null) o[k] = x[k];
    return o;
  },
  htmlDetalhes(x) {
    const itens = [
      x.cadencia != null && `Cadência <b>${x.cadencia} ppm</b>`,
      (x.subida != null || x.descida != null) && `Altimetria <b>+${x.subida ?? 0} / −${x.descida ?? 0} m</b>`,
      x.rpe != null && `Esforço (RPE) <b>${x.rpe}/10</b>`,
      x.sensacao != null && `Como se sentiu <b>${this.SENSACAO[x.sensacao] || x.sensacao}</b>`,
      x.efeitoTreino != null && `Efeito aeróbico <b>${fmtNum(x.efeitoTreino)}</b>`,
      x.temperatura != null && `Temperatura <b>${x.temperatura} °C</b>`
    ].filter(Boolean);
    const v = x.voltas || [];
    return `<div class="card"><b>Detalhes do Garmin</b><p class="mini" style="line-height:1.7">${itens.join(' · ')}</p>
      ${v.length ? `<details><summary class="mini">Pace por volta (${v.length})</summary><div class="tabela-rolar"><table class="tabela"><tr><th>Volta</th><th>km</th><th>Pace</th><th>FC</th><th>Alt.</th></tr>${v.map((l, i) => `<tr><td>${i + 1}</td><td>${fmtNum(l.km)}</td><td>${esc(l.pace || '')}</td><td>${l.fc ?? ''}</td><td class="mini">${l.subida != null ? `+${l.subida}/−${l.descida ?? 0}` : ''}</td></tr>`).join('')}</table></div></details>` : ''}</div>`;
  },
  // Escolhe o arquivo. Com dataPlano, preenche aquela corrida; sem, acha a corrida pela data.
  escolher(dataPlano) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.zip,.fit,application/zip,application/octet-stream';
    inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return;
      let lista;
      try { lista = await Garmin.ler(f); } catch (e) { alert('Não consegui ler o arquivo do Garmin:\n\n' + e.message); return; }
      const corridas = lista.filter((x) => x.esporte === 'corrida');
      if (!corridas.length) { alert('O arquivo não tem corrida (esporte: ' + (lista[0]?.esporte || '?') + ').'); return; }
      const x = corridas[corridas.length - 1];
      let alvo = dataPlano;
      if (!alvo) alvo = this.acharCorrida(x.data);
      if (!alvo) { alert(`Não há corrida no plano perto de ${ddmm(x.data)}. Abra a corrida na aba Semana e importe por lá.`); return; }
      if (alvo !== x.data && !confirm(`A atividade é de ${diaSem(x.data)} ${ddmm(x.data)}, e a corrida do plano é de ${diaSem(alvo)} ${ddmm(alvo)}.\n\nUsar mesmo assim?`)) return;
      if (E.regCorrida[alvo] && !E.regCorrida[alvo].pulada && !confirm('Esta corrida já tem registro. Substituir pelos dados do Garmin?')) return;
      if (E.regCorrida[alvo]?.pulada) delete E.regCorrida[alvo];
      this.pendente[alvo] = x;
      toast(`Garmin: ${fmtNum(x.dist)} km em ${fmtTempo(x.tempo)}`, 3000);
      if (location.hash === '#corrida/' + alvo) telaCorrida(alvo); else ir('corrida/' + alvo);
    });
    inp.click();
  },
  acharCorrida(dataAtiv) {
    if (corridaDoDia(dataAtiv).length) return dataAtiv;
    for (const d of [1, -1, 2, -2, 3, -3]) { const x = somaDias(dataAtiv, d); if (corridaDoDia(x).length && !(E.regCorrida[x] && !E.regCorrida[x].pulada)) return x; }
    return null;
  }
};

/* ---------- importação do plano (.xlsx) ---------- */
function lerData(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`; }
  if (v instanceof Date) return isoDe(v);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  return null;
}
function lerBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = norm(v); return ['true', 'verdadeiro', 'sim', 'x', '1'].includes(s);
}
function lerAba(wb, nome, colunas) {
  const aba = wb.Sheets[nome];
  if (!aba) throw new Error(`A aba "${nome}" não foi encontrada no arquivo.`);
  const linhas = XLSX.utils.sheet_to_json(aba, { header: 1, raw: true, defval: null, blankrows: false });
  if (!linhas.length) throw new Error(`A aba "${nome}" está vazia.`);
  const cab = linhas[0].map(norm);
  const idx = {};
  for (const [chave, titulo] of Object.entries(colunas)) {
    const i = cab.indexOf(norm(titulo));
    if (i < 0) throw new Error(`Coluna "${titulo}" não encontrada na aba "${nome}".`);
    idx[chave] = i;
  }
  return linhas.slice(1)
    .filter((l) => l.some((c) => c !== null && c !== ''))
    .map((l) => { const o = {}; for (const k in idx) o[k] = l[idx[k]]; return o; });
}
function interpretarPlanilha(wb) {
  const ex = lerAba(wb, 'Exercicios', { id: 'ID', nome: 'Exercício', equip: 'Equipamento', tipo: 'Tipo', zona: 'Zona', grupo: 'Grupo', m1: 'Músculo 1', p1: 'Peso 1', m2: 'Músculo 2', p2: 'Peso 2', uso: 'Uso' });
  const mu = lerAba(wb, 'Plano_Musculacao', { semana: 'Semana', data: 'Data', dia: 'Dia', sessao: 'Sessão', ordem: 'Ordem', bloco: 'Bloco', id: 'ID', nome: 'Exercício', ativ: 'Séries ativação', repsAtiv: 'Reps ativação', trab: 'Séries trabalho', zona: 'Zona', conta: 'Conta no volume', obs: 'Observação' });
  const co = lerAba(wb, 'Plano_Corrida', { semana: 'Semana', data: 'Data', dia: 'Dia', tipo: 'Tipo', dist: 'Distância (km)', pace: 'Pace alvo', strides: 'Strides', deload: 'Deload', obs: 'Observação' });

  const exercicios = {};
  for (const e of ex) {
    if (!e.id) continue;
    exercicios[String(e.id).trim()] = {
      id: String(e.id).trim(), nome: String(e.nome || '').trim(), equip: String(e.equip || '').trim(), tipo: String(e.tipo || '').trim(),
      zona: String(e.zona || '').trim(), grupo: lerNum(e.grupo), m1: e.m1 || null, p1: lerNum(e.p1), m2: e.m2 || null, p2: lerNum(e.p2), uso: e.uso || ''
    };
  }
  const erros = [];
  const musc = mu.map((r, i) => {
    const o = {
      semana: lerNum(r.semana), data: lerData(r.data), dia: r.dia, sessao: String(r.sessao || '').trim(), ordem: lerNum(r.ordem),
      bloco: String(r.bloco || 'Simples').trim(), id: String(r.id || '').trim(), nome: String(r.nome || '').trim(),
      ativ: lerNum(r.ativ) || 0, repsAtiv: lerNum(r.repsAtiv), trab: lerNum(r.trab) || 0, zona: String(r.zona || '').trim(),
      conta: lerBool(r.conta), obs: r.obs ? String(r.obs) : ''
    };
    if (!o.data) erros.push(`Plano_Musculacao, linha ${i + 2}: data inválida.`);
    if (!exercicios[o.id]) erros.push(`Plano_Musculacao, linha ${i + 2}: ID ${o.id} não existe em Exercicios.`);
    return o;
  });
  const corrida = co.map((r, i) => {
    const o = {
      semana: lerNum(r.semana), data: lerData(r.data), dia: r.dia, tipo: String(r.tipo || '').trim(), dist: lerNum(r.dist),
      pace: r.pace ? String(r.pace) : '', strides: lerNum(r.strides) || 0, deload: lerBool(r.deload), obs: r.obs ? String(r.obs) : ''
    };
    if (!o.data) erros.push(`Plano_Corrida, linha ${i + 2}: data inválida.`);
    return o;
  });
  if (erros.length) throw new Error(erros.slice(0, 5).join('\n') + (erros.length > 5 ? `\n…e mais ${erros.length - 5}.` : ''));
  return { importadoEm: new Date().toISOString(), exercicios, musc, corrida };
}

/* ---------- visão do plano ---------- */
function sessoesDoPlano() {
  if (!E.plano) return [];
  const mapa = new Map();
  for (const r of E.plano.musc) {
    const chave = `${r.data}_${r.sessao}`;
    if (!mapa.has(chave)) mapa.set(chave, { chave, data: r.data, semana: r.semana, sessao: r.sessao, itens: [] });
    mapa.get(chave).itens.push(r);
  }
  const lista = [...mapa.values()];
  for (const s of lista) {
    s.itens.sort((a, b) => a.ordem - b.ordem);
    s.deload = s.itens.some((i) => /deload/i.test(i.obs)) || E.plano.corrida.some((c) => c.semana === s.semana && c.deload && segundaDe(c.data) === segundaDe(s.data));
  }
  return lista.sort((a, b) => a.data.localeCompare(b.data));
}
const sessaoPorChave = (k) => sessoesDoPlano().find((s) => s.chave === k);

function blocosDe(sessao) {
  const blocos = [];
  for (const it of sessao.itens) {
    const ultimo = blocos[blocos.length - 1];
    if (it.bloco.toLowerCase() !== 'simples' && ultimo && ultimo.nome === it.bloco) ultimo.itens.push(it);
    else blocos.push({ nome: it.bloco, itens: [it] });
  }
  return blocos;
}
function seriesDe(sessao, it) {
  const s = [];
  for (let i = 1; i <= it.ativ; i++) s.push({ id: `${sessao.chave}|${it.ordem}|${s.length + 1}`, n: s.length + 1, tipo: 'A', idx: i, alvo: it.repsAtiv });
  for (let i = 1; i <= it.trab; i++) s.push({ id: `${sessao.chave}|${it.ordem}|${s.length + 1}`, n: s.length + 1, tipo: 'T', idx: i, alvo: it.zona });
  return s;
}
// Ordem de execução: dentro de um bi/tri-set, alterna os exercícios série a série.
function ordemExecucao(sessao) {
  const ordem = [];
  for (const b of blocosDe(sessao)) {
    const listas = b.itens.map((it) => seriesDe(sessao, it).map((s) => ({ ...s, it, bloco: b })));
    const max = Math.max(...listas.map((l) => l.length));
    for (let i = 0; i < max; i++) for (const l of listas) if (l[i]) ordem.push(l[i]);
  }
  return ordem;
}

function semanasDoPlano() {
  if (!E.plano) return [];
  const mapa = new Map();
  for (const r of [...E.plano.musc, ...E.plano.corrida]) {
    const seg = segundaDe(r.data);
    if (!mapa.has(seg)) mapa.set(seg, { segunda: seg, semana: r.semana });
  }
  return [...mapa.values()].sort((a, b) => a.segunda.localeCompare(b.segunda));
}
const corridaDoDia = (iso) => E.plano ? E.plano.corrida.filter((c) => c.data === iso) : [];
const sessoesDoDia = (iso) => sessoesDoPlano().filter((s) => s.data === iso);

/* ---------- registros e sugestão de carga ---------- */
const metaSessao = (k) => E.sessoes[k] || null;
const exFeito = (sessaoChave, it) => (E.sessoes[sessaoChave]?.ex?.[it.ordem]?.exFeito) || it.id;
const registrosDaSessao = (k) => Object.values(E.regMusc).filter((r) => r.sessao === k);
const statusSessao = (k) => {
  const m = metaSessao(k);
  if (!m) return 'nao';
  return m.status === 'concluida' ? 'ok' : m.status === 'pulada' ? 'pulado' : 'andamento';
};
const statusCorrida = (iso) => { const r = E.regCorrida[iso]; return !r ? 'nao' : r.pulada ? 'pulado' : 'ok'; };

/* ---------- "não fiz": motivo ---------- */
const MOTIVOS = ['Sem tempo', 'Cansaço', 'Dor ou lesão', 'Doença', 'Clima', 'Academia fechada', 'Outro'];
function htmlNaoFiz(oque) {
  return `<details class="card" id="nf"><summary><b>Não fiz ${oque}</b></summary>
    <label>Motivo</label><div class="notas" id="nf-motivos">${MOTIVOS.map((m) => `<button data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    <label>Detalhe (opcional)</label><textarea id="nf-det" rows="2" placeholder="ex.: reunião até tarde"></textarea>
    <div style="height:10px"></div><button class="btn-largo" id="nf-ok">Registrar como não feito</button></details>`;
}
function ligarNaoFiz(aoConfirmar) {
  let motivo = null;
  $('#nf-motivos')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; motivo = b.dataset.m; $$('#nf-motivos button').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#nf-ok')?.addEventListener('click', () => {
    if (!motivo) { toast('Escolha um motivo'); return; }
    const det = $('#nf-det').value.trim();
    aoConfirmar(det ? `${motivo}: ${det}` : motivo);
  });
}

function incrementoDe(equip, carga) {
  const e = norm(equip); const inc = E.config.incrementos;
  if (e.startsWith('halter')) return (carga ?? 0) < 10 ? inc['Halteres <10 kg'] : inc['Halteres ≥10 kg'];
  if (e.startsWith('barrat')) return inc['Barra T'];
  if (e.startsWith('barra')) return inc['Barra'];
  if (e.startsWith('maquina')) return inc['Máquina'];
  if (e.startsWith('polia')) return inc['Polia'];
  if (e.startsWith('pesocorporal')) return inc['Peso corporal'];
  return 2.5;
}
function rotuloCarga(equip) {
  const e = norm(equip);
  if (e.startsWith('pesocorporal')) return 'Lastro';
  if (e.startsWith('halter')) return 'Kg/halter';
  return 'Kg';
}

// Última sessão (fora a atual e, se a atual não é deload, fora as de deload) com séries de trabalho do exercício.
function ultimaSessaoDoEx(exId, chaveAtual, atualEhDeload) {
  const porSessao = {};
  for (const r of Object.values(E.regMusc)) {
    if (r.exFeito !== exId || r.sessao === chaveAtual) continue;
    if (!atualEhDeload && E.sessoes[r.sessao]?.deload) continue;
    (porSessao[r.sessao] ||= []).push(r);
  }
  const chaves = Object.keys(porSessao).filter((k) => porSessao[k].some((r) => r.tipo === 'T' && r.carga !== null));
  if (!chaves.length) return null;
  chaves.sort((a, b) => {
    const da = E.sessoes[a]?.dataReal || a, db = E.sessoes[b]?.dataReal || b;
    return da.localeCompare(db) || (E.sessoes[a]?.inicio || '').localeCompare(E.sessoes[b]?.inicio || '');
  });
  const regs = porSessao[chaves[chaves.length - 1]].sort((a, b) => a.n - b.n);
  return { trabalho: regs.filter((r) => r.tipo === 'T'), ativacao: regs.filter((r) => r.tipo === 'A') };
}

function sugestao(sessao, it) {
  const id = exFeito(sessao.chave, it);
  const ex = E.plano.exercicios[id] || { equip: '', zona: it.zona };
  const zona = zonaDe(id === it.id ? it.zona : (ex.zona || it.zona));
  const ult = ultimaSessaoDoEx(id, sessao.chave, sessao.deload);
  if (!ult) return { carga: null, ativ: {}, texto: 'Sem histórico · calibrar a carga', sobe: false };
  const cargas = ult.trabalho.map((r) => r.carga).filter((c) => c !== null);
  const ref = Math.max(...cargas);
  const ativ = {}; ult.ativacao.forEach((r, i) => { ativ[i + 1] = r.carga; });
  const resumo = ult.trabalho.map((r) => r.reps).join(', ');
  const u = rotuloCarga(ex.equip) === 'Lastro' ? 'kg de lastro' : 'kg';
  if (sessao.deload) return { carga: ref, ativ, texto: `Deload: mesma carga (${fmtNum(ref)} ${u}), parar com 2–3 reps sobrando.`, sobe: false };
  const bateuTopo = zona && ult.trabalho.length && ult.trabalho.every((r) => r.reps !== null && r.reps >= zona[1]);
  if (bateuTopo) {
    const inc = incrementoDe(ex.equip, ref);
    return { carga: ref + inc, ativ, texto: `Última: ${fmtNum(ref)} ${u} × ${resumo}. Topo da zona → subir para ${fmtNum(ref + inc)} ${u} (+${fmtNum(inc)}).`, sobe: true };
  }
  return { carga: ref, ativ, texto: `Última: ${fmtNum(ref)} ${u} × ${resumo}. Mesma carga, buscar mais reps.`, sobe: false };
}

/* ---------- mini-timer de série por tempo (prancha, equilíbrio...) ----------
   3 s de preparo, conta até o topo da zona (avisa no mínimo). "Por lado" faz 2 lados
   com 10 s para trocar. No fim preenche os segundos e marca a série. */
const MiniTimer = {
  st: null, _int: null,
  htmlParado(z, porLado, parte = 'lado') {
    return `<button class="mt-iniciar" data-mt-acao="iniciar">▶ Timer ${z[0] === z[1] ? z[1] : z[0] + '–' + z[1]} s${porLado ? ` · 2 ${parte === 'perna' ? 'pernas' : parte === 'braço' ? 'braços' : 'lados'}` : ''}</button>`;
  },
  bip(freq = 880, dur = 0.15) {
    try {
      const ctx = Timer._audio; if (!ctx) return; const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur); o.start(); o.stop(ctx.currentTime + dur + 0.05);
    } catch (e) { /* */ }
  },
  iniciar(el) {
    Timer.desbloquearSom(); Timer.parar();
    if (this.st) this.cancelar();
    const min = Number(el.dataset.min), max = Number(el.dataset.max), lados = Number(el.dataset.lados) || 1;
    this.st = { id: el.dataset.mt, parte: el.dataset.parte || 'lado', min, max, lados, lado: 1, fase: 'prep', inicio: Date.now(), feitos: [], ultSeg: null, avisouMin: false };
    clearInterval(this._int); this._int = setInterval(() => this.tick(), 100); this.tick();
  },
  el() { return this.st && document.querySelector(`[data-mt="${CSS.escape(this.st.id)}"]`); },
  tick() {
    const st = this.st; if (!st) return;
    const t = (Date.now() - st.inicio) / 1000;
    let rot = '', grande = '', pct = 0, cls = '';
    if (st.fase === 'prep' || st.fase === 'troca') {
      const tot = st.fase === 'prep' ? 3 : 10; const resta = Math.ceil(tot - t);
      if (resta !== st.ultSeg && resta <= 3 && resta > 0) this.bip(660, 0.1);
      st.ultSeg = resta;
      if (t >= tot) { st.fase = 'vai'; st.inicio = Date.now(); st.avisouMin = false; this.bip(1100, 0.35); vibrar(); return this.tick(); }
      rot = st.fase === 'prep' ? 'Prepare-se' : `Troque de ${st.parte} · ${st.parte} ${st.lado}`; grande = String(resta); pct = 100 * t / tot; cls = 'prep';
    } else {
      if (!st.avisouMin && t >= st.min && st.min < st.max) { st.avisouMin = true; this.bip(990, 0.2); try { navigator.vibrate && navigator.vibrate(150); } catch (e) { /* */ } }
      if (t >= st.max) return this.fimLado(st.max);
      const resta = st.max - t;
      rot = `${st.lados > 1 ? `${st.parte[0].toUpperCase() + st.parte.slice(1)} ${st.lado} · ` : ''}${st.min < st.max ? (t >= st.min ? 'mínimo ok, segure até o fim' : `mínimo ${st.min} s`) : `segure ${st.max} s`}`;
      grande = fmtSeg(Math.ceil(resta)); pct = 100 * t / st.max; cls = t >= st.min ? 'ok' : '';
    }
    const el = this.el(); if (!el) return;
    el.innerHTML = `<div class="mt-linha"><div class="mt-num ${cls}">${grande}</div><div class="mt-rot">${esc(rot)}<div class="mt-barra"><div style="width:${Math.min(100, pct)}%"></div>${st.fase === 'vai' && st.min < st.max ? `<i style="left:${100 * st.min / st.max}%"></i>` : ''}</div></div>
      ${st.fase === 'vai' ? '<button class="btn-peq" data-mt-acao="parar">■ Parei</button>' : ''}<button class="btn-peq" data-mt-acao="cancelar">✕</button></div>`;
  },
  parar() { const st = this.st; if (!st || st.fase !== 'vai') return; this.fimLado(Math.floor((Date.now() - st.inicio) / 1000)); },
  fimLado(seg) {
    const st = this.st; st.feitos.push(seg);
    if (st.lado < st.lados) { st.lado++; st.fase = 'troca'; st.inicio = Date.now(); st.ultSeg = null; Timer.alertarSom(); vibrar(); return this.tick(); }
    clearInterval(this._int); this._int = null; this.st = null;
    Timer.alertarSom(); vibrar();
    const valor = Math.min(...st.feitos);
    const serie = document.querySelector(`[data-serie="${CSS.escape(st.id)}"]`);
    if (!serie) return;
    const inp = serie.querySelector('[data-campo="reps"]'); inp.value = valor;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    if (st.lados > 1) toast(`${st.parte === 'lado' ? 'Lados' : st.parte === 'perna' ? 'Pernas' : 'Braços'}: ${st.feitos.join(' s e ')} s. Registrado o menor: ${valor} s`, 3500);
    serie.querySelector('[data-acao="ok"]').click();
  },
  cancelar() {
    const st = this.st; clearInterval(this._int); this._int = null; this.st = null;
    const el = st && document.querySelector(`[data-mt="${CSS.escape(st.id)}"]`);
    if (el) el.innerHTML = this.htmlParado([Number(el.dataset.min), Number(el.dataset.max)], el.dataset.lados === '2', el.dataset.parte);
  }
};

/* ---------- timer de descanso ---------- */
const Timer = {
  estado: null, _int: null, _audio: null,
  iniciar(seg, rotulo) {
    this.estado = { fim: Date.now() + seg * 1000, total: seg, rotulo, avisado: false };
    this._persistir(); this._ligar();
  },
  ajustar(d) { if (!this.estado) return; this.estado.fim += d * 1000; this.estado.total = Math.max(1, this.estado.total + d); this.estado.avisado = false; this._persistir(); this.tick(); },
  parar() { this.estado = null; this._persistir(); clearInterval(this._int); this._int = null; $('#timer').classList.add('oculto'); $('#timer').classList.remove('fim'); document.body.classList.remove('com-timer'); },
  restaurar() { try { const s = JSON.parse(localStorage.getItem('vf-timer') || 'null'); if (s && s.fim > Date.now() - 30000) { this.estado = s; this._ligar(); } } catch (e) { /* sem storage */ } },
  _persistir() { try { localStorage.setItem('vf-timer', JSON.stringify(this.estado)); } catch (e) { /* sem storage */ } },
  _ligar() { $('#timer').classList.remove('oculto'); document.body.classList.add('com-timer'); clearInterval(this._int); this._int = setInterval(() => this.tick(), 250); this.tick(); },
  tick() {
    if (!this.estado) return;
    const resta = (this.estado.fim - Date.now()) / 1000;
    $('#timer-rotulo').textContent = resta > 0 ? this.estado.rotulo : 'Hora da próxima série';
    $('#timer-tempo').textContent = fmtSeg(Math.ceil(Math.max(0, resta)));
    $('#timer-progresso').style.width = `${Math.min(100, 100 * (1 - Math.max(0, resta) / this.estado.total))}%`;
    $('#timer').classList.toggle('fim', resta <= 0);
    if (resta <= 0 && !this.estado.avisado) { this.estado.avisado = true; this._persistir(); this.alertar(); }
    if (resta < -30) this.parar();
  },
  desbloquearSom() { try { if (!this._audio) this._audio = new (window.AudioContext || window.webkitAudioContext)(); if (this._audio.state === 'suspended') this._audio.resume(); } catch (e) { /* sem áudio */ } },
  alertar() {
    vibrar();
    notificar('Descanso terminado', this.estado?.rotulo?.replace(/^Próxima: /, 'Próxima: ') || 'Hora da próxima série');
    this.alertarSom();
  },
  alertarSom() {
    try {
      const ctx = this._audio; if (!ctx) return;
      [0, 0.35, 0.7].forEach((t) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.25);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3);
      });
    } catch (e) { /* */ }
  }
};

/* ---------- avisos: vibração e notificação ---------- */
const PADRAO_VIBRA = [500, 200, 500, 200, 500];
function vibrar() { try { return !!(navigator.vibrate && navigator.vibrate(PADRAO_VIBRA)); } catch (e) { return false; } }
async function notificar(titulo, corpo) {
  try {
    if (!E.config.notificar || !('Notification' in window) || Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(titulo, { body: corpo, tag: 'timer', renotify: true, vibrate: PADRAO_VIBRA, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', requireInteraction: false });
    return true;
  } catch (e) { return false; }
}

/* ---------- manter a tela acesa durante o treino ---------- */
const Tela = {
  _lock: null, ativo: false,
  async ligar() { this.ativo = true; try { if ('wakeLock' in navigator && !this._lock) { this._lock = await navigator.wakeLock.request('screen'); this._lock.addEventListener('release', () => { this._lock = null; }); } } catch (e) { /* sem suporte */ } },
  desligar() { this.ativo = false; try { this._lock && this._lock.release(); } catch (e) { /* */ } this._lock = null; }
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (Tela.ativo) Tela.ligar(); Timer.tick(); } });

/* ---------- telas ---------- */
const app = () => $('#app');
const rascunho = {}; // valores digitados ainda não salvos (id da série → campos)

function rota() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'hoje';
  const [tela, ...resto] = h.split('/');
  const arg = resto.join('/');
  $$('#nav button').forEach((b) => b.classList.toggle('ativo', b.dataset.tela === (tela === 'treino' || tela === 'corrida' ? (arg && arg >= hojeISO().slice(0, 10) ? 'hoje' : 'semana') : tela)));
  if (tela !== 'treino') Tela.desligar();
  window.scrollTo(0, 0);
  if (tela === 'semana') return telaSemana(arg);
  if (tela === 'treino') return telaTreino(arg);
  if (tela === 'corrida') return telaCorrida(arg);
  if (tela === 'mais') return telaMais();
  if (tela === 'dieta') return telaDieta(arg);
  return telaHoje();
}
const ir = (h) => { if (location.hash === '#' + h) rota(); else location.hash = h; };

function iconeStatus(st) { return st === 'pulado' ? '<span class="status" style="color:var(--vermelho)">✗</span>' : st === 'ok' ? '<span class="status" style="color:var(--verde)">✓</span>' : st === 'andamento' ? '<span class="status" style="color:var(--laranja)">●</span>' : '<span class="status" style="color:var(--suave)">○</span>'; }

function htmlItemSessao(s) {
  const st = statusSessao(s.chave);
  const txt = st === 'ok' ? 'Concluído' : st === 'pulado' ? `Não feito · ${esc(metaSessao(s.chave).motivo || '')}` : st === 'andamento' ? 'Em andamento' : `${s.itens.length} exercícios`;
  return `<div class="item-dia" data-ir="treino/${esc(s.chave)}"><div><b>💪 ${esc(s.sessao)}</b>${s.deload ? ' <span class="tag laranja">deload</span>' : ''}<div class="mini">${txt}</div></div>${iconeStatus(st)}</div>`;
}
function htmlItemCorrida(c) {
  const st = statusCorrida(c.data);
  const det = st === 'pulado' ? `Não feita · ${esc(E.regCorrida[c.data].motivo || '')}` : `${fmtNum(c.dist)} km · ${esc(c.pace)}${c.strides ? ` · ${c.strides} strides` : ''}`;
  return `<div class="item-dia" data-ir="corrida/${c.data}"><div><b>🏃 ${esc(c.tipo)}</b>${c.deload ? ' <span class="tag laranja">deload</span>' : ''}<div class="mini">${det}</div></div>${iconeStatus(st)}</div>`;
}

function avisoBackup() {
  if (Drive.configurado()) {
    const p = E.drive.pendenteDesde;
    if (!p || Date.now() - new Date(p).getTime() < 2 * 3600e3) return '';
    return `<div class="card alerta"><b class="alerta-txt">Backup no Drive pendente</b><p class="suave">Há registros desde ${new Date(p).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} ainda não enviados.${E.drive.ultimoErro ? ` Último erro: ${esc(E.drive.ultimoErro)}.` : ''}</p><button class="btn-primario btn-largo" id="b-drive-hoje">Enviar agora</button></div>`;
  }
  const temDados = Object.keys(E.regMusc).length || Object.keys(E.regCorrida).length;
  if (!temDados) return '';
  const dias = E.ultimoBackup ? Math.floor((Date.now() - new Date(E.ultimoBackup).getTime()) / 864e5) : null;
  if (dias !== null && dias < 7) return '';
  return `<div class="card alerta clicavel" data-ir="mais"><b class="alerta-txt">Faça um backup</b><p class="suave">${dias === null ? 'Nenhum backup feito ainda.' : `Último backup há ${dias} dias.`} Seus registros só existem neste celular.</p></div>`;
}

function telaHoje() {
  const hoje = hojeISO();
  if (!E.plano) {
    app().innerHTML = `<h1>Vida Fitness</h1><div class="card"><h3>Nenhum plano importado</h3><p class="suave">Baixe a planilha em .xlsx e importe aqui.</p><button class="btn-primario btn-largo" data-ir="mais">Importar plano</button></div>`;
    return ligar();
  }
  const sem = semanasDoPlano(); const seg = segundaDe(hoje);
  const semAtual = sem.find((s) => s.segunda === seg);
  const ms = sessoesDoDia(hoje); const cs = corridaDoDia(hoje);
  let h = `<h1>Hoje</h1><p class="suave">${DIAS_LONGOS[dataDe(hoje).getDay()]}, ${ddmm(hoje)}${semAtual ? ` · <span class="tag verde">Semana ${semAtual.semana}</span>` : ''}</p>`;
  h += avisoBackup();
  h += htmlDietaHoje(hoje);
  const pend = [];
  for (let i = 7; i >= 1; i--) {
    const d = somaDias(hoje, -i);
    const m = sessoesDoDia(d).filter((s) => !['ok', 'pulado'].includes(statusSessao(s.chave)));
    const c = corridaDoDia(d).filter((x) => !E.regCorrida[x.data]);
    if (m.length || c.length) pend.push({ d, m, c });
  }
  if (pend.some((x) => x.c.length) || cs.some((x) => !E.regCorrida[x.data])) h += `<button class="btn-largo" data-acao="garmin-hoje" style="margin-top:8px">⌚ Importar corrida do Garmin</button>`;
  if (pend.length) {
    h += `<h2>Sem registro (últimos 7 dias)</h2>`;
    for (const p of pend) h += `<div class="dia"><div class="mini">${diaSem(p.d)} ${ddmm(p.d)}</div>${p.m.map(htmlItemSessao).join('')}${p.c.map(htmlItemCorrida).join('')}</div>`;
    h += `<h2>Hoje</h2>`;
  }
  if (ms.length || cs.length) {
    h += ms.map(htmlItemSessao).join('') + cs.map(htmlItemCorrida).join('');
  } else {
    h += `<div class="card"><b>${dataDe(hoje).getDay() === 0 ? 'Descanso total' : 'Sem treino hoje'}</b></div>`;
  }
  const primeiro = sem[0]?.segunda;
  if (primeiro && hoje < primeiro) h += `<p class="suave">O plano começa em ${ddmm(primeiro)}.</p>`;
  const ultimo = sem[sem.length - 1]?.segunda;
  if (ultimo && hoje > somaDias(ultimo, 6)) h += `<div class="card"><b>Plano encerrado</b><p class="suave">Importe o próximo ciclo em Mais.</p></div>`;
  // próximos dias com treino
  const prox = [];
  for (let i = 1; i <= 14 && prox.length < 3; i++) {
    const d = somaDias(hoje, i); const m = sessoesDoDia(d); const c = corridaDoDia(d);
    if (m.length || c.length) prox.push({ d, m, c });
  }
  if (prox.length) {
    h += `<h2>Próximos</h2>`;
    for (const p of prox) h += `<div class="dia"><div class="mini">${diaSem(p.d)} ${ddmm(p.d)}</div>${p.m.map(htmlItemSessao).join('')}${p.c.map(htmlItemCorrida).join('')}</div>`;
  }
  app().innerHTML = h; ligar(); ligarPeso(hoje);
  const bgh = $('[data-acao="garmin-hoje"]'); bgh && bgh.addEventListener('click', () => ImportGarmin.escolher(null));
  const bd = $('#b-drive-hoje'); bd && bd.addEventListener('click', async () => { if (await Drive.enviar({ interativo: true })) telaHoje(); });
}

function telaSemana(segunda) {
  if (!E.plano) return telaHoje();
  const sem = semanasDoPlano(); const hoje = hojeISO();
  if (!segunda || !sem.find((s) => s.segunda === segunda)) segunda = (sem.find((s) => s.segunda === segundaDe(hoje)) || sem.find((s) => s.segunda > hoje) || sem[sem.length - 1]).segunda;
  let h = `<h1>Semana</h1><div class="chips">${sem.map((s) => `<button class="chip ${s.segunda === segunda ? 'ativo' : ''}" data-ir="semana/${s.segunda}">S${s.semana} · ${ddmm(s.segunda)}</button>`).join('')}</div>`;
  h += htmlDietaSemana(segunda);
  for (let i = 0; i < 7; i++) {
    const d = somaDias(segunda, i); const m = sessoesDoDia(d); const c = corridaDoDia(d);
    h += `<div class="dia ${d === hoje ? 'hoje' : ''}"><div class="mini">${DIAS_LONGOS[dataDe(d).getDay()]} ${ddmm(d)}${d === hoje ? ' · hoje' : ''}</div>`;
    h += htmlDietaDia(d);
    h += m.map(htmlItemSessao).join('') + c.map(htmlItemCorrida).join('');
    if (!m.length && !c.length) h += `<div class="mini" style="padding:6px 0">${i === 6 ? 'Descanso total' : '—'}</div>`;
    h += `</div>`;
  }
  app().innerHTML = h; ligar();
  const ativo = $('.chip.ativo'); ativo && ativo.scrollIntoView({ inline: 'center', block: 'nearest' });
}

/* ----- treino de musculação ----- */
function prescricao(it) {
  const total = it.ativ + it.trab;
  if (!it.ativ) return `${it.trab} × ${it.zona}`;
  return `${total} séries (${it.ativ} ativação × ${fmtNum(it.repsAtiv)} + ${it.trab} trabalho × ${it.zona})`;
}

function telaTreino(chave, manterScroll) {
  const s = sessaoPorChave(chave);
  if (!s) { app().innerHTML = `<p>Treino não encontrado no plano.</p><button data-ir="semana">Voltar</button>`; return ligar(); }
  const meta = metaSessao(chave);
  const ordem = ordemExecucao(s);
  const feitas = ordem.filter((x) => E.regMusc[x.id]);
  const atual = ordem.find((x) => !E.regMusc[x.id]);
  const trabTot = ordem.filter((x) => x.tipo === 'T').length;
  const trabFeitas = feitas.filter((x) => x.tipo === 'T').length;
  const sugs = {}; s.itens.forEach((it) => { sugs[it.ordem] = sugestao(s, it); });
  const concluida = meta?.status === 'concluida';

  let h = `<div class="cab-treino"><div class="linha entre"><button class="btn-peq" data-ir="semana/${segundaDe(s.data)}">‹ Voltar</button><span class="mini">S${s.semana} · ${diaSem(s.data)} ${ddmm(s.data)}</span></div>
    <h1>${esc(s.sessao)} ${s.deload ? '<span class="tag laranja">deload</span>' : ''}</h1>
    <div class="linha entre mini"><span>Séries feitas: ${feitas.length}/${ordem.length}</span><span>Trabalho: ${trabFeitas}/${trabTot}</span></div>
    <div class="progresso"><div style="width:${ordem.length ? (100 * feitas.length / ordem.length) : 0}%"></div></div></div>`;
  if (s.data !== hojeISO() && !meta) h += `<p class="mini">Planejado para ${diaSem(s.data)} ${ddmm(s.data)}. O registro fica com a data em que você fizer.</p>`;
  if (meta) h += `<div class="linha" style="margin-top:8px"><label for="t-data" style="margin:0;white-space:nowrap">Data em que treinou</label><input type="date" id="t-data" value="${esc(meta.dataReal)}" max="${hojeISO()}"></div>`;
  if (meta?.status === 'pulada') h += `<div class="card alerta"><b class="alerta-txt">Treino não feito</b><p class="suave">${esc(meta.motivo || '')}</p><button class="btn-peq" data-acao="desfazer-pulo">Desfazer</button></div>`;
  if (concluida) h += `<div class="card"><b style="color:var(--verde)">Treino concluído</b><p class="mini">Você ainda pode corrigir valores.</p></div>`;

  for (const b of blocosDe(s)) {
    const multi = b.itens.length > 1;
    h += `<div class="bloco">${multi ? `<div class="bloco-titulo">${esc(b.nome)} · alternar ${b.itens.length === 2 ? 'os dois' : 'os três'}</div>` : ''}`;
    for (const it of b.itens) {
      const idFeito = exFeito(chave, it);
      const ex = E.plano.exercicios[idFeito] || {};
      const trocado = idFeito !== it.id;
      const sg = sugs[it.ordem];
      const mex = meta?.ex?.[it.ordem] || {};
      const rc = rotuloCarga(ex.equip);
      const tempoEx = ehPorTempo(it.zona);
      const mLado = (it.obs || '').match(/(?:por|cada)\s+(lado|perna|braço|braco)/i);
      const porLado = !!mLado; const parte = mLado ? (/perna/i.test(mLado[1]) ? 'perna' : /bra/i.test(mLado[1]) ? 'braço' : 'lado') : 'lado';
      // Sem carga: elástico, disco, peso corporal (exceto paralelas, que levam lastro) e tempo sem equipamento de carga.
      const eq = norm(ex.equip);
      const semCarga = (/^(elastico|disco|pesocorporal)/.test(eq) || (tempoEx && !/barra|halter|maquina|polia|anilha|kettle|caneleira|colete|carga/.test(eq))) && !/paralela/.test(norm(ex.nome || it.nome));
      const semSobra = semCarga && tempoEx;
      h += `<div class="ex" id="ex-${it.ordem}">
        <div class="ex-nome">${esc(ex.nome || it.nome)}</div>
        ${trocado ? `<div class="mini">Trocado (plano: ${esc(it.nome)})</div>` : ''}
        <div class="ex-presc">${esc(ex.equip || '')} · ${esc(prescricao(it))}</div>
        ${it.obs ? `<div class="obs-plano">${esc(it.obs)}</div>` : ''}
        ${!it.conta ? '<div class="mini">Não conta no volume nesta semana.</div>' : ''}
        ${semCarga ? "" : `<div class="sugestao ${sg.sobe ? "sobe" : ""}">${esc(sg.texto)}</div>`}
        <div class="series-cab"><span>Série</span><span>${semCarga ? '' : rc}</span><span>${tempoEx ? 'Tempo (s)' : 'Reps'}</span><span>${semSobra ? '' : 'Sobra'}</span><span></span></div>`;
      for (const se of seriesDe(s, it)) {
        const r = E.regMusc[se.id]; const rs = rascunho[se.id] || {};
        const carga = r ? r.carga : (rs.carga ?? (se.tipo === 'T' ? sg.carga : sg.ativ[se.idx]) ?? '');
        const reps = r ? r.reps : (rs.reps ?? '');
        const sobra = r ? r.sobrando : (rs.sobrando ?? '');
        const cls = ['serie', se.tipo === 'A' ? 'ativacao' : '', r ? 'feita' : '', atual && atual.id === se.id ? 'atual' : ''].join(' ');
        h += `<div class="${cls}" id="s-${esc(se.id)}" data-serie="${esc(se.id)}">
          <div class="rot"><b>${se.tipo === 'A' ? 'Ativ' : 'Trab'} ${se.idx}</b>${se.tipo === 'A' ? `${fmtNum(se.alvo)} reps` : esc(se.alvo)}</div>
          ${semCarga ? '<span></span>' : `<input type="text" inputmode="decimal" data-campo="carga" value="${esc(fmtNum(carga))}" placeholder="kg">`}
          <input type="text" inputmode="numeric" data-campo="reps" value="${esc(reps ?? '')}" placeholder="${se.tipo === 'A' ? esc(fmtNum(se.alvo)) : esc((zonaDe(se.alvo) || [''])[1])}">
          ${semSobra ? '<span></span>' : se.tipo === 'T' ? `<select data-campo="sobrando"><option value=""></option>${[0, 1, 2, 3, 4].map((v) => `<option value="${v}" ${String(sobra) === String(v) ? 'selected' : ''}>${v === 4 ? '4+' : v}</option>`).join('')}</select>` : '<span class="mini" style="text-align:center">4–5</span>'}
          <button class="ok" data-acao="ok">${r ? '✓' : '○'}</button>
        </div>`;
        if (tempoEx && !r) {
          const z = zonaDe(se.tipo === 'A' ? se.alvo + ' s' : se.alvo) || [30, 30];
          h += `<div class="mini-timer" data-mt="${esc(se.id)}" data-min="${z[1]}" data-max="${z[1]}" data-lados="${porLado ? 2 : 1}" data-parte="${parte}">${MiniTimer.htmlParado([z[1], z[1]], porLado, parte)}</div>`;
        }
      }
      const inc = mex.incomodo ?? null;
      h += `<details class="ex-extra" ${(mex.obs || inc || trocado) ? 'open' : ''}><summary class="mini">Incômodo, observação, descanso, trocar exercício</summary>
          <label>Incômodo (0–10)</label>
          <div class="notas" data-ordem="${it.ordem}">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `<button data-acao="incomodo" data-v="${v}" class="${inc === v ? 'sel' : ''} ${v >= 4 ? 'alto' : ''}">${v}</button>`).join('')}</div>
          <label>Observação</label>
          <textarea rows="2" data-acao="obs" data-ordem="${it.ordem}" placeholder="ex.: aparelho ocupado, dor, ajuste de banco">${esc(mex.obs || '')}</textarea>
          <label>Descanso deste exercício, após série de trabalho (segundos)</label>
          <input inputmode="numeric" data-acao="descanso" data-ex="${esc(idFeito)}" value="${E.config.descansoEx?.[idFeito] ?? ''}" placeholder="padrão: ${multi ? E.config.descanso.trabalhoBloco : E.config.descanso.trabalhoSimples}">
          <div class="mini">Vale para todos os treinos deste exercício. Vazio = padrão.</div>
          <label>Trocar por (aparelho ocupado etc.)</label>
          <select data-acao="trocar" data-ordem="${it.ordem}">${Object.values(E.plano.exercicios).map((e) => `<option value="${esc(e.id)}" ${e.id === idFeito ? 'selected' : ''}>${esc(e.id)} · ${esc(e.nome)}${e.id === it.id ? ' (plano)' : ''}</option>`).join('')}</select>
        </details></div>`;
    }
    h += `</div>`;
  }
  const pulada = meta?.status === 'pulada';
  h += concluida
    ? `<button class="btn-largo" data-acao="reabrir">Reabrir treino</button>`
    : pulada ? '' : `<button class="btn-primario btn-largo" data-acao="concluir">Concluir treino</button>`;
  if (!feitas.length && !pulada && !concluida) h += htmlNaoFiz('este treino');
  h += `<p class="mini" style="margin-top:12px">Ativação não conta no volume. Trabalho: 0–1 rep sobrando.</p>`;

  const y = window.scrollY;
  app().innerHTML = h; ligar();
  if (manterScroll) window.scrollTo(0, y);
  Tela.ligar();
  ligarTreino(s);
}

function lerSerie(el) {
  const g = (c) => { const x = el.querySelector(`[data-campo="${c}"]`); return x ? x.value : ''; };
  return { carga: lerNum(g('carga')), reps: lerNum(g('reps')), sobrando: g('sobrando') === '' ? null : Number(g('sobrando')) };
}

function garantirMeta(s) {
  if (!E.sessoes[s.chave]) E.sessoes[s.chave] = { status: 'andamento', inicio: new Date().toISOString(), dataReal: hojeISO(), deload: s.deload, ex: {} };
  E.sessoes[s.chave].ex ||= {};
  return E.sessoes[s.chave];
}

function ligarTreino(s) {
  const ordem = ordemExecucao(s);
  const porId = Object.fromEntries(ordem.map((x) => [x.id, x]));

  $$('[data-serie]').forEach((el) => {
    const id = el.dataset.serie; const se = porId[id];
    el.addEventListener('input', () => { rascunho[id] = lerSerie(el); });
    el.addEventListener('change', async () => {
      if (!E.regMusc[id]) return; // só salva sozinho se a série já foi marcada
      Object.assign(E.regMusc[id], lerSerie(el), { editadoEm: new Date().toISOString() });
      await salvar('regMusc'); toast('Correção salva');
    });
    el.querySelector('[data-acao="ok"]').addEventListener('click', async () => {
      Timer.desbloquearSom();
      if (E.regMusc[id]) {
        if (!confirm('Desmarcar esta série? O registro dela será apagado.')) return;
        delete E.regMusc[id]; await salvar('regMusc'); return telaTreino(s.chave, true);
      }
      const v = lerSerie(el);
      if (v.reps === null) { toast('Preencha as reps'); el.querySelector('[data-campo="reps"]').focus(); return; }
      const meta = garantirMeta(s);
      if (meta.status === 'concluida' || meta.status === 'pulada') { meta.status = 'andamento'; delete meta.motivo; }
      E.regMusc[id] = {
        id, sessao: s.chave, dataPlano: s.data, semana: s.semana, sessaoNome: s.sessao, ordem: se.it.ordem,
        exPlano: se.it.id, exFeito: exFeito(s.chave, se.it), n: se.n, tipo: se.tipo, ...v, ts: new Date().toISOString()
      };
      delete rascunho[id];
      await Promise.all([salvar('regMusc'), salvar('sessoes')]);
      const prox = ordem.find((x) => !E.regMusc[x.id]);
      if (prox) {
        const d = E.config.descanso;
        const proprio = E.config.descansoEx?.[exFeito(s.chave, se.it)];
        const seg = se.tipo === 'A' ? d.ativacao : (proprio || (se.bloco.itens.length > 1 ? d.trabalhoBloco : d.trabalhoSimples));
        const nomeProx = (E.plano.exercicios[exFeito(s.chave, prox.it)] || prox.it).nome;
        Timer.iniciar(seg, `Próxima: ${nomeProx} · ${prox.tipo === 'A' ? 'Ativ' : 'Trab'} ${prox.idx}`);
      } else { Timer.parar(); toast('Todas as séries feitas. Toque em Concluir treino.', 4000); }
      telaTreino(s.chave, true);
      const alvo = prox && document.getElementById('s-' + prox.id);
      if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  $$('.mini-timer').forEach((el) => el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-mt-acao]'); if (!b) return;
    const a = b.dataset.mtAcao;
    if (a === 'iniciar') MiniTimer.iniciar(el); else if (a === 'parar') MiniTimer.parar(); else MiniTimer.cancelar();
  }));
  if (MiniTimer.st) MiniTimer.tick();
  $$('.notas').forEach((box) => box.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-acao="incomodo"]'); if (!b) return;
    const meta = garantirMeta(s); const o = Number(box.dataset.ordem);
    meta.ex[o] = { ...(meta.ex[o] || {}), incomodo: Number(b.dataset.v) };
    await salvar('sessoes');
    $$('button', box).forEach((x) => x.classList.toggle('sel', x === b));
    if (Number(b.dataset.v) >= 4) toast('Incômodo ≥4: anote o que sentiu e avise no projeto.', 4000);
  }));
  $$('textarea[data-acao="obs"]').forEach((t) => t.addEventListener('change', async () => {
    const meta = garantirMeta(s); const o = Number(t.dataset.ordem);
    meta.ex[o] = { ...(meta.ex[o] || {}), obs: t.value.trim() };
    await salvar('sessoes'); toast('Observação salva');
  }));
  $$('input[data-acao="descanso"]').forEach((inp) => inp.addEventListener('change', async () => {
    const v = lerNum(inp.value); E.config.descansoEx ||= {};
    if (v === null || v <= 0) delete E.config.descansoEx[inp.dataset.ex]; else E.config.descansoEx[inp.dataset.ex] = Math.round(v);
    await salvar('config'); toast(v ? `Descanso salvo: ${Math.round(v)} s` : 'Descanso volta ao padrão');
  }));
  $$('select[data-acao="trocar"]').forEach((sel) => sel.addEventListener('change', async () => {
    const meta = garantirMeta(s); const o = Number(sel.dataset.ordem);
    meta.ex[o] = { ...(meta.ex[o] || {}), exFeito: sel.value };
    for (const r of Object.values(E.regMusc)) if (r.sessao === s.chave && r.ordem === o) r.exFeito = sel.value;
    await Promise.all([salvar('sessoes'), salvar('regMusc')]);
    toast('Exercício trocado'); telaTreino(s.chave, true);
  }));
  ligarNaoFiz(async (motivo) => {
    E.sessoes[s.chave] = { status: 'pulada', motivo, dataReal: s.data, deload: s.deload, marcadoEm: new Date().toISOString(), ex: {} };
    await salvar('sessoes'); Timer.parar(); toast('Registrado como não feito'); telaTreino(s.chave); Drive.aoRegistrar();
  });
  const dp = $('[data-acao="desfazer-pulo"]');
  dp && dp.addEventListener('click', async () => { delete E.sessoes[s.chave]; await salvar('sessoes'); telaTreino(s.chave); });
  const td = $('#t-data');
  td && td.addEventListener('change', async () => { if (!td.value) return; E.sessoes[s.chave].dataReal = td.value; await salvar('sessoes'); toast('Data do treino salva'); });
  const conc = $('[data-acao="concluir"]');
  conc && conc.addEventListener('click', async () => {
    const faltam = ordem.filter((x) => !E.regMusc[x.id]).length;
    if (!E.sessoes[s.chave] && !confirm('Nenhuma série registrada. Concluir mesmo assim?')) return;
    if (faltam && !confirm(`Faltam ${faltam} séries. Concluir assim mesmo?`)) return;
    const meta = garantirMeta(s); meta.status = 'concluida'; meta.fim = new Date().toISOString();
    await salvar('sessoes'); Timer.parar(); Tela.desligar(); toast('Treino concluído 💪'); ir('hoje'); Drive.aoRegistrar();
  });
  const reab = $('[data-acao="reabrir"]');
  reab && reab.addEventListener('click', async () => { E.sessoes[s.chave].status = 'andamento'; await salvar('sessoes'); telaTreino(s.chave); });
}

/* ----- corrida ----- */
function telaCorrida(data) {
  const c = corridaDoDia(data)[0];
  if (!c) { app().innerHTML = `<p>Corrida não encontrada no plano.</p><button data-ir="semana">Voltar</button>`; return ligar(); }
  const reg0 = E.regCorrida[data];
  if (reg0 && reg0.pulada) {
    app().innerHTML = `<div class="linha entre"><button class="btn-peq" data-ir="semana/${segundaDe(data)}">‹ Voltar</button><span class="mini">S${c.semana} · ${diaSem(data)} ${ddmm(data)}</span></div>
      <h1>🏃 ${esc(c.tipo)}</h1><div class="card alerta"><b class="alerta-txt">Corrida não feita</b><p class="suave">${esc(reg0.motivo || '')}</p>
      <button class="btn-peq" id="c-desfazer">Desfazer</button></div>`;
    ligar();
    $('#c-desfazer').addEventListener('click', async () => { delete E.regCorrida[data]; await salvar('regCorrida'); telaCorrida(data); });
    return;
  }
  const imp = ImportGarmin.pendente[data] || null;
  const r = Object.assign({}, reg0 || {}, imp ? { data: imp.data, dist: imp.dist, tempo: imp.tempo, pace: imp.pace, fcMed: imp.fcMed, fcMax: imp.fcMax } : {});
  const extra = imp || (reg0 && reg0.fonte === 'garmin' ? reg0 : null);
  const h = `<div class="linha entre"><button class="btn-peq" data-ir="semana/${segundaDe(data)}">‹ Voltar</button><span class="mini">S${c.semana} · ${diaSem(data)} ${ddmm(data)}</span></div>
    <h1>🏃 ${esc(c.tipo)} ${c.deload ? '<span class="tag laranja">deload</span>' : ''}</h1>
    <div class="card"><div class="grade2"><div><div class="mini">Distância</div><b>${fmtNum(c.dist)} km</b></div><div><div class="mini">Pace alvo</div><b>${esc(c.pace)}</b></div></div>
      ${c.strides ? `<p><b>${c.strides} strides</b> no fim</p>` : ''}${c.obs ? `<p class="obs-plano">${esc(c.obs)}</p>` : ''}</div>
    <h2>Registro ${E.regCorrida[data] ? '<span class="tag verde">salvo</span>' : ''}</h2>
    ${imp ? `<div class="card" style="border-color:var(--azul)"><b>⌚ Dados do Garmin preenchidos</b><p class="mini">${esc(imp.arquivo || '')} · início ${new Date(imp.inicio).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Confira, preencha teste da fala, dor e observação, e toque em <b>Salvar corrida</b>.</p></div>`
      : `<button class="btn-largo" id="c-garmin">⌚ Importar do Garmin (.zip ou .fit)</button><p class="mini">Arquivo exportado do Garmin Connect. Ou preencha à mão abaixo.</p>`}
    ${extra ? ImportGarmin.htmlDetalhes(extra) : ''}
    <label>Data em que correu</label><input type="date" id="c-data" value="${esc(r.data || (data <= hojeISO() ? data : hojeISO()))}" max="${hojeISO()}">
    <div class="grade2">
      <div><label>Distância (km)</label><input id="c-dist" inputmode="decimal" value="${esc(fmtNum(r.dist ?? c.dist))}"></div>
      <div><label>Tempo</label><div class="linha"><input id="c-min" inputmode="numeric" placeholder="min" value="${r.tempo != null ? Math.floor(r.tempo / 60) : ''}"><span>:</span><input id="c-seg" inputmode="numeric" placeholder="seg" maxlength="2" value="${r.tempo != null ? pad2(Math.round(r.tempo % 60)) : ''}"></div><div class="mini">minutos : segundos (ex.: 96 : 30)</div></div>
      <div><label>FC média</label><input id="c-fcm" inputmode="numeric" value="${esc(r.fcMed ?? '')}"></div>
      <div><label>FC máx</label><input id="c-fcx" inputmode="numeric" value="${esc(r.fcMax ?? '')}"></div>
    </div>
    <p class="suave">Pace médio: <b id="c-pace">${r.pace ? r.pace + '/km' : '—'}</b></p>
    <label>Teste da fala (conseguiu conversar?)</label>
    <div class="toggle" id="c-fala"><button data-v="sim" class="${r.fala === 'Sim' ? 'sel' : ''}">Sim</button><button data-v="nao" class="${r.fala === 'Não' ? 'sel' : ''}">Não</button></div>
    <label>Dor lateral no joelho (0–10)</label>
    <div class="notas" id="c-dor">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `<button data-v="${v}" class="${r.dor === v ? 'sel' : ''} ${v >= 4 ? 'alto' : ''}">${v}</button>`).join('')}</div>
    <label>Observação</label><textarea id="c-obs" rows="2">${esc(r.obs || '')}</textarea>
    <div style="height:12px"></div>
    <button class="btn-primario btn-largo" id="c-salvar">Salvar corrida</button>
    ${!E.regCorrida[data] ? '<div style="height:12px"></div>' + htmlNaoFiz('esta corrida') : ''}
    ${E.regCorrida[data] ? '<div style="height:8px"></div><button class="btn-perigo btn-largo" id="c-apagar">Apagar registro</button>' : ''}`;
  app().innerHTML = h; ligar();
  let fala = r.fala || null; let dor = r.dor ?? null;
  const lerTempoCampos = () => { const m = lerNum($('#c-min').value); const sg = lerNum($('#c-seg').value) || 0; if (m === null && !sg) return null; return (m || 0) * 60 + sg; };
  const calcPace = () => {
    const d = lerNum($('#c-dist').value); const t = lerTempoCampos();
    const p = d && t ? fmtSeg(t / d) : null; $('#c-pace').textContent = p ? p + '/km' : '—'; return p;
  };
  const bg = $('#c-garmin'); bg && bg.addEventListener('click', () => ImportGarmin.escolher(data));
  $('#c-dist').addEventListener('input', calcPace); $('#c-min').addEventListener('input', calcPace); $('#c-seg').addEventListener('input', calcPace);
  $('#c-fala').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; fala = b.dataset.v === 'sim' ? 'Sim' : 'Não'; $$('#c-fala button').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#c-dor').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; dor = Number(b.dataset.v); $$('#c-dor button').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#c-salvar').addEventListener('click', async () => {
    const dist = lerNum($('#c-dist').value); const tempo = lerTempoCampos();
    if (lerNum($('#c-seg').value) >= 60) { toast('Segundos vão de 0 a 59'); return; }
    if (!dist || !tempo) { toast('Preencha distância e tempo'); return; }
    E.regCorrida[data] = Object.assign(extra ? ImportGarmin.extras(extra) : {}, {
      dataPlano: data, data: $('#c-data').value || hojeISO(), semana: c.semana, tipo: c.tipo, dist, tempo, pace: calcPace(),
      fcMed: lerNum($('#c-fcm').value), fcMax: lerNum($('#c-fcx').value), fala, dor, obs: $('#c-obs').value.trim(), ts: new Date().toISOString()
    });
    delete ImportGarmin.pendente[data];
    await salvar('regCorrida');
    if (dor !== null && dor >= 4) alert('Dor lateral no joelho ≥4: reduza o volume e avise no projeto.');
    else toast('Corrida salva');
    ir('semana/' + segundaDe(data)); Drive.aoRegistrar();
  });
  ligarNaoFiz(async (motivo) => {
    E.regCorrida[data] = { dataPlano: data, data, semana: c.semana, tipo: c.tipo, pulada: true, motivo, ts: new Date().toISOString() };
    await salvar('regCorrida'); toast('Registrada como não feita'); telaCorrida(data); Drive.aoRegistrar();
  });
  const ap = $('#c-apagar');
  ap && ap.addEventListener('click', async () => { if (!confirm('Apagar o registro desta corrida?')) return; delete E.regCorrida[data]; await salvar('regCorrida'); telaCorrida(data); });
}

/* ----- mais: importar, backup, exportar, configurações ----- */
function telaMais() {
  const p = E.plano;
  const sem = semanasDoPlano();
  const resumo = p ? `<p class="suave">Importado em ${new Date(p.importadoEm).toLocaleString('pt-BR')}</p>
      <p class="mini">${Object.keys(p.exercicios).length} exercícios · ${sessoesDoPlano().length} treinos de musculação · ${p.corrida.length} corridas · ${sem.length ? `${ddmm(sem[0].segunda)} a ${ddmm(somaDias(sem[sem.length - 1].segunda, 6))}` : ''}</p>` : '<p class="suave">Nenhum plano importado.</p>';
  const nM = Object.keys(E.regMusc).length; const nC = Object.keys(E.regCorrida).length;
  const inc = E.config.incrementos; const d = E.config.descanso;
  app().innerHTML = `<h1>Mais</h1>
    <div class="card"><h3>Plano</h3>${resumo}
      <label for="f-plano">Arquivo da planilha (.xlsx)</label><input type="file" id="f-plano" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
      <p class="mini">Reimportar troca só o plano. Seus registros ficam.</p>
      <button class="btn-largo" id="b-plano-remoto">Buscar plano novo</button>
      <p class="mini">O app também busca sozinho ao abrir com internet.${p && p.atualizadoEm ? ` Plano publicado em ${new Date(p.atualizadoEm).toLocaleString('pt-BR')}.` : ''}</p></div>
    <div class="card"><h3>Backup</h3>
      <p class="suave">${nM} séries e ${nC} corridas registradas. ${E.ultimoBackup ? `Último backup: ${new Date(E.ultimoBackup).toLocaleDateString('pt-BR')}.` : 'Nenhum backup ainda.'}</p>
      <button class="btn-primario btn-largo" id="b-backup">Fazer backup</button>
      <label for="f-restaurar">Restaurar backup (.txt ou .json)</label><input type="file" id="f-restaurar" accept=".txt,.json,text/plain,application/json">
      <p class="mini">Guarde o backup fora do celular (Drive, email). Restaurar substitui tudo o que está no app.</p>
      <div style="height:8px"></div><button class="btn-perigo btn-largo" id="b-zerar">Apagar todos os registros</button>
      <p class="mini">Use para limpar treinos de teste. O plano fica.</p></div>
    <div class="card"><h3>Backup automático no Drive</h3>
      ${Drive.configurado() ? `<p class="suave">${E.drive.ultimoEnvio ? `Último envio: ${new Date(E.drive.ultimoEnvio).toLocaleString('pt-BR')}.` : 'Nenhum envio ainda.'} ${Drive.pendente() ? '<span class="tag laranja">pendente</span>' : '<span class="tag verde">em dia</span>'}</p>
        ${E.drive.ultimoErro ? `<p class="mini">Último erro: ${esc(E.drive.ultimoErro)}</p>` : ''}
        <button class="btn-primario btn-largo" id="b-drive">Enviar para o Drive agora</button>
        ${E.drive.pastaId ? `<p class="mini">Pasta: <a href="https://drive.google.com/drive/folders/${esc(E.drive.pastaId)}" target="_blank" rel="noopener">${Drive.PASTA}</a>. Envia sozinho ao concluir treino, salvar corrida ou marcar "não fiz".</p>` : '<p class="mini">No primeiro envio, o Google pede para você escolher a conta e permitir.</p>'}`
      : '<p class="suave">Ainda não ligado. Cole o ID do cliente do Google Cloud abaixo.</p>'}
      <label for="i-client">ID do cliente (Google Cloud)</label><input id="i-client" autocomplete="off" spellcheck="false" placeholder="....apps.googleusercontent.com" value="${esc(E.drive.clientId)}">
      <div style="height:8px"></div><button class="btn-largo" id="b-client">Salvar ID</button></div>
    <div class="card"><h3>Corrida do Garmin</h3>
      <button class="btn-largo" id="b-garmin">⌚ Importar corrida (.zip ou .fit)</button>
      <p class="mini">No Garmin Connect (site): atividade → ⚙ → Exportar original. O app acha a corrida do plano pela data.</p></div>
    <div class="card"><h3>Exportar registros (CSV)</h3>
      <div class="grade2"><button id="b-csv-m">Musculação</button><button id="b-csv-c">Corrida</button></div>
      <p class="mini">Mesmas colunas das abas Registro_* da planilha.</p></div>
    <div class="card"><h3>Avisos do timer</h3>
      <p class="mini">Notificação: ${'Notification' in window ? ({ granted: 'permitida', denied: 'bloqueada no Android', default: 'ainda não pedida' })[Notification.permission] : 'sem suporte'} · ${E.config.notificar ? 'ligada' : 'desligada'}</p>
      <div class="grade2"><button id="b-vibra">Testar vibração</button><button id="b-notif">${E.config.notificar ? 'Testar notificação' : 'Ligar notificação'}</button></div>
      <p class="mini">A notificação vibra pelo sistema do Android. Ajuda quando a vibração direta não funciona.</p></div>
    <div class="card"><h3>Configurações</h3>
      <p class="mini">Quanto a carga sobe quando você bate o topo da zona.</p>
      <div class="grade2">${Object.keys(CONFIG_PADRAO.incrementos).map((k) => `<div><label>${k} (+kg)</label><input inputmode="decimal" data-inc="${k}" value="${fmtNum(inc[k])}"></div>`).join('')}</div>
      <p class="mini" style="margin-top:12px">Descanso automático (segundos).</p>
      <div class="grade2">
        <div><label>Após ativação</label><input inputmode="numeric" data-desc="ativacao" value="${d.ativacao}"></div>
        <div><label>Trabalho em bi/tri-set</label><input inputmode="numeric" data-desc="trabalhoBloco" value="${d.trabalhoBloco}"></div>
        <div><label>Trabalho em exercício simples</label><input inputmode="numeric" data-desc="trabalhoSimples" value="${d.trabalhoSimples}"></div>
      </div>
      ${Object.keys(E.config.descansoEx || {}).length ? `<p class="mini" style="margin-top:12px">Descanso por exercício (muda dentro do treino, em "Incômodo, observação…"):</p><table class="tabela">${Object.entries(E.config.descansoEx).map(([id, v]) => `<tr><td>${esc(id)} · ${esc(p?.exercicios[id]?.nome || '')}</td><td>${v} s</td></tr>`).join('')}</table>` : ''}
      <div style="height:10px"></div><button class="btn-largo" id="b-config">Salvar configurações</button></div>
    <p class="mini">Vida Fitness ${VERSAO_APP} · dados guardados só neste celular.</p>`;
  ligar();

  $('#f-plano').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const novo = interpretarPlanilha(wb); novo.arquivo = f.name;
      const nS = new Set(novo.musc.map((r) => `${r.data}_${r.sessao}`)).size;
      if (E.plano && !confirm(`Substituir o plano atual?\n\nNovo: ${Object.keys(novo.exercicios).length} exercícios, ${nS} treinos de musculação, ${novo.corrida.length} corridas.\n\nSeus registros continuam.`)) { e.target.value = ''; return; }
      E.plano = novo; await salvar('plano');
      try { navigator.storage && navigator.storage.persist && await navigator.storage.persist(); } catch (x) { /* */ }
      toast(`Plano importado: ${nS} treinos, ${novo.corrida.length} corridas`, 3500);
      telaMais();
    } catch (err) { alert('Não consegui importar:\n\n' + err.message); e.target.value = ''; }
  });
  $('#b-backup').addEventListener('click', fazerBackup);
  $('#b-plano-remoto').addEventListener('click', () => PlanoRemoto.verificar({ manual: true }));
  const bdr = $('#b-drive'); bdr && bdr.addEventListener('click', async () => { await Drive.enviar({ interativo: true }); telaMais(); });
  $('#b-client').addEventListener('click', async () => {
    const v = $('#i-client').value.trim();
    if (v && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) { alert('Esse não parece um ID do cliente. Ele termina em .apps.googleusercontent.com'); return; }
    if (v !== E.drive.clientId) { E.drive.clientId = v; E.drive.pastaId = null; E.drive.arquivos = {}; E.drive.ultimoErro = null; Drive.esquecerToken(); Drive._cliente = null; }
    if (v && !E.drive.pendenteDesde) E.drive.pendenteDesde = new Date().toISOString();
    await Drive.gravarEstado(); toast(v ? 'ID salvo' : 'Backup no Drive desligado'); telaMais();
  });
  $('#b-vibra').addEventListener('click', () => { Timer.desbloquearSom(); const ok = vibrar(); Timer.alertarSom(); toast(ok ? 'Pedido de vibração enviado. Vibrou?' : 'Este navegador recusou a vibração', 3500); });
  $('#b-notif').addEventListener('click', async () => {
    if (!('Notification' in window)) { alert('Este navegador não tem notificações.'); return; }
    let p = Notification.permission;
    if (p === 'default') p = await Notification.requestPermission();
    if (p !== 'granted') { alert('Notificação bloqueada. Libere em: Configurações do Android → Apps → Vida Fitness (ou Chrome) → Notificações.'); telaMais(); return; }
    E.config.notificar = true; await salvar('config');
    const ok = await notificar('Teste do Vida Fitness', 'Assim vai avisar o fim do descanso.');
    toast(ok ? 'Notificação enviada' : 'Falhou ao enviar a notificação', 3000); telaMais();
  });
  $('#b-zerar').addEventListener('click', async () => {
    if (!confirm('Apagar TODAS as séries e corridas registradas? O plano continua. Não dá para desfazer.')) return;
    if (!confirm('Confirma mesmo? Faça um backup antes se tiver dados reais.')) return;
    E.regMusc = {}; E.sessoes = {}; E.regCorrida = {};
    await Promise.all(['regMusc', 'sessoes', 'regCorrida'].map(salvar));
    Timer.parar(); toast('Registros apagados'); telaMais();
  });
  $('#f-restaurar').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const b = JSON.parse(await f.text());
      if (b.app !== 'vida-fitness') throw new Error('Este arquivo não é um backup do Vida Fitness.');
      const nm = Object.keys(b.regMusc || {}).length; const nc = Object.keys(b.regCorrida || {}).length;
      if (!confirm(`Restaurar backup de ${new Date(b.exportadoEm).toLocaleString('pt-BR')}?\n\n${nm} séries e ${nc} corridas.\n\nIsso substitui tudo o que está no app agora.`)) { e.target.value = ''; return; }
      E.plano = b.plano || null; E.config = Object.assign(structuredClone(CONFIG_PADRAO), b.config || {});
      E.regMusc = b.regMusc || {}; E.sessoes = b.sessoes || {}; E.regCorrida = b.regCorrida || {}; E.peso = b.peso || {}; E.dieta = b.dieta || E.dieta;
      await Promise.all(['plano', 'config', 'regMusc', 'sessoes', 'regCorrida', 'peso', 'dieta'].map(salvar));
      toast('Backup restaurado'); telaMais();
    } catch (err) { alert('Não consegui restaurar:\n\n' + err.message); e.target.value = ''; }
  });
  $('#b-csv-m').addEventListener('click', () => baixar(`registro-musculacao-${hojeISO()}.csv`, csvMusculacao(), 'text/csv'));
  $('#b-garmin').addEventListener('click', () => ImportGarmin.escolher(null));
  $('#b-csv-c').addEventListener('click', () => baixar(`registro-corrida-${hojeISO()}.csv`, csvCorrida(), 'text/csv'));
  $('#b-config').addEventListener('click', async () => {
    $$('[data-inc]').forEach((i) => { const v = lerNum(i.value); if (v !== null && v >= 0) E.config.incrementos[i.dataset.inc] = v; });
    $$('[data-desc]').forEach((i) => { const v = lerNum(i.value); if (v !== null && v > 0) E.config.descanso[i.dataset.desc] = Math.round(v); });
    await salvar('config'); toast('Configurações salvas'); telaMais();
  });
}

async function baixar(nome, conteudo, tipo) {
  const blob = new Blob([conteudo], { type: tipo });
  const arquivo = new File([blob], nome, { type: tipo });
  try {
    if (navigator.canShare && navigator.canShare({ files: [arquivo] })) { await navigator.share({ files: [arquivo], title: nome }); return true; }
  } catch (e) { if (e.name === 'AbortError') return false; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}
function dadosBackup() {
  return { app: 'vida-fitness', versao: 1, versaoApp: VERSAO_APP, exportadoEm: new Date().toISOString(), plano: E.plano, config: E.config, regMusc: E.regMusc, sessoes: E.sessoes, regCorrida: E.regCorrida, peso: E.peso, dieta: E.dieta };
}
async function fazerBackup() {
  const b = dadosBackup();
  // .txt: o Android só deixa compartilhar (Drive, email) alguns tipos de arquivo; .json não está entre eles.
  const ok = await baixar(`vida-fitness-backup-${hojeISO()}.txt`, JSON.stringify(b), 'text/plain');
  if (ok) { E.ultimoBackup = new Date().toISOString(); await salvar('ultimoBackup'); toast('Backup gerado'); if (location.hash === '#mais') telaMais(); }
}

const csvCel = (v) => { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (linhas) => '﻿' + linhas.map((l) => l.map(csvCel).join(',')).join('\r\n');
function csvMusculacao() {
  const cab = ['Data', 'Semana', 'Sessão', 'ID', 'Exercício', 'Série nº', 'Tipo de série', 'Carga (kg)', 'Reps', 'Reps sobrando', 'Observação', 'Incômodo (0–10)'];
  const regs = Object.values(E.regMusc).sort((a, b) => (a.dataPlano + a.sessao).localeCompare(b.dataPlano + b.sessao) || a.ordem - b.ordem || a.n - b.n);
  const linhas = regs.map((r) => {
    const m = E.sessoes[r.sessao] || {}; const mx = m.ex?.[r.ordem] || {};
    const ex = E.plano?.exercicios[r.exFeito];
    const obs = [r.exFeito !== r.exPlano ? `Trocado de ${r.exPlano}` : '', mx.obs || ''].filter(Boolean).join(' · ');
    return [m.dataReal || r.dataPlano, r.semana, r.sessaoNome, r.exFeito, ex ? ex.nome : '', r.n, r.tipo === 'A' ? 'Ativação' : 'Trabalho', r.carga, r.reps, r.sobrando, obs, mx.incomodo ?? ''];
  });
  for (const [k, m] of Object.entries(E.sessoes)) {
    if (m.status !== 'pulada') continue;
    const s = sessaoPorChave(k);
    linhas.push([m.dataReal || k.split('_')[0], s ? s.semana : '', s ? s.sessao : k.split('_').slice(1).join('_'), '', '', '', 'Não feito', '', '', '', `TREINO NÃO FEITO — ${m.motivo || ''}`, '']);
  }
  linhas.sort((x, y) => String(x[0]).localeCompare(String(y[0])));
  return csv([cab, ...linhas]);
}
function csvCorrida() {
  const cab = ['Data', 'Semana', 'Tipo', 'Distância (km)', 'Tempo', 'Pace médio (/km)', 'FC média', 'FC máx', 'Teste da fala ok', 'Dor lateral joelho (0–10)', 'Observação', 'Cadência (ppm)', 'Subida (m)', 'Descida (m)', 'RPE', 'Paces por volta'];
  const regs = Object.values(E.regCorrida).sort((a, b) => a.dataPlano.localeCompare(b.dataPlano));
  return csv([cab, ...regs.map((r) => r.pulada
    ? [r.dataPlano, r.semana, r.tipo, '', '', '', '', '', '', '', `NÃO FEITA — ${r.motivo || ''}`]
    : [r.data, r.semana, r.tipo, r.dist, fmtTempo(r.tempo), r.pace, r.fcMed, r.fcMax, r.fala, r.dor, r.obs, r.cadencia ?? '', r.subida ?? '', r.descida ?? '', r.rpe ?? '', (r.voltas || []).map((v) => v.pace).join(' ')])]);
}

/* ---------- ligação geral ---------- */
function ligar() {
  $$('[data-ir]', app()).forEach((el) => el.addEventListener('click', () => ir(el.dataset.ir)));
}

async function iniciar() {
  try { await carregar(); } catch (e) { app().innerHTML = `<p>Erro ao abrir o banco de dados do app: ${esc(e.message)}</p>`; return; }
  $$('#nav button').forEach((b) => b.addEventListener('click', () => ir(b.dataset.tela)));
  $$('[data-timer]').forEach((b) => b.addEventListener('click', () => { const v = b.dataset.timer; if (v === 'pular') Timer.parar(); else Timer.ajustar(Number(v)); }));
  document.addEventListener('click', () => Timer.desbloquearSom(), { once: true });
  window.addEventListener('hashchange', rota);
  Timer.restaurar();
  rota();
  Drive.emSegundoPlano();
  PlanoRemoto.verificar();
  DietaRemota.verificar();
  window.addEventListener('online', () => Drive.emSegundoPlano());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { Drive.emSegundoPlano(); PlanoRemoto.verificar(); DietaRemota.verificar(); } });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      const avisar = (w) => { $('#atualizacao').classList.remove('oculto'); $('#btn-atualizar').onclick = () => w.postMessage('atualizar'); };
      if (reg.waiting && navigator.serviceWorker.controller) avisar(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) avisar(w); });
      });
      let recarregou = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recarregou) { recarregou = true; location.reload(); } });
    } catch (e) { /* sem service worker */ }
  }
}
iniciar();
