/* Web Worker para leitura e processamento da planilha BASE DIAS DE ESTOQUE.xlsx */
importScripts('vendor/xlsx.full.min.js');

function normHeader(h) {
  return String(h == null ? '' : h).trim().replace(/\s+/g, ' ').toUpperCase();
}

function normStr(v, fallback = 'NÃO INFORMADO') {
  if (v == null) return fallback;
  const s = String(v).trim();
  return s === '' ? fallback : s;
}

function normCode(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(Math.trunc(v));
  return String(v).trim();
}

function toNum(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function parseExcelMonth(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    // Excel serial date -> UTC date
    const utcMs = Math.round((v - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      return `${y}-${m}`;
    }
  }
  if (v instanceof Date && !isNaN(v.getTime())) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  const s = String(v).trim();
  // dd/mm/yyyy
  const mFull = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mFull) {
    return `${mFull[3]}-${mFull[2].padStart(2, '0')}`;
  }
  // yyyy-mm-dd
  const mIso = s.match(/^(\d{4})-(\d{2})/);
  if (mIso) {
    return `${mIso[1]}-${mIso[2]}`;
  }
  return null;
}

function buildColMap(headers) {
  const map = {};
  headers.forEach((h, idx) => {
    map[normHeader(h)] = idx;
  });
  return map;
}

