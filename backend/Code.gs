/**
 * Carillas 3000 — Google Apps Script Backend (Code.gs)
 *
 * Instrucciones de despliegue:
 * 1. Abre tu Google Sheet -> Extensiones -> Apps Script.
 * 2. Pega este archivo sustituyendo el contenido de Code.gs.
 * 3. Si alguna pestaña tiene un nombre diferente, ajústalo en CONFIG.
 * 4. Implementar -> Gestionar implementaciones -> Editar -> Nueva versión -> Implementar.
 *    (Conserva la misma URL /exec de tu Web App).
 */

const CONFIG = {
  SHEET_ALUMNOS: 'Alumnos',
  SHEET_MOTIVOS: 'Motivos',
  SHEET_REGISTROS: 'Registros',
};

const REGISTROS_COLUMNS = [
  'fecha',
  'curso',
  'alumno_id',
  'alumno_nombre',
  'tipo',
  'motivo',
  'puntos',
  'id',
  'estado',
  'fecha_entrega',
  'notas',
];

function doGet() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const alumnos = readAlumnos_(ss.getSheetByName(CONFIG.SHEET_ALUMNOS));
    const motivos = readMotivos_(ss.getSheetByName(CONFIG.SHEET_MOTIVOS));
    const registrosSheet = getOrCreateSheet_(ss, CONFIG.SHEET_REGISTROS);
    const registros = readRegistros_(registrosSheet);

    return jsonResponse_({
      ok: true,
      alumnos: alumnos,
      motivos: motivos,
      registros: registros,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);
    const accion = String(payload.accion || 'crear').trim().toLowerCase();

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = getOrCreateSheet_(ss, CONFIG.SHEET_REGISTROS);
    const schema = ensureRegistrosSchema_(sheet);

    let result;
    if (accion === 'quitar_positivo') {
      result = handleQuitarPositivo_(sheet, schema, payload);
    } else if (accion === 'quitar_castigo') {
      result = handleQuitarCastigo_(sheet, schema, payload);
    } else if (accion === 'actualizar_notas') {
      result = handleActualizarNotas_(sheet, schema, payload);
    } else if (accion === 'entregar_castigo') {
      result = handleEstadoCastigo_(sheet, schema, payload, 'entregado');
    } else if (accion === 'reabrir_castigo') {
      result = handleEstadoCastigo_(sheet, schema, payload, 'pendiente');
    } else {
      result = handleCrearRegistro_(sheet, schema, payload);
    }

    return jsonResponse_(result);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {
      // Ignorar si el bloqueo no se adquirió
    }
  }
}

// ============================================================================
// Acciones de escritura (doPost)
// ============================================================================

function handleCrearRegistro_(sheet, schema, payload) {
  const colMap = schema.colMap;
  const totalCols = schema.totalCols;
  const recordId = String(payload.id || Utilities.getUuid()).trim();

  // Idempotencia: evita duplicados si la cola reintenta un POST que ya llegó
  if (recordId && findRowById_(sheet, colMap.id, recordId) !== -1) {
    return { ok: true, id: recordId, duplicated: true };
  }

  const tipo = String(payload.tipo || '').trim();
  const isCastigo = !isPositiveTipo_(tipo, payload.puntos);
  const fecha = payload.fecha ? String(payload.fecha) : new Date().toISOString();
  const estado = isCastigo ? String(payload.estado || 'pendiente') : '';
  const fechaEntrega =
    estado === 'entregado'
      ? String(payload.fecha_entrega || new Date().toISOString())
      : '';

  const row = new Array(totalCols).fill('');
  setRowValue_(row, colMap.fecha, fecha);
  setRowValue_(row, colMap.curso, String(payload.curso || '').trim());
  setRowValue_(row, colMap.alumno_id, payload.alumno_id !== undefined ? payload.alumno_id : '');
  setRowValue_(row, colMap.alumno_nombre, String(payload.alumno_nombre || '').trim());
  setRowValue_(row, colMap.tipo, tipo);
  setRowValue_(row, colMap.motivo, String(payload.motivo || '').trim());
  setRowValue_(row, colMap.puntos, payload.puntos !== undefined ? payload.puntos : (isCastigo ? -1 : 1));
  setRowValue_(row, colMap.id, recordId);
  setRowValue_(row, colMap.estado, estado);
  setRowValue_(row, colMap.fecha_entrega, fechaEntrega);
  setRowValue_(row, colMap.notas, String(payload.notas || ''));

  sheet.appendRow(row);
  return { ok: true, accion: 'crear', id: recordId };
}

