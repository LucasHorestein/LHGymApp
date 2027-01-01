package io.github.lucashorestein.lhgym;

import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Pinta las barras del sistema (hora y navegación) con el fondo del tema de la app.
@CapacitorPlugin(name = "Barras")
public class BarrasPlugin extends Plugin {

    @PluginMethod
    public void pintar(PluginCall call) {
        int color;
        try {
            color = Color.parseColor(call.getString("color", "#0d0a07"));
        } catch (IllegalArgumentException e) {
            call.reject("Color inválido");
            return;
        }
        boolean fondoClaro = Boolean.TRUE.equals(call.getBoolean("claro", false));
        getActivity().runOnUiThread(() -> {
            Window w = getActivity().getWindow();
            w.getDecorView().setBackgroundColor(color);
            ((View) getBridge().getWebView().getParent()).setBackgroundColor(color);
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
            c.setAppearanceLightStatusBars(fondoClaro);
            c.setAppearanceLightNavigationBars(fondoClaro);
            call.resolve();
        });
    }
}
