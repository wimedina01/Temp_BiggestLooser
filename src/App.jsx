import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import {
  register, loginByPin, setAvatar, addEntry, deleteEntry, myEntries,
  getLeaderboard, getRoster, getPublicTrends,
} from "./api";
import { fileToAvatar } from "./image";
import { fireConfetti, useCountUp, reduceMotion } from "./effects";

/* ===========================================================================
   SHRED — a BMI biggest-loser challenge.
   Drop the most. Own the podium.
   PIN-only login. Only BMI + name + avatar are public; weight stays private.
=========================================================================== */

const APP_NAME = "SHRED";
const APP_TAGLINE = "Drop the most. Own the podium.";

const C = {
  bg0: "#0B0913", text: "#F3F0FF", soft: "#A79FC9",
  line: "rgba(255,255,255,0.09)",
  magenta: "#FF2E97", violet: "#8B5CF6", cyan: "#22D3EE", lime: "#A3E635",
  gold: "#FFD23F", silver: "#CBD5E1", bronze: "#E8955B",
  win: "#34E4B0", warn: "#FFB454",
};
const SERIES = ["#22D3EE", "#FF2E97", "#A3E635", "#8B5CF6", "#FFD23F", "#34E4B0", "#F472B6", "#60A5FA", "#FB923C", "#C084FC"];
const FD = "'Chakra Petch', sans-serif";
const SESSION_KEY = "shred_session_v1";

const todayISO = () => new Date().toISOString().slice(0, 10);
const round1 = (n) => Math.round(n * 10) / 10;

/* --------------------------- celebration copy ----------------------------- */

const HYPE = {
  first: {
    color: [C.cyan, C.violet, C.lime],
    titles: ["YOU'RE IN.", "GAME ON.", "WELCOME TO THE ARENA."],
    msg: () => "First weigh-in logged. The board's watching now.",
  },
  win: {
    color: [C.cyan, C.lime, C.violet],
    titles: ["SHREDDED.", "NEW LOW!", "DOWN IT GOES.", "MELTED IT."],
    msg: (v) => `You dropped ${v.delta} BMI since last time. Keep the momentum.`,
  },
  crown: {
    color: [C.gold, C.magenta, C.violet],
    titles: ["TAKING THE CROWN.", "TOP OF THE HILL!", "NEW LEADER?"],
    msg: (v) => `That drop puts you in podium territory — total drop ${v.drop}. Defend it.`,
  },
  encourage: {
    color: [C.violet, C.cyan],
    titles: ["STILL IN THE FIGHT.", "SHOWED UP.", "LOGGED IT."],
    msgs: [
      "The scale wobbles — consistency wins the long game.",
      "Not every day trends down, and that's completely normal. Next weigh-in's yours.",
      "Showing up and logging it is the habit that actually moves the board.",
      "Progress isn't a straight line. You're still in this.",
    ],
  },
};

function buildCelebration(tone, vars) {
  const pack = HYPE[tone];
  const title = pack.titles[(Math.random() * pack.titles.length) | 0];
  const msg = pack.msgs
    ? pack.msgs[(Math.random() * pack.msgs.length) | 0]
    : pack.msg(vars);
  return { tone, title, msg, color: pack.color };
}

/* --------------------------------- app ------------------------------------ */

