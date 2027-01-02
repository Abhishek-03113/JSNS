package com.paperless.mobile;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.facebook.react.bridge.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** Encrypt the server and token together so they cannot be swapped independently. */
public final class DeviceSession extends ReactContextBaseJavaModule {
    private static final String ALIAS = "paperless.session";
    private final SharedPreferences prefs;

    DeviceSession(ReactApplicationContext context) {
        super(context);
        prefs = context.getSharedPreferences(ALIAS, 0);
    }

    @Override public String getName() { return "DeviceSession"; }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }

    // The web frontend uses same-origin requests. Never expose the credential to page scripts.
    @ReactMethod public void attach(String token, Promise result) {
        UiThreadUtil.runOnUiThread(() -> {
            String cookie = "__Host-paperless_mobile=" + token + "; Path=/; HttpOnly; Secure; SameSite=Strict";
            android.webkit.CookieManager.getInstance().setCookie(PaperlessWebView.ORIGIN, cookie, accepted -> {
                if (accepted) result.resolve(null);
                else result.reject("cookie", "Could not start the session. Update Android System WebView.");
            });
        });
    }

    @ReactMethod public void save(String value, Promise result) {
        try {
            SharedPreferences.Editor edit = prefs.edit().clear();
            if (value != null) {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key());
                byte[] data = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
                edit.putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
                edit.putString("data", Base64.encodeToString(data, Base64.NO_WRAP));
            }
            if (edit.commit()) result.resolve(null);
            else result.reject("storage", "Could not update device storage.");
        } catch (Exception e) { result.reject("storage", e); }
    }

    @ReactMethod public void read(Promise result) {
        try {
            String data = prefs.getString("data", null);
            if (data == null) { result.resolve(null); return; }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            byte[] iv = Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP);
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            result.resolve(new String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), StandardCharsets.UTF_8));
        } catch (Exception e) { result.reject("storage", e); }
    }
}
