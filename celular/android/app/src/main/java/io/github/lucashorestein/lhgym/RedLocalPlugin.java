package io.github.lucashorestein.lhgym;

import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

// Desde Android 17 hace falta permiso ("Dispositivos cercanos") para hablar con la compu por el wifi.
@CapacitorPlugin(name = "RedLocal", permissions = @Permission(alias = "red", strings = { RedLocalPlugin.PERMISO }))
public class RedLocalPlugin extends Plugin {

    static final String PERMISO = "android.permission.ACCESS_LOCAL_NETWORK";

    private boolean permitido() {
        return Build.VERSION.SDK_INT < 37 ||
            ContextCompat.checkSelfPermission(getContext(), PERMISO) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void pedir(PluginCall call) {
        if (permitido()) responder(call);
        else requestPermissionForAlias("red", call, "responder");
    }

    @PermissionCallback
    private void responder(PluginCall call) {
        call.resolve(new JSObject().put("permitido", permitido()));
    }
}
