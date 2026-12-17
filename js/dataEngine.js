/* Motor de Cálculo de Dias de Estoque e Filtros Dinâmicos Cruzados */
window.DataEngine = (function () {
  let rawRecords = [];
  let availableMonths = [];

  const MONTH_NAMES = {
    '01': 'Jan', '02': 'Fev', '03': 'Mar', '04': 'Abr',
    '05': 'Mai', '06': 'Jun', '07': 'Jul', '08': 'Ago',
    '09': 'Set', '10': 'Out', '11': 'Nov', '12': 'Dez'
  };

  function daysInMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }

  function formatMonthLabel(ym) {
    const [y, m] = ym.split('-');
    return `${MONTH_NAMES[m] || m}/${y}`;
  }

  function setDataset(dataset) {
    rawRecords = dataset.records || [];
    availableMonths = dataset.months || [];
  }

  function getMonths() {
    return availableMonths;
  }

  function getPeriodDays(selectedMonth) {
    if (!selectedMonth || selectedMonth === 'ALL') {
      if (availableMonths.length === 0) return 30;
      return availableMonths.reduce((sum, ym) => sum + daysInMonth(ym), 0);
    }
    return daysInMonth(selectedMonth);
  }

  function computeRecordMetrics(rec, selectedMonth, periodDays) {
    let qtdSaida = 0;
    let valorSaida = 0;
    if (!selectedMonth || selectedMonth === 'ALL') {
      for (const m in rec.salesByMonth) {
        qtdSaida += rec.salesByMonth[m][0];
        valorSaida += rec.salesByMonth[m][1];
      }
    } else if (rec.salesByMonth[selectedMonth]) {
      qtdSaida = rec.salesByMonth[selectedMonth][0];
      valorSaida = rec.salesByMonth[selectedMonth][1];
    }

    const vdmQtd = periodDays > 0 ? qtdSaida / periodDays : 0;
    const valorEstoqueCusto = rec.qtdEstoque * rec.ctoBruto;
    const valorEstoqueDispCusto = rec.qtdDisp * rec.ctoBruto;
    const valorEstoqueVenda = rec.qtdEstoque * rec.precoVda;
    const cmvSaida = qtdSaida * rec.ctoBruto;
    const vdmCusto = periodDays > 0 ? cmvSaida / periodDays : 0;

    let diasEstoque = 0;
    let diasDisp = 0;
    if (vdmQtd > 0) {
      diasEstoque = rec.qtdEstoque > 0 ? rec.qtdEstoque / vdmQtd : 0;
      diasDisp = rec.qtdDisp > 0 ? rec.qtdDisp / vdmQtd : 0;
    } else {
      diasEstoque = rec.qtdEstoque > 0 ? Infinity : 0;
      diasDisp = rec.qtdDisp > 0 ? Infinity : 0;
    }

    let status = 'IDEAL';
    if (rec.qtdEstoque <= 0) {
      status = 'RUPTURA';
    } else if (vdmQtd <= 0) {
      status = 'SEM_GIRO';
    } else if (diasEstoque <= 7) {
      status = 'CRITICO';
    } else if (diasEstoque <= 30) {
      status = 'IDEAL';
    } else {
      status = 'EXCESSO';
    }

    return {
      ...rec,
      qtdSaida,
      valorSaida,
      cmvSaida,
      vdmQtd,
      vdmCusto,
      valorEstoqueCusto,
      valorEstoqueDispCusto,
      valorEstoqueVenda,
      diasEstoque,
      diasDisp,
      status
    };
  }

  function matchesFilters(item, filters, excludeKey) {
    if (excludeKey !== 'origem' && filters.origem !== 'ALL' && item.origem !== filters.origem) return false;
    if (excludeKey !== 'empresa' && filters.empresa !== 'ALL' && item.empresa !== filters.empresa) return false;
    if (excludeKey !== 'divisao' && filters.divisao !== 'ALL' && item.divisao !== filters.divisao) return false;
    if (excludeKey !== 'categoria' && filters.categoria !== 'ALL' && item.categoria !== filters.categoria) return false;
    if (excludeKey !== 'grupo' && filters.grupo !== 'ALL' && item.grupo !== filters.grupo) return false;
    if (excludeKey !== 'subgrupo' && filters.subgrupo !== 'ALL' && item.subgrupo !== filters.subgrupo) return false;
    if (excludeKey !== 'subgrupo1' && filters.subgrupo1 !== 'ALL' && item.subgrupo1 !== filters.subgrupo1) return false;
    if (excludeKey !== 'subgrupo2' && filters.subgrupo2 !== 'ALL' && item.subgrupo2 !== filters.subgrupo2) return false;
    if (excludeKey !== 'status' && filters.status !== 'ALL' && item.status !== filters.status) return false;

    if (filters.search && filters.search.trim() !== '') {
      const q = filters.search.trim().toLowerCase();
      const matchCode = item.codProd.toLowerCase().includes(q);
      const matchName = item.produto.toLowerCase().includes(q);
      if (!matchCode && !matchName) return false;
    }
    return true;
  }

  function query(filters) {
    const periodDays = getPeriodDays(filters.mes);
    const enriched = new Array(rawRecords.length);
    for (let i = 0; i < rawRecords.length; i++) {
      enriched[i] = computeRecordMetrics(rawRecords[i], filters.mes, periodDays);
    }

    const filtered = enriched.filter(item => matchesFilters(item, filters, null));

    // Opções dinâmicas cruzadas (cada filtro considera todos os outros filtros ativos)
    const filterKeys = ['origem', 'empresa', 'divisao', 'categoria', 'grupo', 'subgrupo', 'subgrupo1', 'subgrupo2'];
    const options = {};
    for (const k of filterKeys) {
      const set = new Set();
      for (let i = 0; i < enriched.length; i++) {
        if (matchesFilters(enriched[i], filters, k)) {
          set.add(enriched[i][k]);
        }
      }
      options[k] = Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }

    return {
      rows: filtered,
      options,
      periodDays
    };
  }

  function aggregateMetrics(rows, periodDays) {
    let qtdEstoque = 0;
    let qtdDisp = 0;
    let valorEstoqueCusto = 0;
    let valorEstoqueVenda = 0;
    let qtdSaida = 0;
    let valorSaida = 0;
    let cmvSaida = 0;
    let qtdPend = 0;
    const skusRupturaSet = new Set();
    const skusCriticoSet = new Set();
    const skusIdealSet = new Set();
    const skusExcessoSet = new Set();
    const skusSemGiroSet = new Set();
    const distinctSkusSet = new Set();
    let somaDiasSemVenda = 0;
    let countDiasSemVenda = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      qtdEstoque += r.qtdEstoque;
      qtdDisp += r.qtdDisp;
      valorEstoqueCusto += r.valorEstoqueCusto;
      valorEstoqueVenda += r.valorEstoqueVenda;
      qtdSaida += r.qtdSaida;
      valorSaida += r.valorSaida;
      cmvSaida += r.cmvSaida;
      qtdPend += r.qtdPend;

      const skuKey = r.codProd || `${r.produto}`;
      if (skuKey) distinctSkusSet.add(skuKey);

      if (r.status === 'RUPTURA' && skuKey) skusRupturaSet.add(skuKey);
      else if (r.status === 'CRITICO' && skuKey) skusCriticoSet.add(skuKey);
      else if (r.status === 'IDEAL' && skuKey) skusIdealSet.add(skuKey);
      else if (r.status === 'EXCESSO' && skuKey) skusExcessoSet.add(skuKey);
      else if (r.status === 'SEM_GIRO' && skuKey) skusSemGiroSet.add(skuKey);

      if (r.diasSemVenda > 0) {
        somaDiasSemVenda += r.diasSemVenda;
        countDiasSemVenda++;
      }
    }

    const vdmQtd = periodDays > 0 ? qtdSaida / periodDays : 0;
    const vdmCusto = periodDays > 0 ? cmvSaida / periodDays : 0;

    // Dias de Estoque = Qtd Estoque / Venda por Dia (Qtd)
    let diasCobertura = 0;
    if (vdmQtd > 0) {
      diasCobertura = qtdEstoque > 0 ? qtdEstoque / vdmQtd : 0;
    } else {
      diasCobertura = qtdEstoque > 0 ? Infinity : 0;
    }

    let diasCoberturaDisp = 0;
    if (vdmQtd > 0) {
      diasCoberturaDisp = qtdDisp > 0 ? qtdDisp / vdmQtd : 0;
    } else {
      diasCoberturaDisp = qtdDisp > 0 ? Infinity : 0;
    }

    return {
      count: rows.length,
      distinctSkus: distinctSkusSet.size,
      qtdEstoque,
      qtdDisp,
      valorEstoqueCusto,
      valorEstoqueVenda,
      qtdSaida,
      valorSaida,
      cmvSaida,
      vdmQtd,
      vdmCusto,
      diasCobertura,
      diasCoberturaDisp,
      qtdPend,
      skusRuptura: skusRupturaSet.size,
      skusCritico: skusCriticoSet.size,
      skusIdeal: skusIdealSet.size,
      skusExcesso: skusExcessoSet.size,
      skusSemGiro: skusSemGiroSet.size,
      mediaDiasSemVenda: countDiasSemVenda > 0 ? somaDiasSemVenda / countDiasSemVenda : 0
    };
  }

  // Formatadores PT-BR
  const fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const fmtDec = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmtCur = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  const fmtCurDec = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function formatNumber(n, dec = 0) {
    if (!Number.isFinite(n)) return '-';
    return dec === 0 ? fmtInt.format(n) : fmtDec.format(n);
  }

  function formatCurrency(n, compact = false) {
    if (!Number.isFinite(n)) return 'R$ 0';
    if (compact) {
      const abs = Math.abs(n);
      if (abs >= 1e6) return `R$ ${(n / 1e6).toFixed(2).replace('.', ',')}M`;
      if (abs >= 1e3) return `R$ ${(n / 1e3).toFixed(1).replace('.', ',')}k`;
    }
    return fmtCur.format(n);
  }

  function formatCurrencyFull(n) {
    return Number.isFinite(n) ? fmtCurDec.format(n) : 'R$ 0,00';
  }

  function formatDays(d) {
    if (d === Infinity) return 'Sem Giro';
    if (!Number.isFinite(d) || d <= 0) return '0,0 d';
    if (d > 999) return '999+ d';
    return `${fmtDec.format(d)} d`;
  }

  function getCoverageBadge(dias, qtdEstoque, vdmQtd) {
    if (qtdEstoque <= 0) return '<span class="badge badge-ruptura">Ruptura</span>';
    if (dias === Infinity || vdmQtd <= 0) return '<span class="badge badge-semgiro">Sem Giro</span>';
    if (dias <= 7) return `<span class="badge badge-critico">${formatDays(dias)} · Crítico</span>`;
    if (dias <= 30) return `<span class="badge badge-ideal">${formatDays(dias)} · Ideal</span>`;
    return `<span class="badge badge-excesso">${formatDays(dias)} · Excesso</span>`;
  }

  return {
    setDataset,
    getMonths,
    formatMonthLabel,
    query,
    aggregateMetrics,
    formatNumber,
    formatCurrency,
    formatCurrencyFull,
    formatDays,
    getCoverageBadge
  };
})();