export default function App() {
  const [board, setBoard] = useState([]);
  const [roster, setRoster] = useState([]);
  const [trends, setTrends] = useState([]);
  const [loading, setLoading] = useState(true);

  const [session, setSession] = useState(null); // { id, name, token, avatar }
  const [entries, setEntries] = useState([]);
  const [tab, setTab] = useState("board");
  const [authOpen, setAuthOpen] = useState(false);
  const [celebration, setCelebration] = useState(null);

  const refreshBoard = useCallback(async () => {
    try {
      const [b, t] = await Promise.all([getLeaderboard(), getPublicTrends()]);
      setBoard(b); setTrends(t);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  const refreshRoster = useCallback(async () => {
    try { setRoster(await getRoster()); } catch (e) { console.error(e); }
  }, []);

  const refreshMe = useCallback(async (token) => {
    try { setEntries(await myEntries(token)); return true; }
    catch (e) { return false; }
  }, []);

  useEffect(() => {
    refreshBoard();
    refreshRoster();
    const saved = localStorage.getItem(SESSION_KEY);
    if (saved) {
      const s = JSON.parse(saved);
      refreshMe(s.token).then((ok) => {
        if (ok) setSession(s);
        else localStorage.removeItem(SESSION_KEY);
      });
    }
  }, [refreshBoard, refreshRoster, refreshMe]);

  useEffect(() => {
    const t = setInterval(() => { if (!authOpen && !celebration) refreshBoard(); }, 25000);
    return () => clearInterval(t);
  }, [refreshBoard, authOpen, celebration]);

  function persist(s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); setSession(s); }

  function signIn(s) {
    persist(s);
    refreshMe(s.token);
    refreshRoster();
    refreshBoard();
    setTab("me");
    setAuthOpen(false);
  }
  function signOut() {
    localStorage.removeItem(SESSION_KEY);
    setSession(null); setEntries([]); setTab("board");
  }
  async function updateMyAvatar(dataUrl) {
    await setAvatar(session.token, dataUrl);
    persist({ ...session, avatar: dataUrl });
    refreshRoster();
  }

  const avatarById = useMemo(() => {
    const m = {};
    roster.forEach((r) => { m[r.id] = r.avatar; });
    return m;
  }, [roster]);

  const colorByName = useMemo(() => {
    const map = {};
    board.forEach((r, i) => { map[r.name] = SERIES[i % SERIES.length]; });
    let n = board.length;
    roster.forEach((r) => { if (!(r.name in map)) map[r.name] = SERIES[n++ % SERIES.length]; });
    return map;
  }, [board, roster]);

  const notStarted = useMemo(() => {
    const started = new Set(board.map((b) => b.id));
    return roster.filter((r) => !started.has(r.id));
  }, [board, roster]);

  const myStats = useMemo(() => statsFor(entries), [entries]);
  const myRank = useMemo(() => {
    if (!session) return null;
    const i = board.findIndex((b) => b.id === session.id);
    return i >= 0 ? i + 1 : null;
  }, [board, session]);

  return (
    <>
      <div className="app-bg" aria-hidden="true">
        <div className="blob b1" /><div className="blob b2" /><div className="blob b3" />
      </div>

      <div className="wrap">
        <Header
          session={session} tab={tab} setTab={setTab}
          avatar={session?.avatar}
          onAuth={() => setAuthOpen(true)} onLogout={signOut}
        />

        {loading ? (
          <Loading />
        ) : tab === "me" && session ? (
          <Dashboard
            session={session} entries={entries} stats={myStats} rank={myRank}
            total={roster.length} board={board} color={colorByName[session.name]}
            onAvatar={updateMyAvatar}
            onChanged={async () => { await refreshMe(session.token); await refreshBoard(); }}
            celebrate={setCelebration}
          />
        ) : (
          <Leaderboard
            board={board} notStarted={notStarted} trends={trends}
            colorByName={colorByName} avatarById={avatarById}
            meId={session?.id} onRefresh={() => { refreshBoard(); refreshRoster(); }}
          />
        )}
      </div>

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onDone={signIn} />}
      {celebration && <Celebration data={celebration} onDone={() => setCelebration(null)} />}
    </>
  );
}

/* ------------------------------- stats ------------------------------------ */

function statsFor(entries) {
  const sorted = [...(entries || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length === 0) return { started: false, count: 0 };
  const first = sorted[0], last = sorted[sorted.length - 1];
  return {
    started: true, entries: sorted, count: sorted.length,
    startBmi: first.bmi, currentBmi: last.bmi, drop: round1(first.bmi - last.bmi),
  };
}

/* ------------------------------- header ----------------------------------- */

function Header({ session, tab, setTab, avatar, onAuth, onLogout }) {
  return (
    <header style={{ marginBottom: 26 }}>
      <div className="flex items-center justify-between wrapf gap3">
        <div className="flex items-center gap3">
          <Logo />
          <div>
            <h1 className="wordmark">{APP_NAME}</h1>
            <div style={{ color: C.soft, fontSize: 13, marginTop: 4, letterSpacing: "0.02em" }}>{APP_TAGLINE}</div>
          </div>
        </div>
        <div className="flex items-center gap2">
          {session ? (
            <>
              <button className={"tab" + (tab === "board" ? " on" : "")} onClick={() => setTab("board")}>Board</button>
              <button className={"tab" + (tab === "me" ? " on" : "")} onClick={() => setTab("me")}>Me</button>
              <div style={{ width: 1, height: 24, background: C.line, margin: "0 4px" }} />
              <Avatar name={session.name} src={avatar} size={34} />
              <button className="btnG" onClick={onLogout}>Log out</button>
            </>
          ) : (
            <button className="btnP" onClick={onAuth}>Log in / Join</button>
          )}
        </div>
      </div>
    </header>
  );
}

function Logo() {
  return (
    <svg width={46} height={46} viewBox="0 0 46 46" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FF2E97" /><stop offset="0.5" stopColor="#8B5CF6" /><stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <rect width="46" height="46" rx="13" fill="#141024" stroke="url(#lg)" strokeWidth="1.5" />
      <path d="M10 15 L21 26 L27 20 L36 30" stroke="url(#lg)" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="36" cy="30" r="3.6" fill="#22D3EE" />
    </svg>
  );
}

/* -------------------------------- avatar ---------------------------------- */

function gradientFor(name) {
  let h = 0;
  for (let i = 0; i < (name || "?").length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const a = SERIES[h % SERIES.length];
  const b = SERIES[(h >> 3) % SERIES.length];
  return [a, b === a ? SERIES[(h >> 5) % SERIES.length] : b];
}

function Avatar({ name, src, size = 40, ring }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  const [a, b] = gradientFor(name);
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%", overflow: "hidden", flex: "0 0 auto",
      background: src ? "#000" : `linear-gradient(135deg, ${a}, ${b})`,
      display: "flex", alignItems: "center", justifyContent: "center",
      color: "#0B0913", fontFamily: FD, fontWeight: 700, fontSize: size * 0.42,
      boxShadow: ring ? `0 0 0 2px ${ring}, 0 0 14px ${ring}66` : "0 2px 8px rgba(0,0,0,0.35)",
    }}>
      {src ? <img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initial}
    </div>
  );
}

