import { bearing, FRESH_MS, metres, type Point, type Telemetry } from "@aayo/transit";

export const messages = {
  ready: ["GPS is off", "GPS बन्द छ"],
  checking: ["Checking assignment…", "तोकिएको गाडी जाँच्दै…"],
  verified: ["GPS is off · Check your vehicle", "GPS बन्द छ · आफ्नो गाडी जाँच्नुहोस्"],
  invalidCode: ["Enter all 10 digits of the code.", "कोडका सबै १० अङ्क हाल्नुहोस्।"],
  used: [
    "Invalid, expired or used code. Ask for a new one.",
    "यो कोड मिलेन, म्याद सकियो वा प्रयोग भइसक्यो। नयाँ कोड माग्नुहोस्।",
  ],
  limited: [
    "Too many attempts. Try again in a minute.",
    "धेरै प्रयास भयो। एक मिनेटपछि फेरि प्रयास गर्नुहोस्।",
  ],
  failed: [
    "Couldn’t verify. Check the connection and site address.",
    "जाँच्न सकिएन। इन्टरनेट र साइटको ठेगाना जाँच्नुहोस्।",
  ],
  expired: ["Pairing expired. Ask for a new code.", "म्याद सकियो। नयाँ कोड माग्नुहोस्।"],
  cancelled: ["Disconnected. GPS is off.", "सम्पर्क टुट्यो। GPS बन्द छ।"],
  unsupported: [
    "Open in an HTTPS browser with location support.",
    "स्थान सुविधा भएको ब्राउजरमा HTTPS प्रयोग गर्नुहोस्।",
  ],
  invalidId: [
    "Enter the device ID (2–32 characters). Start with a letter or number.",
    "उपकरणको आईडी (२–३२ अक्षर) हाल्नुहोस्। अक्षर वा अङ्कबाट सुरु गर्नुहोस्।",
  ],
  invalidToken: ["Enter the 43-character device token.", "उपकरणको ४३ अक्षरको टोकन हाल्नुहोस्।"],
  waiting: ["Waiting for a fresh GPS reading…", "नयाँ GPS स्थानको प्रतीक्षा गर्दै…"],
  weak: [
    "Waiting for GPS accuracy of 30 m or better…",
    "३० मिटर वा बढी सटीक GPS स्थानको प्रतीक्षा गर्दै…",
  ],
  outside: [
    "Outside the Kathmandu service area. Nothing sent.",
    "काठमाडौं सेवा क्षेत्र बाहिर छ। केही पठाइएन।",
  ],
  motion: ["Waiting for reliable speed and direction…", "भरपर्दो गति र दिशाको प्रतीक्षा गर्दै…"],
  parked: ["Waiting for movement to confirm direction…", "गाडी चलेपछि दिशा पक्का हुन्छ।"],
  sending: ["Sending first reading…", "पहिलो स्थान पठाउँदै…"],
  accepted: ["Location accepted", "स्थान स्वीकार गरियो"],
  retry: [
    "Delivery unconfirmed. Will try with the next reading.",
    "स्थान पुगेको पुष्टि भएन। अर्को स्थानसँग फेरि प्रयास गरिनेछ।",
  ],
  denied: [
    "Stopped. Allow location in browser settings and start again.",
    "रोकियो। ब्राउजर सेटिङमा स्थानको अनुमति दिएर फेरि सुरु गर्नुहोस्।",
  ],
  unavailable: [
    "Stopped. Check location services and try again.",
    "रोकियो। स्थान सेवा जाँचेर फेरि प्रयास गर्नुहोस्।",
  ],
  rejected: [
    "Access ended. Check the assignment with your operator.",
    "पहुँच सकियो। सञ्चालकसँग तोकिएको गाडी जाँच्नुहोस्।",
  ],
  conflict: [
    "Stopped. Check the vehicle assignment and phone clock.",
    "रोकियो। तोकिएको गाडी र फोनको समय जाँच्नुहोस्।",
  ],
  hidden: ["Stopped because this page was hidden.", "पृष्ठ लुकेकाले रोकियो।"],
  stopped: ["GPS stopped", "GPS रोकियो"],
} as const;
export type Status = keyof typeof messages;

type Sample = { point: Point; accuracy: number; time: number };

