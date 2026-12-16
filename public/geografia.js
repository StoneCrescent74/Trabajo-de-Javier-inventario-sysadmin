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
