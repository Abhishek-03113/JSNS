package com.paperless.mobile;

import android.app.Application;
import com.facebook.react.*;
import com.facebook.react.bridge.*;
import com.facebook.react.modules.network.OkHttpClientProvider;
import com.facebook.react.soloader.OpenSourceMergedSoMapping;
import com.facebook.react.uimanager.ViewManager;
import com.facebook.soloader.SoLoader;
import java.util.*;

public final class MainApplication extends Application implements ReactApplication {
    private final ReactNativeHost host = new ReactNativeHost(this) {
        @Override public boolean getUseDeveloperSupport() { return BuildConfig.DEBUG; }
        @Override protected String getJSMainModuleName() { return "index"; }
        @Override protected List<ReactPackage> getPackages() {
            List<ReactPackage> packages = new PackageList(this).getPackages();
            packages.removeIf(p -> p instanceof com.reactnativecommunity.webview.RNCWebViewPackage);
            packages.add(new PaperlessWebView());
            packages.add(new ReactPackage() {
                @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
                    return Arrays.asList(new DeviceSession(context), new GoogleAccess(context));
                }
                @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
                    return Collections.emptyList();
                }
            });
            return packages;
        }
    };

    @Override public ReactNativeHost getReactNativeHost() { return host; }
    @Override public ReactHost getReactHost() { return null; }
    @Override public void onCreate() {
        super.onCreate();
        // React Native fetch on Android ignores redirect: "error". Prevent forwarding
        // a Google code to a redirect target before the request leaves OkHttp.
        OkHttpClientProvider.setOkHttpClientFactory(() -> OkHttpClientProvider.createClientBuilder()
            .followRedirects(false).followSslRedirects(false).build());
        try {
            SoLoader.init(this, OpenSourceMergedSoMapping.INSTANCE);
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Unable to load React Native", e);
        }
    }
}
