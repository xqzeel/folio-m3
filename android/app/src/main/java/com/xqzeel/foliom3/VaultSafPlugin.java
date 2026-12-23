package com.xqzeel.foliom3;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

@CapacitorPlugin(name = "VaultSaf")
public class VaultSafPlugin extends Plugin {
    private static final String PREFS = "folio_saf_prefs";
    private static final String KEY_URI = "tree_uri";

    private Uri getSavedTreeUri() {
        SharedPreferences sp = getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
        String raw = sp.getString(KEY_URI, null);
        return raw != null ? Uri.parse(raw) : null;
    }

    @PluginMethod
    public void getSavedFolder(PluginCall call) {
        Uri uri = getSavedTreeUri();
        JSObject ret = new JSObject();
        if (uri != null) {
            try {
                DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
                if (dir != null && dir.exists() && dir.canRead()) {
                    ret.put("uri", uri.toString());
                    ret.put("name", dir.getName() != null ? dir.getName() : "Vault Folder");
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {}
        }
        ret.put("uri", null);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
            Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "onFolderPicked");
    }

    @ActivityCallback
    private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Folder selection cancelled");
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            call.reject("No folder URI returned");
            return;
        }
        try {
            int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (Exception ignored) {}

        getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit()
            .putString(KEY_URI, treeUri.toString())
            .apply();

        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), treeUri);
        JSObject ret = new JSObject();
        ret.put("uri", treeUri.toString());
        ret.put("name", dir != null && dir.getName() != null ? dir.getName() : "Vault Folder");
        call.resolve(ret);
    }

    private void scanDirRecursive(DocumentFile dir, String prefix, JSArray files, int[] count) {
        DocumentFile[] children = dir.listFiles();
        if (children == null) return;
        count[0] += children.length;
        for (DocumentFile f : children) {
            String name = f.getName();
            if (name == null || name.startsWith(".")) continue;
            if (f.isDirectory()) {
                scanDirRecursive(f, prefix + name + "/", files, count);
            } else {
                String lower = name.toLowerCase(Locale.ROOT);
                if (lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".txt")) {
                    try (InputStream is = getContext().getContentResolver().openInputStream(f.getUri());
                         BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                        StringBuilder sb = new StringBuilder();
                        String line;
                        while ((line = br.readLine()) != null) {
                            sb.append(line).append("\n");
                        }
                        JSObject item = new JSObject();
                        item.put("name", prefix + name);
                        item.put("content", sb.toString());
                        item.put("lastModified", f.lastModified());
                        files.put(item);
                    } catch (Exception ignored) {}
                }
            }
        }
    }

    @PluginMethod
    public void listMarkdownFiles(PluginCall call) {
        Uri uri = getSavedTreeUri();
        if (uri == null) {
            call.reject("No folder selected");
            return;
        }
        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
        if (dir == null || !dir.isDirectory()) {
            call.reject("Folder unavailable");
            return;
        }
        JSArray files = new JSArray();
        int[] totalEntries = new int[]{0};
        scanDirRecursive(dir, "", files, totalEntries);
        JSObject ret = new JSObject();
        ret.put("files", files);
        ret.put("totalEntries", totalEntries[0]);
        call.resolve(ret);
    }

    private DocumentFile resolveFile(DocumentFile root, String relPath, boolean createIfMissing) {
        String[] parts = relPath.split("/");
        DocumentFile curr = root;
        for (int i = 0; i < parts.length - 1; i++) {
            if (parts[i].isEmpty()) continue;
            DocumentFile next = curr.findFile(parts[i]);
            if (next == null && createIfMissing) {
                next = curr.createDirectory(parts[i]);
            }
            if (next == null) return null;
            curr = next;
        }
        String fileName = parts[parts.length - 1];
        DocumentFile target = curr.findFile(fileName);
        if (target == null && createIfMissing) {
            target = curr.createFile("text/markdown", fileName);
        }
        return target;
    }

    @PluginMethod
    public void writeMarkdownFile(PluginCall call) {
        String fileName = call.getString("name");
        String content = call.getString("content", "");
        Uri uri = getSavedTreeUri();
        if (uri == null || fileName == null) {
            call.reject("Missing folder or filename");
            return;
        }
        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
        if (dir == null) {
            call.reject("Folder unavailable");
            return;
        }
        try {
            DocumentFile target = resolveFile(dir, fileName, true);
            if (target == null) {
                call.reject("Could not create file");
                return;
            }
            try (OutputStream os = getContext().getContentResolver().openOutputStream(target.getUri(), "wt")) {
                os.write(content.getBytes(StandardCharsets.UTF_8));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void deleteMarkdownFile(PluginCall call) {
        String fileName = call.getString("name");
        Uri uri = getSavedTreeUri();
        if (uri == null || fileName == null) {
            call.resolve();
            return;
        }
        DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
        if (dir != null) {
            DocumentFile target = resolveFile(dir, fileName, false);
            if (target != null) target.delete();
        }
        call.resolve();
    }

    private String toHex(int color) {
        return String.format("#%06X", (0xFFFFFF & color));
    }

    @PluginMethod
    public void getSystemPalette(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                int accentLight = getContext().getResources().getColor(android.R.color.system_accent1_600, getContext().getTheme());
                int accentDark = getContext().getResources().getColor(android.R.color.system_accent1_200, getContext().getTheme());
                int containerLight = getContext().getResources().getColor(android.R.color.system_accent1_100, getContext().getTheme());
                int containerDark = getContext().getResources().getColor(android.R.color.system_accent1_800, getContext().getTheme());
                int neutralDarkBg = getContext().getResources().getColor(android.R.color.system_neutral1_900, getContext().getTheme());
                int neutralLightBg = getContext().getResources().getColor(android.R.color.system_neutral1_50, getContext().getTheme());
                ret.put("supported", true);
                ret.put("accentLight", toHex(accentLight));
                ret.put("accentDark", toHex(accentDark));
                ret.put("containerLight", toHex(containerLight));
                ret.put("containerDark", toHex(containerDark));
                ret.put("bgDark", toHex(neutralDarkBg));
                ret.put("bgLight", toHex(neutralLightBg));
                call.resolve(ret);
                return;
            } catch (Exception ignored) {}
        }
        ret.put("supported", false);
        call.resolve(ret);
    }
}