function handleQuitarPositivo_(sheet, schema, payload) {
  const colMap = schema.colMap;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { ok: true, accion: 'quitar_positivo', deleted: false };
  }

  const targetId = String(payload.id || '').trim();
  const targetAlumnoId =
    payload.alumno_id !== undefined && payload.alumno_id !== null
      ? String(payload.alumno_id).trim()
      : '';
  const targetCurso = String(payload.curso || '').trim();

  const values = sheet.getRange(2, 1, lastRow - 1, schema.totalCols).getValues();

  // 1) Coincidencia exacta por id (de abajo arriba)
  if (targetId && colMap.id) {
    for (let i = values.length - 1; i >= 0; i--) {
      const rowId = String(values[i][colMap.id - 1] || '').trim();
      if (rowId === targetId) {
        sheet.deleteRow(i + 2);
        return { ok: true, accion: 'quitar_positivo', deleted: true, id: targetId };
      }
    }
  }

  // 2) Respaldo: eliminar el positivo más reciente del mismo alumno
  if (targetAlumnoId && colMap.alumno_id) {
    for (let i = values.length - 1; i >= 0; i--) {
      const row = values[i];
      const rowAlumnoId = String(row[colMap.alumno_id - 1] || '').trim();
      const rowCurso = colMap.curso ? String(row[colMap.curso - 1] || '').trim() : '';
      const rowTipo = colMap.tipo ? row[colMap.tipo - 1] : '';
      const rowPuntos = colMap.puntos ? row[colMap.puntos - 1] : 0;

      if (
        rowAlumnoId === targetAlumnoId &&
        (!targetCurso || rowCurso === targetCurso) &&
        isPositiveTipo_(rowTipo, rowPuntos)
      ) {
        sheet.deleteRow(i + 2);
        return { ok: true, accion: 'quitar_positivo', deleted: true, fallback: true };
      }
    }
  }

  return { ok: true, accion: 'quitar_positivo', deleted: false };
}

function findCastigoRow_(sheet, schema, payload) {
  const colMap = schema.colMap;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;

  const targetId = String(payload.id || '').trim();
  let rowNumber = targetId ? findRowById_(sheet, colMap.id, targetId) : -1;

  // Respaldo para registros heredados sin id
  if (rowNumber === -1 && payload.alumno_id !== undefined && payload.motivo) {
    const targetAlumnoId = String(payload.alumno_id).trim();
    const targetMotivo = String(payload.motivo).trim();
    const values = sheet.getRange(2, 1, lastRow - 1, schema.totalCols).getValues();
    for (let i = values.length - 1; i >= 0; i--) {
      const row = values[i];
      const rowAlumnoId = colMap.alumno_id ? String(row[colMap.alumno_id - 1] || '').trim() : '';
      const rowMotivo = colMap.motivo ? String(row[colMap.motivo - 1] || '').trim() : '';
      const rowTipo = colMap.tipo ? row[colMap.tipo - 1] : '';
      const rowPuntos = colMap.puntos ? row[colMap.puntos - 1] : 0;
      if (
        rowAlumnoId === targetAlumnoId &&
        rowMotivo === targetMotivo &&
        !isPositiveTipo_(rowTipo, rowPuntos)
      ) {
        rowNumber = i + 2;
        break;
      }
    }
  }

  return rowNumber;
}

