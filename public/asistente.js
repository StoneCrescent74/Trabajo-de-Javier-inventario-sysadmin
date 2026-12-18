function answer(question, rows) {
  const q = question.toLowerCase().replace(/[¿?]/g, '').trim();
  if (/traslad|mover/.test(q)) return 'Pulsa Editar, selecciona el destino y guarda. Puedes comprobar el cambio en Historial.';
  if (/exportar|descargar/.test(q)) return 'Descargar CSV exporta todos tus equipos sin archivar, aunque hayas aplicado filtros.';
  if (!rows.length) return 'No hay equipos disponibles.';
  const limit = q.match(/menos de (\d+)\s*gb/);
  const room = q.match(/(?:aula|sala) (.+)$/);
  const search = q.match(/^buscar (.+)$/);
  let result;
  let field;
  if (limit) {
    field = 'ram_gb';
    result = rows.filter(a => Number(a.ram_gb) > 0 && Number(a.ram_gb) < Number(limit[1]));
  } else if (room) {
    field = 'espacio';
    result = rows.filter(a => String(a.espacio).toLowerCase() === room[1]);
  } else if (search) {
    result = rows.filter(a => Object.values(a).some(v => matches(String(v ?? ''), search[1])));
  } else if (q.includes('mantenimiento')) {
    field = 'estado';
    result = rows.filter(a => String(a.estado).toLowerCase() === 'en mantenimiento');
  } else if (['resumen', 'cuántos equipos hay', 'cuantos equipos hay'].includes(q)) {
    const rooms = new Set(rows.filter(a => locationFields.some(field => a[field])).map(a => JSON.stringify(locationFields.map(field => a[field]))));
    return rows.length + ' equipos · ' + rooms.size + ' espacios identificados.';
  } else {
    return 'No reconozco esa consulta. Prueba «buscar Linux», «aula 101», «resumen» o «menos de 16 GB».';
  }
  if (field && !rows.some(a => a[field])) return 'Faltan datos de ' + field + '.';
  return result.length + (result.length === 1 ? ' coincidencia. ' : ' coincidencias. ') + result.slice(0, 20).map(a => a.nombre).join(', ')
    + (result.length > 20 ? '… (primeras 20)' : '');
}

const fileInput = document.querySelector('#csv-file');
const log = document.querySelector('#messages');
const sourceLabel = document.querySelector('#source');
let csvRows = null;

function message(text) {
  const line = document.createElement('p');
  line.textContent = text;
  if (text.startsWith('Tú · ')) line.className = 'mine';
  log.append(line);
  log.scrollTop = log.scrollHeight;
}

function resetChat() {
  csvRows = null;
  fileInput.value = '';
  log.replaceChildren();
  document.querySelector('#question').value = '';
  sourceLabel.textContent = 'Fuente actual · Inventario';
}

document.querySelector('#clear-chat').onclick = resetChat;
fileInput.onchange = async () => {
  const file = fileInput.files[0];
  if (!file) return;
  try {
    if (file.size > 1000000) throw new Error();
    const text = await file.text();
    if (fileInput.files[0] !== file) return;
    const parsed = Papa.parse(text, {
      header: true, skipEmptyLines: 'greedy', delimitersToGuess: [',', ';'],
      transformHeader: key => key.trim().toLowerCase(),
    });
    if (parsed.errors.length || !parsed.data.length || parsed.meta.renamedHeaders ||
        parsed.data.some(a => !a.nombre?.trim())) throw new Error();
    csvRows = parsed.data;
    log.replaceChildren();
    sourceLabel.textContent = 'Fuente actual · ' + file.name;
    message(answer('resumen', csvRows));
  } catch {
    resetChat();
    message('CSV no válido. Comprueba el tamaño, la columna nombre y los separadores (coma o punto y coma).');
  }
};

document.querySelector('#ask').onsubmit = event => {
  event.preventDefault();
  const input = document.querySelector('#question');
  message('Tú · ' + input.value);
  message('Asistente · ' + answer(input.value, csvRows ?? inventory));
  input.value = '';
};

const launcher = document.querySelector('#launcher');
const chatPanel = document.querySelector('#bot');
function toggleChat(open) {
  chatPanel.hidden = !open;
  launcher.setAttribute('aria-expanded', String(open));
  if (open) {
    if (!log.children.length) message('¿Qué quieres consultar? Elige una pregunta o busca un equipo, programa o aula.');
    document.querySelector('#question').focus({preventScroll:true});
  } else launcher.focus({preventScroll:true});
}
launcher.onclick = () => toggleChat(chatPanel.hidden);
launcher.disabled = false;
document.querySelector('#close-chat').onclick = () => toggleChat(false);
document.querySelector('#attach').onclick = () => fileInput.click();
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !chatPanel.hidden) toggleChat(false);
});
document.querySelectorAll('#quick button').forEach(button => {
  button.onclick = () => {
    document.querySelector('#question').value = button.textContent;
    document.querySelector('#ask').requestSubmit();
  };
});