export function createSender(
  deviceId: string,
  token: string,
  revision: string,
  status: (value: Status) => void,
  accepted: (time: number) => void,
  ended: () => void,
) {
  let watch: number | undefined;
  let pending: AbortController | undefined;
  let next = 0;
  let timer: number | undefined;
  let stale: number | undefined;
  let anchor: Sample | undefined;
  let lastTime = 0;
  let course: { heading: number; time: number } | undefined;
  let confirmed = false;
  const started = Date.now();

  function stop(reason: Status) {
    if (!token) return;
    token = "";
    clearTimeout(timer);
    clearTimeout(stale);
    pending?.abort();
    if (watch !== undefined) navigator.geolocation.clearWatch(watch);
    status(reason);
    ended();
  }

  function visible() {
    if (document.visibilityState !== "visible") stop("hidden");
    return Boolean(token);
  }

  async function send(fix: Telemetry, time: number) {
    if (!visible() || pending || Date.now() - time > 10_000) return;
    if (!confirmed) status("sending");
    next = performance.now() + 5000;
    pending = new AbortController();
    try {
      const response = await fetch("/api/telemetry", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        mode: "same-origin",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.any([pending.signal, AbortSignal.timeout(8000)]),
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "If-Match": `"${revision}"`,
        },
        body: JSON.stringify(fix),
      });
      if (!visible()) return;
      if (response.status === 202) {
        confirmed = true;
        accepted(Date.now());
        status("accepted");
      } else if (response.status === 422) {
        const { code } = (await response.json()) as { code?: string };
        if (!visible()) return;
        if (code === "accuracy" || code === "jump") {
          course = undefined;
          anchor = undefined;
          status(code === "accuracy" ? "weak" : "motion");
        } else stop("conflict");
      } else if (response.status === 409) stop("conflict");
      else if (response.status === 429 || response.status >= 500) status("retry");
      else stop("rejected");
    } catch {
      if (visible()) status("retry");
    } finally {
      pending = undefined;
    }
  }

  function reading({ coords, timestamp: time }: GeolocationPosition) {
    if (!visible()) return;
    if (
      !Number.isFinite(time) ||
      time < started ||
      time <= lastTime ||
      time > Date.now() ||
      Date.now() - time > 10_000
    )
      return;
    lastTime = time;
    const { longitude, latitude, accuracy, speed, heading } = coords;
    if (!(accuracy > 0 && accuracy <= 30)) return status("weak");
    if (!(longitude >= 85.1 && longitude <= 85.6 && latitude >= 27.5 && latitude <= 27.9))
      return status("outside");

    const point: Point = [longitude, latitude];
    const sample = { point, time, accuracy };
    let speedKmph = speed == null || Number.isNaN(speed) ? undefined : speed * 3.6;
    let headingDegrees = heading == null || Number.isNaN(heading) ? undefined : heading;
    if (speedKmph !== undefined && !(speedKmph >= 0 && speedKmph <= 140)) return status("motion");
    if (headingDegrees !== undefined && !(headingDegrees >= 0 && headingDegrees < 360))
      return status("motion");

    // Keep the baseline through small, noisy changes rather than resetting at every callback.
    if (!anchor || time - anchor.time > 30_000) anchor = sample;
    const distance = metres(anchor.point, point);
    const elapsed = time - anchor.time;
    if (elapsed >= 2000 && distance > Math.max(8, accuracy + anchor.accuracy)) {
      const estimate = (distance * 3600) / elapsed;
      if (estimate > 140) return status("motion");
      speedKmph ??= estimate;
      if (speedKmph > 0) headingDegrees ??= bearing(anchor.point, point);
      anchor = sample;
    }
    // A parked phone can report 0° even after arriving from the north.
    // Carry the course through a stop only while usable readings continue.
    if (speedKmph === 0) {
      if (!course || time - course.time > FRESH_MS) return status("parked");
      headingDegrees = course.heading;
    }
    if (headingDegrees === undefined || speedKmph === undefined) return status("motion");
    course = { heading: headingDegrees, time };
    const fix = {
      deviceId,
      recordedAt: new Date(time).toISOString(),
      latitude,
      longitude,
      speedKmph,
      headingDegrees,
      accuracyM: accuracy,
    };
    clearTimeout(timer);
    clearTimeout(stale);
    stale = window.setTimeout(() => status("waiting"), 15_000);
    const delay = next - performance.now();
    if (delay > 0) timer = window.setTimeout(() => void send(fix, time), delay);
    else void send(fix, time);
  }

  function start() {
    if (!visible()) return;
    status("waiting");
    try {
      watch = navigator.geolocation.watchPosition(
        reading,
        ({ code }) => {
          if (!visible()) return;
          if (code === 3) status("waiting");
          else stop(code === 1 ? "denied" : "unavailable");
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
      );
    } catch {
      stop("unavailable");
    }
  }

  return { start, stop };
}
