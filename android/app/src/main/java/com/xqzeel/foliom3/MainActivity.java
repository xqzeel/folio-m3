package com.xqzeel.foliom3;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VaultSafPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
