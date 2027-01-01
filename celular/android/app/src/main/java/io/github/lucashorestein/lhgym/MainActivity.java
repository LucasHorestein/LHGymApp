package io.github.lucashorestein.lhgym;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ImprimirPlugin.class);
        registerPlugin(BarrasPlugin.class);
        registerPlugin(RedLocalPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