/* ----------------------------- leaderboard -------------------------------- */

function Leaderboard({ board, notStarted, trends, colorByName, avatarById, meId, onRefresh }) {
  const top3 = board.slice(0, 3);
  const lastId = board.length > 1 ? board[board.length - 1].id : null;

  return (
    <div>
      {board.length === 0 ? (
        <EmptyBoard />
      ) : (
        <>
          <Podium top3={top3} colorByName={colorByName} avatarById={avatarById} />

          <SectionTitle right={<button className="btnG" onClick={onRefresh}>↻ Refresh</button>}>The field</SectionTitle>
          <div className="card" style={{ padding: 8 }}>
            {board.map((r, i) => (
              <BoardRow
                key={r.id} rank={i + 1} row={r} color={colorByName[r.name]}
                avatar={avatarById[r.id]} isLast={r.id === lastId} isMe={r.id === meId}
              />
            ))}
          </div>

          <SectionTitle>Descent lines</SectionTitle>
          <div className="card">
            <p style={{ color: C.soft, fontSize: 12.5, margin: "0 0 10px" }}>
              Each line is one player's BMI over time. Down and to the right is the way up the board.
            </p>
            <TrendAll board={board} trends={trends} colorByName={colorByName} />
          </div>
        </>
      )}

      {notStarted.length > 0 && (
        <>
          <SectionTitle>On the start line</SectionTitle>
          <div className="card" style={{ padding: 8 }}>
            {notStarted.map((r) => (
              <div key={r.id} className="row">
                <div className="flex items-center gap3">
                  <Avatar name={r.name} src={r.avatar} size={38} />
                  <span style={{ fontWeight: 600 }}>{r.name}</span>
                </div>
                <span style={{ color: C.soft, fontSize: 13 }}>No entries yet</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Podium({ top3, colorByName, avatarById }) {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(t);
  }, []);

  const slots = [top3[1], top3[0], top3[2]]; // 2nd, 1st, 3rd
  const heights = [118, 172, 92];
  const medals = ["2", "1", "3"];
  const medalColor = [C.silver, C.gold, C.bronze];

  return (
    <div className="card" style={{ paddingTop: 20, paddingBottom: 0, overflow: "hidden" }}>
      <SectionTitle plain>Standings</SectionTitle>
      <div className="flex items-end justify-center podium-gap" style={{ marginTop: 6 }}>
        {slots.map((slot, idx) => {
          if (!slot) return <div key={idx} style={{ width: 96 }} />;
          const winner = idx === 1;
          const col = colorByName[slot.name];
          return (
            <div key={idx} className="flex col items-center" style={{ width: winner ? 132 : 106 }}>
              {winner && (
                <div className="crown" style={{ fontSize: 26, marginBottom: 2, filter: "drop-shadow(0 2px 6px rgba(255,210,63,0.6))" }}>👑</div>
              )}
              <Avatar name={slot.name} src={avatarById[slot.id]} size={winner ? 58 : 46} ring={medalColor[idx]} />
              <div style={{ fontFamily: FD, fontWeight: 700, fontSize: winner ? 17 : 14, lineHeight: 1.1, textAlign: "center", marginTop: 8, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {slot.name}
              </div>
              <PodiumDrop value={slot.drop} big={winner} />
              <div className={"podium-bar" + (winner ? " glowpulse" : "")}
                style={{
                  height: grown ? heights[idx] : 0, marginTop: 8,
                  background: `linear-gradient(180deg, ${col} 0%, ${shade(col, -26)} 100%)`,
                }}>
                <div style={{
                  marginTop: 12, width: 32, height: 32, borderRadius: 999,
                  background: medalColor[idx], color: "#1a1508",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontFamily: FD, fontWeight: 700, fontSize: 15, border: "2px solid rgba(255,255,255,0.75)",
                }}>{medals[idx]}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PodiumDrop({ value, big }) {
  const shown = useCountUp(Math.abs(value), { decimals: 1, duration: 900 });
  const up = value >= 0;
  return (
    <div style={{ fontFamily: FD, fontWeight: 700, fontSize: big ? 30 : 22, color: up ? C.lime : C.warn, lineHeight: 1, marginTop: 6 }}>
      {up ? "↓" : "↑"}{shown}
    </div>
  );
}

function BoardRow({ rank, row, color, avatar, isLast, isMe }) {
  const cls = "row" + (isMe ? " me" : "") + (isLast ? " last" : "");
  return (
    <div className={cls}>
      <div className="flex items-center gap3 min0">
        <span style={{ fontFamily: FD, fontWeight: 700, width: 22, color: C.soft, fontSize: 15 }}>{rank}</span>
        <Avatar name={row.name} src={avatar} size={40} ring={color} />
        <div className="min0">
          <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {row.name}
            {isMe && <span style={{ color: C.win, fontSize: 12, fontWeight: 700 }}> · you</span>}
            {isLast && <span style={{ color: C.warn, fontSize: 12, fontWeight: 700 }}> · red lantern</span>}
          </div>
          <div style={{ fontSize: 12, color: C.soft }}>
            {row.startBmi} → {row.currentBmi} · {row.count} {row.count === 1 ? "entry" : "entries"}
          </div>
        </div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 18, color: row.drop >= 0 ? C.win : C.warn }}>
          {row.drop >= 0 ? "↓" : "↑"}{Math.abs(row.drop)}
        </div>
        <div style={{ fontSize: 11, color: C.soft }}>BMI dropped</div>
      </div>
    </div>
  );
}

function TrendAll({ board, trends, colorByName }) {
  const data = useMemo(() => {
    const dates = [...new Set(trends.map((t) => t.date))].sort();
    return dates.map((d) => {
      const row = { date: d };
      trends.forEach((t) => { if (t.date === d) row[t.name] = t.bmi; });
      return row;
    });
  }, [trends]);

  if (data.length < 1) return null;
  return (
    <div style={{ width: "100%", height: 300 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid stroke={C.line} vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: C.soft }} tickFormatter={fmtShort} stroke={C.line} />
          <YAxis tick={{ fontSize: 11, fill: C.soft }} domain={["auto", "auto"]} width={40} stroke={C.line} />
          <Tooltip contentStyle={tipStyle} labelFormatter={fmtLong} />
          <Legend wrapperStyle={{ fontSize: 12, color: C.soft }} />
          {board.map((r) => (
            <Line key={r.id} type="monotone" dataKey={r.name} stroke={colorByName[r.name]}
              strokeWidth={2.5} dot={{ r: 2.5 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={!reduceMotion()} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------ dashboard --------------------------------- */

function Dashboard({ session, entries, stats, rank, total, board, color, onAvatar, onChanged, celebrate }) {
  async function submitWeighIn(date, weight, bmi) {
    const before = statsFor(entries);
    const startBmi = before.started ? before.startBmi : bmi;
    const prevLatest = before.started ? before.currentBmi : null;

    await addEntry(session.token, date, weight, bmi);
    await onChanged();

    const newTotalDrop = round1(startBmi - bmi);
    const leaderDropExcl = board
      .filter((b) => b.id !== session.id)
      .reduce((m, b) => Math.max(m, b.drop), 0);

    let payload;
    if (!before.started) {
      payload = buildCelebration("first", { drop: newTotalDrop });
    } else if (bmi < prevLatest) {
      const crown = board.length > 1 && leaderDropExcl > 0 && newTotalDrop >= leaderDropExcl;
      payload = buildCelebration(crown ? "crown" : "win", { delta: round1(prevLatest - bmi), drop: newTotalDrop });
    } else {
      payload = buildCelebration("encourage", {});
    }
    celebrate(payload);
  }

  return (
    <div>
      <ProfileBar session={session} onAvatar={onAvatar} />

      <div className="grid grid-stats" style={{ marginBottom: 8 }}>
        <StatCard label="Current BMI" value={stats.started ? stats.currentBmi : null} placeholder={!stats.started} decimals={1} tone={C.text} />
        <StatCard label="Total drop" value={stats.started ? stats.drop : null} placeholder={!stats.started} decimals={1} prefix="↓" tone={C.lime} />
        <RankCard rank={stats.started ? rank : null} total={total} />
        <StatCard label="Entries" value={stats.count} decimals={0} tone={C.cyan} />
      </div>

      <SectionTitle>Log a weigh-in</SectionTitle>
      <div className="card">
        <EntryForm onSubmit={submitWeighIn} />
      </div>

      {stats.started && (
        <>
          <SectionTitle>Your trend</SectionTitle>
          <div className="card">
            <PersonalTrend entries={stats.entries} color={color} />
          </div>
          <SectionTitle>Your entries</SectionTitle>
          <div className="card" style={{ padding: 8 }}>
            <EntriesTable token={session.token} entries={entries} onChanged={onChanged} />
          </div>
        </>
      )}
    </div>
  );
}

function ProfileBar({ session, onAvatar }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErr(""); setBusy(true);
    try {
      const dataUrl = await fileToAvatar(file);
      await onAvatar(dataUrl);
    } catch (x) { setErr(x.message || "Couldn't update photo."); }
    finally { setBusy(false); }
  }

  return (
    <div className="card flex items-center justify-between wrapf gap3">
      <div className="flex items-center gap3">
        <Avatar name={session.name} src={session.avatar} size={54} ring={C.violet} />
        <div>
          <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 18 }}>{session.name}</div>
          <div style={{ color: C.soft, fontSize: 12.5 }}>Your weight stays private. Only BMI shows on the board.</div>
        </div>
      </div>
      <div className="flex col" style={{ alignItems: "flex-end", gap: 4 }}>
        <button className="btnG" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? "Uploading…" : session.avatar ? "Change photo" : "Add photo"}
        </button>
        <input ref={inputRef} type="file" accept="image/*" onChange={pick} style={{ display: "none" }} />
        {err && <span style={{ color: C.warn, fontSize: 12 }}>{err}</span>}
      </div>
    </div>
  );
}

function EntryForm({ onSubmit }) {
  const [date, setDate] = useState(todayISO());
  const [weight, setWeight] = useState("");
  const [bmi, setBmi] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setErr("");
    const w = parseFloat(weight), b = parseFloat(bmi);
    if (!date) return setErr("Pick a date.");
    if (!(w > 0)) return setErr("Enter a weight above zero.");
    if (!(b > 0 && b < 100)) return setErr("Enter a BMI between 0 and 100.");
    setBusy(true);
    try {
      await onSubmit(date, w, b);
      setWeight(""); setBmi("");
    } catch (e) { setErr(e.message || "Couldn't save right now."); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <div className="grid grid-form">
        <Field label="Date">
          <input className="inp" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Weight">
          <input className="inp" type="number" inputMode="decimal" value={weight} placeholder="e.g. 182" onChange={(e) => setWeight(e.target.value)} />
        </Field>
        <Field label="BMI">
          <input className="inp" type="number" inputMode="decimal" value={bmi} placeholder="e.g. 27.4" onChange={(e) => setBmi(e.target.value)} />
        </Field>
      </div>
      {err && <p style={errText}>{err}</p>}
      <div className="flex items-center gap3" style={{ marginTop: 14 }}>
        <button className="btnP" onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save weigh-in"}</button>
        <span style={{ fontSize: 12, color: C.soft }}>Saving the same date overwrites that day.</span>
      </div>
    </div>
  );
}

function EntriesTable({ token, entries, onChanged }) {
  const [busyId, setBusyId] = useState(null);
  const rows = [...entries].sort((a, b) => b.date.localeCompare(a.date));
  async function remove(id) {
    setBusyId(id);
    try { await deleteEntry(token, id); await onChanged(); }
    finally { setBusyId(null); }
  }
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr style={{ color: C.soft, textAlign: "left" }}>
            <th style={th}>Date</th><th style={th}>Weight</th><th style={th}>BMI</th><th style={{ ...th, textAlign: "right" }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} style={{ borderTop: `1px solid ${C.line}` }}>
              <td style={td}>{fmtLong(e.date)}</td>
              <td style={td}>{e.weight}</td>
              <td style={td}>{e.bmi}</td>
              <td style={{ ...td, textAlign: "right" }}>
                <button className="btnG" onClick={() => remove(e.id)} disabled={busyId === e.id} style={{ color: C.warn }}>
                  {busyId === e.id ? "…" : "Delete"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PersonalTrend({ entries, color }) {
  const data = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div style={{ width: "100%", height: 280 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke={C.line} vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: C.soft }} tickFormatter={fmtShort} stroke={C.line} />
          <YAxis yAxisId="bmi" tick={{ fontSize: 11, fill: C.soft }} width={40} domain={["auto", "auto"]} stroke={C.line} />
          <YAxis yAxisId="w" orientation="right" tick={{ fontSize: 11, fill: C.soft }} width={40} domain={["auto", "auto"]} stroke={C.line} />
          <Tooltip contentStyle={tipStyle} labelFormatter={fmtLong} />
          <Legend wrapperStyle={{ fontSize: 12, color: C.soft }} />
          <Line yAxisId="bmi" type="monotone" dataKey="bmi" name="BMI" stroke={color || C.cyan} strokeWidth={2.5} dot={{ r: 2.5 }} isAnimationActive={!reduceMotion()} />
          <Line yAxisId="w" type="monotone" dataKey="weight" name="Weight" stroke={C.magenta} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2 }} isAnimationActive={!reduceMotion()} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* -------------------------------- auth ------------------------------------ */

function AuthModal({ onClose, onDone }) {
  const [mode, setMode] = useState("login"); // login | join
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [avatar, setAvatarData] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  async function pickPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { setAvatarData(await fileToAvatar(file)); }
    catch (x) { setErr(x.message); }
  }

  async function go() {
    setErr("");
    if (!/^\d{4}$/.test(pin)) return setErr("PIN must be exactly 4 digits.");
    if (mode === "join" && name.trim().length < 2) return setErr("Name needs at least 2 characters.");
    setBusy(true);
    try {
      const s = mode === "join"
        ? await register(name.trim(), pin, avatar)
        : await loginByPin(pin);
      onDone({ id: s.id, name: s.name, token: s.token, avatar: s.avatar || null });
    } catch (e) { setErr(e.message); setBusy(false); }
  }

  return (
    <div onClick={onClose} style={{
      position: "fixed", inset: 0, background: "rgba(6,4,12,0.6)", backdropFilter: "blur(4px)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50,
    }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ width: "100%", maxWidth: 400, padding: 24, marginBottom: 0 }}>
        <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
          <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 20 }}>
            {mode === "join" ? "Join the arena" : "Welcome back"}
          </div>
          <button className="btnG" onClick={onClose} style={{ padding: "4px 10px", fontSize: 16 }}>✕</button>
        </div>

        <div className="flex gap2" style={{ marginBottom: 18 }}>
          <button className={"seg" + (mode === "login" ? " on" : "")} onClick={() => { setMode("login"); setErr(""); }}>Log in</button>
          <button className={"seg" + (mode === "join" ? " on" : "")} onClick={() => { setMode("join"); setErr(""); }}>Join</button>
        </div>

        {mode === "join" && (
          <>
            <div className="flex items-center gap3" style={{ marginBottom: 14 }}>
              <Avatar name={name || "?"} src={avatar} size={56} ring={C.violet} />
              <div>
                <button className="btnG" onClick={() => fileRef.current?.click()}>
                  {avatar ? "Change photo" : "Add photo"}
                </button>
                <div style={{ color: C.soft, fontSize: 11.5, marginTop: 4 }}>Optional — a face for the board.</div>
              </div>
              <input ref={fileRef} type="file" accept="image/*" onChange={pickPhoto} style={{ display: "none" }} />
            </div>
            <Field label="Name">
              <input className="inp" value={name} maxLength={20} placeholder="Your display name"
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
            </Field>
            <div style={{ height: 12 }} />
          </>
        )}

        <Field label={mode === "join" ? "Choose a 4-digit PIN" : "Your 4-digit PIN"}>
          <input className="inp pinbig" value={pin} inputMode="numeric" placeholder="••••"
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            onKeyDown={(e) => e.key === "Enter" && go()} autoFocus />
        </Field>

        {err && <p style={errText}>{err}</p>}

        <button className="btnP" onClick={go} disabled={busy} style={{ width: "100%", marginTop: 18 }}>
          {busy ? "One sec…" : mode === "join" ? "Enter the arena" : "Log in"}
        </button>

        <p style={{ fontSize: 11.5, color: C.soft, marginTop: 14, lineHeight: 1.5 }}>
          {mode === "join"
            ? "Your PIN is how you log in, so pick one that's yours alone. It's a light gate, not a real password — don't reuse anything important."
            : "Just your PIN gets you in. Only your name, photo, and BMI are shared; your weight stays private."}
        </p>
      </div>
    </div>
  );
}

/* ---------------------------- celebration --------------------------------- */

function Celebration({ data, onDone }) {
  useEffect(() => {
    if (data.tone !== "encourage") {
      fireConfetti({ colors: data.color, count: data.tone === "crown" ? 200 : 150, power: data.tone === "crown" ? 1.15 : 1 });
    }
    const t = setTimeout(onDone, 4200);
    return () => clearTimeout(t);
  }, [data, onDone]);

  const accent = data.color[0];
  return (
    <div className="cele-overlay" onClick={onDone}>
      <div className="cele-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 40, marginBottom: 6 }}>
          {data.tone === "crown" ? "👑" : data.tone === "encourage" ? "💪" : "🔥"}
        </div>
        <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 30, letterSpacing: "0.02em", color: accent, textShadow: `0 0 24px ${accent}66` }}>
          {data.title}
        </div>
        <p style={{ color: C.text, fontSize: 15, margin: "12px 0 22px", lineHeight: 1.5 }}>{data.msg}</p>
        <button className="btnP" onClick={onDone}>Keep going</button>
      </div>
    </div>
  );
}

/* ------------------------------ small parts ------------------------------- */

function StatCard({ label, value, placeholder, decimals = 0, prefix = "", tone }) {
  const shown = useCountUp(placeholder ? 0 : (value ?? 0), { decimals });
  return (
    <div className="card" style={{ padding: "16px 16px", marginBottom: 0 }}>
      <div style={{ fontSize: 12, color: C.soft }}>{label}</div>
      <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 28, color: tone, marginTop: 6, lineHeight: 1 }}>
        {placeholder ? "—" : `${prefix}${shown}`}
      </div>
    </div>
  );
}

function RankCard({ rank, total }) {
  return (
    <div className="card" style={{ padding: "16px 16px", marginBottom: 0 }}>
      <div style={{ fontSize: 12, color: C.soft }}>Rank</div>
      <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 28, color: C.gold, marginTop: 6, lineHeight: 1 }}>
        {rank ? <>#{rank}<span style={{ fontSize: 15, color: C.soft }}> / {total}</span></> : <>—<span style={{ fontSize: 15, color: C.soft }}> / {total}</span></>}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: "block" }}>
      <span style={{ fontSize: 12.5, color: C.soft, display: "block", marginBottom: 7 }}>{label}</span>
      {children}
    </label>
  );
}

function SectionTitle({ children, right, plain }) {
  return (
    <div className="flex items-center justify-between" style={{ margin: plain ? "0 0 6px" : "24px 4px 12px" }}>
      <h2 style={{ fontFamily: FD, fontWeight: 600, fontSize: 14, letterSpacing: "0.14em", textTransform: "uppercase", color: C.soft, margin: 0 }}>
        {children}
      </h2>
      {right}
    </div>
  );
}

function Loading() {
  return <div className="card" style={{ textAlign: "center", color: C.soft, padding: 28 }}>Loading the board…</div>;
}

function EmptyBoard() {
  return (
    <div className="card" style={{ textAlign: "center", padding: "44px 20px" }}>
      <div style={{ fontSize: 44 }}>🏔️</div>
      <div style={{ fontFamily: FD, fontWeight: 700, fontSize: 22, marginTop: 10 }}>Nobody's on the hill yet</div>
      <p style={{ color: C.soft, maxWidth: 380, margin: "8px auto 0", fontSize: 14 }}>
        Hit <b style={{ color: C.text }}>Log in / Join</b>, grab a PIN, and log your first weigh-in to open the race.
      </p>
    </div>
  );
}

/* --------------------------------- style ---------------------------------- */

const errText = { color: C.warn, fontSize: 13, margin: "12px 0 0", fontWeight: 500 };
const th = { padding: "8px 8px", fontWeight: 600, fontSize: 12.5 };
const td = { padding: "11px 8px" };
const tipStyle = {
  borderRadius: 12, border: `1px solid ${C.line}`, fontSize: 12,
  background: "rgba(20,16,36,0.96)", color: C.text,
};

/* -------------------------------- utils ----------------------------------- */

function fmtShort(iso) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function fmtLong(iso) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 0xff) + amt, b = (n & 0xff) + amt;
  r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
  return "#" + ((r << 16) | (g << 8) | b).toString(16).padStart(6, "0");
}
