// 最初の言葉を、ページを描く前に決める（ちらつかないように）。URL の ?lang=、前に選んだ言葉、ブラウザーの言葉の順。
// URL の ?lang= で選んだ言葉も、JP / EN のボタンと同じく、この端末に覚える（ほかのページへ移っても同じ言葉のまま）。
// 検索のロボット（Googlebot など。英語の設定で読みに来る）には、?lang= の無い住所を日本語で見せる。日本語の住所は ?lang= なし、
// 英語の住所は ?lang=en で、どちらも hreflang でつないである（vite.config.ts）。?lang=en の時は、正しい住所の印（canonical）も ?lang=en にする。
(function () {
  var KEY = 'voice-match-lang';
  var l = 'ja';
  var q = null;
  try {
    q = new URLSearchParams(location.search).get('lang');
    var s = null;
    if (q === 'en' || q === 'ja') {
      s = q;
      try {
        localStorage.setItem(KEY, q);
      } catch (e) {}
    } else {
      try {
        s = localStorage.getItem(KEY);
      } catch (e) {}
    }
    var bot = /googlebot|google-inspectiontool|bingbot|duckduckbot|yandexbot|baiduspider|applebot|crawler|spider/i.test(navigator.userAgent || '');
    l = s === 'en' || s === 'ja' ? s : bot || (navigator.language || '').toLowerCase().indexOf('ja') === 0 ? 'ja' : 'en';
  } catch (e) {}
  document.documentElement.lang = l;
  document.documentElement.dataset.lang = l;
  if (q === 'en') {
    var c = document.querySelector('link[rel="canonical"]');
    if (c) c.setAttribute('href', c.getAttribute('href') + '?lang=en');
  }
})();