function handleQuitarCastigo_(sheet, schema, payload) {
  const rowNumber = findCastigoRow_(sheet, schema, payload);
  if (rowNumber === -1) {
    return { ok: true, accion: 'quitar_castigo', deleted: false };
  }
  sheet.deleteRow(rowNumber);
  return {
    ok: true,
    accion: 'quitar_castigo',
    id: String(payload.id || '').trim(),
    deleted: true,
  };
}

function handleActualizarNotas_(sheet, schema, payload) {
  const colMap = schema.colMap;
  const rowNumber = findCastigoRow_(sheet, schema, payload);
  if (rowNumber === -1) {
    return { ok: true, accion: 'actualizar_notas', updated: false };
  }
  const notas = String(payload.notas !== undefined ? payload.notas : '');
  if (colMap.notas) {
    sheet.getRange(rowNumber, colMap.notas).setValue(notas);
  }
  return {
    ok: true,
    accion: 'actualizar_notas',
    id: String(payload.id || '').trim(),
    notas: notas,
    updated: true,
  };
}

function handleEstadoCastigo_(sheet, schema, payload, nuevoEstado) {
  const colMap = schema.colMap;
  const targetId = String(payload.id || '').trim();
  const rowNumber = findCastigoRow_(sheet, schema, payload);

  if (rowNumber === -1) {
    return { ok: true, estado: nuevoEstado, updated: false };
  }

  const fechaEntrega =
    nuevoEstado === 'entregado'
      ? String(payload.fecha_entrega || new Date().toISOString())
      : '';

  if (colMap.estado) {
    sheet.getRange(rowNumber, colMap.estado).setValue(nuevoEstado);
  }
  if (colMap.fecha_entrega) {
    sheet.getRange(rowNumber, colMap.fecha_entrega).setValue(fechaEntrega);
  }

  return {
    ok: true,
    id: targetId,
    estado: nuevoEstado,
    fecha_entrega: fechaEntrega,
    updated: true,
  };
}

// ============================================================================
// Lectura de pestañas (doGet)
// ============================================================================

function readAlumnos_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getDataRange().getValues();
  const colMap = buildHeaderMap_(rows[0]);
  const out = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const nombre = getCell_(row, colMap.nombre);
    const curso = getCell_(row, colMap.curso);
    const id = getCell_(row, colMap.id);
    if (!String(nombre || '').trim()) continue;

    out.push({
      id: id !== '' ? id : i,
      curso: String(curso || '').trim(),
      nombre: String(nombre || '').trim(),
    });
  }
  return out;
}

function readMotivos_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getDataRange().getValues();
  const colMap = buildHeaderMap_(rows[0]);
  const out = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const texto = getCell_(row, colMap.texto);
    if (!String(texto || '').trim()) continue;

    out.push({
      tipo: String(getCell_(row, colMap.tipo) || '').trim(),
      texto: String(texto || '').trim(),
      puntos: getCell_(row, colMap.puntos),
    });
  }
  return out;
}

