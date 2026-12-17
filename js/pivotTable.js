/* Tabela Dinâmica Interativa com Níveis Configuráveis */
window.PivotTable = (function () {
  const DIMENSIONS = [
    { key: 'origem', label: 'Origem (Loja/CD)' },
    { key: 'empresa', label: 'Empresa / Loja' },
    { key: 'divisao', label: 'Divisão' },
    { key: 'categoria', label: 'Categoria' },
    { key: 'grupo', label: 'Grupo' },
    { key: 'subgrupo', label: 'Subgrupo' },
    { key: 'subgrupo1', label: 'Subgrupo 1' },
    { key: 'subgrupo2', label: 'Subgrupo 2' },
    { key: 'produtoLabel', label: 'Produto' }
  ];

  const PRESETS = {
    gerencial: ['origem', 'categoria', 'produtoLabel'],
    comprador: ['categoria', 'grupo', 'subgrupo', 'produtoLabel'],
    analitico: ['empresa', 'categoria', 'produtoLabel'],
    direto: ['produtoLabel']
  };

  let levels = [...PRESETS.gerencial];
  let expandedNodes = new Set();
  let sortCol = 'valorEstoqueCusto';
  let sortDir = 'desc';
  let currentRows = [];
  let currentPeriodDays = 30;
  let currentPage = 1;
  const PAGE_SIZE = 100;
  let rootTree = null;

  function getDimLabel(key) {
    const found = DIMENSIONS.find(d => d.key === key);
    return found ? found.label : key;
  }

  function getDimValue(row, key) {
    if (key === 'produtoLabel') return `${row.codProd} - ${row.produto}`;
    if (key === 'origem') return row.origem === 'CDBR' ? 'CDBR (Centro de Distribuição)' : 'LOJAS (Varejo)';
    return row[key] || 'NÃO INFORMADO';
  }

  function setDefaultForView(view) {
    if (PRESETS[view]) {
      levels = [...PRESETS[view]];
      expandedNodes.clear();
      currentPage = 1;
    }
  }

  function buildTree(rows, periodDays) {
    function groupLevel(items, depth, pathPrefix) {
      if (depth >= levels.length) return [];
      const dimKey = levels[depth];
      const map = new Map();

      for (let i = 0; i < items.length; i++) {
        const val = getDimValue(items[i], dimKey);
        let arr = map.get(val);
        if (!arr) {
          arr = [];
          map.set(val, arr);
        }
        arr.push(items[i]);
      }

      const nodes = [];
      for (const [label, subItems] of map.entries()) {
        const nodeId = `${pathPrefix}|${dimKey}:${label}`;
        const metrics = window.DataEngine.aggregateMetrics(subItems, periodDays);
        const hasChildren = depth + 1 < levels.length;
        nodes.push({
          id: nodeId,
          depth,
          dimKey,
          label,
          hasChildren,
          metrics,
          items: subItems,
          children: null
        });
      }

      sortNodes(nodes);
      return nodes;
    }

    function sortNodes(nodes) {
      nodes.sort((a, b) => {
        let va = sortCol === 'label' ? a.label : a.metrics[sortCol];
        let vb = sortCol === 'label' ? b.label : b.metrics[sortCol];
        if (sortCol === 'label') {
          return sortDir === 'asc' ? va.localeCompare(vb, 'pt-BR') : vb.localeCompare(va, 'pt-BR');
        }
        if (va === Infinity) va = 1e12;
        if (vb === Infinity) vb = 1e12;
        return sortDir === 'asc' ? va - vb : vb - va;
      });
    }

    const topNodes = groupLevel(rows, 0, 'root');
    return {
      topNodes,
      expandNode(node) {
        if (!node.children && node.hasChildren) {
          node.children = groupLevel(node.items, node.depth + 1, node.id);
        }
      }
    };
  }

  function flattenVisible(nodes, tree, out) {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      out.push(node);
      if (node.hasChildren && expandedNodes.has(node.id)) {
        tree.expandNode(node);
        if (node.children) {
          flattenVisible(node.children, tree, out);
        }
      }
    }
  }

  function renderBuilder(container) {
    const used = new Set(levels);
    const available = DIMENSIONS.filter(d => !used.has(d.key));

    let html = `
      <div class="pivot-builder">
        <div class="pivot-builder-row">
          <div class="pivot-levels-area">
            <span class="pivot-levels-label">Níveis das Linhas:</span>
    `;

    levels.forEach((lvl, idx) => {
      html += `
        <span class="pivot-chip">
          <span>${idx + 1}. ${getDimLabel(lvl)}</span>
          ${idx > 0 ? `<button class="pivot-chip-btn" data-action="move-left" data-idx="${idx}" title="Subir nível">◀</button>` : ''}
          ${idx < levels.length - 1 ? `<button class="pivot-chip-btn" data-action="move-right" data-idx="${idx}" title="Descer nível">▶</button>` : ''}
          ${levels.length > 1 ? `<button class="pivot-chip-btn" data-action="remove" data-idx="${idx}" title="Remover nível">✕</button>` : ''}
        </span>
      `;
    });

    if (available.length > 0) {
      html += `<select class="pivot-add-select" id="pivotAddLevelSelect">
        <option value="">+ Adicionar Nível</option>
        ${available.map(d => `<option value="${d.key}">${d.label}</option>`).join('')}
      </select>`;
    }

    html += `
          </div>
          <div class="pivot-presets">
            <button class="preset-btn" data-preset="gerencial">Loja/CD › Cat. › Prod.</button>
            <button class="preset-btn" data-preset="comprador">Cat. › Grupo › Sub. › Prod.</button>
            <button class="preset-btn" data-preset="analitico">Empresa › Cat. › Prod.</button>
            <button class="preset-btn" data-preset="direto">Produto Direto</button>
          </div>
        </div>
        <div class="pivot-toolbar">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" id="pivotExpandFirstBtn">Expandir 1º Nível</button>
            <button class="btn btn-outline btn-sm" id="pivotCollapseAllBtn">Recolher Tudo</button>
          </div>
          <span class="panel-card-subtitle">Clique no cabeçalho para ordenar · Clique em <b>+</b> para abrir o próximo nível</span>
        </div>
      </div>
    `;

    container.innerHTML = html;

    container.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const action = btn.dataset.action;
        if (action === 'move-left' && idx > 0) {
          [levels[idx - 1], levels[idx]] = [levels[idx], levels[idx - 1]];
        } else if (action === 'move-right' && idx < levels.length - 1) {
          [levels[idx + 1], levels[idx]] = [levels[idx], levels[idx + 1]];
        } else if (action === 'remove' && levels.length > 1) {
          levels.splice(idx, 1);
        }
        expandedNodes.clear();
        currentPage = 1;
        render(currentRows, currentPeriodDays);
      });
    });

    const addSelect = container.querySelector('#pivotAddLevelSelect');
    if (addSelect) {
      addSelect.addEventListener('change', e => {
        if (e.target.value) {
          levels.push(e.target.value);
          expandedNodes.clear();
          currentPage = 1;
          render(currentRows, currentPeriodDays);
        }
      });
    }

    container.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        levels = [...PRESETS[btn.dataset.preset]];
        expandedNodes.clear();
        currentPage = 1;
        render(currentRows, currentPeriodDays);
      });
    });

    container.querySelector('#pivotExpandFirstBtn').addEventListener('click', () => {
      if (rootTree) {
        rootTree.topNodes.forEach(n => {
          if (n.hasChildren) expandedNodes.add(n.id);
        });
        currentPage = 1;
        renderTableOnly();
      }
    });

    container.querySelector('#pivotCollapseAllBtn').addEventListener('click', () => {
      expandedNodes.clear();
      currentPage = 1;
      renderTableOnly();
    });
  }

  function renderTableOnly() {
    const tableHost = document.getElementById('pivotTableHost');
    if (!tableHost || !rootTree) return;

    const DE = window.DataEngine;
    const visible = [];
    flattenVisible(rootTree.topNodes, rootTree, visible);

    const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const start = (currentPage - 1) * PAGE_SIZE;
    const pageRows = visible.slice(start, start + PAGE_SIZE);

    const grandTotal = DE.aggregateMetrics(currentRows, currentPeriodDays);

    const cols = [
      { key: 'label', label: levels.map(getDimLabel).join(' › ') },
      { key: 'qtdEstoque', label: 'Qtd Estoque' },
      { key: 'qtdDisp', label: 'Qtd Disponível' },
      { key: 'valorEstoqueCusto', label: 'Estoque (Custo)' },
      { key: 'qtdSaida', label: 'Saída (Qtd)' },
      { key: 'vdmQtd', label: 'Venda/Dia (Qtd)' },
      { key: 'diasCobertura', label: 'Dias Estoque' },
      { key: 'diasCoberturaDisp', label: 'Dias Disp.' },
      { key: 'qtdPend', label: 'Ped. Pendente' },
      { key: 'skusRuptura', label: 'SKUs Ruptura' }
    ];

    let html = `<div class="pivot-table-wrap"><table class="pivot-table"><thead><tr>`;
    cols.forEach(col => {
      const arrow = sortCol === col.key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
      html += `<th data-sort="${col.key}">${col.label}${arrow}</th>`;
    });
    html += `</tr></thead><tbody>`;

    if (pageRows.length === 0) {
      html += `<tr><td colspan="${cols.length}" style="text-align:center;padding:28px;color:var(--text-muted);">Nenhum registro encontrado para os filtros selecionados.</td></tr>`;
    } else {
      pageRows.forEach(node => {
        const m = node.metrics;
        const isExpanded = expandedNodes.has(node.id);
        const indentPx = node.depth * 20;
        const rowClass = node.hasChildren ? `pivot-row-level-${Math.min(node.depth, 2)}` : 'pivot-row-leaf';

        html += `<tr class="${rowClass}">`;
        html += `<td title="${node.label}">
          <div class="pivot-node-cell" style="padding-left:${indentPx}px">
            ${
              node.hasChildren
                ? `<button class="pivot-expand-btn" data-node-id="${encodeURIComponent(node.id)}">${isExpanded ? '−' : '+'}</button>`
                : `<span class="pivot-leaf-dot"></span>`
            }
            <span>${node.label}</span>
            <span class="pivot-count-tag">${m.count}</span>
          </div>
        </td>`;
        html += `<td>${DE.formatNumber(m.qtdEstoque, 1)}</td>`;
        html += `<td>${DE.formatNumber(m.qtdDisp, 1)}</td>`;
        html += `<td>${DE.formatCurrency(m.valorEstoqueCusto)}</td>`;
        html += `<td>${DE.formatNumber(m.qtdSaida, 1)}</td>`;
        html += `<td>${DE.formatNumber(m.vdmQtd, 2)}</td>`;
        html += `<td>${DE.getCoverageBadge(m.diasCobertura, m.qtdEstoque, m.vdmQtd)}</td>`;
        html += `<td>${DE.formatDays(m.diasCoberturaDisp)}</td>`;
        html += `<td>${DE.formatNumber(m.qtdPend, 0)}</td>`;
        html += `<td>${m.skusRuptura > 0 ? `<span class="badge badge-ruptura">${m.skusRuptura}</span>` : '0'}</td>`;
        html += `</tr>`;
      });
    }

    html += `</tbody><tfoot><tr>
      <td>TOTAL GERAL (${DE.formatNumber(grandTotal.count)} registros)</td>
      <td>${DE.formatNumber(grandTotal.qtdEstoque, 1)}</td>
      <td>${DE.formatNumber(grandTotal.qtdDisp, 1)}</td>
      <td>${DE.formatCurrency(grandTotal.valorEstoqueCusto)}</td>
      <td>${DE.formatNumber(grandTotal.qtdSaida, 1)}</td>
      <td>${DE.formatNumber(grandTotal.vdmQtd, 2)}</td>
      <td>${DE.formatDays(grandTotal.diasCobertura)}</td>
      <td>${DE.formatDays(grandTotal.diasCoberturaDisp)}</td>
      <td>${DE.formatNumber(grandTotal.qtdPend, 0)}</td>
      <td>${DE.formatNumber(grandTotal.skusRuptura)}</td>
    </tr></tfoot></table></div>`;

    html += `
      <div class="pivot-pagination">
        <span>Mostrando ${visible.length === 0 ? 0 : start + 1}–${Math.min(start + PAGE_SIZE, visible.length)} de ${DE.formatNumber(visible.length)} linhas visíveis</span>
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="btn btn-outline btn-sm" id="pivotPrevPage" ${currentPage <= 1 ? 'disabled' : ''}>Anterior</button>
          <span>Página ${currentPage} de ${totalPages}</span>
          <button class="btn btn-outline btn-sm" id="pivotNextPage" ${currentPage >= totalPages ? 'disabled' : ''}>Próxima</button>
        </div>
      </div>
    `;

    tableHost.innerHTML = html;

    tableHost.querySelectorAll('th[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (sortCol === col) {
          sortDir = sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          sortCol = col;
          sortDir = col === 'label' ? 'asc' : 'desc';
        }
        rootTree = buildTree(currentRows, currentPeriodDays);
        renderTableOnly();
      });
    });

    tableHost.querySelectorAll('.pivot-expand-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = decodeURIComponent(btn.dataset.nodeId);
        if (expandedNodes.has(id)) expandedNodes.delete(id);
        else expandedNodes.add(id);
        renderTableOnly();
      });
    });

    const prevBtn = tableHost.querySelector('#pivotPrevPage');
    const nextBtn = tableHost.querySelector('#pivotNextPage');
    if (prevBtn) prevBtn.addEventListener('click', () => { currentPage--; renderTableOnly(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { currentPage++; renderTableOnly(); });
  }

  function render(rows, periodDays) {
    currentRows = rows;
    currentPeriodDays = periodDays;
    const builderHost = document.getElementById('pivotBuilderHost');
    if (!builderHost) return;

    rootTree = buildTree(rows, periodDays);
    renderBuilder(builderHost);
    renderTableOnly();
  }

  function getExportRows() {
    if (!rootTree) return [];
    const visible = [];
    flattenVisible(rootTree.topNodes, rootTree, visible);
    return visible.map(node => {
      const m = node.metrics;
      return {
        'Nível': node.depth + 1,
        'Agrupamento': getDimLabel(node.dimKey),
        'Descrição': '  '.repeat(node.depth) + node.label,
        'Qtd Registros': m.count,
        'Qtd Estoque': Number(m.qtdEstoque.toFixed(2)),
        'Qtd Disponível': Number(m.qtdDisp.toFixed(2)),
        'Valor Estoque (Custo R$)': Number(m.valorEstoqueCusto.toFixed(2)),
        'Saída Período (Qtd)': Number(m.qtdSaida.toFixed(2)),
        'Venda Média Diária (Qtd)': Number(m.vdmQtd.toFixed(2)),
        'Dias de Estoque': Number.isFinite(m.diasCobertura) ? Number(m.diasCobertura.toFixed(1)) : 'Sem Giro',
        'Dias Disponível': Number.isFinite(m.diasCoberturaDisp) ? Number(m.diasCoberturaDisp.toFixed(1)) : 'Sem Giro',
        'Pedido Pendente': Number(m.qtdPend.toFixed(2)),
        'SKUs em Ruptura': m.skusRuptura
      };
    });
  }

  return {
    setDefaultForView,
    render,
    getExportRows
  };
})();
