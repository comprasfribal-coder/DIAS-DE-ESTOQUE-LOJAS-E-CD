/* Exportação para Excel (.xlsx) usando SheetJS */
window.ExcelExporter = (function () {
  function timestamp() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  function exportPivot() {
    const rows = window.PivotTable.getExportRows();
    if (!rows || rows.length === 0) {
      alert('Não há dados na tabela dinâmica para exportar.');
      return;
    }
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tabela Dinamica');
    XLSX.writeFile(wb, `Dias_Estoque_Dinamica_${timestamp()}.xlsx`);
  }

  function exportAnalytical(filteredRows) {
    if (!filteredRows || filteredRows.length === 0) {
      alert('Não há registros filtrados para exportar.');
      return;
    }
    const mapped = filteredRows.map(r => ({
      'Origem': r.origem,
      'Empresa / Loja': r.empresa,
      'Código Produto': r.codProd,
      'Produto': r.produto,
      'Embalagem': r.emb,
      'Divisão': r.divisao,
      'Categoria': r.categoria,
      'Grupo': r.grupo,
      'Subgrupo': r.subgrupo,
      'Subgrupo 1': r.subgrupo1,
      'Subgrupo 2': r.subgrupo2,
      'Qtd Estoque': Number(r.qtdEstoque.toFixed(3)),
      'Qtd Disponível': Number(r.qtdDisp.toFixed(3)),
      'Custo Bruto Unit.': Number(r.ctoBruto.toFixed(4)),
      'Preço Vda Unit.': Number(r.precoVda.toFixed(2)),
      'Valor Estoque Custo (R$)': Number(r.valorEstoqueCusto.toFixed(2)),
      'Saída Período (Qtd)': Number(r.qtdSaida.toFixed(3)),
      'Saída Período (R$)': Number(r.valorSaida.toFixed(2)),
      'Venda Média Diária (Qtd)': Number(r.vdmQtd.toFixed(3)),
      'Dias de Estoque': Number.isFinite(r.diasEstoque) ? Number(r.diasEstoque.toFixed(1)) : 'Sem Giro',
      'Dias Disponível': Number.isFinite(r.diasDisp) ? Number(r.diasDisp.toFixed(1)) : 'Sem Giro',
      'Status Cobertura': r.status,
      'Qtd Pendente': Number(r.qtdPend.toFixed(2)),
      'Dias Ult. Entrada': r.diasUltEntrada,
      'Dias Sem Vendas': r.diasSemVenda
    }));

    const ws = XLSX.utils.json_to_sheet(mapped);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Base Analitica');
    XLSX.writeFile(wb, `Dias_Estoque_Analitico_${timestamp()}.xlsx`);
  }

  return {
    exportPivot,
    exportAnalytical
  };
})();