function readRegistros_(sheet) {
  const schema = ensureRegistrosSchema_(sheet);
  const colMap = schema.colMap;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const range = sheet.getRange(2, 1, lastRow - 1, schema.totalCols);
  const values = range.getValues();
  const out = [];
  let dirtyIds = false;
  let dirtyEstados = false;

  const idColIdx = colMap.id - 1;
  const estadoColIdx = colMap.estado - 1;

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const alumnoNombre = String(getCell_(row, colMap.alumno_nombre) || '').trim();
    const tipo = String(getCell_(row, colMap.tipo) || '').trim();
    const motivo = String(getCell_(row, colMap.motivo) || '').trim();
    if (!alumnoNombre && !tipo && !motivo) continue;

    let id = String(row[idColIdx] || '').trim();
    if (!id) {
      id = Utilities.getUuid();
      row[idColIdx] = id;
      dirtyIds = true;
    }

    const puntos = getCell_(row, colMap.puntos);
    const isPos = isPositiveTipo_(tipo, puntos);
    let estado = String(row[estadoColIdx] || '').trim().toLowerCase();
    if (!isPos && !estado) {
      estado = 'pendiente';
      row[estadoColIdx] = estado;
      dirtyEstados = true;
    }

    out.push({
      id: id,
      fecha: serializeDate_(getCell_(row, colMap.fecha)),
      curso: String(getCell_(row, colMap.curso) || '').trim(),
      alumno_id: getCell_(row, colMap.alumno_id),
      alumno_nombre: alumnoNombre,
      tipo: tipo,
      motivo: motivo,
      puntos: puntos,
      estado: isPos ? '' : estado,
      fecha_entrega: serializeDate_(getCell_(row, colMap.fecha_entrega)),
      notas: String(getCell_(row, colMap.notas) || ''),
    });
  }

  // Rellena id/estado en filas heredadas una sola vez
  if (dirtyIds) {
    const idColumnValues = values.map(function (r) {
      return [r[idColIdx]];
    });
    sheet.getRange(2, colMap.id, values.length, 1).setValues(idColumnValues);
  }
  if (dirtyEstados) {
    const estadoColumnValues = values.map(function (r) {
      return [r[estadoColIdx]];
    });
    sheet.getRange(2, colMap.estado, values.length, 1).setValues(estadoColumnValues);
  }

  return out;
}

// ============================================================================
// Utilidades internas
// ============================================================================

function getOrCreateSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function ensureRegistrosSchema_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(REGISTROS_COLUMNS);
    return {
      colMap: buildHeaderMap_(REGISTROS_COLUMNS),
      totalCols: REGISTROS_COLUMNS.length,
    };
  }

  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const colMap = buildHeaderMap_(currentHeaders);
  const missing = [];

  for (let i = 0; i < REGISTROS_COLUMNS.length; i++) {
    const key = REGISTROS_COLUMNS[i];
    if (!colMap[key]) {
      missing.push(key);
    }
  }

  if (missing.length > 0) {
    const startCol = currentHeaders.length + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    for (let i = 0; i < missing.length; i++) {
      colMap[missing[i]] = startCol + i;
    }
  }

  return {
    colMap: colMap,
    totalCols: currentHeaders.length + missing.length,
  };
}

function buildHeaderMap_(headerRow) {
  const map = {};
  for (let i = 0; i < headerRow.length; i++) {
    const key = normalizeHeader_(headerRow[i]);
    if (key && !map[key]) {
      map[key] = i + 1; // 1-indexed
    }
  }
  return map;
}

function normalizeHeader_(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function findRowById_(sheet, idCol, targetId) {
  const lastRow = sheet.getLastRow();
  if (!idCol || lastRow < 2 || !targetId) return -1;
  const colValues = sheet.getRange(2, idCol, lastRow - 1, 1).getValues();
  for (let i = colValues.length - 1; i >= 0; i--) {
    if (String(colValues[i][0] || '').trim() === targetId) {
      return i + 2;
    }
  }
  return -1;
}

function isPositiveTipo_(tipo, puntos) {
  const norm = String(tipo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (norm.indexOf('pos') === 0) return true;
  if (norm.indexOf('cas') === 0 || norm.indexOf('neg') === 0) return false;
  return Number(puntos) >= 0;
}

function setRowValue_(row, colIndex1Based, value) {
  if (colIndex1Based && colIndex1Based >= 1 && colIndex1Based <= row.length) {
    row[colIndex1Based - 1] = value;
  }
}

function getCell_(row, colIndex1Based) {
  if (!colIndex1Based || colIndex1Based < 1 || colIndex1Based > row.length) {
    return '';
  }
  return row[colIndex1Based - 1];
}

function serializeDate_(value) {
  if (!value) return '';
  if (value instanceof Date && !isNaN(value.getTime())) {
    return value.toISOString();
  }
  return String(value);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
