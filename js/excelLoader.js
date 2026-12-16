/* Carregador de XLSX com Web Worker + fallback automático para file:// */
window.ExcelLoader = (function () {
  const DEFAULT_XLSX_PATH = 'dados/BASE DIAS DE ESTOQUE.xlsx';

  function parseBufferWithWorker(buffer, onProgress) {
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker('js/excelWorker.js');
      } catch (err) {
        reject(new Error('WORKER_UNAVAILABLE'));
        return;
      }

      worker.onmessage = function (e) {
        const data = e.data;
        if (data.type === 'progress') {
          onProgress(data.pct, data.msg);
        } else if (data.type === 'done') {
          worker.terminate();
          resolve(data.result);
        } else if (data.type === 'error') {
          worker.terminate();
          reject(new Error(data.message));
        }
      };

      worker.onerror = function (err) {
        worker.terminate();
        reject(new Error(err.message || 'Erro no Web Worker'));
      };

      worker.postMessage({ buffer }, [buffer]);
    });
  }

  // Fallback síncrono/assíncrono caso aberto diretamente via file:// onde Worker é bloqueado
  async function parseBufferMainThread(buffer, onProgress) {
    onProgress(15, 'Lendo planilha (modo compatibilidade)...');
    await new Promise(r => setTimeout(r, 30));

    const wb = XLSX.read(buffer, { type: 'array', raw: true });
    const normHeader = h => String(h == null ? '' : h).trim().replace(/\s+/g, ' ').toUpperCase();
    const normStr = (v, fb = 'NÃO INFORMADO') => (v == null || String(v).trim() === '' ? fb : String(v).trim());
    const normCode = v => (v == null ? '' : typeof v === 'number' ? String(Math.trunc(v)) : String(v).trim());
    const toNum = v => {
      if (v == null || v === '') return 0;
      if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
      let s = String(v).trim();
      if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
      else if (s.includes(',')) s = s.replace(',', '.');
      const n = parseFloat(s);
      return Number.isFinite(n) ? n : 0;
    };
    const parseMonth = v => {
      if (v == null || v === '') return null;
      if (typeof v === 'number') {
        const d = new Date(Math.round((v - 25569) * 86400 * 1000));
        if (!isNaN(d.getTime())) return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      }
      const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      return m ? `${m[3]}-${m[2].padStart(2, '0')}` : null;
    };
    const buildMap = hdrs => {
      const m = {};
      hdrs.forEach((h, i) => { m[normHeader(h)] = i; });
      return m;
    };

    const arvMap = new Map();
    const arvRows = XLSX.utils.sheet_to_json(wb.Sheets['ARVORE'], { header: 1, raw: true, defval: null });
    if (arvRows.length > 1) {
      const c = buildMap(arvRows[0]);
      for (let r = 1; r < arvRows.length; r++) {
        const row = arvRows[r];
        if (!row) continue;
        const cod = normCode(row[c['SEQ PROD']]);
        if (!cod) continue;
        arvMap.set(cod, {
          desc: normStr(row[c['DESC']], ''),
          emb: normStr(row[c['EMBALAGEM']], '-'),
          divisao: normStr(row[c['DIVISAO']], 'SEM DIVISÃO'),
          categoria: normStr(row[c['CATEGORIA']], 'SEM CATEGORIA'),
          grupo: normStr(row[c['GRUPO']], 'SEM GRUPO'),
          subgrupo: normStr(row[c['SUBGRUPO']], 'SEM SUBGRUPO'),
          subgrupo1: normStr(row[c['SUBGRUPO 1']], 'SEM SUBGRUPO 1'),
          subgrupo2: normStr(row[c['SUBGRUPO 2']], 'SEM SUBGRUPO 2'),
          embCompra: normStr(row[c['EMBALAGEM DE COMPRA']], '-'),
          embTransf: normStr(row[c['EMBALAGEM DE TRANFERENCIA']], '-')
        });
      }
    }

    onProgress(45, 'Processando estoques...');
    await new Promise(r => setTimeout(r, 20));
    const recordMap = new Map();
    const monthsSet = new Set();
    const getRec = (origem, empresa, cod, prodFb, embFb) => {
      const key = `${origem}|${empresa}|${cod}`;
      let rec = recordMap.get(key);
      if (!rec) {
        const arv = arvMap.get(cod);
        rec = {
          origem, empresa, codProd: cod,
          produto: normStr(prodFb || (arv ? arv.desc : ''), `PRODUTO ${cod}`),
          emb: normStr(embFb || (arv ? arv.emb : ''), '-'),
          divisao: arv ? arv.divisao : 'SEM CLASSIFICAÇÃO',
          categoria: arv ? arv.categoria : 'SEM CLASSIFICAÇÃO',
          grupo: arv ? arv.grupo : 'SEM CLASSIFICAÇÃO',
          subgrupo: arv ? arv.subgrupo : 'SEM CLASSIFICAÇÃO',
          subgrupo1: arv ? arv.subgrupo1 : 'SEM CLASSIFICAÇÃO',
          subgrupo2: arv ? arv.subgrupo2 : 'SEM CLASSIFICAÇÃO',
          embCompra: arv ? arv.embCompra : '-',
          embTransf: arv ? arv.embTransf : '-',
          qtdEstoque: 0, qtdDisp: 0, precoVda: 0, ctoBruto: 0,
          qtdPend: 0, diasUltEntrada: 0, diasSemVenda: 0, salesByMonth: {}
        };
        recordMap.set(key, rec);
      }
      return rec;
    };

    const loadStock = (name, origem, pendCol) => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
      if (rows.length <= 1) return;
      const c = buildMap(rows[0]);
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row) continue;
        const emp = normStr(row[c['EMPRESA']], '');
        const cod = normCode(row[c['CÓDIGO PRODUTO']]);
        if (!emp || !cod) continue;
        const rec = getRec(origem, emp, cod, row[c['PRODUTO']], row[c['EMBALAGEM UNITÁRIA']]);
        rec.qtdEstoque += toNum(row[c['QUANTIDADE EM ESTOQUE']]);
        rec.qtdDisp += toNum(row[c['QUANTIDADE DISPONÍVEL']]);
        rec.precoVda = toNum(row[c['PREÇO VDA UNITÁRIO']]) || rec.precoVda;
        rec.ctoBruto = toNum(row[c['CTO BRUTO UNITÁRIO']]) || rec.ctoBruto;
        rec.qtdPend += toNum(row[c[normHeader(pendCol)]]);
        rec.diasUltEntrada = Math.max(rec.diasUltEntrada, toNum(row[c['DIAS ULT. ENTRADA']]));
        rec.diasSemVenda = Math.max(rec.diasSemVenda, toNum(row[c['QUANTIDADE DIAS SEM VENDAS']]));
      }
    };

    loadStock('ESTOQ LOJA', 'LOJA', 'Qtd. Pend. Ped.Compra');
    loadStock('ESTOQ CDBR', 'CDBR', 'Qtd. Pend. Ped. Exped.');

    onProgress(75, 'Processando saídas...');
    await new Promise(r => setTimeout(r, 20));
    const sCd = XLSX.utils.sheet_to_json(wb.Sheets['SAIDA CDBR'], { header: 1, raw: true, defval: null });
    if (sCd.length > 1) {
      const c = buildMap(sCd[0]);
      for (let r = 1; r < sCd.length; r++) {
        const row = sCd[r];
        if (!row) continue;
        const emp = normStr(row[c['EMPRESA']], '');
        const cod = normCode(row[c['CÓDIGO PRODUTO']]);
        const mes = parseMonth(row[c['DATA']]);
        if (!emp || !cod || !mes) continue;
        monthsSet.add(mes);
        const rec = getRec('CDBR', emp, cod, row[c['PRODUTO']], row[c['EMBALAGEM UNITÁRIA']]);
        if (!rec.salesByMonth[mes]) rec.salesByMonth[mes] = [0, 0];
        rec.salesByMonth[mes][0] += toNum(row[c['QUANTIDADE']]);
        rec.salesByMonth[mes][1] += toNum(row[c['VALOR TOTAL']]);
      }
    }

    const sLj = XLSX.utils.sheet_to_json(wb.Sheets['SAIDA LOJA'], { header: 1, raw: true, defval: null });
    if (sLj.length > 1) {
      const c = buildMap(sLj[0]);
      for (let r = 1; r < sLj.length; r++) {
        const row = sLj[r];
        if (!row) continue;
        const emp = normStr(row[c['LOJA']], '');
        const cod = normCode(row[c['CODIGO C5']]);
        const mes = parseMonth(row[c['MÊS']]);
        if (!emp || !cod || !mes) continue;
        monthsSet.add(mes);
        const rec = getRec('LOJA', emp, cod, row[c['PRODUTO']], row[c['UNID']]);
        if (!rec.salesByMonth[mes]) rec.salesByMonth[mes] = [0, 0];
        rec.salesByMonth[mes][0] += toNum(row[c['QTD']]);
        rec.salesByMonth[mes][1] += toNum(row[c['TOTAL R$']]);
      }
    }

    onProgress(98, 'Concluído!');
    const records = Array.from(recordMap.values());
    return {
      records,
      months: Array.from(monthsSet).sort(),
      stats: { totalRecords: records.length, arvoreCount: arvMap.size }
    };
  }

  async function processArrayBuffer(buffer, onProgress) {
    try {
      return await parseBufferWithWorker(buffer, onProgress);
    } catch (err) {
      if (err.message === 'WORKER_UNAVAILABLE') {
        return await parseBufferMainThread(buffer, onProgress);
      }
      throw err;
    }
  }

  async function loadDefaultFile(onProgress) {
    onProgress(5, 'Baixando BASE DIAS DE ESTOQUE.xlsx...');
    const response = await fetch(DEFAULT_XLSX_PATH);
    if (!response.ok) {
      throw new Error(`Não foi possível carregar "${DEFAULT_XLSX_PATH}" (HTTP ${response.status}).`);
    }
    const buffer = await response.arrayBuffer();
    return await processArrayBuffer(buffer, onProgress);
  }

  async function loadFromFileObject(file, onProgress) {
    onProgress(5, `Lendo ${file.name}...`);
    const buffer = await file.arrayBuffer();
    return await processArrayBuffer(buffer, onProgress);
  }

  return {
    loadDefaultFile,
    loadFromFileObject
  };
})();
