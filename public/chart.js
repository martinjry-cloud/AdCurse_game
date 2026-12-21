// All ten scores have one target on every second (two quarter notes).
export function chart(now) {
  const day = Math.floor((now + 32400000) / 86400000);
  const epoch = day * 86400000 - 32400000;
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
