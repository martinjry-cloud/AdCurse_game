import { arena } from "./arena.js";
import { KR, ID, checkMarket } from "./markets.js";
import { milestones } from "./beta.js";
import { rentals } from "./rentals.js";
import { rewardedAds } from "./ads.js";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomInt } from "node:crypto";
import { rules as r } from "./rules.js";
const dayMs = 86400000;
export function period(now, market = KR) {
  const { offset, rules: r } = market;
  const day = Math.floor((now + offset * 3600000) / dayMs);
  const week = Math.floor(
    (now + (offset - r.resetHour) * 3600000 - 4 * dayMs) / (7 * dayMs),
  );
  return {
    day,
    week,
    end: (week * 7 + 11) * dayMs - (offset - r.resetHour) * 3600000,
  };
}
export function depth(m, n) {
  return 1 - Math.exp((-r.depthRate * n.h * r.power[n.t]) / r.difficulty[m]);
}
export function weight(d) {
  return (
    1 +
    d.m * r.materialBonus +
    d.n.reduce((s, n) => s + (n.h ? r.power[n.t] * r.nailBonus : 0), 0) +
    Math.log1p(d.n.reduce((s, n) => s + n.h, 0)) * r.hitBonus
  );
}
function draw(weights) {
  let a = randomInt(weights.reduce((x, y) => x + y));
  return weights.findIndex((x) => (a -= x) < 0);
}
function check(v, msg = "잘못된 요청입니다") {
  if (!v) throw new Error(msg);
}
export function game(file = ":memory:", market = KR, remote = null) {
  const { rules: r, trial } = market;
  const idMarket = market === ID;
  const db = file instanceof DatabaseSync ? file : new DatabaseSync(file);
  checkMarket(db, market, true);
  db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, data TEXT);
 CREATE TABLE IF NOT EXISTS seasons(w INTEGER PRIMARY KEY, red INTEGER, blue INTEGER, result TEXT);
 CREATE TABLE IF NOT EXISTS dolls(id TEXT PRIMARY KEY, owner TEXT,w INTEGER,data TEXT);
 CREATE INDEX IF NOT EXISTS season_dolls ON dolls(w,owner);
 CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,owner TEXT,w INTEGER,side INTEGER,body TEXT,reported INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,owner TEXT,w INTEGER,kind TEXT,status TEXT,created INTEGER);
 CREATE TABLE IF NOT EXISTS actions(owner TEXT,id TEXT,stamp INTEGER,count INTEGER,PRIMARY KEY(owner,id));
 CREATE INDEX IF NOT EXISTS cleanup ON actions(stamp);
 CREATE INDEX IF NOT EXISTS recent ON actions(owner,stamp);`);
  const run = (s, ...a) => db.prepare(s).run(...a),
    all = (s, ...a) => db.prepare(s).all(...a),
    one = (s, ...a) => db.prepare(s).get(...a);
  const live = arena(db, market);
  const mark = idMarket ? milestones(db) : null;
  const loans = idMarket ? rentals(db) : null;
  const ads = idMarket ? rewardedAds(db) : null;
  if (idMarket)
    db.exec(
      "CREATE TABLE IF NOT EXISTS blocked(owner TEXT,other TEXT,PRIMARY KEY(owner,other))",
    );
  function entries(w) {
    return all("select * from dolls where w=?", w)
      .map((row) => ({ ...row, ...JSON.parse(row.data) }))
      .filter((d) => d.n.some((n) => n.h));
  }
  function settle(w) {
    run(
      "insert or ignore into history select w,red,blue from seasons where w=?",
      w,
    );
    const list = entries(w);
    const result = r.quotas.map((base, i) => {
      const group = list
        .filter((d) => d.tags[3] === i)
        .map((d) => {
          const score = weight(d);
          return {
            owner: d.owner,
            number: d.number,
            score,
            key: -Math.log(1 - Math.random()) / score,
          };
        })
        .sort((a, b) => a.key - b.key);
      return {
        base,
        boost: r.boost,
        group: group.map(({ key, ...a }, j) => ({
          ...a,
          win: j < base + r.boost,
        })),
      };
    });
    run(
      "update seasons set result=? where w=? and result is null",
      JSON.stringify(result),
      w,
    );
    run("delete from dolls where w=?", w);
    run("delete from comments where w=?", w);
    run("update events set status='expired' where w=? and status='pending'", w);
  }
  function play(uid, b, now) {
    const compact = b.op === "pull" || b.op === "hit";
    const { day, week: w, end } = period(now, market);
    for (const s of all(
      "select w from seasons where w<? and result is null",
      w,
    ))
      settle(s.w);
    run("insert or ignore into seasons values(?,0,0,null)", w);
    let p = JSON.parse(
      one("select data from players where id=?", uid)?.data || "{}",
    );
    if (p.w !== w)
      p = {
        w,
        local: p.local || randomUUID(),
        cap: p.cap || r.capacity,
        bag: [0, 0, 0],
        free: r.free,
        clean: 0,
        hide: [],
      };
    if (day !== p.day) {
      Object.assign(p, { day, side: null, posted: false, slot: true });
      p.bag[0]++;
      // Free daily practice. No ads or subscription required for defense.
      if (idMarket) p.stock = [1, 1, 1, 1];
    }
    live.tick(w, now);
    if (b.op === "pulse") {
      const pulse = live.pulse(uid, p, now);
      if (b.waiting === true)
        pulse.ready = !!one(
          "select 1 from dolls, json_each(dolls.data, '$.n') as nail where w=? and json_extract(nail.value, '$.h')>0 limit 1",
          w,
        );
      return pulse;
    }
    p.stock ??= [0, 0, 0, 0];
    let judgment, dispatchAudio;
    // The client selects by inventory position. Older hit saves used REPLACE,
    // which moved the last struck doll to the end of SQLite's row order.
    const dolls = all(
      "select data from dolls where owner=? and w=? order by json_extract(data,'$.number'), rowid",
      uid,
      w,
    ).map((x) => JSON.parse(x.data));
    const d = dolls.find((x) => x.id === b.doll);
    function add(material) {
      check(dolls.length < p.cap, "보관함이 가득 찼습니다");
      dolls.push({
        number: dolls.length + 1,
        id: randomUUID(),
        m: material ?? draw(r.weights),
        tags: idMarket
          ? [ID.theme(w).tag, 3, 1, ID.theme(w).tag]
          : [0, 0, 0, 0],
        n: [],
      });
    }
    const { op, id, side, index: i } = b;
    if (op !== "state") {
      check(b.w === w, "새 시즌입니다. 새로고침해 주세요");
      check(typeof id === "string" && /^[a-z0-9-]{8,64}$/i.test(id));
      if (one("select 1 from actions where owner=? and id=?", uid, id))
        return play(uid, { op: "state" }, now);
      const recent = one(
        "select count(*) requests,sum(count) hits from actions where owner=? and stamp>?",
        uid,
        now - 1000,
      );
      check(recent.requests < 40, "잠시 후 다시 시도해 주세요");
      const hit = op === "hit" || op === "pull";
      if (hit)
        check(
          Number.isInteger(b.count) &&
            b.count > 0 &&
            b.count <= r.batch &&
            recent.hits + b.count <= r.rate,
          "조금 천천히 눌러 주세요",
        );
      run(
        "insert into actions values(?,?,?,?)",
        uid,
        id,
        now,
        hit ? b.count : 0,
      );
      if (hit) ads?.interrupt(uid, p, now);
      // A tab can stay on the play screen past midnight without a new join.
      // Failed actions roll back with the rest of this transaction.
      if (["draw", "slot", "tags", "place", "hit"].includes(op)) p.side ??= 0;
      if (op === "copy" || op === "pull") p.side ??= 1;
      switch (op) {
        case "rental":
          check(idMarket);
          loans.action(uid, p, b, now, end);
          if (b.event === "borrow") mark(uid, day, "borrow");
          break;
        case "audio":
          check(idMarket);
          if (remote) {
            // The server performs network I/O only after this transaction commits.
            dispatchAudio = ads.view(uid, p, now).status !== "REWARDED";
            break;
          }
          ads.action(uid, p, b, now);
          if (
            b.event === "ACCEPT" &&
            ads.view(uid, p, now).status === "RESERVED"
          )
            mark(uid, day, "audio_accept");
          if (
            b.event === "COMPLETE" &&
            ads.view(uid, p, now).status === "REWARDED"
          )
            mark(uid, day, "audio_reward");
          if (
            ["CANCEL", "ERROR", "PAUSE", "MUTE"].includes(b.event) &&
            ads.view(uid, p, now).status === "CANCELLED"
          )
            mark(uid, day, "audio_stop");
          break;
        case "block":
          check(idMarket && typeof b.target === "string");
          run(
            "insert or ignore into blocked select ?,owner from comments where id=? and owner<>?",
            uid,
            b.target,
            uid,
          );
          break;
        case "watch":
        case "region":
        case "offer":
        case "skip":
        case "redeem":
        case "attack":
        case "defend":
        case "dispel":
          if (idMarket)
            check(["region", "attack", "defend", "dispel"].includes(op));
          live.action(uid, p, b, now, add, dolls);
          if (op === "defend") mark?.(uid, day, "defend");
          break;
        case "join":
          check(side === 0 || side === 1);
          p.side ??= side;
          if (!side && !dolls.length) {
            add();
            p.free--;
          }
          break;
        case "draw":
          check(p.free > 0);
          add();
          p.free--;
          break;
        case "slot":
          check(p.slot);
          p.bag[draw(r.lottery)]++;
          p.slot = false;
          break;
        case "tags":
          check(
            d &&
              Array.isArray(b.tags) &&
              b.tags.length === 4 &&
              b.tags.every((t, j) => Number.isInteger(t) && r.tags[j][t]),
          );
          d.tags = b.tags;
          break;
        case "place":
          check(
            d && d.n.length < 5 && Number.isInteger(i) && p.bag[i] > 0,
            "못을 추가할 수 없습니다",
          );
          p.bag[i]--;
          d.n.push({ t: i, h: 0 });
          break;
        case "hit":
          check(d && Number.isInteger(i) && d.n[i]);
          judgment = live.strike(uid, p, b, now, 0, b.count);
          d.n[i].h += b.count;
          run("update seasons set red=red+? where w=?", b.count, w);
          break;
        case "copy": {
          check(!p.copy?.n.some((n) => n.left), "현재 정화를 먼저 마쳐 주세요");
          const list = entries(w),
            others = list.filter((x) => x.owner !== uid);
          const pool = others.length ? others : list;
          check(
            pool.length,
            "아직 박힌 못이 없습니다. 저주에서 먼저 한 번 타격해 주세요",
          );
          const x = pool[randomInt(pool.length)];
          p.copy = {
            // Only the owner may match this copy to a tab-local face.
            ...(!idMarket && x.owner === uid ? { ownSource: x.id } : {}),
            m: x.m,
            tags: x.tags,
            id: randomUUID(),
            n: x.n
              .filter((n) => n.h)
              .map((n) => {
                const total = Math.ceil(
                  r.pulls * r.difficulty[x.m] * (1 + depth(x.m, n)),
                );
                return { ...n, total, left: total };
              }),
          };
          break;
        }
        case "pull": {
          const n = p.copy?.n[i];
          check(p.copy?.id === b.doll && Number.isInteger(i) && n?.left > 0);
          const c = Math.min(n.left, b.count);
          judgment = live.strike(uid, p, b, now, 1, c);
          n.left -= c;
          if (p.copy.n.every((x) => !x.left)) {
            p.clean++;
            mark?.(uid, day, "restore");
          }
          run("update seasons set blue=blue+? where w=?", c, w);
          break;
        }
        case "post":
          check(
            p.side !== null && side === 1 - p.side && !p.posted,
            "오늘의 작성 권한이 없습니다",
          );
          check(
            typeof b.body === "string" &&
              (!idMarket || ID.cheers.includes(b.body)) &&
              b.body.trim() &&
              b.body.length <= r.commentLimit &&
              !/https?:|@|\d{3}|죽여|씨발/.test(b.body),
            "연락처, 링크, 공격적인 표현은 금지됩니다",
          );
          run(
            "insert into comments values(?,?,?,?,?,0)",
            id,
            uid,
            w,
            side,
            b.body.trim(),
          );
          p.posted = true;
          break;
        case "delete":
          run("delete from comments where id=? and owner=?", b.target, uid);
          break;
        case "report":
          run("update comments set reported=1 where id=?", b.target);
          break;
        case "hide":
          if (
            !p.hide.includes(b.target) &&
            one("select 1 from comments where id=?", b.target)
          )
            p.hide.push(b.target);
          break;
        case "begin":
          check(!idMarket && ["ad", "expand", "extra"].includes(b.kind));
          check(b.kind !== "ad" || r.mockAds, "광고가 없습니다");
          run(
            "update events set status='cancelled' where owner=? and status='pending'",
            uid,
          );
          run(
            "insert into events values(?,?,?,?,'pending',?)",
            id,
            uid,
            w,
            b.kind,
            now,
          );
          break;
        case "cancel":
        case "claim": {
          const e = one(
            "select * from events where owner=? and id=? and w=? and status='pending'",
            uid,
            b.target,
            w,
          );
          check(e, "종료된 시연입니다");
          if (op === "claim") {
            check(
              now - e.created >= r.mockSeconds * 1000 &&
                now - e.created < 300000,
              "시연 시간을 확인해 주세요",
            );
            if (e.kind === "ad") {
              check(r.mockAds);
              p.bag[0]++;
            }
            if (e.kind === "extra") add();
            if (e.kind === "expand") {
              check(p.cap < r.maxCapacity);
              p.cap++;
            }
          }
          run(
            "update events set status=? where id=?",
            op === "claim" ? "done" : "cancelled",
            e.id,
          );
          break;
        }
        default:
          check(false);
      }
      if (mark) {
        if (op === "join") mark(uid, day, "join");
        if (hit) {
          mark(uid, day, "play");
          if (op === "hit") mark(uid, day, "hit");
          if (judgment.success) mark(uid, day, "rhythm");
        }
      }
      for (const x of dolls.filter(
        (x) => !compact || (op === "hit" && x === d),
      ))
        run(
          "insert into dolls values(?,?,?,?) on conflict(id) do update set data=excluded.data",
          x.id,
          uid,
          w,
          JSON.stringify(x),
        );
    }
    run("insert or replace into players values(?,?)", uid, JSON.stringify(p));

    if (compact)
      return {
        ...p,
        dolls,
        end,
        ...one("select red,blue from seasons where w=?", w),
        compact: true,
        judgment,
        now,
      };
    const prev = one("select * from seasons where w=?", w - 1);
    if (prev)
      prev.result = JSON.parse(prev.result).map(({ group, ...q }) => ({
        ...q,
        count: group.length,
        mine: group.filter((x) => x.owner === uid).map(({ owner, ...x }) => x),
      }));
    const counts = r.quotas.map(() => 0);
    for (const x of entries(w)) counts[x.tags[3]]++;
    const comments = all(
      `select id,side,body,owner=? as mine from comments where reported=0 ${idMarket ? "and owner not in (select other from blocked where owner=?)" : ""} order by rowid desc limit 100`,
      uid,
      ...(idMarket ? [uid] : []),
    ).filter((x) => !p.hide.includes(x.id));
    return {
      ...p,
      ...live.pulse(uid, p, now),
      trial,
      ...(idMarket
        ? {
            theme: ID.theme(w),
            cheers: ID.cheers,
            audio:
              remote && ads.view(uid, p, now).status !== "REWARDED"
                ? remote.view(uid, String(day))
                : ads.view(uid, p, now),
            ...(dispatchAudio ? { dispatchAudio } : {}),
            rentals: loans.view(uid, p, now, end),
          }
        : {}),
      profile: live.profile(uid),
      ranks:
        b.op === "state" && b.span ? live.ranks(uid, w, b.span) : undefined,
      dolls,
      end,
      prev,
      counts,
      comments,
    };
  }
  function maintain(now) {
    const { week } = period(now, market);
    for (const { w } of all(
      "select w from seasons where w<? and result is null",
      week,
    ))
      settle(w);
    live.maintain(week, now);
    loans?.maintain(now);
    ads?.maintain(now);
    run("delete from actions where stamp<?", now - 7 * dayMs);
    run("delete from seasons where w<?", week - 1);
    run("delete from events where w<?", week - 1);
    // Preserve capacity and the device-local note namespace, not stale copies.
    run(
      "update players set data=json_object('cap',json_extract(data,'$.cap'),'local',json_extract(data,'$.local')) where json_extract(data,'$.w')<?",
      week,
    );
  }
  function erase(uid) {
    live.erase(uid);
    loans?.erase(uid);
    ads?.erase(uid);
    remote?.erase(uid);
    if (idMarket) {
      run("delete from beta_milestones where owner=?", uid);
      run("delete from blocked where owner=? or other=?", uid, uid);
    }
    for (const table of [
      "actions",
      "dolls",
      "comments",
      "events",
      "sessions",
      "invites",
      "players",
    ]) {
      const column =
        table === "players"
          ? "id"
          : ["sessions", "invites"].includes(table)
            ? "player"
            : "owner";
      run("delete from " + table + " where " + column + "=?", uid);
    }
    for (const { w, result } of all(
      "select w,result from seasons where result is not null",
    )) {
      const data = JSON.parse(result);
      for (const q of data)
        for (const x of q.group) if (x.owner === uid) x.owner = null;
      run("update seasons set result=? where w=?", JSON.stringify(data), w);
    }
    return { deleted: true };
  }
  return (uid, b, now = Date.now()) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const a =
        uid === null
          ? maintain(now)
          : b.op === "erase"
            ? erase(uid)
            : play(uid, b, now);
      db.exec("COMMIT");
      return a;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
}
