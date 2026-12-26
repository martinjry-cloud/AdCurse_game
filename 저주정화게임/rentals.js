import { randomUUID } from "node:crypto";
import { ID, checkMarket } from "./markets.js";

// This TEST catalogue belongs only to the Indonesian database. The level is
// chosen explicitly for the demo. No paid entitlement or gameplay stat changes.
const catalogue = [
  { id: "ember", minTier: 1, stock: 3 },
  { id: "mint", minTier: 1, stock: 2 },
  { id: "violet", minTier: 2, stock: 1 },
];
const limits = [0, 1, 2, 3];
const version = 1;

function check(ok, message = "Permintaan pinjaman tidak valid.") {
  if (!ok) throw Error(message);
}

// All calls, including action deduplication and the final view, share game()'s
// BEGIN IMMEDIATE. A stock reservation and its allocation commit together.
export function rentals(db) {
  checkMarket(db, ID, true);
  db.exec(`
    CREATE TABLE IF NOT EXISTS subscription_entitlements(
      owner TEXT PRIMARY KEY, w INTEGER NOT NULL, tier INTEGER NOT NULL CHECK(tier BETWEEN 1 AND 3),
      market TEXT DEFAULT 'ID' CHECK(market='ID') NOT NULL,
      mode TEXT DEFAULT 'TEST' CHECK(mode='TEST') NOT NULL,
      starts INTEGER NOT NULL, expires INTEGER NOT NULL CHECK(expires>starts));
    CREATE TABLE IF NOT EXISTS rental_inventory(
      w INTEGER, item TEXT, market TEXT DEFAULT 'ID' CHECK(market='ID') NOT NULL,
      mode TEXT DEFAULT 'TEST' CHECK(mode='TEST') NOT NULL,
      stock_total INTEGER NOT NULL CHECK(stock_total>=0),
      stock_in_use INTEGER NOT NULL DEFAULT 0 CHECK(stock_in_use BETWEEN 0 AND stock_total),
      PRIMARY KEY(w,item));
    CREATE TABLE IF NOT EXISTS rental_allocations(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, w INTEGER NOT NULL, item TEXT NOT NULL,
      tier INTEGER NOT NULL, request_id TEXT NOT NULL, rule_version INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('ACTIVE','RETURNED','EXPIRED','REVOKED')),
      allocated INTEGER NOT NULL, expires INTEGER NOT NULL CHECK(expires>allocated),
      released INTEGER, UNIQUE(owner,w,request_id),
      FOREIGN KEY(w,item) REFERENCES rental_inventory(w,item));
    CREATE UNIQUE INDEX IF NOT EXISTS active_loan
      ON rental_allocations(owner,w,item) WHERE status='ACTIVE';
    CREATE TRIGGER IF NOT EXISTS release_stock AFTER UPDATE OF status ON rental_allocations
      WHEN OLD.status='ACTIVE' AND NEW.status<>'ACTIVE'
      BEGIN
        UPDATE rental_inventory SET stock_in_use=stock_in_use-1 WHERE w=OLD.w AND item=OLD.item;
      END;
  `);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);

  // Also reclaim stock when an entitlement ends early, before the next sweep.
  function expire(now) {
    run(
      `UPDATE rental_allocations AS loan SET status='EXPIRED',released=?
       WHERE status='ACTIVE' AND (expires<=? OR NOT EXISTS (
         SELECT 1 FROM subscription_entitlements AS plan
         WHERE plan.owner=loan.owner AND plan.w=loan.w AND plan.expires>?
       ))`,
      now,
      now,
      now,
    );
  }
  function current(uid, w, now, end) {
    check(db.isTransaction && now < end);
    expire(now);
    for (const item of catalogue)
      run(
        "INSERT INTO rental_inventory(w,item,stock_total) VALUES(?,?,?) ON CONFLICT(w,item) DO NOTHING",
        w,
        item.id,
        item.stock,
      );
    const plan = one(
      "SELECT tier,expires FROM subscription_entitlements WHERE owner=? AND w=? AND starts<=? AND expires>?",
      uid,
      w,
      now,
      now,
    );
    const tier = plan?.tier ?? 0;
    const loans = db
      .prepare(
        "SELECT id,item FROM rental_allocations WHERE owner=? AND w=? AND status='ACTIVE' ORDER BY rowid",
      )
      .all(uid, w);
    return { tier, limit: limits[tier], expires: plan?.expires, loans };
  }

  function view(uid, p, now, end) {
    const { tier, limit, expires, loans } = current(uid, p.w, now, end);
    return {
      mode: "TEST",
      tier,
      limit,
      expires,
      active: loans.map((row) => row.item),
      items: catalogue.map(({ id, minTier }) => ({
        id,
        minTier,
        rentalId: loans.find((row) => row.item === id)?.id,
        ...one(
          "SELECT stock_total AS total,stock_total-stock_in_use AS left FROM rental_inventory WHERE w=? AND item=?",
          p.w,
          id,
        ),
      })),
    };
  }

  function action(uid, p, b, now, end) {
    check(
      b.op === "rental" &&
        b.w === p.w &&
        (b.mode === undefined || b.mode === "TEST"),
    );
    check(
      [b.market, b.market_id, b.country_code].every(
        (v) => v === undefined || v === "ID",
      ),
    );
    const { tier, limit, expires, loans } = current(uid, p.w, now, end);
    if (b.event === "tier") {
      check(Number.isInteger(b.tier) && b.tier >= 0 && b.tier < limits.length);
      if (tier === b.tier) return;
      run("DELETE FROM subscription_entitlements WHERE owner=?", uid);
      if (b.tier)
        run(
          "INSERT INTO subscription_entitlements(owner,w,tier,starts,expires) VALUES(?,?,?,?,?)",
          uid,
          p.w,
          b.tier,
          now,
          end,
        );
      // Keep the oldest eligible effects up to the new level's limit.
      let remaining = limits[b.tier];
      for (const loan of loans) {
        const item = catalogue.find((c) => c.id === loan.item);
        if (item && b.tier >= item.minTier && remaining > 0) {
          remaining--;
          continue;
        }
        run(
          "UPDATE rental_allocations SET status='REVOKED',released=? WHERE id=? AND status='ACTIVE'",
          now,
          loan.id,
        );
      }
      return;
    }

    const item = catalogue.find((c) => c.id === b.item);
    check(item);
    if (b.event === "return") {
      // A stale tab cannot return a later loan of the same item.
      check(
        typeof b.target === "string" &&
          run(
            "UPDATE rental_allocations SET status='RETURNED',released=? WHERE owner=? AND w=? AND item=? AND id=? AND status='ACTIVE'",
            now,
            uid,
            p.w,
            item.id,
            b.target,
          ).changes,
        "Pinjaman ini sudah berakhir.",
      );
      return;
    }
    check(b.event === "borrow");
    check(tier >= item.minTier, "Pilih level yang sesuai terlebih dahulu.");
    check(
      !loans.some((loan) => loan.item === item.id),
      "Efek ini sudah kamu pinjam.",
    );
    check(loans.length < limit, "Kembalikan salah satu efek terlebih dahulu.");
    check(
      run(
        "UPDATE rental_inventory SET stock_in_use=stock_in_use+1 WHERE w=? AND item=? AND stock_in_use<stock_total",
        p.w,
        item.id,
      ).changes,
      "Efek ini sedang dipinjam semua. Pilih efek lain.",
    );
    run(
      `INSERT INTO rental_allocations(id,owner,w,item,tier,request_id,rule_version,status,allocated,expires)
       VALUES(?,?,?,?,?,?,?,'ACTIVE',?,?)`,
      randomUUID(),
      uid,
      p.w,
      item.id,
      tier,
      b.id,
      version,
      now,
      Math.min(expires, end),
    );
  }

  function erase(uid) {
    run(
      "UPDATE rental_allocations SET status='REVOKED' WHERE owner=? AND status='ACTIVE'",
      uid,
    );
    run("DELETE FROM rental_allocations WHERE owner=?", uid);
    run("DELETE FROM subscription_entitlements WHERE owner=?", uid);
  }

  function maintain(now) {
    expire(now);
    run("DELETE FROM subscription_entitlements WHERE expires<=?", now);
    run("DELETE FROM rental_allocations WHERE expires<=?", now - 7 * 86400000);
    run(
      "DELETE FROM rental_inventory WHERE stock_in_use=0 AND w < (SELECT MAX(w)-1 FROM rental_inventory)",
    );
  }
  return { action, view, erase, maintain };
}
