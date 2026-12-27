package app.op.phone;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.text.format.DateFormat;
import android.text.format.DateUtils;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Reminders live here on the phone, so they go off with the laptop shut and no internet. The laptop only sends the list.
    One alarm is set at a time, for whichever is due next. What the user does with a reminder waits in "news" until the laptop has heard it.
    This storage can be read before the first unlock after a restart, otherwise reminders would stay silent until then. Keep only reminders in it. */
public class Reminders extends BroadcastReceiver {
  private static final String CHANNEL = "reminders", RING = "app.op.phone.RING", DONE = "app.op.phone.DONE", SNOOZE = "app.op.phone.SNOOZE";
  /** Tells the open app that something changed. */
  static volatile Runnable changed;

  @Override public void onReceive(Context c, Intent i) {
    String a = String.valueOf(i.getAction());
    if (a.equals(DONE) || a.equals(SNOOZE)) { if (i.getData() != null) answer(c, i.getData().getLastPathSegment(), a.equals(SNOOZE) ? i.getIntExtra("min", 10) : 0); }
    else { check(c, a.equals(Intent.ACTION_LOCKED_BOOT_COMPLETED)); Runnable r = changed; if (r != null) r.run(); }
  }

  private static SharedPreferences store(Context c) { return c.createDeviceProtectedStorageContext().getSharedPreferences("reminders", Context.MODE_PRIVATE); }
  private static Plan load(Context c) {
    Plan p = new Plan();
    try { for (Plan.Item i : read(store(c).getString("list", "[]"))) p.items.put(i.id, i); } catch (JSONException e) { /* the laptop sends the list again */ }
    return p;
  }
  private static List<Plan.Item> read(String json) throws JSONException {
    List<Plan.Item> out = new ArrayList<>();
    JSONArray a = new JSONArray(json);
    for (int n = 0; n < a.length(); n++) {
      JSONObject o = a.getJSONObject(n);
      Plan.Item i = new Plan.Item();
      i.id = o.getString("id"); i.text = o.getString("text"); i.at = o.getLong("at"); i.v = o.getLong("v");
      i.repeat = o.optString("repeat"); i.snooze = o.optLong("snooze"); i.shown = o.optBoolean("shown");
      out.add(i);
    }
    return out;
  }
  private static JSONArray news(Context c) { try { return new JSONArray(store(c).getString("news", "[]")); } catch (JSONException e) { return new JSONArray(); } }
  private static boolean save(Context c, Plan p, JSONArray news) {
    JSONArray a = new JSONArray();
    try {
      for (Plan.Item i : p.items.values()) a.put(new JSONObject().put("id", i.id).put("text", i.text).put("at", i.at).put("v", i.v).put("repeat", i.repeat).put("snooze", i.snooze).put("shown", i.shown));
    } catch (JSONException e) { return false; }
    SharedPreferences.Editor e = store(c).edit().putString("list", a.toString());
    if (news != null) e.putString("news", news.toString());
    return e.commit();
  }

  /** Can a reminder be seen? Not when the user has turned off OP's notifications, or just this kind. */
  static boolean allowed(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    NotificationChannel ch = m.getNotificationChannel(CHANNEL);
    return m.areNotificationsEnabled() && (ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE);
  }

  /** The laptop's list. Gives back {id: v} for what is now saved with its alarm set, or "" if that failed. */
  static synchronized String set(Context c, String json) {
    try {
      Plan p = load(c);
      Set<String> finished = new HashSet<>();
      JSONArray news = news(c);
      for (int n = 0; n < news.length(); n++) { JSONObject o = news.getJSONObject(n); if (o.optString("what").equals("done")) finished.add(o.getString("id") + "/" + o.getLong("v")); }
      List<String> gone = p.replace(read(json), finished);
      if (!save(c, p, null)) return "";
      NotificationManager m = c.getSystemService(NotificationManager.class);
      for (String id : gone) m.cancel(id, 1);
      check(c, false);
      JSONObject out = new JSONObject();
      for (Plan.Item i : load(c).items.values()) out.put(i.id, i.v);
      return out.toString();
    } catch (JSONException | RuntimeException e) { return ""; }
  }
  static synchronized String unsent(Context c) { return news(c).toString(); }
  static synchronized void sent(Context c, int n) {
    JSONArray a = news(c), left = new JSONArray();
    for (int k = n; k < a.length(); k++) left.put(a.opt(k));
    store(c).edit().putString("news", left.toString()).commit();
  }

