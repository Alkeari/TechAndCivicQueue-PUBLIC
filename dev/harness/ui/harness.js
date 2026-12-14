// Development test driver for Tech and Civic Queue, staged beside the mod and never published. With every Technology and
// Civic at cost 1 (cheap-research.sql) it founds the capital, queues Future Tech then a Mastery in the tech tree and Future
// Civic then a Mastery in the civic tree, ends turns by itself and logs each Future repeat and the queue order. Every line
// goes to UI.log as "TCQ-HARNESS: T<turn> ...".
import { toggleQueued, researchOrder } from '/tech_and_civic_queue/ui/queue.js';
import { ContextManager } from '/core/ui/context-manager/context-manager.js';
import { Icon } from '/core/ui/utilities/utilities-image.js';

const TURNS = 70;
// run.py sets this true for TCQ_CAPTURE runs: queue store-media examples, open each tree and log a capture for run.py.
const CAPTURE = false;
const WANT = 3;  // repeats of each Future node that prove it keeps repeating
const log = (message) => console.warn(`TCQ-HARNESS: T${Game.turn} ${message}`);
let finished = false;
let handled = -1;
let queued = false;
let seeded = false;  // capture runs: Writing and Mysticism queued at turn 1 so research runs until the media queue
const me = () => GameContext.localPlayerID;
const localUnits = () => (Players.get(me())?.Units?.getUnitIds() ?? []).map(id => Units.get(id)).filter(Boolean);
const can = (unit, operation) => Game.UnitOperations.canStart(unit.id, operation, {}, false)?.Success;
const FUTURE = { tech: "NODE_TECH_AQ_FUTURE_TECH", culture: "NODE_CIVIC_AQ_MAIN_FUTURE_CIVIC" };
const TREE = { tech: "TREE_TECHS_AQ", culture: "TREE_CIVICS_AQ_MAIN" };
const hash = (type) => GameInfo.ProgressionTreeNodes.lookup(type)?.$hash;
const repeats = (kind) => Game.ProgressionTrees.getNode(me(), hash(FUTURE[kind]))?.repeatedDepth ?? 0;

function foundCity() {
  for (const unit of localUnits()) {
    if (GameInfo.Units.lookup(unit.type)?.FoundCity && can(unit, "UNITOPERATION_FOUND_CITY")) {
      log("founding a city");
      Game.UnitOperations.sendRequest(unit.id, "UNITOPERATION_FOUND_CITY", {});
    }
  }
}

// The first node of the tree with a Mastery, queued after the Future node so the repeat must wait for it.
function mastery(kind) {
  for (const node of GameInfo.ProgressionTreeNodes) {
    if (node.ProgressionTree != TREE[kind] || node.Repeatable) continue;
    if ((Game.ProgressionTrees.getNode(me(), node.$hash)?.maxDepth ?? 1) >= 2) return node;
  }
  return null;
}

function queue() {
  if (queued) return;
  queued = true;
  for (const kind of ["tech", "culture"]) {
    const after = mastery(kind);
    const first = toggleQueued(kind, hash(FUTURE[kind]), 1);
    const second = after ? toggleQueued(kind, after.$hash, 2) : false;
    log(`${kind}: queued ${FUTURE[kind]} ${first}, then ${after?.ProgressionTreeNodeType} Mastery ${second}`);
  }
}

// A Mastery first with more Technologies Shift-clicked after it, and Civics queued, then each tree open for its capture.
function media() {
  if (queued) return;
  queued = true;
  const state = (node) => Game.ProgressionTrees.getNodeState(me(), node.$hash);
  const done = (node) => (Game.ProgressionTrees.getNode(me(), node.$hash)?.depthUnlocked ?? 0) >= 1 || state(node) == ProgressionTreeNodeState.NODE_STATE_FULLY_UNLOCKED;
  const nodes = (kind) => [...GameInfo.ProgressionTreeNodes].filter(node => node.ProgressionTree == TREE[kind] && !node.Repeatable);
  // A Mastery of a researched Technology first, then two Technologies not yet researched; two Civics not yet researched.
  const hasMastery = (node) => [...GameInfo.ProgressionTreeNodeUnlocks].some(row => row.ProgressionTreeNodeType == node.ProgressionTreeNodeType && row.UnlockDepth >= 2);
  const master = nodes("tech").find(node => done(node) && hasMastery(node));
  const techs = nodes("tech").filter(node => !done(node)).slice(-6, -4);
  const civics = nodes("culture").filter(node => !done(node)).slice(-6, -4);
  const picks = [[ "tech", master, 2 ], ...techs.map(node => ["tech", node, 1]), ...civics.map(node => ["culture", node, 1])];
  log(`media queue ${picks.map(([kind, node, depth]) => `${node?.ProgressionTreeNodeType}:${depth} ${node ? toggleQueued(kind, node.$hash, depth) : false}`).join(", ")}`);
  setTimeout(() => {
    closePopups();
    openTree("tech");
    setTimeout(() => {
      log("capture tech-tree-queue");
      setTimeout(() => {
        ContextManager.pop("screen-tech-tree");
        openTree("culture");
        setTimeout(() => {
          log("capture civic-tree-queue");
          setTimeout(() => { finished = true; log("harness finished"); }, 6000);
        }, 6000);
      }, 6000);
    }, 6000);
  }, 3000);
}

