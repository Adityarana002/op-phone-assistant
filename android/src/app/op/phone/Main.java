package app.op.phone;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** The shell: shows the screens the laptop serves, and gives them a microphone, a voice and safe storage. */
public class Main extends Activity {
  private final Handler ui = new Handler(Looper.getMainLooper());
  private SharedPreferences prefs;
  private FrameLayout root;
  private WebView web;
  private LinearLayout panel;
  private SpeechRecognizer ear, guard;
  private Mic mic;
  private boolean askingMic, front;
  private TextToSpeech mouth;
  private boolean mouthReady, failed;
  private String pendingLang = "en-IN";
  private static final String INSTALLED = "app.op.phone.INSTALLED";
  private boolean shown;
  private int waiting = -1;
  private boolean tapped, fetching;
  private Intent confirm;
  private final BroadcastReceiver result = new BroadcastReceiver() {
    @Override public void onReceive(Context c, Intent i) {
      int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
      if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) { confirm = i.getParcelableExtra(Intent.EXTRA_INTENT); if (shown) askConfirm(); }
      else if (st != PackageInstaller.STATUS_SUCCESS) {
        // Always say why, otherwise a tap on Install looks like it did nothing.
        boolean may = getPackageManager().canRequestPackageInstalls();
        tell("noupdate", !may ? "Your phone doesn't let OP install apps yet. Turn it on here, then tap Install again." : st == PackageInstaller.STATUS_FAILURE_ABORTED ? "The install was cancelled. Tap Install to try again." : st == PackageInstaller.STATUS_FAILURE_BLOCKED ? "Your phone blocked the install. Tap Try browser." : "The update didn't install (error " + st + "). Tap Try browser.");
        if (!may && shown && tapped) try { startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); } catch (Exception e) { /* the message still says what to do */ }
        tapped = false;
      }
    }
  };
  private final Runnable late = () -> showPanel("OP's screens didn't start. If a change broke them, use the last version that worked.", true);

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    prefs = getSharedPreferences("op", MODE_PRIVATE);
    unmute();
    mic = new Mic(this, ui, new Mic.Out() {
      @Override public void tell(String what, String text) { Main.this.tell(what, text); }
      @Override public void mute(boolean on) { if (!on) unmuteSoon(); else if (lines.isEmpty() && (mouth == null || !mouth.isSpeaking())) Main.this.mute(); }
    });
    root = new FrameLayout(this);
    root.setBackgroundColor(getColor(R.color.body));
    root.setOnApplyWindowInsetsListener((v, in) -> {
      if (Build.VERSION.SDK_INT >= 30) {
        Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        v.setPadding(i.left, i.top, i.right, i.bottom);
        return WindowInsets.CONSUMED;
      }
      v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
      return in.consumeSystemWindowInsets();
    });
    setContentView(root);
    web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.body));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale));
    web.addJavascriptInterface(new Bridge(), "Native");
    web.setWebViewClient(new Client());
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    mouth = new TextToSpeech(this, st -> {
      mouthReady = st == TextToSpeech.SUCCESS;
      if (!mouthReady) return;
      mouth.setPitch(1f);
      mouth.setOnUtteranceProgressListener(new UtteranceProgressListener() {
        @Override public void onStart(String id) { ui.post(() -> mic.setTalking(true)); tell("speaking", ""); }
        @Override public void onDone(String id) { ui.post(() -> { lines.remove(id); if (lines.isEmpty()) mic.setTalking(false); }); tell("quiet", ""); }
        @Override public void onError(String id) { onError(id, TextToSpeech.ERROR); }
        // An online voice needs internet. If it fails, say the same words with a voice that's on the phone.
        @Override public void onError(String id, int code) { ui.post(() -> { Line l = lines.remove(id); if (l != null && l.online) { offlineUntil = SystemClock.elapsedRealtime() + 120000; utter(l.text, l.rate, false); } else { if (lines.isEmpty()) mic.setTalking(false); tell("quiet", ""); } }); }
        @Override public void onStop(String id, boolean cut) { ui.post(() -> { lines.remove(id); if (lines.isEmpty()) mic.setTalking(false); }); tell("quiet", ""); }
      });
    });
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(result, new IntentFilter(INSTALLED), Context.RECEIVER_NOT_EXPORTED); else registerReceiver(result, new IntentFilter(INSTALLED));
    Reminders.changed = () -> tell("reminders", "");
    if (base().isEmpty()) showPanel("Type your laptop's address to connect.", false); else load("/");
  }

  @Override protected void onStart() { super.onStart(); shown = true; if (confirm != null) askConfirm(); }
  // A waiting update goes in once the user has left the app, because installing closes it.
  @Override protected void onStop() { shown = false; super.onStop(); if (waiting >= 0) commit(); }
  @Override protected void onResume() { super.onResume(); front = true; web.onResume(); Reminders.check(this, false); tell("reminders", ""); if (failed && !base().isEmpty()) load("/"); }
  @Override protected void onPause() { front = false; mic.close(""); stopEar(); unmute(); web.onPause(); super.onPause(); }
  @Override protected void onDestroy() { Reminders.changed = null; unregisterReceiver(result); mic.close(""); stopEar(); unmute(); if (mouth != null) mouth.shutdown(); web.destroy(); super.onDestroy(); }
  @Override public void onBackPressed() { if (panel == null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }

  private String base() { return prefs.getString("address", getString(R.string.address)); }
  private boolean ours(Uri u) { Uri b = Uri.parse(base()); return b.getScheme() != null && b.getScheme().equals(u.getScheme()) && b.getAuthority() != null && b.getAuthority().equals(u.getAuthority()); }
  private void load(String path) {
    failed = false;
    mic.close("");
    ui.removeCallbacks(late);
    if (panel != null) { root.removeView(panel); panel = null; }
    web.loadUrl(base() + path);
    ui.postDelayed(late, 20000);
  }
  private void tell(String what, String text) { ui.post(() -> web.evaluateJavascript("window.onNative&&onNative(" + JSONObject.quote(what) + "," + JSONObject.quote(text) + ")", null)); }

  private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
  private TextView text(String t, int size) { TextView v = new TextView(this); v.setText(t); v.setTextSize(size); v.setTextColor(getColor(R.color.ink)); v.setPadding(0, dp(8), 0, dp(8)); return v; }
  private void showPanel(String why, boolean loaded) {
    failed = loaded;
    mic.close("");
    ui.removeCallbacks(late);
    if (panel != null) root.removeView(panel);
    panel = new LinearLayout(this);
    panel.setOrientation(LinearLayout.VERTICAL);
    panel.setPadding(dp(24), dp(72), dp(24), dp(24));
    panel.setBackgroundColor(getColor(R.color.body));
    panel.setClickable(true);
    panel.addView(text("OP", 34));
    panel.addView(text(why, 17));
    EditText box = new EditText(this);
    box.setHint("laptop.something.ts.net");
    box.setContentDescription("Laptop address");
    box.setText(base().replaceFirst("^http://", ""));
    box.setTextColor(getColor(R.color.ink));
    box.setSingleLine(true);
    box.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    panel.addView(box);
    Button go = new Button(this);
    go.setText("Connect");
    go.setAllCaps(false);
    go.setOnClickListener(v -> {
      String a = box.getText().toString().trim().replaceAll("/+$", "");
      if (!a.matches("(?i)https?://.*")) a = "http://" + a;
      Uri u = Uri.parse(a);
      String h = u.getHost();
      if (h == null || !(h.endsWith(".ts.net") || h.equals("127.0.0.1"))) { showPanel("That should end in .ts.net. You'll find it in the Tailscale app, under your laptop's name.", false); return; }
      a = u.getScheme().toLowerCase(Locale.ROOT) + "://" + u.getAuthority().toLowerCase(Locale.ROOT);
      // A phone key belongs to one laptop, so it never goes to a different address.
      if (!a.equals(base())) prefs.edit().remove("page_key").apply();
      prefs.edit().putString("address", a).apply();
      load("/");
    });
    panel.addView(go);
    if (loaded) {
      Button old = new Button(this);
      old.setText("Use the last version that worked");
      old.setAllCaps(false);
      old.setOnClickListener(v -> load("/good/"));
      panel.addView(old);
    }
    root.addView(panel, new FrameLayout.LayoutParams(-1, -1));
  }

  private class Client extends WebViewClient {
    // New screens ask for the mic themselves. Opening it again makes no sound.
    @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { mic.close(""); }
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if (ours(r.getUrl())) return false;
      openOutside(r.getUrl());
      return true;
    }
    @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) showPanel("I can't reach your laptop. Check that it's on, OP is running there, and Tailscale is on for both.", true); }
    @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) showPanel("Your laptop answered, but OP isn't running there. Open \"Start OP\" in the OP folder.", true); }
  }
  /** Android only shows its question while it's undecided. After a no, the phone's settings are the only way. */
  private void allowNotes() {
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && (!prefs.getBoolean("asked_notes", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
      prefs.edit().putBoolean("asked_notes", true).apply();
      requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 3);
      return;
    }
    try { startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); } catch (Exception e) { tell("noheard", "Turn on notifications for OP in your phone's settings."); }
  }
  private void openOutside(Uri u) {
    if (!"http".equals(u.getScheme()) && !"https".equals(u.getScheme())) return;
    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { tell("noheard", "I couldn't open that link."); }
  }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] got) {
    if (code == 3) { Reminders.check(this, false); tell("reminders", ""); return; }
    if (code == 2) {
      askingMic = false;
      if (got.length == 0) return;
      if (got[0] == PackageManager.PERMISSION_GRANTED) openMic(pendingLang);
      else tell("micoff", "I need the microphone to hear you. You can allow it in the phone's settings for OP.");
      return;
    }
    if (got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED) startEar(pendingLang);
    else tell("noheard", "I need the microphone to hear you. You can allow it in the phone's settings for OP.");
  }
  /** The phone's speech service dings when the mic opens and closes, on the media volume. Mute that while listening, never while OP talks.
      The saved flag undoes a mute left behind if the app was killed. */
  private final Runnable loud = this::unmute;
  private void mute() {
    ui.removeCallbacks(loud);
    AudioManager a = getSystemService(AudioManager.class);
    if (a == null || a.isStreamMute(AudioManager.STREAM_MUSIC)) return;
    prefs.edit().putBoolean("muted", true).commit();
    try { a.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0); } catch (SecurityException e) { /* then it dings */ }
  }
  private void unmute() {
    ui.removeCallbacks(loud);
    if (!prefs.getBoolean("muted", false)) return;
    AudioManager a = getSystemService(AudioManager.class);
    try { if (a != null) a.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0); } catch (SecurityException e) { return; }
    prefs.edit().putBoolean("muted", false).apply();
  }
  private void unmuteSoon() { ui.removeCallbacks(loud); ui.postDelayed(loud, 2500); }
  /** Android's own on-device listener has no ding. Languages it can't do go to the phone's usual speech service. */
  private final java.util.Set<String> refused = java.util.concurrent.ConcurrentHashMap.newKeySet();
  private boolean local(String lang) { return Build.VERSION.SDK_INT >= 31 && !refused.contains(lang) && SpeechRecognizer.isOnDeviceRecognitionAvailable(this); }
  private SpeechRecognizer newEar(String lang) { return local(lang) ? SpeechRecognizer.createOnDeviceSpeechRecognizer(this) : SpeechRecognizer.createSpeechRecognizer(this); }
  /** 12 and 13 mean the language isn't supported or isn't downloaded. */
  private boolean refuse(int e, String lang) { return (e == 12 || e == 13) && local(lang) && refused.add(lang); }
  private void stopGuard() { if (guard != null) { guard.destroy(); guard = null; unmuteSoon(); } }
  private void stopEar() { if (guard != null) { stopGuard(); tell("overquiet", ""); } if (ear != null) { ear.destroy(); ear = null; tell("noheard", "Stopped listening."); } }
  private void openMic(String lang) {
    pendingLang = lang;
    if (!front || panel != null) return;
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { if (!askingMic) { askingMic = true; requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 2); } return; }
    stopEar();
    mic.open(lang);
  }
  private void startEar(String lang) {
    pendingLang = lang;
    mic.close("");
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 1); return; }
    if (!SpeechRecognizer.isRecognitionAvailable(this)) { tell("noheard", "This phone has no speech service. Use the mic on your keyboard."); return; }
    stopGuard();
    if (ear != null) ear.destroy();
    if (mouth != null) mouth.stop();
    mute();
    ear = newEar(lang);
    ear.setRecognitionListener(new RecognitionListener() {
      private String best(Bundle b) { ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return l == null || l.isEmpty() ? "" : l.get(0); }
      private void close() { if (ear != null) { ear.destroy(); ear = null; } unmuteSoon(); }
      @Override public void onReadyForSpeech(Bundle b) { tell("listening", ""); }
      @Override public void onPartialResults(Bundle b) { String t = best(b); if (!t.isEmpty()) tell("partial", t); }
      @Override public void onResults(Bundle b) { close(); String t = best(b); if (t.isEmpty()) tell("noheard", "I didn't catch that."); else tell("heard", t); }
      @Override public void onError(int e) {
        close();
        if (refuse(e, lang)) { startEar(lang); return; }
        tell("noheard", e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "The phone's speech service has no internet." : e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "I didn't catch that." : "Listening stopped (error " + e + "). Try again.");
      }
      @Override public void onBeginningOfSpeech() {}
      @Override public void onRmsChanged(float v) {}
      @Override public void onBufferReceived(byte[] b) {}
      @Override public void onEndOfSpeech() {}
      @Override public void onEvent(int t, Bundle b) {}
    });
    ear.startListening(hearing(lang));
  }
  private Intent hearing(String lang) {
    return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
      .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2100L)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2100L);
  }
  /** Listens while OP talks or works, without stopping its voice, so the screens can catch the user saying its name. */
  private void startGuard(String lang) {
    if (mic.isOpen() || ear != null || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED || !SpeechRecognizer.isRecognitionAvailable(this)) { tell("overquiet", "off"); return; }
    stopGuard();
    if (lines.isEmpty() && (mouth == null || !mouth.isSpeaking())) mute();
    guard = newEar(lang);
    guard.setRecognitionListener(new RecognitionListener() {
      private String best(Bundle b) { ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return l == null || l.isEmpty() ? "" : l.get(0); }
      @Override public void onPartialResults(Bundle b) { String t = best(b); if (!t.isEmpty()) tell("overheard", t); }
      @Override public void onResults(Bundle b) { stopGuard(); tell("overdone", best(b)); }
      @Override public void onError(int e) { stopGuard(); refuse(e, lang); tell("overquiet", e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "" : "error " + e); }
      @Override public void onReadyForSpeech(Bundle b) {}
      @Override public void onBeginningOfSpeech() {}
      @Override public void onRmsChanged(float v) {}
      @Override public void onBufferReceived(byte[] b) {}
      @Override public void onEndOfSpeech() {}
      @Override public void onEvent(int t, Bundle b) {}
    });
    guard.startListening(hearing(lang));
  }

  /** Android lets an app update itself without asking only if that app also installed its current version. */
  private boolean selfInstalled() {
    if (Build.VERSION.SDK_INT < 31) return false;
    try { return getPackageName().equals(getPackageManager().getInstallSourceInfo(getPackageName()).getInstallingPackageName()); } catch (Exception e) { return false; }
  }
  private void askConfirm() { Intent i = confirm; confirm = null; try { startActivity(i); } catch (Exception e) { tell("noupdate", "Android wouldn't open the install screen. Tap Try browser."); } }
  private void commit() {
    int id = waiting;
    waiting = -1;
    try (PackageInstaller.Session s = getPackageManager().getPackageInstaller().openSession(id)) {
      Intent back = new Intent(INSTALLED).setPackage(getPackageName());
      int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      s.commit(PendingIntent.getBroadcast(this, id, back, flags).getIntentSender());
    } catch (Exception e) { tapped = false; tell("noupdate", "The update didn't install. Tap Try browser."); }
  }
  /** Fetches the new version from the laptop only. Android refuses it unless it has the same signing key. */
  private void fetchUpdate(String path) {
    if (fetching) return;
    fetching = true;
    waiting = -1;
    String from = base() + path;
    new Thread(() -> {
      HttpURLConnection c = null;
      try {
        PackageInstaller pi = getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo old : pi.getMySessions()) try { pi.abandonSession(old.getSessionId()); } catch (Exception e) { /* already gone */ }
        c = (HttpURLConnection) new URL(from).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        if (c.getResponseCode() != 200) throw new Exception("no file");
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id); InputStream in = c.getInputStream(); OutputStream o = s.openWrite("op", 0, -1)) {
          byte[] b = new byte[16384];
          for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
          s.fsync(o);
        }
        // After a tap on Install, or when Android has to ask, do it now. Otherwise wait until they leave the app.
        ui.post(() -> { fetching = false; waiting = id; if (tapped || !shown || !selfInstalled()) commit(); });
      } catch (Exception e) { ui.post(() -> { fetching = tapped = false; }); tell("noupdate", "I couldn't fetch the update from the laptop. Tap Try browser."); }
      finally { if (c != null) c.disconnect(); }
    }).start();
  }

  /** What's being said, so it can be said again if an online voice fails. */
  private static final class Line { final String text; final float rate; final boolean online; Line(String t, float r, boolean o) { text = t; rate = r; online = o; } }
  private final Map<String, Line> lines = new HashMap<>();
  private int lineNo;
  private long offlineUntil;
  private List<Voice> voices;
  private String chosen = "";
  private static boolean speaks(Voice v, Locale l) { return l.getLanguage().equals(v.getLocale().getLanguage()) && l.getCountry().equals(v.getLocale().getCountry()); }
  private static final Locale EN = Locale.forLanguageTag("en-IN"), HI = Locale.forLanguageTag("hi-IN");
  /** Indian English and Hindi voices that are ready to use, best first. Google marks nearly all of them the same quality, so online ones, which sound more human, win a tie. */
  private List<Voice> voiceList(boolean again) {
    List<Voice> l = voices;
    if (l != null && !again) return l;
    l = new ArrayList<>();
    try {
      for (Voice v : mouth.getVoices()) if ((speaks(v, EN) || speaks(v, HI)) && !v.getName().endsWith("-language") && (v.getFeatures() == null || !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) l.add(v);
    } catch (Exception e) { /* no voices to choose from, so the phone's default is used */ }
    l.sort((x, y) -> x.getQuality() != y.getQuality() ? y.getQuality() - x.getQuality() : x.isNetworkConnectionRequired() != y.isNetworkConnectionRequired() ? (x.isNetworkConnectionRequired() ? -1 : 1) : x.getName().compareTo(y.getName()));
    if (!l.isEmpty()) voices = l;
    return l;
  }
  /** Sets the user's voice, or the best one for the language. Returns true if it needs internet. */
  private boolean natural(Locale want) {
    boolean online = SystemClock.elapsedRealtime() > offlineUntil;
    Voice best = null;
    for (Voice v : voiceList(false)) {
      if (!online && v.isNetworkConnectionRequired()) continue;
      // A Hindi voice can also read Hindi written in English letters. An English voice can't read Hindi script.
      if (v.getName().equals(chosen) && (speaks(v, want) || want == EN)) { best = v; break; }
      if (best == null && speaks(v, want)) best = v;
    }
    try { if (best != null && mouth.setVoice(best) == TextToSpeech.SUCCESS) return best.isNetworkConnectionRequired(); } catch (Exception e) { /* use the default below */ }
    mouth.setLanguage(want);
    return false;
  }
  private void utter(String t, float rate, boolean cut) {
    unmute();
    // Hindi script needs a Hindi voice even when the app listens in English.
    boolean hindi = t.codePoints().anyMatch(c -> c >= 0x900 && c <= 0x97F), online = natural(hindi ? HI : EN);
    mouth.setSpeechRate(rate);
    String id = "op" + (++lineNo);
    lines.put(id, new Line(t, rate, online));
    mic.setTalking(true);
    if (mouth.speak(t, cut ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) { lines.remove(id); if (lines.isEmpty()) mic.setTalking(false); tell("quiet", ""); }
  }

  /** What the screens may ask the phone to do. Only pages from the laptop's own address are ever loaded here. */
  private class Bridge {
    @JavascriptInterface public int version() { try { return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode(); } catch (Exception e) { return 0; } }
    @JavascriptInterface public String phone() { return Build.MODEL; }
    @JavascriptInterface public String load(String k) { return prefs.getString("page_" + k, ""); }
    @JavascriptInterface public void save(String k, String v) { prefs.edit().putString("page_" + k, v).apply(); }
    @JavascriptInterface public void ready() { ui.post(() -> { ui.removeCallbacks(late); failed = false; }); }
    @JavascriptInterface public void listen(String lang) { ui.post(() -> startEar(lang)); }
    @JavascriptInterface public boolean silentMic() { return local(pendingLang); }
    @JavascriptInterface public void guard(String lang) { ui.post(() -> startGuard(lang)); }
    @JavascriptInterface public void stopListening() { ui.post(() -> { if (ear != null) ear.stopListening(); else if (guard != null) guard.stopListening(); }); }
    /** The mic that stays open. False on phones or speech services that can't do it. */
    @JavascriptInterface public boolean canOpenMic() { return mic.usable(); }
    @JavascriptInterface public void openMic(String lang) { ui.post(() -> Main.this.openMic(lang)); }
    @JavascriptInterface public void closeMic() { ui.post(() -> mic.close("")); }
    @JavascriptInterface public void holdMic(boolean on) { ui.post(() -> mic.hold(on)); }
    @JavascriptInterface public void freshMic() { ui.post(() -> mic.fresh()); }
    @JavascriptInterface public void finishMic() { ui.post(() -> mic.finish()); }
    @JavascriptInterface public void speak(String t, float rate, String lang) { ui.post(() -> { if (mouthReady && ear == null) utter(t, rate, true); else tell("quiet", ""); }); }
    /** Says this after whatever is being said now. */
    @JavascriptInterface public void speakMore(String t, float rate) { ui.post(() -> { if (mouthReady && ear == null) utter(t, rate, false); else tell("quiet", ""); }); }
    @JavascriptInterface public String voices() {
      JSONArray a = new JSONArray();
      if (mouthReady) for (Voice v : voiceList(true)) a.put(new JSONArray().put(v.getName()).put(v.getLocale().toLanguageTag()).put(v.isNetworkConnectionRequired()));
      return a.toString();
    }
    @JavascriptInterface public void useVoice(String name) { ui.post(() -> { chosen = name; offlineUntil = 0; }); }
    @JavascriptInterface public void hush() { ui.post(() -> { lines.clear(); mic.setTalking(false); if (mouth != null) mouth.stop(); }); }
    @JavascriptInterface public void buzz() { Vibrator v = getSystemService(Vibrator.class); if (v != null) v.vibrate(VibrationEffect.createOneShot(40, VibrationEffect.DEFAULT_AMPLITUDE)); }
    /** Reminders: see Reminders.java. setReminders gives back what the phone really saved. */
    @JavascriptInterface public String setReminders(String list) { return Reminders.set(Main.this, list); }
    @JavascriptInterface public String reminderNews() { return Reminders.unsent(Main.this); }
    @JavascriptInterface public void reminderNewsSent(int n) { Reminders.sent(Main.this, n); }
    @JavascriptInterface public boolean canNotify() { return Reminders.allowed(Main.this); }
    @JavascriptInterface public void allowNotify() { ui.post(() -> allowNotes()); }
    @JavascriptInterface public boolean selfUpdates() { return selfInstalled(); }
    @JavascriptInterface public void update(String path) { if (path.matches("/op\\.apk\\?k=[0-9a-f]{32}")) ui.post(() -> fetchUpdate(path)); }
    /** The user tapped Install, so don't wait for them to leave the app. */
    @JavascriptInterface public void install(String path) { if (path.matches("/op\\.apk\\?k=[0-9a-f]{32}")) ui.post(() -> { tapped = true; fetchUpdate(path); }); }
    @JavascriptInterface public void open(String url) { ui.post(() -> openOutside(Uri.parse(url))); }
  }
}
