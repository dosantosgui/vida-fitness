/* Vida Fitness — leitura de atividades do Garmin (.fit ou .zip exportado do Garmin Connect).
   Tudo no celular, sem internet. Extrai só o resumo da corrida e as voltas (sem GPS). */
'use strict';

const Garmin = (() => {
  const FIT_EPOCH = 631065600; // 31/12/1989 00:00 UTC em segundos Unix

  /* ---------- zip (leitura pelo diretório central; suporta "stored" e "deflate") ---------- */
  async function lerZip(buf) {
    const dv = new DataView(buf); const u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Arquivo .zip inválido');
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const saida = [];
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Diretório do .zip inválido');
      const metodo = dv.getUint16(p + 10, true); const tamC = dv.getUint32(p + 20, true);
      const lNome = dv.getUint16(p + 28, true); const lExtra = dv.getUint16(p + 30, true); const lCom = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const nome = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + lNome));
      p += 46 + lNome + lExtra + lCom;
      if (!/\.fit$/i.test(nome)) continue;
      const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const dados = u8.slice(ini, ini + tamC);
      let bruto;
      if (metodo === 0) bruto = dados.buffer;
      else if (metodo === 8) bruto = await new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      else throw new Error('Compressão do .zip não suportada');
      saida.push({ nome: nome.split('/').pop(), buf: bruto });
    }
    return saida;
  }

  /* ---------- FIT ---------- */
  const TAM = { 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 7: 1, 8: 4, 9: 8, 10: 1, 11: 2, 12: 4, 13: 1, 14: 8, 15: 8, 16: 8 };
  const INVALIDO = { 0: 0xFF, 1: 0x7F, 2: 0xFF, 3: 0x7FFF, 4: 0xFFFF, 5: 0x7FFFFFFF, 6: 0xFFFFFFFF, 10: 0, 11: 0, 12: 0, 13: 0xFF };
  function lerValor(dv, p, bt, tam, le) {
    const t = bt & 0x1F;
    if (tam !== TAM[t]) return null; // listas e textos: ignorados
    let v;
    switch (t) {
      case 0: case 2: case 10: case 13: v = dv.getUint8(p); break;
      case 1: v = dv.getInt8(p); break;
      case 3: v = dv.getInt16(p, le); break;
      case 4: case 11: v = dv.getUint16(p, le); break;
      case 5: v = dv.getInt32(p, le); break;
      case 6: case 12: v = dv.getUint32(p, le); break;
      case 8: v = dv.getFloat32(p, le); return Number.isFinite(v) ? v : null;
      default: return null;
    }
    return v === INVALIDO[t] ? null : v;
  }
  // Devolve { session: [...], lap: [...] } com os campos numéricos por número.
  function lerFit(buf) {
    const dv = new DataView(buf);
    const hdr = dv.getUint8(0);
    if (buf.byteLength < 14 || String.fromCharCode(dv.getUint8(8), dv.getUint8(9), dv.getUint8(10), dv.getUint8(11)) !== '.FIT') throw new Error('Não é um arquivo .FIT');
    const fim = Math.min(buf.byteLength, hdr + dv.getUint32(4, true));
    const defs = {}; const out = { session: [], lap: [], file_id: [] };
    const QUERO = { 18: 'session', 19: 'lap', 0: 'file_id' };
    let p = hdr;
    while (p < fim) {
      const rh = dv.getUint8(p++);
      let local, ehDef = false, dev = false;
      if (rh & 0x80) local = (rh >> 5) & 0x3; else { local = rh & 0x0F; ehDef = !!(rh & 0x40); dev = !!(rh & 0x20); }
      if (ehDef) {
        const le = dv.getUint8(p + 1) === 0; const glob = dv.getUint16(p + 2, le); const nf = dv.getUint8(p + 4); p += 5;
        const campos = []; for (let i = 0; i < nf; i++) { campos.push([dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2)]); p += 3; }
        let devTam = 0;
        if (dev) { const nd = dv.getUint8(p++); for (let i = 0; i < nd; i++) { devTam += dv.getUint8(p + 1); p += 3; } }
        defs[local] = { le, glob, campos, devTam };
      } else {
        const d = defs[local]; if (!d) throw new Error('Arquivo .FIT corrompido');
        const tipo = QUERO[d.glob]; const reg = tipo ? {} : null;
        for (const [num, tam, bt] of d.campos) { if (reg) { const v = lerValor(dv, p, bt, tam, d.le); if (v !== null) reg[num] = v; } p += tam; }
        p += d.devTam;
        if (reg) out[tipo].push(reg);
      }
    }
    return out;
  }

  const paceDe = (seg, m) => (m > 0 && seg > 0 ? fmtSeg(seg / (m / 1000)) : null);
  const quando = (t) => new Date((t + FIT_EPOCH) * 1000);
  function resumir(f, nome) {
    const s = f.session[0]; if (!s) throw new Error('O arquivo não tem resumo da atividade');
    const esporte = s[5]; // 1 = corrida
    const inicio = quando(s[2] ?? s[253]);
    const dist = s[9] != null ? s[9] / 100 : null;
    const tempo = s[8] != null ? s[8] / 1000 : (s[7] != null ? s[7] / 1000 : null);
    const cad = s[18] != null ? Math.round((s[18] + (s[92] || 0) / 128) * 2) : null;
    const voltas = f.lap.map((l) => {
      const m = l[9] != null ? l[9] / 100 : 0; const t = l[8] != null ? l[8] / 1000 : 0;
      return { km: Math.round(m) / 1000, tempo: Math.round(t), pace: paceDe(t, m), fc: l[15] ?? null, fcMax: l[16] ?? null, subida: l[21] ?? null, descida: l[22] ?? null, cad: l[17] != null ? l[17] * 2 : null };
    }).filter((v) => v.km >= 0.05);
    return {
      fonte: 'garmin', arquivo: nome, esporte: esporte === 1 ? 'corrida' : `esporte ${esporte}`,
      inicio: inicio.toISOString(), data: isoDe(inicio),
      dist: dist != null ? Math.round(dist) / 1000 : null, tempo: tempo != null ? Math.round(tempo) : null,
      pace: paceDe(tempo, dist), fcMed: s[16] ?? null, fcMax: s[17] ?? null, cadencia: cad,
      subida: s[22] ?? null, descida: s[23] ?? null, calorias: s[11] ?? null,
      rpe: s[193] != null ? Math.round(s[193] / 10) : null, sensacao: s[192] ?? null,
      efeitoTreino: s[24] != null ? s[24] / 10 : null, temperatura: s[57] ?? null, voltas
    };
  }

  // Aceita File (.zip ou .fit). Devolve lista de resumos (um por atividade).
  async function ler(file) {
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf, 0, 4);
    const ehZip = u8[0] === 0x50 && u8[1] === 0x4B;
    const fits = ehZip ? await lerZip(buf) : [{ nome: file.name, buf }];
    if (!fits.length) throw new Error('O .zip não tem arquivo .fit');
    return fits.map((x) => resumir(lerFit(x.buf), x.nome));
  }
  return { ler, lerFit, resumir };
})();
