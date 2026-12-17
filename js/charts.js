/* Gráficos Chart.js para as Visões Gerencial, Comprador e Analítico */
window.ChartsManager = (function () {
  const instances = {};

  const responsiveDataLabelsPlugin = {
    id: 'responsiveDataLabels',
    afterDatasetsDraw(chart, args, pluginOptions) {
      if (!pluginOptions || pluginOptions.display === false) return;
      const { ctx, chartArea, data } = chart;
      if (!chartArea) return;

      const formatter = pluginOptions.formatter || (v => String(v));
      const chartType = chart.config.type;
      const isHorizontal = chart.options && chart.options.indexAxis === 'y';

      ctx.save();
      ctx.textBaseline = 'middle';

      if (chartType === 'doughnut' || chartType === 'pie') {
        const meta = chart.getDatasetMeta(0);
        const values = data.datasets[0].data || [];
        const total = values.reduce((s, v) => s + (Number(v) || 0), 0);
        if (total <= 0) {
          ctx.restore();
          return;
        }
        const fontSize = chartArea.width < 260 ? 10 : 11;
        ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';

        meta.data.forEach((arc, i) => {
          const val = Number(values[i]) || 0;
          const pct = (val / total) * 100;
          if (pct < 5) return;
          const pos = arc.tooltipPosition();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(`${pct.toFixed(0)}%`, pos.x, pos.y);
        });
        ctx.restore();
        return;
      }

      const datasetCount = data.datasets.length;
      for (let dIdx = 0; dIdx < datasetCount; dIdx++) {
        const meta = chart.getDatasetMeta(dIdx);
        if (!meta || meta.hidden) continue;
        const values = data.datasets[dIdx].data || [];
        const n = meta.data.length;
        if (n === 0) continue;

        if (isHorizontal) {
          const slotH = chartArea.height / n;
          if (slotH < 14) continue;
          const fontSize = Math.max(9, Math.min(11, Math.round(slotH * 0.45)));
          ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;

          meta.data.forEach((bar, i) => {
            const raw = values[i];
            if (raw == null || raw === 0) return;
            const text = formatter(raw, dIdx, i);
            if (!text) return;

            const textW = ctx.measureText(text).width;
            const spaceRight = chartArea.right - bar.x;

            if (spaceRight >= textW + 10) {
              ctx.textAlign = 'left';
              ctx.fillStyle = '#334155';
              ctx.fillText(text, bar.x + 6, bar.y);
            } else if (bar.x - chartArea.left >= textW + 12) {
              ctx.textAlign = 'right';
              ctx.fillStyle = '#ffffff';
              ctx.fillText(text, bar.x - 6, bar.y);
            }
          });
        } else {
          const slotW = (chartArea.width / n) / Math.max(1, datasetCount);
          if (slotW < 14) continue;
          const step = slotW < 26 ? 2 : 1;
          const fontSize = Math.max(9, Math.min(11, Math.round(slotW * 0.36)));
          ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';

          meta.data.forEach((bar, i) => {
            if (i % step !== 0) return;
            const raw = values[i];
            if (raw == null || raw === 0) return;
            const text = formatter(raw, dIdx, i);
            if (!text) return;

            const labelY = Math.max(chartArea.top + fontSize + 2, bar.y - 4);
            ctx.fillStyle = '#334155';
            ctx.fillText(text, bar.x, labelY);
          });
        }
      }

      ctx.restore();
    }
  };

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
    config.plugins = [...(config.plugins || []), responsiveDataLabelsPlugin];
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
            label: 'Dias de Estoque',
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
          layout: { padding: { top: 22 } },
          plugins: {
            legend: { display: false },
            responsiveDataLabels: {
              formatter: v => `${Number(v).toFixed(1).replace('.', ',')}d`
            },
            tooltip: {
              callbacks: {
                label: ctx => `Cobertura: ${DE.formatDays(ctx.raw)}`
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              grid: { display: false },
              title: { display: true, text: 'Dias' }
            },
            x: {
              grid: { display: false },
              ticks: { maxRotation: 35, minRotation: 20, font: { size: 11 } }
            }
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
          layout: { padding: { right: 56 } },
          plugins: {
            legend: { display: false },
            responsiveDataLabels: {
              formatter: v => DE.formatCurrency(v, true)
            },
            tooltip: {
              callbacks: {
                label: ctx => `Estoque: ${DE.formatCurrency(ctx.raw)}`
              }
            }
          },
          scales: {
            y: {
              grid: { display: false }
            },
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
            legend: { position: 'right', labels: { boxWidth: 12, font: { size: 12 } } },
            responsiveDataLabels: {}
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
          layout: { padding: { right: 52 } },
          plugins: {
            legend: { display: false },
            responsiveDataLabels: {
              formatter: v => DE.formatNumber(v, 0)
            }
          },
          scales: {
            y: { grid: { display: false } },
            x: { beginAtZero: true }
          }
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
          layout: { padding: { top: 22 } },
          plugins: {
            responsiveDataLabels: {
              formatter: v => DE.formatCurrency(v, true)
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              grid: { display: false },
              ticks: { callback: v => DE.formatCurrency(v, true) }
            },
            x: {
              grid: { display: false }
            }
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
          layout: { padding: { right: 48 } },
          plugins: {
            legend: { display: false },
            responsiveDataLabels: {
              formatter: v => `${Number(v).toFixed(1).replace('.', ',')}d`
            }
          },
          scales: {
            y: { grid: { display: false } },
            x: { beginAtZero: true }
          }
        }
      });
    }
  }

  return {
    renderForView
  };
})();
