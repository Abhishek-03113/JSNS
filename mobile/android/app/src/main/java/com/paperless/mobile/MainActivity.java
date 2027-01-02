package com.paperless.mobile;

import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.facebook.react.ReactActivity;

public final class MainActivity extends ReactActivity {
    @Override protected String getMainComponentName() { return "Paperless"; }

    /** Android 15 and later draw apps under the system bars. Keep the page clear of them and of the keyboard. */
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(0xFFFFFFFD);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowCompat.getInsetsController(getWindow(), content).setAppearanceLightStatusBars(true);
        WindowCompat.getInsetsController(getWindow(), content).setAppearanceLightNavigationBars(true);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets edge = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
