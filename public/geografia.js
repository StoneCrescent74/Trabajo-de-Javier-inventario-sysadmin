const geoForm = document.querySelector('#asset-form');
const { pais, region, localidad } = geoForm.elements;
const geoStatus = document.querySelector('#geo-status');
let countries = [];
let places = [];
let lookup = 0;

function normalized(value) {
  return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function suggest(id, values) {
  const unique = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  document.getElementById(id).replaceChildren(...unique.map(name => new Option(name, name)));
}

function suggestCities() {
  const area = normalized(region.value);
  const prefix = normalized(localidad.value);
  const cities = places.filter(([city, zone]) =>
    (!area || normalized(zone) === area) && normalized(city).startsWith(prefix));
  suggest('localidades', cities.slice(0, 100).map(([city]) => city));
}

async function loadPlaces() {
  const current = ++lookup;
  places = [];
  suggest('regiones', []);
  suggestCities();
  const country = countries.find(c => normalized(c.name) === normalized(pais.value));
  geoStatus.textContent = 'Elige un país para ver sugerencias.';
  if (!country) return;
  try {
    const response = await fetch('/api/paises/' + country.code);
    const data = await response.json();
    if (current !== lookup) return;
    places = data;
    suggest('regiones', places.map(([, zone]) => zone));
    suggestCities();
    geoStatus.textContent = 'Escribe las primeras letras de la localidad.';
  } catch {
    if (current === lookup) geoStatus.textContent = 'Sugerencias no disponibles.';
  }
}

pais.addEventListener('input', () => {
  region.value = localidad.value = '';
  loadPlaces();
});
pais.onchange = () => {
  const match = countries.find(c => normalized(c.name) === normalized(pais.value));
  if (match) pais.value = match.name;
};
region.oninput = () => {
  localidad.value = '';
  suggestCities();
};
localidad.oninput = suggestCities;
localidad.onchange = () => {
  const matches = places.filter(([city]) => normalized(city) === normalized(localidad.value));
  if (matches.length === 1 && !region.value) region.value = matches[0][1];
};
geoForm.addEventListener('reset', () => queueMicrotask(loadPlaces));
fetch('/api/paises').then(response => response.json()).then(data => {
  countries = data;
  suggest('paises', countries.map(c => c.name));
  loadPlaces();
}).catch(() => { geoStatus.textContent = 'Sugerencias no disponibles.'; });

function enablePicker(input) {
  const menu = document.createElement('div');
  menu.className = 'choices';
  menu.id = 'choices-' + input.name;
  menu.setAttribute('role','listbox');
  menu.hidden = true;
  input.parentElement.classList.add('picker');
  input.parentElement.append(menu);
  input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls',menu.id);
  input.setAttribute('aria-expanded','false');
  let active = -1;
  let filtering = false;
  function close() {
    menu.hidden = true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function choose(name) {
    if (input.value !== name) {
      input.value = name;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }
    close();
    input.blur();
  }
  function draw() {
    if (document.activeElement !== input) return;
    const prefix = filtering ? normalized(input.value) : '';
    let values;
    if (input === localidad) {
      const area = normalized(region.value);
      values = places.filter(([, zone]) => !area || normalized(zone) === area).map(([name]) => name);
    } else {
      values = Array.from(document.getElementById(input.dataset.options).options, item => item.value);
    }
    const names = [...new Set(values.filter(name => normalized(name).startsWith(prefix)))];
    if (input === localidad) names.sort((a,b) => a.localeCompare(b,'es'));
    active = -1;
    close();
    menu.replaceChildren();
    if (!names.length) return;
    let count = 0;
    function more() {
      const fragment = document.createDocumentFragment();
      for (const name of names.slice(count, count + (input === localidad ? 100 : names.length))) {
        const option = document.createElement('div');
        option.setAttribute('role','option');
        option.id = menu.id + '-' + count++;
        option.textContent = name;
        option.onclick = event => { event.preventDefault(); choose(name); };
        fragment.append(option);
      }
      menu.append(fragment);
    }
    more();
    menu.onscroll = () => {
      if (count < names.length && menu.scrollTop + menu.clientHeight >= menu.scrollHeight - 40) more();
    };
    menu.hidden = false;
    menu.scrollTop = 0;
    input.setAttribute('aria-expanded','true');
  }
  menu.onmousedown = e => e.preventDefault();
  input.onclick = () => { input.select(); filtering = false; draw(); };
  input.addEventListener('focus', () => { filtering = false; input.select(); draw(); });
  input.addEventListener('input', () => { filtering = true; draw(); });
  input.addEventListener('blur',close);
  input.onkeydown = event => {
    if (event.key === 'Escape') return close();
    if (event.key === 'Enter' && !menu.hidden) {
      event.preventDefault();
      if (active >= 0) choose(menu.children[active].textContent);
      else close();
    }
    if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if (menu.hidden) draw();
    if (menu.hidden) return;
    menu.children[active]?.removeAttribute('aria-selected');
    active = Math.max(0, Math.min(menu.children.length-1,active+(event.key === 'ArrowDown' ? 1 : -1)));
    const option = menu.children[active];
    option.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView({block:'nearest'});
  };
  if (input !== localidad) new MutationObserver(draw).observe(document.getElementById(input.dataset.options),{childList:true});
  else new MutationObserver(draw).observe(document.getElementById('localidades'),{childList:true});
}
[pais,region,localidad].forEach(enablePicker);
