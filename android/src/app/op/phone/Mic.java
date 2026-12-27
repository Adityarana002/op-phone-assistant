package app.op.phone;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.regex.Pattern;

/** One microphone that stays open while the app is on screen (Android 13 and newer).
    The app opens the mic itself, notices when somebody speaks, and hands only that sound to the phone's speech service through a pipe.
    So the service never opens or closes the mic, which is what made the noise. Sound stays in memory for a moment and is never saved.
    Everything here runs on the main thread except reading the mic and filling the pipe. */
final class Mic {
  interface Out { void tell(String what, String text); void mute(boolean on); }
  private static final int RATE = 16000, FRAME = 640, MS = 20;             // 20 ms of 16-bit mono
  private static final int LEAD = 1000 / MS, PAUSE = 2100 / MS, LONGER = 3000 / MS, STALE = 4500 / MS, NOISE = 8000 / MS, MAX = 60000 / MS, KEEP = 20000 / MS;
  private static final int LOCAL = 1, USUAL = 2, F_SETPIPE_SZ = 1031;
  /** Ending on one of these means the sentence isn't finished, so wait a little longer. */
  private static final Pattern MORE = Pattern.compile("(?iu)(^|.*\\s)(and|but|or|so|because|if|the|a|to|of|for|with|aur|lekin|par|ya|toh|ki|ke|ka|kyunki|kyonki|matlab|agar|jo|jab|um|uh|hmm|और|लेकिन|या|तो|कि|के|का|अगर|जब)[,.…]*$");

  private final Context app;
  private final Handler ui;
  private final Out out;
  private final Set<String> refused = ConcurrentHashMap.newKeySet();       // languages the on-device listener can't do
  private final Set<Integer> bad = ConcurrentHashMap.newKeySet();          // listeners that won't take our sound
  private final int[] strikes = new int[3];
  private final SpeechRecognizer[] ears = new SpeechRecognizer[3];
  private final ArrayDeque<byte[]> ring = new ArrayDeque<>();
  private AudioRecord rec;
  private String lang = "en-IN";
  private boolean held;
  private volatile boolean talking;
  private int skip, hits;
  private double floor = 60;
  private Utter now;

  Mic(Context c, Handler h, Out o) {
    app = c; ui = h; out = o;
    for (int e = LOCAL; e <= USUAL; e++) if (stamp().equals(note().getString("deaf" + e, ""))) bad.add(e);
  }
  /** Remembered until the app or Android is updated, so a service that makes noise isn't tried at every start. */
  private SharedPreferences note() { return app.getSharedPreferences("op", Context.MODE_PRIVATE); }
  private String stamp() { try { return Build.ID + "/" + app.getPackageManager().getPackageInfo(app.getPackageName(), 0).getLongVersionCode(); } catch (Exception e) { return Build.ID; } }

