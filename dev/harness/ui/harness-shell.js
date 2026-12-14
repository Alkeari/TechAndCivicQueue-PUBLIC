// Development only: at the main menu, starts a default single-player game the way Firaxis's own automation does
// (automation-base-play-game.js: reset the configuration, wait for setup to settle, host). Never published.
const log = (message) => console.warn(`TCQ-HARNESS: shell ${message}`);
let started = false;
function start() {
  if (started) return;
  started = true;
  log("starting a new game");
  Configuration.editGame().reset();
  // One fixed map and game seed, so a run with the mod and one without show the same land for store comparison media.
  Configuration.editMap().setMapSeed(1295660);
  Configuration.editGame().setGameSeed(1295660);
  const revision = GameSetup.currentRevision;
  const wait = () => {
    if (GameSetup.currentRevision != revision) {
      engine.off("UpdateFrame", wait);
      log("hosting");
      Network.hostGame(ServerType.SERVER_TYPE_NONE);
    }
  };
  engine.on("UpdateFrame", wait);
}
// A fresh profile scans newly staged local mods as disabled; run.py stages only ours, so every disabled local mod is turned on.
function enableStaged() {
  const off = Modding.getInstalledMods().filter(mod => !mod.official && !mod.enabled);
  for (const mod of off) log(`enabling ${mod.id}`);
  if (off.length) Modding.enableMods(off.map(mod => mod.handle), true);
  for (const mod of Modding.getInstalledMods().filter(mod => !mod.official)) log(`mod ${mod.id} enabled ${mod.enabled}`);
}
engine.whenReady.then(() => {
  log("loaded");
  // Proves localization.xml loads in the display language run.py set (TCQ_LANG).
  log(`text ${Locale.compose("LOC_MODULE_TCQ_NAME")} | ${Locale.compose("LOC_MODULE_TCQ_DESCRIPTION")}`.slice(0, 200));
  enableStaged();
  setTimeout(start, 25000);
});
