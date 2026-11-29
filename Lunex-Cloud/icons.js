/* Small, local icon set for Lunex Cloud. No third-party icon runtime is loaded. */
(() => {
  const paths = {
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'arrow-up-right': '<path d="M7 17 17 7M7 7h10v10"/>',
    bot: '<rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M8 16h8M2 12h2m16 0h2"/>',
    'calendar-check': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m4 5 2 2 4-4"/>',
    crown: '<path d="m2 8 5 4 5-8 5 8 5-4-2 12H4L2 8Z"/><path d="M4 20h16"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18h1.2a2 2 0 0 0 1.4-3.4 1.8 1.8 0 0 1 1.3-3.1H18a3 3 0 0 0 3-3c0-4.7-4-8.5-9-8.5Z"/><path d="M7.5 10h.01M10 7.5h.01M14 7.5h.01M16.5 10h.01"/>',
    'repeat-2': '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>',
    'scroll-text': '<path d="M8 3h12v18H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z"/><path d="M5 6H3v12h2M11 8h6m-6 4h6m-6 4h4"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
    'search-x': '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5m-12-13 4 4m0-4-4 4"/>',
    'shield-check': '<path d="M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
    'sliders-horizontal': '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',
    zap: '<path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>'
  };
  const ns = 'http://www.w3.org/2000/svg';
  function createIcons(root = document) {
    root.querySelectorAll('i[data-lucide]').forEach(node => {
      const name = node.getAttribute('data-lucide');
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '24');
      svg.setAttribute('height', '24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      if (node.getAttribute('class')) svg.setAttribute('class', node.getAttribute('class'));
      svg.innerHTML = paths[name] || '<circle cx="12" cy="12" r="8"/><path d="M12 8v4m0 4h.01"/>';
      node.replaceWith(svg);
    });
  }
  window.lucide = { createIcons };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => createIcons());
  else createIcons();
})();