  /* ---- what the shell calls ---- */
  boolean usable() { return Build.VERSION.SDK_INT >= 33 && pick() != 0; }
  boolean isOpen() { return rec != null; }
  void open(String want) {
    lang = want;
    if (rec != null) { out.tell("micon", ""); return; }
    if (!usable()) { out.tell("micno", ""); return; }
    AudioRecord r = null;
    try {
      int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
      // This source takes the phone's own sound (OP's voice) out of what the mic hears.
      r = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min * 2, RATE * 2));
      if (r.getState() == AudioRecord.STATE_INITIALIZED) r.startRecording();
    } catch (SecurityException | IllegalArgumentException | IllegalStateException e) { /* checked just below */ }
    if (r == null || r.getState() != AudioRecord.STATE_INITIALIZED || r.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
      if (r != null) r.release();
      out.tell("micoff", "busy");
      return;
    }
    rec = r; held = false; skip = hits = 0; floor = 60; ring.clear();
    final AudioRecord mine = r;
    new Thread(() -> read(mine), "mic").start();
    out.tell("micon", "");
  }
  void close(String why) {
    AudioRecord r = rec;
    rec = null;
    drop();
    for (int i = 0; i < ears.length; i++) forget(i);
    if (r == null) return;
    try { r.stop(); } catch (IllegalStateException e) { /* already stopped */ }
    out.tell("micoff", why);
  }
  /** Mic stays open but nothing is listened to, for example while the user types. */
  void hold(boolean on) { if (on == held) return; held = on; if (on) drop(); }
  /** True while OP is speaking out loud, so OP's own voice doesn't push up the noise floor. */
  void setTalking(boolean on) { talking = on; }
  /** Forget what was just heard, because it was OP's own voice. */
  void fresh() { drop(); skip = 160 / MS; }
  /** The user tapped Done. */
  void finish() { if (now != null && !now.ending) end(now); }

  /* ---- the open mic ---- */
  private void read(AudioRecord r) {
    AcousticEchoCanceler echo = null;
    NoiseSuppressor noise = null;
    try {
      if (AcousticEchoCanceler.isAvailable() && (echo = AcousticEchoCanceler.create(r.getAudioSessionId())) != null) echo.setEnabled(true);
      if (NoiseSuppressor.isAvailable() && (noise = NoiseSuppressor.create(r.getAudioSessionId())) != null) noise.setEnabled(true);
    } catch (RuntimeException e) { /* the mic works without them */ }
    try {
      while (rec == r) {
        byte[] b = new byte[FRAME];
        int got = 0;
        while (got < FRAME) { int n = r.read(b, got, FRAME - got); if (n <= 0) break; got += n; }
        if (got < FRAME) break;
        double sum = 0;
        for (int i = 0; i < FRAME; i += 2) { int s = (short) ((b[i] & 255) | (b[i + 1] << 8)); sum += s * (double) s; }
        double rms = Math.sqrt(sum / (FRAME / 2));
        ui.post(() -> { if (rec == r) frame(b, rms); });
      }
    } finally {
      if (echo != null) echo.release();
      if (noise != null) noise.release();
      r.release();
      ui.post(() -> { if (rec == r) { rec = null; drop(); out.tell("micoff", "busy"); } });
    }
  }
  private void frame(byte[] b, double rms) {
    if (held) { ring.clear(); hits = 0; return; }
    if (skip > 0) { skip--; return; }
    boolean loud = rms > Math.max(90, floor * (now == null ? 2.8 : 2));
    if (rms < floor) floor += (rms - floor) * .1; else if (!talking) floor *= now == null ? 1.003 : 1.0008;
    floor = Math.min(600, Math.max(10, floor));
    hits = loud ? Math.min(8, hits + 1) : Math.max(0, hits - 1);
    Utter u = now;
    if (u == null || u.ending || u.session == null) {
      ring.add(b);
      while (ring.size() > (u != null && u.ending ? KEEP / 4 : u != null ? 500 / MS : LEAD)) ring.poll();
    }
    if (u == null) { if (hits >= 5) begin(); return; }
    if (talking) u.duringTalk = true;
    if (u.ending) { if (hits >= 5) u.again = true; return; }
    u.sound += rms; u.count++; u.still++;
    u.quiet = loud ? 0 : u.quiet + 1;
    if (u.session != null) {
      u.session.feed(b);
      if (u.session.ignored() && u.session.readyAt > 0 && SystemClock.elapsedRealtime() - u.session.readyAt > 2000) { deaf(u.session); return; }
    } else if (hits >= 4) { u.session = new Session(u, take(), 0); }
    String t = u.text();
    if (u.quiet >= (MORE.matcher(t).matches() ? LONGER : PAUSE) || u.count > MAX || (!t.isEmpty() && u.still > STALE) || (t.isEmpty() && u.count > NOISE)) end(u);
  }
  private List<byte[]> take() { List<byte[]> l = new ArrayList<>(ring); ring.clear(); return l; }

  /* ---- one thing the user says, which may take more than one listening session ---- */
  private static final class Utter {
    String before = "";
    Session session;
    boolean ending, again, duringTalk;
    int count, quiet, still, replays;
    double sound;
    String text() { String p = session == null ? "" : session.partial; return (before + " " + p).trim(); }
  }
  private void begin() { hits = 0; now = new Utter(); now.duringTalk = talking; now.session = new Session(now, take(), 0); }
  private void end(Utter u) {
    u.ending = true; hits = 0;
    if (u.session == null) { done(u); return; }
    u.session.finish();
    ui.postDelayed(() -> { if (now == u) { if (u.session != null && u.session.ignored()) { deaf(u.session); return; } if (u.session != null && u.text().isEmpty() && !u.session.answered) strike(u.session.engine); done(u); } }, 4000);
  }
  private void done(Utter u) {
    if (now != u) return;
    String t = u.text();
    now = null;
    if (u.session != null) { u.session.close(true); u.session = null; }
    // Sound with no words in it is noise, so expect that much of it from now on (never raise it from OP's own voice).
    if (t.isEmpty() && u.count > 0 && !u.duringTalk) floor = Math.min(600, Math.max(floor, u.sound / u.count * .7));
    out.tell("utterend", t);
    if (rec == null) return;
    if (!usable()) { giveUp(); return; }
    if (u.again) begin(); else while (ring.size() > LEAD) ring.poll();
  }
  private void drop() { Utter u = now; now = null; hits = 0; ring.clear(); if (u != null && u.session != null) u.session.close(true); }
  private void giveUp() { close(""); out.tell("micno", ""); }

  /* ---- which speech service, and what to do when it won't play along ---- */
  private boolean here(int engine) { try { return engine == LOCAL ? SpeechRecognizer.isOnDeviceRecognitionAvailable(app) : SpeechRecognizer.isRecognitionAvailable(app); } catch (RuntimeException e) { return false; } }
  private int pick() { return !bad.contains(LOCAL) && !refused.contains(lang) && here(LOCAL) ? LOCAL : !bad.contains(USUAL) && here(USUAL) ? USUAL : 0; }
  private SpeechRecognizer ear(int engine) {
    if (ears[engine] == null) ears[engine] = engine == LOCAL ? SpeechRecognizer.createOnDeviceSpeechRecognizer(app) : SpeechRecognizer.createSpeechRecognizer(app);
    return ears[engine];
  }
  private void forget(int engine) { if (ears[engine] != null) { ears[engine].destroy(); ears[engine] = null; } }
  private void strike(int engine) { forget(engine); if (++strikes[engine] >= 3) bad.add(engine); }
  /** This service ignored our sound and may have opened the mic itself. Never use it this way again. */
  private void deaf(Session s) { bad.add(s.engine); note().edit().putString("deaf" + s.engine, stamp()).apply(); forget(s.engine); again(s, 0); }
  /** Give the same words to another listener, so the user doesn't have to repeat them. */
  private void again(Session s, int wait) {
    Utter u = s.of;
    List<byte[]> kept = s.kept;
    s.close(true);
    u.session = null;
    if (pick() == 0) { boolean mine = now == u; drop(); if (mine) out.tell("utterend", ""); giveUp(); return; }
    if (kept == null || ++u.replays > 3) { u.ending = true; done(u); return; }
    u.still = 0;
    u.session = new Session(u, kept, wait);
    if (u.ending) { u.ending = false; end(u); }
  }

  private final class Session implements RecognitionListener {
    final Utter of;
    final int engine = pick();
    final LinkedBlockingQueue<byte[]> queue = new LinkedBlockingQueue<>();
    List<byte[]> kept = new ArrayList<>();
    String partial = "";
    boolean answered;
    long readyAt;
    private ParcelFileDescriptor in, to;
    private volatile boolean dead;
    private volatile long written;
    private long fed;
    private int cap = 65536;

    Session(Utter u, List<byte[]> first, int wait) {
      of = u;
      for (byte[] b : first) feed(b);
      ui.postDelayed(this::start, wait);
    }
    void feed(byte[] b) { queue.add(b); fed += b.length; if (kept != null) { kept.add(b); if (kept.size() > KEEP) kept = null; } }
    /** An empty piece tells the writer there's no more. */
    void finish() { for (int i = 0; i < 400 / MS; i++) queue.add(new byte[FRAME]); queue.add(new byte[0]); }
    /** True when the pipe filled up and nobody ever took anything out of it. */
    boolean ignored() { return fed > cap + 3200 && written <= cap; }

    private void start() {
      if (dead) return;
      if (engine == 0) { again(this, 0); return; }
      try {
        ParcelFileDescriptor[] p = ParcelFileDescriptor.createPipe();
        in = p[0]; to = p[1];
        // A tiny pipe shows quickly whether the service is really reading.
        try { cap = Os.fcntlInt(to.getFileDescriptor(), F_SETPIPE_SZ, 8192); } catch (ErrnoException e) { cap = 65536; }
        Os.fcntlInt(to.getFileDescriptor(), OsConstants.F_SETFL, OsConstants.O_NONBLOCK);
        SpeechRecognizer e = ear(engine);
        if (engine == USUAL) out.mute(true);
        e.setRecognitionListener(this);
        e.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
          .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          // The end of a sentence is decided here (PAUSE/LONGER), so the service should wait longer than that.
          .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 4500L)
          .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 4500L)
          .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, in)
          .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
          .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
          .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE));
        new Thread(this::write, "mic-pipe").start();
      } catch (java.io.IOException | ErrnoException | RuntimeException e) {
        shut(to); to = null;
        ui.post(() -> { if (!dead) { strike(engine); again(this, 300); } });
      }
    }
    private void write() {
      try {
        while (!dead) {
          byte[] b = queue.poll(200, java.util.concurrent.TimeUnit.MILLISECONDS);
          if (b == null) continue;
          if (b.length == 0) break;
          for (int at = 0; at < b.length && !dead; ) {
            try { int n = Os.write(to.getFileDescriptor(), b, at, b.length - at); at += n; written += n; }
            catch (ErrnoException e) { if (e.errno != OsConstants.EAGAIN && e.errno != OsConstants.EINTR) return; Thread.sleep(5); }
          }
        }
        if (!dead) ui.postDelayed(() -> { if (!dead && ears[engine] != null) ears[engine].stopListening(); }, 500);
      } catch (InterruptedException | java.io.InterruptedIOException e) { /* closing */ }
      finally { shut(to); }
    }
    private void shut(ParcelFileDescriptor f) { if (f != null) try { f.close(); } catch (java.io.IOException e) { /* already closed */ } }
    void close(boolean cancel) {
      if (dead) return;
      dead = true;
      if (cancel && !answered && ears[engine] != null) ears[engine].cancel();
      shut(in);
      if (engine == USUAL) out.mute(false);
    }

    private String best(Bundle b) { ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0).trim(); }
    /** The service finished. If the user is still talking, the next words open another session and join on. */
    private void result(String t) {
      answered = true;
      if (!t.isEmpty()) strikes[engine] = 0;
      of.before = (of.before + " " + (t.isEmpty() ? partial : t)).trim();
      of.session = null;
      close(false);
      if (of.ending) done(of); else hits = 0;
    }
    // The read end has to stay open until the service has taken its own copy.
    @Override public void onReadyForSpeech(Bundle b) { if (dead) return; readyAt = SystemClock.elapsedRealtime(); shut(in); }
    @Override public void onPartialResults(Bundle b) {
      String t = best(b);
      if (dead || t.isEmpty() || t.equals(partial)) return;
      partial = t; of.still = 0;
      out.tell("utter", of.text());
    }
    @Override public void onResults(Bundle b) { if (dead) return; if (ignored()) { deaf(this); return; } result(best(b)); }
    @Override public void onError(int e) {
      if (dead) return;
      if (engine == LOCAL && (e == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || e == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE)) { answered = true; refused.add(lang); forget(engine); again(this, 0); return; }
      if (ignored()) { deaf(this); return; }
      if (e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) { result(""); return; }
      if (e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) { out.tell("micerr", "The phone's speech service has no internet."); result(""); return; }
      answered = true;
      strike(engine);
      if (!partial.isEmpty()) result(partial); else again(this, 300);
    }
    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float v) {}
    @Override public void onBufferReceived(byte[] b) {}
    @Override public void onEndOfSpeech() {}
    @Override public void onEvent(int t, Bundle b) {}
  }
}
