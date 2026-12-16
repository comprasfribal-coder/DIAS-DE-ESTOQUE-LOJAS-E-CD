/* Gráficos Chart.js para as Visões Gerencial, Comprador e Analítico */
window.ChartsManager = (function () {
  const instances = {};

  function destroyAll() {
    Object.keys(instances).forEach(k => {
      if (instances[k]) {
        instances[k].destroy();
        delete instances[k];
      }
    });
  }

  function groupAndCompute(rows, keyFn, periodDays) {
    const map = new Map();
    for (let i = 0; i < rows.length; i++) {
      const k = keyFn(rows[i]);
      let arr = map.get(k);
      if (!arr) {
        arr = [];
        map.set(k, arr);
      }
      arr.push(rows[i]);
    }
    const result = [];
    for (const [label, items] of map.entries()) {
      const m = window.DataEngine.aggregateMetrics(items, periodDays);
      result.push({ label, ...m });
    }
    return result;
  }

  function createChart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (instances[canvasId]) instances[canvasId].destroy();
    instances[canvasId] = new Chart(canvas.getContext('2d'), config);
  }

  function renderForView(view, rows, periodDays) {
    destroyAll();
    const DE = window.DataEngine;

    if (view === 'gerencial') {
      // Gráfico 1: Dias de Estoque por Loja / CDBR
      const byEmpresa = groupAndCompute(rows, r => r.empresa, periodDays)
        .sort((a, b) => (Number.isFinite(b.diasCobertura) ? b.diasCobertura : 0) - (Number.isFinite(a.diasCobertura) ? a.diasCobertura : 0));

      createChart('chartPrimary', {
        type: 'bar',
        data: {
          labels: byEmpresa.map(x => x.label),
          datasets: [{
            label: 'Dias de Estoque (Custo)',
            data: byEmpresa.map(x => Number.isFinite(x.diasCobertura) ? Number(x.diasCobertura.toFixed(1)) : 0),
            backgroundColor: byEmpresa.map(x => {
              if (x.label.startsWith('C001')) return '#0ea5e9';
              if (x.diasCobertura > 30) return '#eab308';
              if (x.diasCobertura <= 7) return '#ef4444';
              return '#2563eb';
            }),
            borderRadius: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => `Cobertura: ${DE.formatDays(ctx.raw)}`
              }
            }
          },
          scales: {
            y: { beginAtZero: true, title: { display: true, text: 'Dias' } },
            x: { ticks: { maxRotation: 35, minRotation: 20, font: { size: 11 } } }
          }
        }
      });

      // Gráfico 2: Valor de Estoque (Custo) por Categoria (Top 8)
      const byCat = groupAndCompute(rows, r => r.categoria, periodDays)
        .sort((a, b) => b.valorEstoqueCusto - a.valorEstoqueCusto)
        .slice(0, 8);

      createChart('chartSecondary', {
        type: 'bar',
        data: {
          labels: byCat.map(x => x.label),
          datasets: [{
            label: 'Valor Estoque (R$)',
            data: byCat.map(x => Math.round(x.valorEstoqueCusto)),
            backgroundColor: '#1e40af',
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => `Estoque: ${DE.formatCurrency(ctx.raw)}`
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              ticks: { callback: v => DE.formatCurrency(v, true) }
            }
          }
        }
      });
    } else if (view === 'comprador') {
      // Gráfico 1: Saúde do Estoque (Distribuição de SKUs por Faixa de Cobertura)
      const m = DE.aggregateMetrics(rows, periodDays);
      createChart('chartPrimary', {
        type: 'doughnut',
        data: {
          labels: ['Ruptura (≤0)', 'Crítico (1-7d)', 'Ideal (8-30d)', 'Excesso (>30d)', 'Sem Giro'],
          datasets: [{
            data: [m.skusRuptura, m.skusCritico, m.skusIdeal, m.skusExcesso, m.skusSemGiro],
            backgroundColor: ['#dc2626', '#ea580c', '#16a34a', '#ca8a04', '#64748b'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: { position: 'right', labels: { boxWidth: 12, font: { size: 12 } } }
          }
        }
      });

      // Gráfico 2: Top 10 Grupos com Maior Pendência de Compra / Expedição
      const byGrupo = groupAndCompute(rows, r => r.grupo, periodDays)
        .sort((a, b) => b.qtdPend - a.qtdPend)
        .slice(0, 10);

      createChart('chartSecondary', {
        type: 'bar',
        data: {
          labels: byGrupo.map(x => x.label),
          datasets: [{
            label: 'Qtd Pendente',
            data: byGrupo.map(x => Math.round(x.qtdPend)),
            backgroundColor: '#0ea5e9',
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { x: { beginAtZero: true } }
        }
      });
    } else {
      // Visão Analítico: Lojas vs CDBR (Estoque Custo x Saída no Período)
      const byOrigem = groupAndCompute(rows, r => r.origem === 'CDBR' ? 'CDBR' : 'LOJAS', periodDays);
      createChart('chartPrimary', {
        type: 'bar',
        data: {
          labels: byOrigem.map(x => x.label),
          datasets: [
            {
              label: 'Valor Estoque (Custo)',
              data: byOrigem.map(x => Math.round(x.valorEstoqueCusto)),
              backgroundColor: '#2563eb',
              borderRadius: 6
            },
            {
              label: 'Valor Saída (Período)',
              data: byOrigem.map(x => Math.round(x.valorSaida)),
              backgroundColor: '#16a34a',
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { beginAtZero: true, ticks: { callback: v => DE.formatCurrency(v, true) } }
          }
        }
      });

      // Top 10 Categorias por Dias de Estoque
      const byCatDays = groupAndCompute(rows, r => r.categoria, periodDays)
        .filter(x => Number.isFinite(x.diasCobertura) && x.diasCobertura > 0)
        .sort((a, b) => b.diasCobertura - a.diasCobertura)
        .slice(0, 10);

      createChart('chartSecondary', {
        type: 'bar',
        data: {
          labels: byCatDays.map(x => x.label),
          datasets: [{
            label: 'Dias de Estoque',
            data: byCatDays.map(x => Number(x.diasCobertura.toFixed(1))),
            backgroundColor: '#f59e0b',
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { x: { beginAtZero: true } }
        }
      });
    }
  }

  return {
    renderForView
  };
})();
