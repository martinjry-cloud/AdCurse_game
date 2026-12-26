// All ten scores have one target on every second (two quarter notes).
export function chart(now, utcHours = 9) {
  const offset = utcHours * 3600000;
  const day = Math.floor((now + offset) / 86400000);
  const epoch = day * 86400000 - offset;
  const elapsed = now - epoch;
  return {
    day,
    epoch,
    track: day % 10,
    loop: Math.floor(elapsed / 300000),
    position: elapsed % 300000,
    beat: Math.round(now / 1000),
    version: 1,
  };
}
