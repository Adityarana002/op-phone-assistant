package app.op.phone;
import java.util.*;
/** javac -d <tmp> android/src/app/op/phone/Plan.java android/test/PlanTest.java && java -cp <tmp> app.op.phone.PlanTest */
class PlanTest {
  static int n = 0;
  static void eq(Object a, Object b, String why) { n++; if (!a.equals(b)) throw new AssertionError(why + ": expected " + b + ", got " + a); }
  static long t(int y, int mo, int d, int h, int m) { Calendar c = new GregorianCalendar(y, mo - 1, d, h, m); return c.getTimeInMillis(); }
  static Plan.Item it(String id, long at, String rep, long v) { Plan.Item i = new Plan.Item(); i.id = id; i.text = id; i.at = at; i.repeat = rep; i.v = v; return i; }
  public static void main(String[] x) {
    long fri = t(2026, 12, 25, 18, 0), min = 60000L;
    Set<String> none = new HashSet<>();
    // One-off: silent before, shown once, never twice.
    Plan p = new Plan(); p.replace(List.of(it("a", fri, "", 1)), none);
    eq(p.due(fri - 1).size(), 0, "early"); eq(p.nextAlarm(fri - 1), fri, "alarm");
    eq(p.due(fri).size(), 1, "on time"); eq(p.due(fri).get(0).late, false, "not late"); eq(p.due(fri + 3 * min).get(0).late, true, "late");
    p.passed(p.items.get("a"), fri); eq(p.due(fri + min).size(), 0, "once"); eq(p.nextAlarm(fri), 0L, "no alarm left");
    // The same list again changes nothing. An edit makes it due again.
    eq(p.replace(List.of(it("a", fri, "", 1)), none).size(), 0, "same list"); eq(p.due(fri + min).size(), 0, "still once");
    eq(p.replace(List.of(it("a", fri + 60 * min, "", 2)), none), List.of("a"), "old notification goes"); eq(p.nextAlarm(fri), fri + 60 * min, "moved");
    // Snoozing a one-off.
    p.passed(p.items.get("a"), fri + 60 * min); p.snooze(p.items.get("a"), fri + 70 * min);
    eq(p.nextAlarm(fri + 60 * min), fri + 70 * min, "snoozed"); eq(p.due(fri + 70 * min).size(), 1, "back after snooze");
    // Done on the phone before the laptop heard: its old list must not bring it back, but a newer edit does.
    eq(p.replace(List.of(it("a", fri, "", 2)), Set.of("a/2")), List.of("a"), "done stays done"); eq(p.items.size(), 0, "gone");
    p.replace(List.of(it("a", fri, "", 3)), Set.of("a/2")); eq(p.items.size(), 1, "edited since");
    // Repeats.
    eq(Plan.next(fri, "daily", fri), t(2026, 12, 26, 18, 0), "daily"); eq(Plan.next(fri, "weekdays", fri), t(2026, 12, 28, 18, 0), "Friday to Monday");
    eq(Plan.next(fri, "weekly", fri), t(2027, 1, 1, 18, 0), "weekly, over new year"); eq(Plan.next(fri, "daily", t(2027, 1, 5, 9, 0)), t(2027, 1, 5, 18, 0), "phone off for days");
    p = new Plan(); p.replace(List.of(it("d", fri, "daily", 1), it("b", fri + 30 * min, "", 1)), none);
    long later = t(2026, 12, 28, 20, 0); eq(p.due(later).size(), 2, "both missed"); for (Plan.Show s : p.due(later)) p.passed(s.item, later);
    eq(p.due(later).size(), 0, "no backlog"); eq(p.nextAlarm(later), t(2026, 12, 29, 18, 0), "next day");
    // Snoozing a repeat leaves its normal time alone.
    p.snooze(p.items.get("d"), later + 10 * min); eq(p.nextAlarm(later), later + 10 * min, "snooze first"); eq(p.due(later + 10 * min).size(), 1, "snooze due");
    p.passed(p.items.get("d"), later + 10 * min); eq(p.nextAlarm(later + 10 * min), t(2026, 12, 29, 18, 0), "then normal");
    // Two at the same minute.
    p = new Plan(); p.replace(List.of(it("a", fri, "", 1), it("b", fri, "", 1)), none); eq(p.due(fri).size(), 2, "same minute");
    // A place where the clocks change keeps the clock time.
    TimeZone.setDefault(TimeZone.getTimeZone("America/New_York")); eq(Plan.next(t(2026, 10, 31, 9, 0), "daily", t(2026, 10, 31, 9, 0)), t(2026, 11, 1, 9, 0), "clock change");
    System.out.println(n + " checks passed");
  }
}
