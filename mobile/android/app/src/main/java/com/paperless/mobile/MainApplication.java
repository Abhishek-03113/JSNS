package com.paperless.mobile;

import android.app.Application;
import com.facebook.react.*;
import com.facebook.react.bridge.*;
import com.facebook.react.shell.MainReactPackage;
import com.facebook.react.soloader.OpenSourceMergedSoMapping;
import com.facebook.react.uimanager.ViewManager;
import com.facebook.soloader.SoLoader;
import java.util.*;

public final class MainApplication extends Application implements ReactApplication {
    private final ReactNativeHost host = new ReactNativeHost(this) {
        @Override public boolean getUseDeveloperSupport() { return BuildConfig.DEBUG; }
        @Override protected String getJSMainModuleName() { return "index"; }
        @Override protected List<ReactPackage> getPackages() {
            return Arrays.asList(new MainReactPackage(), new ReactPackage() {
                @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
                    return Arrays.asList(new DeviceSession(context), new PaperFile(context), new GoogleAccess(context));
                }
                @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
                    return Collections.emptyList();
                }
            });
        }
    };

    @Override public ReactNativeHost getReactNativeHost() { return host; }
    @Override public ReactHost getReactHost() { return null; }
    @Override public void onCreate() {
        super.onCreate();
        try {
            SoLoader.init(this, OpenSourceMergedSoMapping.INSTANCE);
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Unable to load React Native", e);
        }
    }
}
