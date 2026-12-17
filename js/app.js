/* Controlador Principal da Aplicação */
(function () {
  const state = {
    view: 'gerencial',
    filters: {
      mes: 'ALL',
      origem: 'ALL',
      empresa: 'ALL',
      divisao: 'ALL',
      categoria: 'ALL',
      grupo: 'ALL',
      subgrupo: 'ALL',
      subgrupo1: 'ALL',
      subgrupo2: 'ALL',
      status: 'ALL',
      search: ''
    },
    lastResult: null
  };

  const VIEW_META = {
    gerencial: {
      title: 'Visão Gerencial',
      badge: 'Resumo Executivo · Lojas & CDBR',
      chart1Title: 'Dias de Estoque por Loja e CDBR',
      chart1Sub: 'Cobertura: Qtd Estoque / Venda por Dia (azul = lojas, ciano = CDBR, amarelo = >30d, vermelho = ≤7d)',
      chart2Title: 'Top 8 Categorias por Valor em Estoque (Custo)',
      chart2Sub: 'Capital imobilizado em estoque nas categorias filtradas'
    },
    comprador: {
      title: 'Visão Comprador',
      badge: 'Reposição · Ruptura & Excesso',
      chart1Title: 'Saúde do Estoque (Distribuição de SKUs)',
      chart1Sub: 'Proporção de itens por faixa de cobertura em dias',
      chart2Title: 'Top 10 Grupos com Pedido Pendente',
      chart2Sub: 'Quantidade pendente de compra (Lojas) ou expedição (CDBR)'
    },
    analitico: {
      title: 'Visão Analítico',
      badge: 'Detalhamento · Estoque × Saída',
      chart1Title: 'Comparativo Lojas vs CDBR',
      chart1Sub: 'Valor de estoque (custo) comparado ao valor de saída no período',
      chart2Title: 'Top 10 Categorias com Maior Cobertura (Dias)',
      chart2Sub: 'Categorias com maior tempo de estoque para atenção analítica'
    }
  };

  // Elementos DOM
  const loadingOverlay = document.getElementById('loadingOverlay');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const fileFallbackBox = document.getElementById('fileFallbackBox');
  const fileInput = document.getElementById('xlsxFileInput');
  const dropzone = document.getElementById('xlsxDropzone');
  const statusDot = document.getElementById('dataStatusDot');
  const statusLabel = document.getElementById('dataStatusLabel');

  function setProgress(pct, msg) {
    progressFill.style.width = `${pct}%`;
    progressText.textContent = msg;
  }

  function showLoading(msg = 'Carregando base de dados...') {
    loadingOverlay.classList.remove('hidden');
    fileFallbackBox.style.display = 'none';
    setProgress(5, msg);
  }

  function hideLoading() {
    loadingOverlay.classList.add('hidden');
  }

  function showFileFallback(errorMsg) {
    loadingOverlay.classList.remove('hidden');
    progressText.textContent = errorMsg;
    fileFallbackBox.style.display = 'block';
    statusDot.className = 'status-dot error';
    statusLabel.textContent = 'Aguardando planilha';
  }

  async function initDataFromDefault() {
    showLoading('Conectando à planilha BASE DIAS DE ESTOQUE.xlsx...');
    statusDot.className = 'status-dot loading';
    statusLabel.textContent = 'Carregando XLSX...';

    try {
      const dataset = await window.ExcelLoader.loadDefaultFile(setProgress);
      onDatasetLoaded(dataset);
    } catch (err) {
      showFileFallback(
        'Para leitura automática sem servidor, selecione ou arraste o arquivo BASE DIAS DE ESTOQUE.xlsx abaixo (ou execute abrir_sistema.bat).'
      );
    }
  }

  async function initDataFromFile(file) {
    showLoading(`Processando ${file.name}...`);
    statusDot.className = 'status-dot loading';
    statusLabel.textContent = 'Lendo XLSX...';
    try {
      const dataset = await window.ExcelLoader.loadFromFileObject(file, setProgress);
      onDatasetLoaded(dataset);
    } catch (err) {
      showFileFallback(`Erro ao ler o arquivo: ${err.message}`);
    }
  }

  function onDatasetLoaded(dataset) {
    window.DataEngine.setDataset(dataset);
    populateMonthSelect();
    statusDot.className = 'status-dot';
    statusLabel.textContent = `${window.DataEngine.formatNumber(dataset.stats.totalRecords)} itens carregados`;
    hideLoading();
    window.PivotTable.setDefaultForView(state.view);
    refreshAll();
  }

  function populateMonthSelect() {
    const sel = document.getElementById('filterMes');
    const months = window.DataEngine.getMonths();
    sel.innerHTML = `<option value="ALL">Todos os Meses (${months.length}m)</option>`;
    months.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = window.DataEngine.formatMonthLabel(m);
      sel.appendChild(opt);
    });
    sel.value = state.filters.mes;
  }

  function syncSelectOptions(selectId, values, currentVal, allLabel = 'Todos') {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const prev = currentVal;
    sel.innerHTML = `<option value="ALL">${allLabel} (${values.length})</option>`;
    values.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    });
    if (prev !== 'ALL' && values.includes(prev)) {
      sel.value = prev;
    } else {
      sel.value = 'ALL';
    }
    sel.classList.toggle('has-value', sel.value !== 'ALL');
  }

  function updateActiveFilterBadge() {
    let count = 0;
    for (const [k, v] of Object.entries(state.filters)) {
      if (k === 'search') {
        if (v.trim() !== '') count++;
      } else if (v !== 'ALL') {
        count++;
      }
    }
    const badge = document.getElementById('activeFilterCount');
    badge.textContent = count;
    badge.style.display = count > 0 ? 'inline-block' : 'none';
  }

  function renderKPIs(rows, periodDays) {
    const DE = window.DataEngine;
    const total = DE.aggregateMetrics(rows, periodDays);
    const lojas = DE.aggregateMetrics(rows.filter(r => r.origem === 'LOJA'), periodDays);
    const cdbr = DE.aggregateMetrics(rows.filter(r => r.origem === 'CDBR'), periodDays);

    let cards = [];
    if (state.view === 'gerencial') {
      cards = [
        {
          label: 'Dias de Estoque (Geral)',
          value: DE.formatDays(total.diasCobertura),
          sub: `Disponível: ${DE.formatDays(total.diasCoberturaDisp)} · Base ${periodDays}d`,
          tone: total.diasCobertura > 30 ? 'kpi-yellow' : total.diasCobertura <= 7 ? 'kpi-red' : 'kpi-green'
        },
        {
          label: 'Cobertura Lojas',
          value: DE.formatDays(lojas.diasCobertura),
          sub: `Estoque: ${DE.formatCurrency(lojas.valorEstoqueCusto, true)}`,
          tone: 'kpi-cyan'
        },
        {
          label: 'Cobertura CDBR',
          value: DE.formatDays(cdbr.diasCobertura),
          sub: `Estoque: ${DE.formatCurrency(cdbr.valorEstoqueCusto, true)}`,
          tone: ''
        },
        {
          label: 'Valor Estoque (Custo)',
          value: DE.formatCurrency(total.valorEstoqueCusto, true),
          sub: `Preço Venda: ${DE.formatCurrency(total.valorEstoqueVenda, true)}`,
          tone: 'kpi-green'
        },
        {
          label: 'Saída no Período (R$)',
          value: DE.formatCurrency(total.valorSaida, true),
          sub: `CMV Diário: ${DE.formatCurrency(total.vdmCusto, true)}/dia`,
          tone: ''
        }
      ];
    } else if (state.view === 'comprador') {
      cards = [
        {
          label: 'Cobertura Média',
          value: DE.formatDays(total.diasCobertura),
          sub: `Disponível: ${DE.formatDays(total.diasCoberturaDisp)}`,
          tone: ''
        },
        {
          label: 'SKUs em Ruptura (≤0)',
          value: DE.formatNumber(total.skusRuptura),
          sub: `${((total.skusRuptura / Math.max(1, total.distinctSkus)) * 100).toFixed(1)}% dos SKUs filtrados`,
          tone: 'kpi-red'
        },
        {
          label: 'SKUs Críticos (1–7d)',
          value: DE.formatNumber(total.skusCritico),
          sub: 'Necessidade imediata de reposição',
          tone: 'kpi-orange'
        },
        {
          label: 'SKUs em Excesso (>30d)',
          value: DE.formatNumber(total.skusExcesso),
          sub: `Sem Giro: ${DE.formatNumber(total.skusSemGiro)} itens`,
          tone: 'kpi-yellow'
        },
        {
          label: 'Pedidos Pendentes (Qtd)',
          value: DE.formatNumber(total.qtdPend, 0),
          sub: `Lojas: ${DE.formatNumber(lojas.qtdPend)} · CDBR: ${DE.formatNumber(cdbr.qtdPend)}`,
          tone: 'kpi-cyan'
        }
      ];
    } else {
      cards = [
        {
          label: 'Registros Filtrados',
          value: DE.formatNumber(total.count),
          sub: `Lojas: ${DE.formatNumber(lojas.count)} · CDBR: ${DE.formatNumber(cdbr.count)}`,
          tone: ''
        },
        {
          label: 'Qtd Física em Estoque',
          value: DE.formatNumber(total.qtdEstoque, 0),
          sub: `Disponível: ${DE.formatNumber(total.qtdDisp, 0)}`,
          tone: 'kpi-cyan'
        },
        {
          label: 'Saída Total (Qtd)',
          value: DE.formatNumber(total.qtdSaida, 0),
          sub: `Período de ${periodDays} dias`,
          tone: 'kpi-green'
        },
        {
          label: 'Venda Média Diária (Qtd)',
          value: DE.formatNumber(total.vdmQtd, 1),
          sub: `Cobertura: ${DE.formatDays(total.diasCobertura)}`,
          tone: ''
        },
        {
          label: 'Média Dias Sem Venda',
          value: `${DE.formatNumber(total.mediaDiasSemVenda, 1)} d`,
          sub: `SKUs sem giro: ${DE.formatNumber(total.skusSemGiro)}`,
          tone: 'kpi-orange'
        }
      ];
    }

    const host = document.getElementById('kpiGrid');
    host.innerHTML = cards
      .map(
        c => `
      <div class="kpi-card ${c.tone}">
        <div class="kpi-top">
          <span class="kpi-label">${c.label}</span>
        </div>
        <div class="kpi-value">${c.value}</div>
        <div class="kpi-sub">${c.sub}</div>
      </div>
    `
      )
      .join('');
  }

  function refreshAll() {
    const result = window.DataEngine.query(state.filters);
    state.lastResult = result;

    // Atualiza opções dinâmicas cruzadas
    syncSelectOptions('filterOrigem', result.options.origem, state.filters.origem, 'Todas');
    syncSelectOptions('filterEmpresa', result.options.empresa, state.filters.empresa, 'Todas');
    syncSelectOptions('filterDivisao', result.options.divisao, state.filters.divisao, 'Todas');
    syncSelectOptions('filterCategoria', result.options.categoria, state.filters.categoria, 'Todas');
    syncSelectOptions('filterGrupo', result.options.grupo, state.filters.grupo, 'Todos');
    syncSelectOptions('filterSubgrupo', result.options.subgrupo, state.filters.subgrupo, 'Todos');
    syncSelectOptions('filterSubgrupo1', result.options.subgrupo1, state.filters.subgrupo1, 'Todos');
    syncSelectOptions('filterSubgrupo2', result.options.subgrupo2, state.filters.subgrupo2, 'Todos');

    const meta = VIEW_META[state.view];
    document.getElementById('viewTitle').textContent = meta.title;
    document.getElementById('viewBadge').textContent = meta.badge;
    document.getElementById('chart1Title').textContent = meta.chart1Title;
    document.getElementById('chart1Sub').textContent = meta.chart1Sub;
    document.getElementById('chart2Title').textContent = meta.chart2Title;
    document.getElementById('chart2Sub').textContent = meta.chart2Sub;

    updateActiveFilterBadge();
    renderKPIs(result.rows, result.periodDays);
    window.ChartsManager.renderForView(state.view, result.rows, result.periodDays);
    window.PivotTable.render(result.rows, result.periodDays);
  }

  function bindEvents() {
    // Navegação Sidebar
    document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-item[data-view]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.view = btn.dataset.view;
        window.PivotTable.setDefaultForView(state.view);
        document.getElementById('sidebar').classList.remove('mobile-open');
        refreshAll();
      });
    });

    // Toggle Sidebar
    document.getElementById('sidebarToggleBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('collapsed');
    });

    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('mobile-open');
    });

    // Filtros Dinâmicos
    const selectBindings = [
      ['filterMes', 'mes'],
      ['filterOrigem', 'origem'],
      ['filterEmpresa', 'empresa'],
      ['filterDivisao', 'divisao'],
      ['filterCategoria', 'categoria'],
      ['filterGrupo', 'grupo'],
      ['filterSubgrupo', 'subgrupo'],
      ['filterSubgrupo1', 'subgrupo1'],
      ['filterSubgrupo2', 'subgrupo2'],
      ['filterStatus', 'status']
    ];

    selectBindings.forEach(([id, key]) => {
      const el = document.getElementById(id);
      el.addEventListener('change', () => {
        state.filters[key] = el.value;
        el.classList.toggle('has-value', el.value !== 'ALL');
        refreshAll();
      });
    });

    let searchTimer = null;
    const searchEl = document.getElementById('filterSearch');
    searchEl.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.filters.search = searchEl.value;
        searchEl.classList.toggle('has-value', searchEl.value.trim() !== '');
        refreshAll();
      }, 220);
    });

    document.getElementById('clearFiltersBtn').addEventListener('click', () => {
      Object.keys(state.filters).forEach(k => {
        state.filters[k] = k === 'search' ? '' : 'ALL';
      });
      selectBindings.forEach(([id]) => {
        const el = document.getElementById(id);
        el.value = 'ALL';
        el.classList.remove('has-value');
      });
      searchEl.value = '';
      searchEl.classList.remove('has-value');
      refreshAll();
    });

    // Exportar Excel Dropdown
    const exportBtn = document.getElementById('exportDropdownBtn');
    const exportMenu = document.getElementById('exportDropdownMenu');
    exportBtn.addEventListener('click', e => {
      e.stopPropagation();
      exportMenu.classList.toggle('open');
    });
    document.addEventListener('click', () => exportMenu.classList.remove('open'));

    document.getElementById('exportPivotBtn').addEventListener('click', () => {
      window.ExcelExporter.exportPivot();
    });
    document.getElementById('exportAnalyticalBtn').addEventListener('click', () => {
      if (state.lastResult) window.ExcelExporter.exportAnalytical(state.lastResult.rows);
    });

    // Trocar / Recarregar Planilha
    document.getElementById('reloadFileBtn').addEventListener('click', () => {
      showFileFallback('Selecione uma nova planilha .xlsx para atualizar os dados.');
    });

    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', e => {
      if (e.target.files && e.target.files[0]) {
        initDataFromFile(e.target.files[0]);
      }
    });
    dropzone.addEventListener('dragover', e => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', e => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        initDataFromFile(e.dataTransfer.files[0]);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    initDataFromDefault();
  });
})();
