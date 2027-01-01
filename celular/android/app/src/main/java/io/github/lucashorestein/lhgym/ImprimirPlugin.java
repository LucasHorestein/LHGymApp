package io.github.lucashorestein.lhgym;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Abre la impresión de Android (que permite "Guardar como PDF") con el HTML que arma la app.
@CapacitorPlugin(name = "Imprimir")
public class ImprimirPlugin extends Plugin {

    private WebView pagina; // se retiene: si se libera antes, la impresión sale vacía

    @PluginMethod
    public void imprimir(PluginCall call) {
        String html = call.getString("html");
        String nombre = call.getString("nombre", "Rutina");
        if (html == null) {
            call.reject("Falta html");
            return;
        }
        getActivity().runOnUiThread(() -> {
            pagina = new WebView(getActivity());
            pagina.setWebViewClient(new WebViewClient() {
                private boolean lista = false;

                @Override
                public void onPageFinished(WebView view, String url) {
                    if (lista) return;
                    lista = true;
                    PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    pm.print(nombre, view.createPrintDocumentAdapter(nombre), new PrintAttributes.Builder().build());
                    call.resolve();
                }
            });
            pagina.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }
}
