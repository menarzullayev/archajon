// Pure alert state machine: (state, check results, clock) -> (new state, queued messages). No I/O.
const MIN = 60_000;

export const emptyState = () => ({ checks: {}, outbox: [], hbDay: null, muteUntil: 0 });

const dur = (ms) => {
  const m = Math.max(0, Math.round(ms / MIN));
  return m < 120 ? `${m} daq` : `${Math.round(m / 60)} soat`;
};

export function decide(prev, results, now, cfg) {
  const a = cfg.alert;
  const s = structuredClone(prev ?? emptyState());
  const msgs = [];

  for (const r of results) {
    const c = (s.checks[r.id] ??= { bad: 0, good: 0, alerted: false, flapping: false, alerts: [], downSince: 0, okSince: now, lastNote: 0 });
    if (r.ok) {
      if (c.good++ === 0) c.okSince = now;
      c.bad = 0;
    } else {
      if (c.bad++ === 0) c.downSince = now;
      c.good = 0;
    }

    if (!r.ok && !c.alerted && c.bad >= a.failAfter) {
      c.alerts = c.alerts.filter((t) => now - t < a.flapWindowMin * MIN);
      c.alerted = true;
      c.lastNote = now;
      if (c.alerts.length + 1 >= a.flapMax) {
        c.flapping = true;
        msgs.push(`⚠️ archajon: ${r.id} tebranmoqda (${a.flapWindowMin} daqiqada ${c.alerts.length + 1} marta uzildi). Keyingi xabarlar to'xtatildi, barqaror bo'lgach xabar beraman. Oxirgi: ${r.detail}`);
      } else {
        c.alerts.push(now);
        msgs.push(`🔴 archajon: ${r.id} ishlamayapti — ${r.detail}`);
      }
    } else if (!r.ok && c.alerted && !c.flapping && now - c.lastNote >= a.remindEveryMin * MIN) {
      c.lastNote = now;
      msgs.push(`🔴 archajon: ${r.id} hali ham ishlamayapti (${dur(now - c.downSince)}) — ${r.detail}`);
    } else if (r.ok && c.alerted && c.good >= a.recoverAfter && (!c.flapping || now - c.okSince >= a.flapQuietMin * MIN)) {
      msgs.push(`🟢 archajon: ${r.id} tiklandi (uzilish ${dur(now - c.downSince)})`);
      c.alerted = false;
      c.flapping = false;
      c.lastNote = 0;
    }
  }

  const day = new Date(now).toISOString().slice(0, 10);
  if (new Date(now).getUTCHours() >= a.heartbeatHourUtc && s.hbDay !== day) {
    s.hbDay = day;
    const bad = results.filter((r) => !r.ok).map((r) => r.id);
    const info = results.filter((r) => r.info).map((r) => `${r.id}: ${r.info}`);
    msgs.push([`💚 archajon kunlik holat: ${results.length - bad.length}/${results.length} tekshiruv yaxshi${bad.length ? `, MUAMMO: ${bad.join(', ')}` : ''}`, ...info].join('\n'));
  }

  // muted: state keeps advancing, but nothing is queued
  if (now >= s.muteUntil) for (const text of msgs) s.outbox.push({ text, at: now });
  return { state: s, queued: now >= s.muteUntil ? msgs : [] };
}
