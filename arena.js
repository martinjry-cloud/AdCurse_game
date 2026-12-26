import { randomInt, randomUUID } from "node:crypto";
import { KR, ID } from "./markets.js";
import { chart as schedule } from "./public/chart.js";

function requireValid(value, message = "진행할 수 없는 요청입니다") {
  if (!value) throw Error(message);
}

// All mutations run inside the same immediate transaction as the doll action.
export function arena(db, market = KR) {
  const { rules, trial: t } = market;
  const chart = (now) => schedule(now, market.offset);
  const idMarket = market === ID;
  if (idMarket)
    db.exec("CREATE TABLE IF NOT EXISTS shared_alias(owner TEXT PRIMARY KEY)");
  db.exec(`
 CREATE TABLE IF NOT EXISTS profiles(owner TEXT PRIMARY KEY,nick TEXT UNIQUE,region INTEGER);
 CREATE TABLE IF NOT EXISTS records(w INTEGER,owner TEXT,side INTEGER,raw INTEGER DEFAULT 0,points INTEGER DEFAULT 0,notes INTEGER DEFAULT 0,accuracy INTEGER DEFAULT 0,perfect INTEGER DEFAULT 0,best INTEGER DEFAULT 0,peak INTEGER DEFAULT 0,rapid INTEGER DEFAULT 0,PRIMARY KEY(w,owner,side));
 CREATE TABLE IF NOT EXISTS beats(beat INTEGER,owner TEXT,side INTEGER,region INTEGER,pct INTEGER,combo INTEGER,mission TEXT,PRIMARY KEY(beat,owner));
 CREATE INDEX IF NOT EXISTS player_beats ON beats(owner,beat);
 CREATE TABLE IF NOT EXISTS battles(id TEXT PRIMARY KEY,w INTEGER,target INTEGER,kind INTEGER,start INTEGER,until INTEGER,status TEXT,progress INTEGER DEFAULT 0,lastBeat INTEGER);
 CREATE TABLE IF NOT EXISTS defenders(mission TEXT,owner TEXT,joined INTEGER,progress INTEGER DEFAULT 0,PRIMARY KEY(mission,owner));
 CREATE TABLE IF NOT EXISTS successes(mission TEXT,beat INTEGER,PRIMARY KEY(mission,beat));
 CREATE TABLE IF NOT EXISTS prizes(id TEXT PRIMARY KEY,owner TEXT,w INTEGER,details TEXT,prize TEXT);
 CREATE TABLE IF NOT EXISTS history(w INTEGER PRIMARY KEY,red INTEGER,blue INTEGER);
 `);
  const run = (q, ...a) => db.prepare(q).run(...a),
    one = (q, ...a) => db.prepare(q).get(...a),
    all = (q, ...a) => db.prepare(q).all(...a);
  function profile(uid) {
    let row = one("select nick,region from profiles where owner=?", uid);
    while (!row) {
      const nick =
        market.names[randomInt(market.names.length)] + randomInt(10000, 100000);
      if (
        run("insert or ignore into profiles values(?,?,0)", uid, nick).changes
      )
        row = { nick, region: 0 };
    }
    if (idMarket)
      row.publish = !!one("select 1 from shared_alias where owner=?", uid);
    return row;
  }
  function tick(w, now) {
    run(
      "update battles set status='expired' where status='active' and (until<=? or w<>?)",
      now,
      w,
    );
  }
  function latest(w, target) {
    return one(
      "select * from battles where w=? and target=? order by rowid desc limit 1",
      w,
      target,
    );
  }
  function defend(uid, m, beat, stamp) {
    const member = one(
      "select * from defenders where mission=? and owner=?",
      m.id,
      uid,
    );
    if (
      !member ||
      stamp < member.joined ||
      beat * 1000 < member.joined ||
      beat * 1000 >= m.until
    )
      return;
    run("update beats set mission=? where beat=? and owner=?", m.id, beat, uid);
    run(
      "update defenders set progress=progress+1 where mission=? and owner=?",
      m.id,
      uid,
    );
    let score = member.progress + 1;
    if (m.kind === 2) {
      if (
        one(
          "select count(*) n from beats where beat=? and mission=?",
          beat,
          m.id,
        ).n < t.group
      )
        return;
      if (
        !run("insert or ignore into successes values(?,?)", m.id, beat).changes
      )
        return;
      score = m.progress + 1;
    }
    run(
      "update battles set progress=max(progress,?),lastBeat=?,status=? where id=? and status='active'",
      score,
      beat,
      score >= t.goal ? "cleared" : "active",
      m.id,
    );
  }
  function strike(uid, p, b, now, side, count) {
    const { w } = p;
    run(
      "insert or ignore into records(w,owner,side) values(?,?,?)",
      w,
      uid,
      side,
    );
    const region = profile(uid).region;
    let points = 0,
      notes = 0,
      success = false,
      accuracy = 0,
      perfect = 0,
      best = 0,
      combo = 0,
      grade = idMarket ? "Biasa" : "일반",
      rapid = 0;
    for (let i = 0; i < count; i++) {
      const stamp = b.times?.[i];
      const at = Number.isSafeInteger(stamp) ? stamp : 0;
      const beat = Math.round(at / 1000);
      const index = t.windows.findIndex(
        (ms) => Math.abs(beat * 1000 - at) <= ms,
      );
      const valid =
        Array.isArray(b.times) &&
        Number.isSafeInteger(stamp) &&
        stamp >= now - t.late &&
        stamp <= now + t.early &&
        chart(beat * 1000).day === p.day &&
        chart(stamp).day === p.day;
      const prev = one(
        "select beat,combo from beats where owner=? order by beat desc limit 1",
        uid,
      );
      if (valid && stamp > p.lastTap && stamp - p.lastTap <= 200) rapid++;
      if (valid) p.lastTap = Math.max(p.lastTap ?? 0, stamp);
      if (!valid || index < 0 || beat <= (prev?.beat ?? -1)) {
        points += t.normal + (p.tool?.until > now && p.tool.kind === 0 ? 5 : 0);
        continue;
      }
      const pct = t.scores[index];
      combo = index === 3 ? 0 : 1 + (prev?.beat === beat - 1 ? prev.combo : 0);
      best = Math.max(combo, best);
      grade = ["PERFECT", "GREAT", "GOOD", "BAD"][index];
      notes++;
      accuracy += pct;
      points += pct;
      run(
        "insert into beats values(?,?,?,?,?,?,null)",
        beat,
        uid,
        side,
        region,
        pct,
        combo,
      );
      if (index < 3) {
        success = true;
        const players = all(
          "select owner,side from beats where beat=? and pct>=65",
          beat,
        );
        for (const player of players)
          run(
            "update records set peak=max(peak,?) where w=? and owner=? and side=?",
            players.length,
            w,
            player.owner,
            player.side,
          );
      }
      if (index === 0) {
        perfect++;
        const m = latest(w, side);
        if (
          p.side === side &&
          m?.status === "active" &&
          m.id === b.mission &&
          m.kind !== 0
        )
          defend(uid, m, beat, stamp);
      }
    }
    run(
      "update records set raw=raw+?,points=points+?,notes=notes+?,accuracy=accuracy+?,perfect=perfect+?,best=max(best,?),rapid=rapid+? where w=? and owner=? and side=?",
      count,
      points,
      notes,
      accuracy,
      perfect,
      best,
      rapid,
      w,
      uid,
      side,
    );
    return { grade, combo, points, ...(idMarket ? { success } : {}) };
  }
  function pulse(uid, p, now) {
    const broadcast = chart(now);
    const battles = [0, 1].map((side) => {
      const m = latest(p.w, side);
      if (!m || now > m.until + t.cooldown) return null;
      const rows = all(
        "select owner,progress from defenders where mission=?",
        m.id,
      );
      const mine = rows.find((x) => x.owner === uid);
      const last = one(
        "select beat,count(*) n from beats where beat>=? and mission=? group by beat order by beat desc limit 1",
        broadcast.beat - 3,
        m.id,
      );
      return {
        ...m,
        joined: !!mine,
        mine: mine?.progress || 0,
        members: rows.length,
        together: last?.n || 0,
      };
    });
    const sync = one(
      "select beat,count(*) n,sum(side=0) red,sum(side=1) blue,round(avg(pct)) accuracy from beats where beat>=? and pct>=65 group by beat order by beat desc limit 1",
      broadcast.beat - 2,
    );
    if (sync)
      sync.regions = all(
        "select region,count(*) n from beats where beat=? and pct>=65 and region>0 group by region",
        sync.beat,
      );
    return {
      now,
      broadcast,
      battles,
      sync,
      ...one("select red,blue from seasons where w=?", p.w),
    };
  }
  function ranks(uid, w, span) {
    const rows = all(
      `select nick,region,side,records.owner=? mine,sum(raw) raw,sum(points) points,sum(notes) notes,sum(accuracy) accuracy,max(best) best,max(peak) peak,sum(perfect) perfect from records join profiles using(owner) where (? or w=?) group by records.owner,side order by raw desc,nick`,
      uid,
      +(span === "all"),
      w - (span === "last" ? 1 : 0),
    );
    if (idMarket) {
      // No stable anonymous identifier leaves the server. Both sides of one
      // player still group together for this ranking snapshot.
      const published = new Set(
        all("select nick from profiles join shared_alias using(owner)").map(
          (x) => x.nick,
        ),
      );
      const labels = new Map();
      for (const row of rows) {
        if (published.has(row.nick)) continue;
        if (!labels.has(row.nick))
          labels.set(row.nick, "Anonim " + (labels.size + 1));
        row.nick = labels.get(row.nick);
      }
    }
    return {
      rows,
      history: all("select * from history order by w desc limit 12"),
    };
  }
  function rewards(uid, p, kind) {
    const rapid =
      one("select sum(rapid) n from records where w=? and owner=?", p.w, uid)
        .n || 0;
    const chance = 30 + Math.min(40, Math.floor(rapid / 5));
    const pools = {
      doll: [rules.materials, rules.weights],
      nail: [rules.nails, rules.lottery],
      tool: [
        ["광클 망치 · 일반 +0.05", "빛 망치 · 타격 광채"],
        [chance, 100 - chance],
      ],
      attack: [t.attacks, [30, 40, 30]],
      defense: [["긴급 해제 부적"], [100]],
    };
    requireValid(Object.hasOwn(pools, kind));
    const [names, weights] = pools[kind];
    return { kind, names, weights, version: t.rewardVersion };
  }
  function action(uid, p, b, now, add, dolls) {
    const { op, id, target, index } = b,
      { w, side } = p;
    if (op === "region") {
      requireValid(Number.isInteger(index) && t.regions[index]);
      profile(uid);
      if (idMarket) {
        requireValid(typeof b.publish === "boolean");
        run(
          b.publish
            ? "insert or ignore into shared_alias values(?)"
            : "delete from shared_alias where owner=?",
          uid,
        );
      }
      run("update profiles set region=? where owner=?", index, uid);
      run("update beats set region=0 where owner=?", uid);
      return;
    }
    if (op === "offer") {
      requireValid(typeof b.kind === "string");
      run(
        "update events set status='cancelled' where owner=? and status='pending'",
        uid,
      );
      if (!t.mocks) {
        run(
          "insert into events values(?,?,?,?,'unavailable',?)",
          id,
          uid,
          w,
          "trial",
          now,
        );
        delete p.offer;
        return;
      }
      const pool = rewards(uid, p, b.kind);
      if (b.kind === "doll")
        requireValid(dolls.length < p.cap, "보관함이 가득 찼습니다");
      p.offer = { ...pool, id, created: now };
      run(
        "insert into events values(?,?,?,?,'pending',?)",
        id,
        uid,
        w,
        "trial-" + b.kind,
        now,
      );
      run(
        "insert into prizes values(?,?,?,?,null)",
        id,
        uid,
        w,
        JSON.stringify(pool),
      );
      return;
    }
    if (op === "watch") {
      requireValid(
        t.mocks && p.offer?.id === target && p.offer && !p.offer.started,
      );
      p.offer.started = now;
      return;
    }
    if (op === "skip" || op === "redeem") {
      const e = p.offer;
      requireValid(e && e.id === target, "종료된 시연입니다");
      if (op === "redeem") {
        requireValid(
          t.mocks &&
            now - e.started >= rules.mockSeconds * 1000 &&
            now - e.started < 300000,
          "시연 시간을 확인해 주세요",
        );
        let n = randomInt(100);
        const k = e.weights.findIndex((weight) => (n -= weight) < 0);
        if (e.kind === "doll") add(k);
        if (e.kind === "nail") p.bag[k]++;
        if (e.kind === "attack") p.stock[k]++;
        if (e.kind === "defense") p.stock[3]++;
        if (e.kind === "tool") p.tool = { kind: k, until: now + 60000 };
        p.prize = e.names[k];
        run("update prizes set prize=? where id=?", p.prize, target);
      }
      run(
        "update events set status=? where id=?",
        op === "skip" ? "cancelled" : "done",
        target,
      );
      delete p.offer;
      return;
    }
    requireValid(side !== null, "먼저 오늘의 진영을 선택해 주세요");
    if (op === "attack") {
      requireValid(
        Number.isInteger(index) && t.attacks[index] && p.stock[index] > 0,
      );
      const prev = latest(w, 1 - side);
      requireValid(
        !prev || now >= prev.until + t.cooldown,
        "상대 진영은 보호 중입니다",
      );
      // Freeze the defense rule at launch. A small invitation group must
      // still have a way to clear the mist before its timer runs out.
      let kind = index;
      if (index === 2) {
        const active = one(
          `select count(*) n from players p
           where json_extract(p.data,'$.day')=? and json_extract(p.data,'$.side')=?
           and exists (select 1 from actions a where a.owner=p.id and a.stamp>?)`,
          p.day,
          1 - side,
          now - t.duration,
        ).n;
        if (active < t.group) kind = 1;
      }
      p.stock[index]--;
      const until = Math.min(now + t.duration, chart(now).epoch + 86400000);
      run(
        "insert into battles values(?,?,?,?,?,?,'active',0,null)",
        randomUUID(),
        w,
        1 - side,
        kind,
        now,
        until,
      );
      return;
    }
    const m = latest(w, side);
    requireValid(
      m?.status === "active" && m.id === target,
      "진행 중인 방어가 없습니다",
    );
    if (op === "dispel") {
      requireValid(m.kind === 0 && p.stock[3] > 0);
      p.stock[3]--;
      run("update battles set status='cleared' where id=?", target);
    } else {
      requireValid(m.kind !== 0);
      if (m.kind === 2)
        requireValid(
          one("select count(*) n from defenders where mission=?", target).n <
            t.group,
          "참여 인원이 찼습니다",
        );
      run("insert or ignore into defenders values(?,?,?,0)", target, uid, now);
    }
  }
  function erase(uid) {
    if (idMarket) run("delete from shared_alias where owner=?", uid);
    for (const table of ["profiles", "records", "beats", "defenders", "prizes"])
      run("delete from " + table + " where owner=?", uid);
  }
  function maintain(w, now) {
    tick(w, now);
    run("delete from beats where beat<?", Math.floor(now / 1000) - 600);
    for (const table of ["defenders", "successes"])
      run(
        "delete from " +
          table +
          " where mission in (select id from battles where w<?)",
        w,
      );
    run("delete from battles where w<?", w);
    run("delete from prizes where w<?", w - 1);
  }
  return { profile, tick, pulse, action, ranks, erase, maintain, strike };
}
