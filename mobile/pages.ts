// The two pages needed before connecting are the same build the server serves.
// Inline their local assets so the example and file picker also work offline.
import {ASSETS} from '../paperless/src/generated/assets.ts';
import {ORIGIN} from './api.ts';

export const local = 'https://paperless.invalid/';
export function page(name: 'login' | 'builder') {
  const image = (name: string) => 'data:image/svg+xml,' + encodeURIComponent(ASSETS[name].body);
  let html = ASSETS[name + '.html'].body
    // Render immediately when fonts are unavailable or slow.
    .replaceAll(
      'href="https://fonts.googleapis.com/css2',
      `media="print" onload="this.media='all'" href="https://fonts.googleapis.com/css2`
    )
    .replace(/\/assets\/((?:favicon|logo)\.svg)[^"]*/g, (_, name) => image(name))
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
  // These open in the phone's browser: the bundled page has no site of its own to go back to.
  html = html.replace(/href="(\/(?:privacy|terms|delete-account))"/g, `href="${ORIGIN}$1" target="_blank"`);
  if (name === 'login') {
    html = html.replace('<body class="welcome">', '<body class="welcome in-app">').replace(
      '</body>',
      `<script>
        if (!window.AbortSignal || !AbortSignal.any) {
          const warning = document.createElement('p');
          warning.className = 'status error';
          warning.textContent = 'Update Android System WebView to use all Paperless features.';
          document.getElementById('status').before(warning);
        }
        localStorage.removeItem('site');
        for (const link of document.querySelectorAll('[data-sign-in]')) link.onclick = event => {
          event.preventDefault();
          window.ReactNativeWebView.postMessage('sign-in');
        };
        const bar = document.createElement('div');
        bar.className = 'welcome-bar';
        bar.append(document.getElementById('actions'));
        document.body.append(bar);
        const preview = document.createElement('button');
        preview.className = 'welcome-offline';
        preview.innerHTML = '<span class="en">Try a quiz offline</span><span class="mr">ऑफलाइन चाचणी वापरून पहा</span>';
        preview.onclick = () => window.ReactNativeWebView.postMessage('preview:');
        document.getElementById('quiz-copy').append(preview);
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