  /** Shows whatever is due and sets the alarm for the next one. Safe to call at any time. */
  static synchronized void check(Context c, boolean restarted) {
    Plan p = load(c);
    long now = System.currentTimeMillis();
    // Without permission nothing is marked as shown, so it all appears, marked late, once the user allows it.
    if (allowed(c)) {
      // A restart clears the notifications, so bring back the ones still waiting for an answer.
      if (restarted) for (Plan.Item i : p.items.values()) if (i.shown) show(c, new Plan.Show(i, i.at, now));
      List<Plan.Show> due = p.due(now);
      for (Plan.Show s : due) { show(c, s); p.passed(s.item, now); }
      if (!due.isEmpty()) save(c, p, null);
    }
    AlarmManager am = c.getSystemService(AlarmManager.class);
    PendingIntent ring = PendingIntent.getBroadcast(c, 0, new Intent(RING).setClass(c, Reminders.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    long next = p.nextAlarm(now);
    if (next == 0) am.cancel(ring); else am.setAlarmClock(new AlarmManager.AlarmClockInfo(next, open(c)), ring);
  }

  /** Done (min = 0) or snoozed from the notification. */
  private static synchronized void answer(Context c, String id, int min) {
    c.getSystemService(NotificationManager.class).cancel(id, 1);
    Plan p = load(c);
    Plan.Item i = p.items.get(id);
    if (i == null) return;
    long until = System.currentTimeMillis() + min * 60000L;
    JSONArray news = null;
    if (i.repeat.isEmpty()) {
      news = news(c);
      try { news.put(new JSONObject().put("id", id).put("v", i.v).put("what", min > 0 ? "snooze" : "done").put("at", until)); } catch (JSONException e) { return; }
    }
    if (min > 0) p.snooze(i, until); else if (i.repeat.isEmpty()) p.items.remove(id);
    save(c, p, news);
    check(c, false);
    Runnable r = changed;
    if (r != null) r.run();
  }

  private static PendingIntent open(Context c) { return PendingIntent.getActivity(c, 0, new Intent(c, Main.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE); }
  private static Notification.Action button(Context c, String label, String action, String id, int min) {
    // The address keeps each reminder's buttons apart. Extras alone wouldn't.
    Intent i = new Intent(action, Uri.parse("op://reminder/" + min + "/" + Uri.encode(id))).setClass(c, Reminders.class).putExtra("min", min);
    return new Notification.Action.Builder(null, label, PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build();
  }
  private static void show(Context c, Plan.Show s) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    NotificationChannel ch = new NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH);
    ch.enableVibration(true);
    m.createNotificationChannel(ch);
    String at = DateFormat.getTimeFormat(c).format(new Date(s.due));
    if (!DateUtils.isToday(s.due)) at = DateUtils.formatDateTime(c, s.due, DateUtils.FORMAT_SHOW_DATE | DateUtils.FORMAT_ABBREV_ALL) + ", " + at;
    m.notify(s.item.id, 1, new Notification.Builder(c, CHANNEL)
      .setSmallIcon(R.drawable.notify).setColor(c.getColor(R.color.accent))
      .setContentTitle(s.item.text).setContentText(s.late ? "Late. This was due " + at + "." : "Reminder for " + at)
      .setStyle(new Notification.BigTextStyle().setBigContentTitle(s.item.text).bigText(s.late ? "Late. This was due " + at + "." : "Reminder for " + at))
      .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE)
      .setWhen(s.due).setShowWhen(true).setContentIntent(open(c))
      .addAction(button(c, "Done", DONE, s.item.id, 0)).addAction(button(c, "10 min", SNOOZE, s.item.id, 10)).addAction(button(c, "1 hour", SNOOZE, s.item.id, 60))
      .build());
  }
}
