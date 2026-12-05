function isHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function escapeCssUrl(url) {
  return url.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

const VALID_THEMES = ['light', 'dark', 'auto'];

function resolveTheme(value) {
  if (typeof value !== 'string') return 'auto';
  const theme = value.trim().toLowerCase();
  return VALID_THEMES.includes(theme) ? theme : 'auto';
}

export function applyUserTheme(settings = {}) {
  const root = document.documentElement;
  const main = typeof settings.primaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(settings.primaryColor)
    ? settings.primaryColor
    : '#3b82f6';
  const secondary = typeof settings.secondaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(settings.secondaryColor)
    ? settings.secondaryColor
    : '#60a5fa';
  const radius = Number.isInteger(settings.radius) && settings.radius >= 0 && settings.radius <= 30
    ? settings.radius
    : 10;

  root.style.setProperty('--color-primary', main);
  root.style.setProperty('--color-secondary', secondary);
  root.style.setProperty('--radius', `${radius}px`);

  const theme = resolveTheme(settings.theme);
  if (theme === 'auto') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', theme);
  }

  const image = typeof settings.backgroundImage === 'string' ? settings.backgroundImage.trim() : '';
  if (isHttpUrl(image)) {
    root.style.setProperty('--bg-image', `url("${escapeCssUrl(image)}")`);
    document.body.classList.add('has-background');
  } else {
    root.style.removeProperty('--bg-image');
    document.body.classList.remove('has-background');
  }
}
