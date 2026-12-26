package fr.grandline.rdv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * RDV bundles the very same static web files served by GitHub Pages.
 * Native storage dialogs are isolated to the trusted, local HTTPS origin.
 */
public class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String START = APP_ORIGIN + "/assets/index.html?android=1#rdv";
    private static final int PICK_FILE = 2001;
    private static final int SAVE_FILE = 2002;

    private WebView web;
    private ValueCallback<Uri[]> chooseCallback;
    private JavaScriptReplyProxy saveReply;
    private String saveContent;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(14, 24, 34));
        setContentView(web);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        // User-selected content URIs are needed for JSON/image import.
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);
        WebView.setWebContentsDebuggingEnabled(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) {
                    // The optional Google Maps iframe uses HTTPS, never the native bridge.
                    return !"https".equalsIgnoreCase(url.getScheme());
                }
                if (isLocal(url)) return false;
                openExternal(url);
                return true;
            }

            @SuppressWarnings("deprecation")
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if (isLocal(uri)) return false;
                openExternal(uri);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                if (chooseCallback != null) chooseCallback.onReceiveValue(null);
                chooseCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                boolean image = false;
                for (String type : params.getAcceptTypes()) {
                    if (type != null && type.contains("image/")) image = true;
                }
                // The selected JSON is validated by the shared JavaScript; some
                // document providers report .json as text/plain or octet-stream.
                intent.setType(image ? "image/*" : "*/*");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivityForResult(intent, PICK_FILE);
                } catch (ActivityNotFoundException error) {
                    chooseCallback.onReceiveValue(null);
                    chooseCallback = null;
                    message("Aucun gestionnaire de fichiers disponible.");
                }
                return true;
            }

            // Do not rely on implementation-specific JavaScript dialog styling.
            @Override public boolean onJsAlert(WebView view, String url, String msg, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("RDV").setMessage(msg)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel()).show();
                return true;
            }

            @Override public boolean onJsConfirm(WebView view, String url, String msg, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("RDV").setMessage(msg)
                        .setPositiveButton("Confirmer", (d, w) -> result.confirm())
                        .setNegativeButton("Annuler", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel()).show();
                return true;
            }
        });

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "RDVAndroid",
                    Collections.singleton(APP_ORIGIN),
                    (view, incoming, origin, mainFrame, reply) -> {
                        if (!mainFrame || !isLocal(origin)) return;
                        try {
                            String raw = incoming.getData();
                            if (raw == null || raw.length() > 12_500_000) {
                                reply.postMessage("error");
                                return;
                            }
                            JSONObject request = new JSONObject(raw);
                            String type = request.optString("type");
                            if ("save".equals(type)) {
                                startSave(request, reply);
                            } else if ("open".equals(type)) {
                                openExternal(Uri.parse(request.optString("url")));
                            }
                        } catch (Exception error) {
                            reply.postMessage("error");
                        }
                    });
        }
        web.loadUrl(START);
    }

    private boolean isLocal(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme())
                && APP_HOST.equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private void openExternal(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
            message("Lien non valide.");
            return;
        }
        if (isLocal(uri)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            message("Aucune application pour ouvrir ce lien.");
        }
    }

    private void startSave(JSONObject request, JavaScriptReplyProxy reply) {
        if (saveReply != null) { reply.postMessage("error"); return; }
        String name = request.optString("name");
        String mime;
        if ("mes-rdv-sauvegarde.json".equals(name)) {
            mime = "application/json";
        } else if ("rdv-data.js".equals(name)) {
            mime = "application/javascript";
        } else {
            reply.postMessage("error");
            return;
        }
        String content = request.optString("content", "");
        if (content.isEmpty() || content.length() > 12_000_000) {
            reply.postMessage("error");
            return;
        }
        saveReply = reply;
        saveContent = content;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.setType(mime);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            startActivityForResult(intent, SAVE_FILE);
        } catch (ActivityNotFoundException error) {
            finishSave("error");
        }
    }

    private void finishSave(String result) {
        JavaScriptReplyProxy reply = saveReply;
        saveReply = null;
        saveContent = null;
        if (reply != null) {
            try { reply.postMessage(result); } catch (RuntimeException ignored) { }
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (requestCode == PICK_FILE) {
            ValueCallback<Uri[]> callback = chooseCallback;
            chooseCallback = null;
            if (callback != null) {
                Uri[] uris = resultCode == RESULT_OK && result != null
                        ? WebChromeClient.FileChooserParams.parseResult(resultCode, result) : null;
                callback.onReceiveValue(uris);
            }
        } else if (requestCode == SAVE_FILE) {
            Uri uri = result == null ? null : result.getData();
            if (resultCode != RESULT_OK || uri == null) {
                finishSave("cancelled");
                return;
            }
            if (saveContent == null) {
                finishSave("error");
                message("Relance l’export depuis RDV.");
                return;
            }
            // Write the UTF-8 bytes unchanged: readable by the PC and other Android devices.
            try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                if (stream == null) throw new IllegalStateException("Output unavailable");
                stream.write(saveContent.getBytes(StandardCharsets.UTF_8));
                stream.flush();
            } catch (Exception error) {
                finishSave("error");
                return;
            }
            finishSave("saved");
        }
    }

    private void message(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return true;}return false;})()", handled -> {
            if ("true".equals(handled)) return;
            if (web != null && web.canGoBack()) web.goBack();
            else finish();
        });
    }

    @Override protected void onDestroy() {
        if (chooseCallback != null) chooseCallback.onReceiveValue(null);
        chooseCallback = null;
        finishSave("cancelled");
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
