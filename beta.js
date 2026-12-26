// Server-observed milestones only. A player counts once per action type per
// Jakarta day. No device ID, raw text, location, IP or fabricated installs.
export function milestones(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS beta_milestones(
    owner TEXT, day INTEGER, kind TEXT,
    PRIMARY KEY(owner,day,kind)) WITHOUT ROWID`);
  const mark = db.prepare(
    "insert or ignore into beta_milestones values(?,?,?)",
  );
  return (uid, day, kind) => mark.run(uid, day, kind);
}

export function betaReport(db, today) {
  const totals = db
    .prepare(
      `select kind,count(distinct owner) as people,
      count(*) filter (where day=?) as today
    from beta_milestones group by kind order by kind`,
    )
    .all(today);
  // Exclude the current, incomplete return day from both numerator and denominator.
  const retention = [1, 7].map((gap) =>
    db
      .prepare(
        `with cohort as (
    select owner,min(day) as first from beta_milestones where kind='play' group by owner
  ) select ? as days, count(*) as eligible, count(back.owner) as returned from cohort
    left join beta_milestones back on back.owner=cohort.owner and back.kind='play' and back.day=cohort.first+?
    where cohort.first+?<?`,
      )
      .get(gap, gap, gap, today),
  );
  return { totals, retention };
}
