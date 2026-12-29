const captions = {
  Live: ['Filtra por proveedor para distinguir una entrada de dataLayer de un intento de envío a GA4.',
    'Filter by provider to distinguish a dataLayer entry from an attempted GA4 upload.'],
  Inspector: ['Compara los tres eventos de pago. El último cambia el botón de continue a confirm.',
    'Compare three payment events. The last button changes from continue to confirm.'],
  Validator: ['El plan exige un número en step. Las dos selecciones de plan enviaron texto.',
    'The plan expects a number for step. Both plan selections sent text.'],
  Flows: ['Comprueba el orden de los pasos. Aquí falta el evento final de la cotización.',
    'Check the order of steps. Here the final quote event is missing.'],
  Compare: ['Contrasta dos sesiones guardadas para ver qué se agregó, cambió o desapareció.',
    'Compare two saved sessions to see what was added, changed or removed.'],
};
const locale = document.querySelector('#locale');
const buttons = document.querySelectorAll('[data-view]');
const zoom = document.querySelector('#zoom');
const strings = document.querySelectorAll('[data-en]');
for (const node of strings) node.dataset.es = node.textContent;
let view = 'Live';
function render(lang) {
  document.documentElement.lang = lang;
  locale.lang = lang === 'es' ? 'en' : 'es';
  locale.textContent = lang === 'es' ? 'English' : 'Español';
  for (const node of strings) node.textContent = node.dataset[lang];
  for (const button of buttons) {
    const current = button.dataset.view === view;
    button.setAttribute('aria-pressed', String(current));
    if (current) zoom.firstElementChild.alt = 'EventLens · ' + button.textContent;
  }
  document.querySelector('#caption').textContent = captions[view][lang === 'es' ? 0 : 1];
  zoom.href = lang + '/' + view + '.jpg';
  zoom.firstElementChild.src = zoom.href;
}
locale.onclick = () => render(locale.lang);
for (const button of buttons) button.onclick = () => {
  view = button.dataset.view;
  render(document.documentElement.lang);
};
render(navigator.language.startsWith('es') ? 'es' : 'en');
