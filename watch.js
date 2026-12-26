// Loaded only by services spawned from the integrated desktop launcher.
// If its window disappears unexpectedly, release the loopback port and DB.
if (process.send) process.once("disconnect", () => process.exit(0));