function processWorkbookBuffer(arrayBuffer, progressCb) {
  progressCb(12, 'Lendo estrutura do arquivo XLSX...');
  const wb = XLSX.read(arrayBuffer, { type: 'array', raw: true });

  const requiredSheets = ['ARVORE', 'ESTOQ LOJA', 'ESTOQ CDBR', 'SAIDA CDBR', 'SAIDA LOJA'];
  for (const name of requiredSheets) {
    if (!wb.Sheets[name]) {
      throw new Error(`Aba obrigatória "${name}" não encontrada na planilha.`);
    }
  }

  // 1. ARVORE
  progressCb(28, 'Processando hierarquia de produtos (ARVORE)...');
  const arvoreRows = XLSX.utils.sheet_to_json(wb.Sheets['ARVORE'], { header: 1, raw: true, defval: null });
  const arvMap = new Map();
  if (arvoreRows.length > 1) {
    const c = buildColMap(arvoreRows[0]);
    const iProd = c['SEQ PROD'];
    const iDesc = c['DESC'];
    const iEmb = c['EMBALAGEM'];
    const iDiv = c['DIVISAO'];
    const iCat = c['CATEGORIA'];
    const iGrp = c['GRUPO'];
    const iSub = c['SUBGRUPO'];
    const iSub1 = c['SUBGRUPO 1'];
    const iSub2 = c['SUBGRUPO 2'];
    const iEmbComp = c['EMBALAGEM DE COMPRA'];
    const iEmbTrans = c['EMBALAGEM DE TRANFERENCIA'];

    for (let r = 1; r < arvoreRows.length; r++) {
      const row = arvoreRows[r];
      if (!row) continue;
      const cod = normCode(row[iProd]);
      if (!cod) continue;
      arvMap.set(cod, {
        desc: normStr(row[iDesc], ''),
        emb: normStr(row[iEmb], '-'),
        divisao: normStr(row[iDiv], 'SEM DIVISÃO'),
        categoria: normStr(row[iCat], 'SEM CATEGORIA'),
        grupo: normStr(row[iGrp], 'SEM GRUPO'),
        subgrupo: normStr(row[iSub], 'SEM SUBGRUPO'),
        subgrupo1: normStr(row[iSub1], 'SEM SUBGRUPO 1'),
        subgrupo2: normStr(row[iSub2], 'SEM SUBGRUPO 2'),
        embCompra: normStr(row[iEmbComp], '-'),
        embTransf: normStr(row[iEmbTrans], '-')
      });
    }
  }

  // Unified map: key = `${origem}|${empresa}|${codProd}`
  const recordMap = new Map();
  const monthsSet = new Set();

  function getOrCreateRecord(origem, empresa, codProd, produtoFallback, embFallback) {
    const key = `${origem}|${empresa}|${codProd}`;
    let rec = recordMap.get(key);
    if (!rec) {
      const arv = arvMap.get(codProd);
      rec = {
        origem,
        empresa,
        codProd,
        produto: normStr(produtoFallback || (arv ? arv.desc : ''), `PRODUTO ${codProd}`),
        emb: normStr(embFallback || (arv ? arv.emb : ''), '-'),
        divisao: arv ? arv.divisao : 'SEM CLASSIFICAÇÃO',
        categoria: arv ? arv.categoria : 'SEM CLASSIFICAÇÃO',
        grupo: arv ? arv.grupo : 'SEM CLASSIFICAÇÃO',
        subgrupo: arv ? arv.subgrupo : 'SEM CLASSIFICAÇÃO',
        subgrupo1: arv ? arv.subgrupo1 : 'SEM CLASSIFICAÇÃO',
        subgrupo2: arv ? arv.subgrupo2 : 'SEM CLASSIFICAÇÃO',
        embCompra: arv ? arv.embCompra : '-',
        embTransf: arv ? arv.embTransf : '-',
        qtdEstoque: 0,
        qtdDisp: 0,
        precoVda: 0,
        ctoBruto: 0,
        qtdPend: 0,
        diasUltEntrada: 0,
        diasSemVenda: 0,
        salesByMonth: {} // { '2026-10': [qtd, valor] }
      };
      recordMap.set(key, rec);
    }
    return rec;
  }

  function processStockSheet(sheetName, origem, pendColName) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: null });
    if (rows.length <= 1) return;
    const c = buildColMap(rows[0]);
    const iEmp = c['EMPRESA'];
    const iProdName = c['PRODUTO'];
    const iCod = c['CÓDIGO PRODUTO'];
    const iEmb = c['EMBALAGEM UNITÁRIA'];
    const iQtdEst = c['QUANTIDADE EM ESTOQUE'];
    const iQtdDisp = c['QUANTIDADE DISPONÍVEL'];
    const iPreco = c['PREÇO VDA UNITÁRIO'];
    const iCto = c['CTO BRUTO UNITÁRIO'];
    const iPend = c[normHeader(pendColName)];
    const iUltEnt = c['DIAS ULT. ENTRADA'];
    const iSemVda = c['QUANTIDADE DIAS SEM VENDAS'];

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const empresa = normStr(row[iEmp], '');
      const cod = normCode(row[iCod]);
      if (!empresa || !cod) continue;

      const rec = getOrCreateRecord(origem, empresa, cod, row[iProdName], row[iEmb]);
      rec.qtdEstoque += toNum(row[iQtdEst]);
      rec.qtdDisp += toNum(row[iQtdDisp]);
      rec.precoVda = toNum(row[iPreco]) || rec.precoVda;
      rec.ctoBruto = toNum(row[iCto]) || rec.ctoBruto;
      rec.qtdPend += toNum(row[iPend]);
      rec.diasUltEntrada = Math.max(rec.diasUltEntrada, toNum(row[iUltEnt]));
      rec.diasSemVenda = Math.max(rec.diasSemVenda, toNum(row[iSemVda]));
    }
  }

  // 2. ESTOQ LOJA & ESTOQ CDBR
  progressCb(45, 'Processando estoque das Lojas (ESTOQ LOJA)...');
  processStockSheet('ESTOQ LOJA', 'LOJA', 'Qtd. Pend. Ped.Compra');

  progressCb(58, 'Processando estoque do CD BR (ESTOQ CDBR)...');
  processStockSheet('ESTOQ CDBR', 'CDBR', 'Qtd. Pend. Ped. Exped.');

  // 3. SAIDA CDBR
  progressCb(70, 'Processando saídas do CD BR (SAIDA CDBR)...');
  const saidaCdbrRows = XLSX.utils.sheet_to_json(wb.Sheets['SAIDA CDBR'], { header: 1, raw: true, defval: null });
  if (saidaCdbrRows.length > 1) {
    const c = buildColMap(saidaCdbrRows[0]);
    const iCod = c['CÓDIGO PRODUTO'];
    const iProd = c['PRODUTO'];
    const iEmb = c['EMBALAGEM UNITÁRIA'];
    const iQtd = c['QUANTIDADE'];
    const iVal = c['VALOR TOTAL'];
    const iData = c['DATA'];
    const iEmp = c['EMPRESA'];

    for (let r = 1; r < saidaCdbrRows.length; r++) {
      const row = saidaCdbrRows[r];
      if (!row) continue;
      const empresa = normStr(row[iEmp], '');
      const cod = normCode(row[iCod]);
      const month = parseExcelMonth(row[iData]);
      if (!empresa || !cod || !month) continue;
      monthsSet.add(month);

      const rec = getOrCreateRecord('CDBR', empresa, cod, row[iProd], row[iEmb]);
      if (!rec.salesByMonth[month]) rec.salesByMonth[month] = [0, 0];
      rec.salesByMonth[month][0] += toNum(row[iQtd]);
      rec.salesByMonth[month][1] += toNum(row[iVal]);
    }
  }

  // 4. SAIDA LOJA
  progressCb(84, 'Processando saídas das Lojas (SAIDA LOJA)...');
  const saidaLojaRows = XLSX.utils.sheet_to_json(wb.Sheets['SAIDA LOJA'], { header: 1, raw: true, defval: null });
  if (saidaLojaRows.length > 1) {
    const c = buildColMap(saidaLojaRows[0]);
    const iCod = c['CODIGO C5'];
    const iProd = c['PRODUTO'];
    const iEmb = c['UNID'];
    const iQtd = c['QTD'];
    const iVal = c['TOTAL R$'];
    const iLoja = c['LOJA'];
    const iMes = c['MÊS'];

    for (let r = 1; r < saidaLojaRows.length; r++) {
      const row = saidaLojaRows[r];
      if (!row) continue;
      const empresa = normStr(row[iLoja], '');
      const cod = normCode(row[iCod]);
      const month = parseExcelMonth(row[iMes]);
      if (!empresa || !cod || !month) continue;
      monthsSet.add(month);

      const rec = getOrCreateRecord('LOJA', empresa, cod, row[iProd], row[iEmb]);
      if (!rec.salesByMonth[month]) rec.salesByMonth[month] = [0, 0];
      rec.salesByMonth[month][0] += toNum(row[iQtd]);
      rec.salesByMonth[month][1] += toNum(row[iVal]);
    }
  }

  progressCb(96, 'Finalizando indexação dos dados...');
  const records = Array.from(recordMap.values());
  const months = Array.from(monthsSet).sort();

  return {
    records,
    months,
    stats: {
      totalRecords: records.length,
      arvoreCount: arvMap.size
    }
  };
}

self.onmessage = function (e) {
  try {
    const result = processWorkbookBuffer(e.data.buffer, (pct, msg) => {
      self.postMessage({ type: 'progress', pct, msg });
    });
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message || String(err) });
  }
};
