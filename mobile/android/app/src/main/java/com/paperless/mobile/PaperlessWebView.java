package com.paperless.mobile;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.*;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.*;
import com.reactnativecommunity.webview.*;
import java.util.Collections;
import java.util.List;

/** Decide synchronously on Android. The stock JS navigation callback can time out and allow a load. */
public final class PaperlessWebView extends RNCWebViewPackage {
    static final String ORIGIN = "https://paperless.abhiabhi.xyz";
    /** How Android reports the bundled pages, which load as inline HTML through loadDataWithBaseURL. */
    private static final String INLINE_PAGE = "data:text/html;charset=utf-8;base64,";

    /** Links on the privacy and account deletion pages. */
    private static boolean opensOutside(String url) {
        return url.startsWith("mailto:") || url.startsWith("https://myaccount.google.com/")
            || url.startsWith("https://developers.google.com/");
    }

    private static boolean allowed(String url) {
        return "about:blank".equals(url) || "https://paperless.invalid/".equals(url)
            || (url.startsWith(ORIGIN + "/") && !url.startsWith(ORIGIN + "/auth/"));
    }

    @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
        return Collections.singletonList(new RNCWebViewManager() {
            @Override protected void addEventEmitters(ThemedReactContext ctx, RNCWebViewWrapper wrapper) {
                wrapper.getWebView().setWebViewClient(new RNCWebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                        if (opensOutside(url)) {
                            try {
                                view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                            } catch (ActivityNotFoundException e) {
                                // No mail app or browser. The address is also written on the page.
                            }
                        }
                        return !allowed(url);
                    }

                    // POST navigations can skip shouldOverrideUrlLoading.
                    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                        String url = request.getUrl().toString();
                        if (request.isForMainFrame() && !INLINE_PAGE.equals(url) && !allowed(url))
                            return new WebResourceResponse("text/plain", "UTF-8", null);
                        return super.shouldInterceptRequest(view, request);
                    }
                });
            }
        });
    }
}
