package com.paperless.mobile;

import android.app.Activity;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import com.facebook.react.bridge.*;
import java.io.*;

/** Use Android's system picker for both directions. No storage permission required. */
public final class PaperFile extends ReactContextBaseJavaModule {
    private static final int PICK = 5210, SAVE = 5211;
    private static final int MAX_BYTES = 5 * 1024 * 1024;
    private Promise pending;
    private String output;

    PaperFile(ReactApplicationContext context) {
        super(context);
        context.addActivityEventListener(new BaseActivityEventListener() {
            @Override public void onActivityResult(Activity activity, int request, int result, Intent data) {
                if ((request != PICK && request != SAVE) || pending == null) return;
                Promise promise = pending;
                String bytes = output;
                pending = null;
                output = null;
                if (result != Activity.RESULT_OK || data == null || data.getData() == null) {
                    promise.resolve(null);
                    return;
                }
                Uri uri = data.getData();
                if (!"content".equals(uri.getScheme())) {
                    promise.reject("picker", "Please select a document from Files.");
                    return;
                }
                new Thread(() -> {
                    try {
                        ContentResolver resolver = context.getContentResolver();
                        if (request == PICK) promise.resolve(read(resolver, uri));
                        else {
                            try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
                                out.write(Base64.decode(bytes, Base64.DEFAULT));
                            }
                            promise.resolve(true);
                        }
                    } catch (Exception e) { promise.reject("document", e); }
                }).start();
            }
        });
    }

    private WritableMap read(ContentResolver resolver, Uri uri) throws IOException {
        String name = null;
        try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        }
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (InputStream input = resolver.openInputStream(uri)) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (bytes.size() + count > MAX_BYTES) throw new IOException("Choose a paper under 5 MB.");
                bytes.write(buffer, 0, count);
            }
        }
        WritableMap file = Arguments.createMap();
        file.putString("name", name == null ? "paper.txt" : name);
        file.putString("base64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        return file;
    }

    @Override public String getName() { return "PaperFile"; }

    private void launch(Intent intent, int request, String bytes, Promise promise) {
        UiThreadUtil.runOnUiThread(() -> {
            Activity activity = getCurrentActivity();
            if (pending != null || activity == null) {
                promise.reject("picker", "File picker is unavailable.");
                return;
            }
            pending = promise;
            output = bytes;
            try { activity.startActivityForResult(intent.addCategory(Intent.CATEGORY_OPENABLE), request); }
            catch (Exception e) {
                pending = null;
                output = null;
                promise.reject("picker", e);
            }
        });
    }

    @ReactMethod public void pick(Promise promise) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
            "text/plain", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        });
        launch(intent, PICK, null, promise);
    }

    @ReactMethod public void save(String name, String mime, String base64, Promise promise) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        launch(intent, SAVE, base64, promise);
    }
}
