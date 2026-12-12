/* =====================================================================
   Loaded into every hosted bot with `node --require`, before index.js.
   It reports to the app over the IPC channel the bot was started with:

     stats   memory and CPU use, every two seconds
     ready   when discord.js logs in: the bot's tag, id, avatar and
             server count, so the app can show "Online as …"

   It changes nothing about how the bot runs, and does nothing at all if
   the bot was started without the app (no IPC channel).
   ===================================================================== */
"use strict";

if (typeof process.send === "function") {
  const send = (message) => {
    try {
      if (process.connected) process.send(message);
    } catch {
      /* The app went away; the bot carries on. */
    }
  };

  let lastCpu = process.cpuUsage();
  let lastTime = process.hrtime.bigint();
  const stats = setInterval(() => {
    const cpu = process.cpuUsage(lastCpu);
    const now = process.hrtime.bigint();
    const elapsedMicros = Number(now - lastTime) / 1000;
    lastCpu = process.cpuUsage();
    lastTime = now;
    send({
      type: "stats",
      rss: process.memoryUsage.rss(),
      cpu: elapsedMicros > 0 ? ((cpu.user + cpu.system) / elapsedMicros) * 100 : 0,
    });
  }, 2000);
  stats.unref();

  const Module = require("node:module");
  const originalLoad = Module._load;
  let patched = false;

  Module._load = function load(request, ...rest) {
    const exported = originalLoad.call(this, request, ...rest);
    if (!patched && request === "discord.js" && exported?.Client?.prototype?.login) {
      patched = true;
      Module._load = originalLoad;
      const readyEvent = exported.Events?.ClientReady ?? "ready";
      const login = exported.Client.prototype.login;
      exported.Client.prototype.login = function patchedLogin(...args) {
        this.once(readyEvent, (client) => {
          const user = client?.user ?? this.user;
          send({
            type: "ready",
            id: user?.id,
            tag: user?.tag ?? user?.username,
            avatar: user?.displayAvatarURL?.({ size: 64 }) ?? null,
            guilds: client?.guilds?.cache?.size ?? this.guilds?.cache?.size ?? 0,
          });
        });
        return login.apply(this, args);
      };
    }
    return exported;
  };

  /* The channel only closes when DisFuse itself is gone (crashed or
     force-quit). A bot is never left running with no way to stop it. */
  process.on("disconnect", () => {
    clearInterval(stats);
    setTimeout(() => process.exit(0), 200);
  });
}