// The way the base choosers' "open full tree" does it (ui-next/screens/choosers/*-chooser.js).
function openTree(kind) {
  const player = Players.get(me());
  const tech = kind == "tech";
  ContextManager.push(tech ? "screen-tech-tree" : "screen-culture-tree", { singleton: true, createMouseGuard: true, targetParent: document.querySelector(".fxs-trees") ?? void 0 });
  const treeCSV = tech ? TREE.tech : player.Culture.getAvailableTrees().join(",");
  window.dispatchEvent(new CustomEvent(tech ? "view-tech-progression-tree" : "view-culture-progression-tree", { detail: { treeCSV, targetNode: void 0,
    iconCallback: tech ? Icon.getTechIconFromProgressionTreeNodeDefinition : Icon.getCultureIconFromProgressionTreeNodeDefinition } }));
}

function report() {
  for (const kind of ["tech", "culture"]) {
    const order = researchOrder(kind).map(key => GameInfo.ProgressionTreeNodes.lookup(Number(key.split(":")[0]))?.ProgressionTreeNodeType + ":" + key.split(":")[1]);
    log(`${kind} repeats ${repeats(kind)} order ${order.slice(0, 4).join(" ")}${order.length > 4 ? " ..." : ""} (${order.length})`);
  }
  if (repeats("tech") >= WANT && repeats("culture") >= WANT) {
    finished = true;
    log(`PASS: Future Tech and Future Civic each repeated ${WANT} times from the queue`);
    log("harness finished");
  }
}

function blockerName(type) {
  return Object.keys(EndTurnBlockingTypes).find(name => EndTurnBlockingTypes[name] == type) ?? String(type);
}
function clearBlockers(attempt) {
  const type = Game.Notifications.getEndTurnBlockingType(me());
  const id = Game.Notifications.findEndTurnBlocking(me(), type);
  log(`turn did not end (attempt ${attempt}): blocking ${blockerName(type)}`);
  placePopulation();
  answerStory();
  for (const unit of localUnits()) {
    if (can(unit, "UNITOPERATION_SKIP_TURN")) Game.UnitOperations.sendRequest(unit.id, "UNITOPERATION_SKIP_TURN", {});
  }
  if (id && Game.Notifications.canUserDismissNotification?.(id)) Game.Notifications.dismiss(id);
}
function placePopulation() {
  for (const id of Players.get(me())?.Cities?.getCityIds?.() ?? []) {
    const city = Cities.get(id);
    if (!city?.Growth?.isReadyToPlacePopulation) continue;
    const plot = Game.CityCommands.canStart(id, CityCommandTypes.EXPAND, {}, false)?.Plots?.[0];
    if (plot == undefined) continue;
    const at = GameplayMap.getLocationFromIndex(plot);
    Game.CityCommands.sendRequest(id, CityCommandTypes.EXPAND, { X: at.x, Y: at.y });
  }
}
function answerStory() {
  const stories = Players.get(me())?.Stories;
  const target = stories?.getFirstPendingDiscoveryLastMetID?.() ?? stories?.getFirstPendingMetId?.();
  if (!target) return;
  const story = GameInfo.NarrativeStories.lookup(stories.find(target)?.type);
  const links = story?.VariableLinks ? (stories.getOrderedLinks(target) ?? []) :
    GameInfo.NarrativeStory_Links.filter(link => link.FromNarrativeStoryType == story?.NarrativeStoryType).map(link => link.ToNarrativeStoryType);
  for (const key of [...links, "CLOSE"]) {
    const args = { TargetType: key, Target: target, Action: PlayerOperationParameters.Activate };
    if (Game.PlayerOperations.canStart(me(), PlayerOperationTypes.CHOOSE_NARRATIVE_STORY_DIRECTION, args, false)?.Success) {
      Game.PlayerOperations.sendRequest(me(), PlayerOperationTypes.CHOOSE_NARRATIVE_STORY_DIRECTION, args);
      return;
    }
  }
}
function closePopups() {
  for (let i = 0; i < 4; i++) answerStory();
  try { CinematicManager.stop(); } catch (e) { }
  try { ContextManager.clear(); } catch (e) { }
}
function endTurn(turnNumber, attempt = 1) {
  GameContext.sendTurnComplete();
  setTimeout(() => {
    if (finished || Game.turn != turnNumber) return;
    if (attempt >= 6) { log("turn stuck after 6 attempts"); return; }
    clearBlockers(attempt);
    setTimeout(() => endTurn(turnNumber, attempt + 1), 1500);
  }, 8000);
}

function turn() {
  if (finished || handled == Game.turn) return;
  handled = Game.turn;
  if (Game.turn > TURNS) {
    finished = true;
    log(`FAIL: by turn ${TURNS} Future Tech repeated ${repeats("tech")} and Future Civic ${repeats("culture")} times`);
    log("harness finished");
    return;
  }
  setTimeout(() => {
    foundCity();
    setTimeout(() => {
      if (CAPTURE && Game.turn >= 8) return media();
      if (!CAPTURE) queue();
      if (CAPTURE && !queued && !seeded) { seeded = true; log(`seed ${toggleQueued("tech", hash("NODE_TECH_AQ_WRITING"), 1)} ${toggleQueued("culture", hash("NODE_CIVIC_AQ_MAIN_MYSTICISM"), 1)}`); }
      closePopups();
      if (!CAPTURE) report();
      const turnNumber = Game.turn;
      if (!finished) setTimeout(() => endTurn(turnNumber), 2000);
    }, 2000);
  }, 3000);
}

engine.whenReady.then(() => {
  log("harness loaded");
  setTimeout(() => { log("begin game"); UI.notifyUIReady(); }, 15000);
  engine.on("LocalPlayerTurnBegin", turn);
  setTimeout(turn, 30000);
});
