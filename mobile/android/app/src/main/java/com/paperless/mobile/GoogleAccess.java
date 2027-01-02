package com.paperless.mobile;

import android.app.Activity;
import android.content.Intent;
import com.facebook.react.bridge.*;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.ArrayList;
import java.util.List;

/** Google Play services handles account selection and consent. Return only the server code. */
public final class GoogleAccess extends ReactContextBaseJavaModule {
    private static final int AUTHORIZE = 5212;
    private Promise pending;

    GoogleAccess(ReactApplicationContext context) {
        super(context);
        context.addActivityEventListener(new BaseActivityEventListener() {
            @Override public void onActivityResult(Activity activity, int request, int result, Intent data) {
                if (request != AUTHORIZE || pending == null) return;
                if (result != Activity.RESULT_OK || data == null) {
                    fail("Google sign-in was cancelled.");
                    return;
                }
                try {
                    complete(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data));
                } catch (ApiException error) {
                    failed(error);
                }
            }
        });
    }

    @Override public String getName() { return "GoogleAccess"; }

    @ReactMethod public void authorize(String clientId, ReadableArray scopes, boolean askAgain, Promise promise) {
        UiThreadUtil.runOnUiThread(() -> {
            Activity activity = getCurrentActivity();
            if (activity == null || pending != null) {
                promise.reject("busy", "Sign-in is unavailable. Try again.");
                return;
            }
            pending = promise;
            try {
                List<Scope> requested = new ArrayList<>();
                for (int i = 0; i < scopes.size(); i++) requested.add(new Scope(scopes.getString(i)));
                AuthorizationRequest.Builder request = AuthorizationRequest.builder()
                    .setRequestedScopes(requested)
                    .requestOfflineAccess(clientId);
                // Consent is only needed again when the server has lost its refresh token.
                if (askAgain) request.setPrompt(AuthorizationRequest.Prompt.CONSENT);
                Identity.getAuthorizationClient(activity).authorize(request.build())
                    .addOnSuccessListener(result -> {
                        if (!result.hasResolution()) {
                            complete(result);
                            return;
                        }
                        try {
                            activity.startIntentSenderForResult(result.getPendingIntent().getIntentSender(),
                                AUTHORIZE, null, 0, 0, 0);
                        } catch (Exception error) { failed(error); }
                    })
                    .addOnFailureListener(this::failed)
                    .addOnCanceledListener(() -> fail("Google sign-in was cancelled."));
            } catch (RuntimeException error) { failed(error); }
        });
    }

    private void complete(AuthorizationResult result) {
        String code = result.getServerAuthCode();
        if (code == null || code.isEmpty()) {
            fail("Google did not return a sign-in code.");
            return;
        }
        pending.resolve(code);
        pending = null;
    }

    private void failed(Exception error) {
        String status = error instanceof ApiException ? " (" + ((ApiException) error).getStatusCode() + ")" : "";
        fail("Google authorization failed" + status + ". Check Google Play services and the Android OAuth client.");
    }

    private void fail(String message) {
        pending.reject("google", message);
        pending = null;
    }
}
