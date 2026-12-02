function showToast(message) {
  const toast = document.getElementById('toastNotification');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(window.__claimsToastTimer);
  window.__claimsToastTimer = window.setTimeout(() => toast.classList.remove('show'), 1800);
}

function setClaimTypeFromShortcut(type) {
  const claimType = document.getElementById('claimType');
  const settlementClaimType = document.getElementById('settlementClaimType');
  if (claimType) claimType.value = type;
  if (settlementClaimType) settlementClaimType.value = type;
  if (typeof handleClaimTypeChange === 'function') handleClaimTypeChange();
  const targetId = { settlement: 'settlementCalculatorPanel', arrangements: 'paymentArrangementsPanel' }[type] || 'claimWorkspace';
  requestAnimationFrame(() => {
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function getPreferredTheme() {
  const savedTheme = localStorage.getItem('claimsGeneratorTheme');
  if (savedTheme === 'dark' || savedTheme === 'light') return savedTheme;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  document.body.classList.toggle('dark-mode', isDark);
  const toggle = document.getElementById('floatingThemeToggle');
  if (toggle) {
    toggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    toggle.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    const sunSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
    const moonSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    toggle.innerHTML = isDark ? sunSVG : moonSVG;
  }
}

function toggleDarkMode() {
  const currentTheme = document.documentElement.getAttribute('data-theme') || getPreferredTheme();
  const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('claimsGeneratorTheme', nextTheme);
  localStorage.setItem('claimsGeneratorDarkMode', nextTheme === 'dark' ? 'true' : 'false');
  applyTheme(nextTheme);
}

function initializeTheme() {
  const legacyPreference = localStorage.getItem('claimsGeneratorDarkMode');
  if (!localStorage.getItem('claimsGeneratorTheme') && legacyPreference === 'true') {
    localStorage.setItem('claimsGeneratorTheme', 'dark');
  }
  applyTheme(getPreferredTheme());

  if (window.matchMedia) {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener?.('change', (event) => {
      if (!localStorage.getItem('claimsGeneratorTheme')) {
        applyTheme(event.matches ? 'dark' : 'light');
      }
    });
  }
}

function initializeUIEnhancements() {
  initializeTheme();
}

document.addEventListener('DOMContentLoaded', initializeUIEnhancements);
