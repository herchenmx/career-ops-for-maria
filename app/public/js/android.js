// On Android, ask for Chrome itself: an installed app would otherwise open links inside itself.
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[target="_blank"]');
  if (!link || !/Android/i.test(navigator.userAgent) || !/^https?:$/.test(link.protocol) || link.origin === location.origin) return;
  e.preventDefault();
  const scheme = link.protocol.slice(0, -1);
  location.href = `intent://${link.href.slice(scheme.length + 3).replace(/#.*$/, '')}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(link.href)};end`;
});
