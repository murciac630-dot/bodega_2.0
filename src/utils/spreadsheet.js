import { buildCsvContent } from '../utils';

export const parseSpreadsheetFile = async (file) => {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json(sheet, { defval: '' });
};

export const downloadSpreadsheet = async ({
  filename,
  sheetName = 'Datos',
  headers,
  rows,
  format = 'xlsx'
}) => {
  const baseName = filename.replace(/\.(xlsx|xls|csv)$/i, '');

  if (format === 'csv') {
    const csvContent = buildCsvContent(headers, rows);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet['!cols'] = headers.map((header, colIdx) => {
    const maxLen = Math.max(
      String(header).length,
      ...rows.map((r) => String(r[colIdx] ?? '').length)
    );
    return { wch: Math.min(48, Math.max(12, maxLen + 3)) };
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, `${baseName}.xlsx`);
};

export const parseSpreadsheetMatrix = async (file) => {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const allRows = [];

  workbook.SheetNames.forEach((sheetName, sheetIdx) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: false
    });
    if (sheetIdx > 0 && rows.length > 0 && allRows.length > 0) {
      allRows.push([]);
    }
    allRows.push(...rows);
  });

  return allRows;
};

export const downloadMultiWeekScheduleSpreadsheet = async ({
  filename,
  sheetName = 'Malla_Turnos',
  weekBlocks = [],
  format = 'xlsx'
}) => {
  const baseName = filename.replace(/\.(xlsx|xls|csv)$/i, '');
  const colCount = weekBlocks[0]?.headers?.length || 11;
  const aoa = [];
  const merges = [];
  const rowHeights = [];

  weekBlocks.forEach((block, blockIdx) => {
    if (blockIdx > 0) {
      aoa.push(new Array(colCount).fill(''));
      rowHeights.push({ hpt: 14 });
    }

    const bannerRowIdx = aoa.length;
    const bannerRow = new Array(colCount).fill('');
    bannerRow[0] = block.bannerTitle;
    aoa.push(bannerRow);
    merges.push({
      s: { r: bannerRowIdx, c: 0 },
      e: { r: bannerRowIdx, c: colCount - 1 }
    });
    rowHeights.push({ hpt: 24 });

    aoa.push(block.headers);
    rowHeights.push({ hpt: 30 });

    block.rows.forEach((row) => {
      aoa.push(row);
      rowHeights.push({ hpt: 22 });
    });
  });

  if (format === 'csv') {
    const csvRows = aoa.length > 0 ? aoa : [[]];
    const csvContent = buildCsvContent(csvRows[0], csvRows.slice(1));
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  worksheet['!merges'] = merges;
  worksheet['!rows'] = rowHeights;
  worksheet['!cols'] = [
    { wch: 29 }, // UID
    { wch: 16 }, // Usuario
    { wch: 15 }, // Rol
    { wch: 15 }, // Miércoles
    { wch: 15 }, // Jueves
    { wch: 15 }, // Viernes
    { wch: 15 }, // Sábado
    { wch: 15 }, // Domingo
    { wch: 15 }, // Lunes
    { wch: 15 }, // Martes
    { wch: 38 }  // Notas
  ].slice(0, colCount);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, `${baseName}.xlsx`);
};

