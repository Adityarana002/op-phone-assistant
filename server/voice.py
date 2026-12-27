# OP's voice. Stays running so each sentence doesn't have to start Python again (server.js talks to it).
# In:  one JSON line per request {"id", "text", "voice", "rate"} or {"cancel": id}
# Out: a line "id code length", then that many bytes: audio when the code is 200, otherwise the reason.
import asyncio, json, sys, threading
import edge_tts

MAX_BYTES = 6 * 1024 * 1024
STARTS = (0, 2.5)  # seconds (one gentle hedge avoids throttling Edge TTS)
GIVE_UP = 11
out = sys.stdout.buffer
jobs = {}


def reply(rid, code, data):
    try:
        out.write(f"{rid} {code} {len(data)}\n".encode() + data)
        out.flush()
    except (BrokenPipeError, OSError):
        pass


async def fetch(r, wait):
    await asyncio.sleep(wait)
    buf = bytearray()
    c = edge_tts.Communicate(r["text"], r["voice"], rate=r["rate"], connect_timeout=10, receive_timeout=18)
    async for chunk in c.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            buf.extend(chunk["data"])
            if len(buf) > MAX_BYTES:
                raise ValueError("Audio too large.")
    if not buf:
        raise ValueError("No audio returned.")
    return bytes(buf)


# The voice service can stall occasionally, so start one gentle hedge and use whichever answers first.
# If neither does, return 503 so the app retries once or falls back to the phone's own voice.
async def speak(r):
    rid, last = r["id"], None
    tries = [asyncio.create_task(fetch(r, w)) for w in STARTS]
    try:
        for t in asyncio.as_completed(tries, timeout=GIVE_UP + len(r["text"]) / 200):
            try:
                return reply(rid, 200, await t)
            except TimeoutError:
                last = "The voice service is too slow right now."
                break
            except Exception as e:
                last = e
        reply(rid, 503, str(last or "No audio returned.")[:200].encode())
    finally:
        for t in tries:
            t.cancel()
        await asyncio.gather(*tries, return_exceptions=True)
        jobs.pop(rid, None)


def take(line):
    try:
        r = json.loads(line)
        if not isinstance(r, dict):
            return
    except Exception:
        return
    if "cancel" in r:
        t = jobs.get(r["cancel"])
        if t:
            t.cancel()
    elif r.get("id") and r.get("text") and r.get("voice") and r.get("rate"):
        rid = str(r["id"])
        old = jobs.pop(rid, None)
        if old:
            old.cancel()
        jobs[rid] = asyncio.get_running_loop().create_task(speak(r))


async def main():
    loop, done = asyncio.get_running_loop(), asyncio.Event()

    def read():
        for line in sys.stdin.buffer:
            if line.strip():
                loop.call_soon_threadsafe(take, line)
        loop.call_soon_threadsafe(done.set)

    threading.Thread(target=read, daemon=True).start()
    await done.wait()


asyncio.run(main())
