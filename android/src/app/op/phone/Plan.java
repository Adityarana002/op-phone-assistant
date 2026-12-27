package app.op.phone;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** When each reminder is due. No Android in here, so android/test/PlanTest.java can check it on the laptop. */
class Plan {
  static final long GRACE = 2 * 60000L;
  static class Item {
    String id = "", text = "", repeat = "";
    /** v changes whenever the laptop edits the reminder. snooze is only used by repeating ones, so the next normal time stays put. */
    long at, v, snooze;
    boolean shown;
  }
  static class Show {
    final Item item; final long due; final boolean late;
    Show(Item i, long due, long now) { item = i; this.due = due; late = now - due > GRACE; }
  }
  final Map<String, Item> items = new LinkedHashMap<>();

  static boolean off(Calendar c, String repeat) { int d = c.get(Calendar.DAY_OF_WEEK); return repeat.equals("weekdays") && (d == Calendar.SATURDAY || d == Calendar.SUNDAY); }
  /** The first time after now. Steps by calendar day, so the clock time stays the same. */
  static long next(long at, String repeat, long now) {
    Calendar c = Calendar.getInstance();
    c.setTimeInMillis(at);
    while (c.getTimeInMillis() <= now || off(c, repeat)) c.add(Calendar.DAY_OF_MONTH, repeat.equals("weekly") ? 7 : 1);
    return c.getTimeInMillis();
  }

  /** Takes the laptop's list. Anything unchanged keeps what the phone knows (shown, snoozed). finished holds "id/v" the laptop hasn't heard about yet. */
  List<String> replace(List<Item> fresh, java.util.Set<String> finished) {
    Map<String, Item> old = new LinkedHashMap<>(items);
    items.clear();
    for (Item i : fresh) {
      if (finished.contains(i.id + "/" + i.v)) continue;
      Item was = old.get(i.id);
      items.put(i.id, was != null && was.v == i.v ? was : i);
    }
    // Notifications to take away: gone, or changed since they were shown.
    List<String> gone = new ArrayList<>();
    for (Item i : old.values()) if (items.get(i.id) != i) gone.add(i.id);
    return gone;
  }

  /** What to show now. Call passed() for each once it's on screen. */
  List<Show> due(long now) {
    List<Show> out = new ArrayList<>();
    for (Item i : items.values()) {
      if (i.at <= now && !i.shown) out.add(new Show(i, i.at, now));
      else if (i.snooze > 0 && i.snooze <= now) out.add(new Show(i, i.snooze, now));
    }
    return out;
  }
  void passed(Item i, long now) {
    if (i.snooze <= now) i.snooze = 0;
    if (i.at > now) return;
    if (i.repeat.isEmpty()) i.shown = true; else i.at = next(i.at, i.repeat, now);
  }
  void snooze(Item i, long until) { if (i.repeat.isEmpty()) { i.at = until; i.shown = false; } else i.snooze = until; }
  /** 0 when nothing is coming. */
  long nextAlarm(long now) {
    long n = 0;
    for (Item i : items.values()) {
      if (i.at > now && !i.shown && (n == 0 || i.at < n)) n = i.at;
      if (i.snooze > now && (n == 0 || i.snooze < n)) n = i.snooze;
    }
    return n;
  }
}
