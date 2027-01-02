// The two pages needed before connecting are the same build the server serves.
// Inline their local assets so the example and file picker also work offline.
import {ASSETS} from '../paperless/src/generated/assets.ts';

export const local = 'https://paperless.invalid/';
export function page(name: 'login' | 'builder') {
  const icon = 'data:image/svg+xml,' + encodeURIComponent(ASSETS['favicon.svg'].body);
  let html = ASSETS[name + '.html'].body
    // Render immediately when fonts are unavailable or slow.
    .replace(
      'href="https://fonts.googleapis.com/css2',
      `media="print" onload="this.media='all'" href="https://fonts.googleapis.com/css2`
    )
    .replace(/\/assets\/favicon\.svg[^"]*/g, () => icon)
    .replace(
      /<link rel="stylesheet" href="\/assets\/styles.css[^"]*">/,
      () => '<style>' + ASSETS['styles.css'].body + '</style>'
    )
    .replace(
      /<script type="module" src="\/assets\/[^"]+"><\/script>/,
      () =>
        '<script type="module">' +
        ASSETS[name + '.js'].body.replace(/<\/script/gi, '<\\/script') +
        '</script>'
    );

  // Follow the language switch on the shared header.
  html = html.replace('</head>', '<style>html:lang(mr) .en,html:lang(en) .mr{display:none}</style></head>');
  if (name === 'login') {
    html = html
      .replace(
        '<a class="btn btn-primary btn-lg" id="go"',
        `
      <div class="field"><label for="site"><span class="en">Paperless site</span><span class="mr">Paperless संकेतस्थळ</span></label>
      <input id="site" type="url" autocomplete="url" placeholder="https://school.example.org"></div>
      <a class="btn btn-primary btn-lg" id="go"`
      )
      .replace(
        '</body>',
        `<script>
        if (!window.AbortSignal || !AbortSignal.any) {
          const warning = document.createElement('p');
          warning.className = 'status error';
          warning.textContent = 'Update Android System WebView to use all Paperless features.';
          document.getElementById('go').before(warning);
        }
        const site = document.getElementById('site');
        site.value = localStorage.getItem('site') || '';
        document.getElementById('go').onclick = event => {
          event.preventDefault();
          localStorage.setItem('site',site.value);
          window.ReactNativeWebView.postMessage(site.value);
        };
        const preview = document.createElement('button');
        preview.className = 'text-btn';
        preview.innerHTML = '<span class="en">Try a quiz offline</span><span class="mr">ऑफलाइन प्रश्नमंजुषा वापरून पहा</span>';
        preview.onclick = () => window.ReactNativeWebView.postMessage('preview:');
        document.getElementById('go').after(preview);
      </script></body>`
      );
  } else {
    html = html
      .replace('<body ', '<body data-preview ')
      .replace('</head>', '<style>.nav,.account-menu,main>.tabs,#make{display:none}</style></head>')
      .replace(
        '</body>',
        `<script>
        const exit = document.querySelector('.brand');
        exit.onclick = event => {event.preventDefault();window.ReactNativeWebView.postMessage('exit');};
        document.querySelector('main').prepend(Object.assign(document.createElement('button'),
          {className:'text-btn', innerHTML:'<span class="en">Exit offline preview</span><span class="mr">ऑफलाइन पूर्वावलोकन बंद करा</span>', onclick:exit.onclick}));
      </script></body>`
      );
  }
  return {html, baseUrl: local};
}
