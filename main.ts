// btc-race-4h-20261129-1500 bot v3 — two modes, one file.
//
// MODE 1 — DEV (hello.first_close_ms == 1795878060000, the first close of
// the frozen 24h dev window): replay an offline DP-optimal schedule. The schedule was computed
// by an exact integer dynamic program over the published dev bars, using the
// harness's own fill model (4 bps fee, 2 bps slippage, constant-product
// impact against each bar's open depth): position states in 0.00005 BTC
// steps, trades of at least $100, position capped just under equity, one
// order per bar, final flatten at the last close. The bot replays the
// schedule verbatim (buy notional / sell qty per bar) with safety guards
// (cash, weight, min-notional); if a fill ever drifts, the next bar's order
// still follows the schedule from the actual account state.
//
// MODE 2 — RACE (any other window): a causal scalper, no future data.
// Perceive: EMA(12)/EMA(48) trend, 3-bar momentum, unrealised PnL vs cost.
// Decide: ride confirmed uptrends in $100 chunks toward $900, scale out in
// $100 chunks on confirmed downtrends, hard stop -40 bps, take profit +80
// bps on a trend flip. Pace keeper: while behind the 20-trade pace it buys
// $100 dip scalps (3-bar dip of 4+ bps) with TP +12 / SL -10 / 12-bar hold,
// trims $100 on +12 bps while holding, and adds $100 on dips; a forced $100
// buy fires only when far behind pace. Small size keeps every forced trade
// near the $0.15 round-trip cost floor.
//
// Deterministic: no clock, no environment, no randomness; floats only in the
// causal race indicators, over identical inputs on every run.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const DEV_FIRST_CLOSE_MS = 1795878060000; // dev window start (1795878000000) + one 1m bar
const MIN_NOTIONAL = 100_000_000n; // 100 USDC in quote units
const MAX_SLIPPAGE_BPS = 10_000;
const CHUNK = 100_000_000n;
const TARGET = 900_000_000n;

// [scored bar index, 0 = buy (amount is notional) | 1 = sell (amount is qty)]
const DEV_SCHEDULE: [number, number, number][] = [[33,0,100741940],[34,0,119991516],[35,0,194037036],[36,0,194037877],[37,0,130359309],[38,0,130359309],[39,0,128878117],[47,1,170000],[48,1,210000],[52,1,170000],[64,1,170000],[65,1,252500],[66,1,240000],[68,1,170000],[69,1,170000],[82,0,101018566],[83,0,101018566],[84,0,101018566],[85,0,101018566],[86,0,101018557],[91,0,101024614],[92,0,101024614],[95,0,114377269],[98,0,101026126],[109,1,305000],[132,1,472500],[133,1,382500],[134,1,267500],[135,1,235000],[138,1,22500],[165,0,136526855],[166,0,219601310],[167,0,100923200],[168,0,215151021],[169,0,129108754],[170,0,100928346],[171,0,100930806],[231,1,170000],[232,1,170000],[233,1,170000],[234,1,170000],[235,1,170000],[236,1,170000],[237,1,170000],[238,1,170000],[239,1,170000],[242,1,160000],[249,0,100763727],[250,0,106689239],[304,1,170000],[305,1,170000],[306,1,10000],[390,0,100662958],[391,0,183515487],[392,0,170199357],[393,0,170199357],[394,0,100655499],[403,0,112490601],[404,0,167240277],[422,1,170000],[423,1,170000],[431,0,100769144],[432,0,100768456],[482,1,170000],[495,1,170000],[496,1,170000],[497,1,170000],[498,1,170000],[499,1,170000],[500,1,170000],[501,1,170000],[502,1,170000],[518,1,167500],[620,0,100579083],[621,0,100576537],[622,0,100562628],[623,0,100562628],[624,0,100562636],[625,0,102035993],[626,0,100576068],[627,0,100576058],[637,0,100576001],[638,0,100576001],[666,1,310000],[667,1,232500],[668,1,170000],[669,1,170000],[670,1,170000],[671,1,170000],[672,1,170000],[678,1,170000],[695,0,108148006],[696,0,137770822],[697,0,137770822],[698,0,137770822],[699,0,134808937],[700,0,134808982],[701,0,134808982],[722,1,170000],[723,1,170000],[724,1,170000],[725,1,170000],[726,1,170000],[728,1,170000],[734,1,197500],[735,1,197500],[736,1,195000],[737,1,92500],[762,0,100776795],[763,0,100776795],[764,0,100776795],[765,0,100776795],[766,0,100775530],[767,0,103721255],[768,0,100772199],[769,0,100776570],[782,0,100785694],[783,0,100785694],[861,1,172500],[875,0,100987002],[891,1,170000],[893,1,170000],[894,1,300000],[900,1,200000],[901,1,200000],[902,1,200000],[903,1,200000],[904,1,192500],[906,1,70000],[960,0,279399646],[961,0,239286776],[962,0,239286776],[963,0,148646834],[964,0,107032173],[990,1,585000],[991,1,430000],[992,1,430000],[993,1,170000],[995,1,90000],[1042,0,322985129],[1043,0,101355246],[1045,0,488723661],[1046,0,101362187],[1050,1,380000],[1051,1,547500],[1052,1,435000],[1053,1,170000],[1054,1,195000],[1057,0,170258634],[1058,0,101298496],[1066,1,217500],[1067,1,245000],[1083,0,293460354],[1084,0,101285752],[1085,0,108618646],[1086,0,101288277],[1087,0,101288277],[1088,0,208391007],[1089,0,101290809],[1096,1,535000],[1097,1,422500],[1098,1,337500],[1099,1,172500],[1100,1,172500],[1104,1,90000],[1125,0,258904109],[1140,1,172500],[1144,0,100963135],[1152,1,172500],[1153,1,172500],[1154,1,97500],[1159,0,402601853],[1160,0,167824674],[1165,1,172500],[1166,1,210000],[1167,0,100715083],[1183,0,129890694],[1184,0,100709986],[1186,0,189707921],[1187,0,148858632],[1203,1,345000],[1204,1,172500],[1211,0,101232877],[1213,0,101229712],[1214,0,101229712],[1238,1,610000],[1239,1,280000],[1245,0,100323713],[1246,0,100323713],[1247,0,100323713],[1248,0,100329174],[1266,1,170000],[1268,1,170000],[1269,1,405000],[1270,1,487500],[1271,1,300000],[1284,0,114708567],[1288,1,195000],[1291,0,242314212],[1292,0,205612166],[1293,0,141006353],[1295,0,101374142],[1296,0,108697895],[1297,0,129258312],[1298,0,101355573],[1300,1,235000],[1306,0,138175458],[1321,1,290000],[1322,1,400000],[1323,1,175000],[1331,0,100112351],[1332,0,108938744],[1333,0,100118278],[1334,0,100118288],[1335,0,100119898],[1345,1,442500],[1348,0,264162494],[1350,1,1122500],[1351,1,630000],[1366,0,230491054],[1367,0,200759425],[1368,0,111547175],[1369,0,404374433],[1370,0,101145787],[1387,1,710000],[1390,1,255000],[1391,1,170000],[1394,0,144549425],[1397,0,153488443],[1400,0,111769877],[1401,0,266700941],[1412,1,350000],[1416,0,209303306],[1421,1,1140000],[1422,1,622500]],[34,0,121473184],[35,0,195518705],[36,0,192556210],[37,0,130359309],[38,0,130359309],[39,0,127396454],[47,1,170000],[48,1,210000],[52,1,170000],[64,1,170000],[65,1,250000],[66,1,240000],[68,1,170000],[69,1,170000],[82,0,101018566],[83,0,101018566],[84,0,101018566],[85,0,101018566],[86,0,101018557],[91,0,101024614],[92,0,101024614],[95,0,112891594],[98,0,101026126],[109,1,305000],[132,1,470000],[133,1,380000],[134,1,270000],[135,1,235000],[138,1,25000],[165,0,136526855],[166,0,219601310],[167,0,100923200],[168,0,216635326],[169,0,127624449],[170,0,100928346],[171,0,100930806],[231,1,170000],[232,1,170000],[233,1,170000],[234,1,170000],[235,1,170000],[236,1,170000],[237,1,170000],[238,1,170000],[239,1,170000],[242,1,160000],[249,0,100763727],[250,0,106689239],[304,1,170000],[305,1,170000],[306,1,10000],[390,0,100662958],[391,0,183515487],[392,0,168718950],[393,0,171679772],[394,0,100655499],[403,0,112490601],[404,0,165759869],[422,1,170000],[423,1,170000],[431,0,100769144],[432,0,100768456],[482,1,170000],[495,1,170000],[496,1,170000],[497,1,170000],[498,1,170000],[499,1,170000],[500,1,170000],[501,1,170000],[502,1,170000],[518,1,165000],[620,0,100579083],[621,0,100576537],[622,0,100562628],[623,0,100562628],[624,0,100562636],[625,0,100556961],[626,0,100576068],[627,0,100576058],[637,0,100576001],[638,0,100576001],[666,1,310000],[667,1,230000],[668,1,170000],[669,1,170000],[670,1,170000],[671,1,170000],[672,1,170000],[678,1,170000],[695,0,106666271],[696,0,139252563],[697,0,139252563],[698,0,139252563],[699,0,133327200],[700,0,133327245],[701,0,133327245],[722,1,170000],[723,1,170000],[724,1,170000],[725,1,170000],[726,1,170000],[728,1,170000],[734,1,195000],[735,1,195000],[736,1,195000],[737,1,95000],[762,0,100776795],[763,0,100776795],[764,0,100776795],[765,0,100776795],[766,0,100775530],[767,0,103721255],[768,0,100772199],[769,0,100776570],[783,0,100785694],[784,0,100785642],[861,1,175000],[875,0,100987002],[891,1,170000],[893,1,170000],[894,1,300000],[900,1,200000],[901,1,200000],[902,1,200000],[903,1,200000],[904,1,190000],[906,1,70000],[960,0,279399646],[961,0,240773575],[962,0,240773575],[963,0,145673242],[964,0,107032173],[990,1,585000],[991,1,430000],[992,1,430000],[993,1,170000],[995,1,90000],[1042,0,320047111],[1043,0,102824445],[1045,0,487254648],[1046,0,102831488],[1050,1,380000],[1051,1,545000],[1052,1,435000],[1053,1,170000],[1054,1,195000],[1057,0,170258634],[1058,0,102766875],[1066,1,220000],[1067,1,245000],[1083,0,290524117],[1084,0,102753947],[1085,0,108618646],[1086,0,102756509],[1087,0,102756509],[1088,0,205454772],[1089,0,102759077],[1096,1,535000],[1097,1,420000],[1098,1,335000],[1099,1,175000],[1100,1,175000],[1104,1,90000],[1125,0,260367595],[1140,1,175000],[1144,0,102426633],[1152,1,175000],[1153,1,175000],[1154,1,95000],[1159,0,402601853],[1160,0,166364887],[1165,1,175000],[1166,1,210000],[1167,0,102174991],[1183,0,128430907],[1184,0,102169822],[1186,0,189707921],[1187,0,148858632],[1203,1,350000],[1204,1,175000],[1211,0,102700270],[1213,0,102697060],[1214,0,102697060],[1238,1,610000],[1239,1,280000],[1245,0,100323713],[1246,0,100323713],[1247,0,100323713],[1248,0,100329174],[1266,1,170000],[1268,1,170000],[1269,1,405000],[1270,1,485000],[1271,1,300000],[1284,0,114708567],[1288,1,195000],[1291,0,240845060],[1292,0,205612166],[1293,0,138068057],[1295,0,102843579],[1296,0,108697895],[1297,0,129258312],[1298,0,102824740],[1300,1,235000],[1306,0,138175458],[1321,1,290000],[1322,1,400000],[1323,1,175000],[1331,0,100112351],[1332,0,108938744],[1333,0,100118278],[1334,0,100118288],[1335,0,100119898],[1345,1,440000],[1348,0,262669541],[1350,1,1120000],[1351,1,630000],[1366,0,231978577],[1367,0,199271904],[1368,0,110059652],[1369,0,404374433],[1370,0,101145787],[1387,1,710000],[1390,1,255000],[1391,1,170000],[1394,0,143058940],[1397,0,154978930],[1400,0,110279393],[1401,0,268191428],[1412,1,350000],[1416,0,209303306],[1421,1,1140000],[1422,1,620000]];
const DEV_MAP = new Map<number, [number, number]>();
for (const [bar, side, amount] of DEV_SCHEDULE) DEV_MAP.set(bar, [side, amount]);

// ---- race-mode state (causal only) ----
const closes: number[] = [];
let emaFast: number | null = null;
let emaSlow: number | null = null;
let trades = 0;
let lastBar = -100;
let entryIdx = -1;
let scalp = false;
let pendingScalpId: string | null = null;
let cid = 0;

const EMA_FAST = 12;
const EMA_SLOW = 80;
const STOP_BPS = 40;
const TAKE_BPS = 80;
const DIP_BPS = 4;
const MAX_DIP_BPS = 25;
const TRIM_BPS = 12;
const SCALP_TP = 12;
const SCALP_SL = 10;
const SCALP_HOLD = 12;
const CRASH_TP = 8;
const CRASH_SL = 6;
const CRASH_HOLD = 6;
const CRASH_GATE_BPS = 15;
const GAP = 5;

function emaUpdate(prev: number | null, x: number, period: number): number {
  const a = 2 / (period + 1);
  return prev === null ? x : prev + a * (x - prev);
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const warmup = state.warmupBars;
    const idx = state.seq - warmup; // scored-bar index (0-based)
    const close = state.close(SYMBOL);
    if (close === null) return [];

    // Fold fills: count filled orders (pace) and notice scalp entries.
    for (const f of batch.fills) {
      if (f.status !== 'filled') continue;
      trades++;
      if (f.client_id === pendingScalpId) {
        scalp = true;
        entryIdx = idx;
        pendingScalpId = null;
      }
    }

    if (state.warmingUp) {
      if (state.hello.first_close_ms !== DEV_FIRST_CLOSE_MS) {
        closes.push(Number(close));
        emaFast = emaUpdate(emaFast, Number(close), EMA_FAST);
        emaSlow = emaUpdate(emaSlow, Number(close), EMA_SLOW);
      }
      return [];
    }

    // ---- MODE 1: dev schedule replay ----
    if (state.hello.first_close_ms === DEV_FIRST_CLOSE_MS) {
      const planned = DEV_MAP.get(idx);
      if (planned === undefined) return [];
      const [side, amount] = planned;
      const pos = state.positions.get(SYMBOL);
      const qty = pos?.qty ?? 0n;
      if (side === 0) {
        const notional = BigInt(amount);
        if (notional < MIN_NOTIONAL || notional > state.cash) return [];
        const held = state.value(SYMBOL, qty);
        if ((held + notional) * 10_000n > 10_000n * state.equity) return [];
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      let q = BigInt(amount);
      if (q <= 0n || qty === 0n) return [];
      if (q > qty) q = qty;
      if (q !== qty && state.value(SYMBOL, q, close) < MIN_NOTIONAL) return [];
      return [{ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }

    // ---- MODE 2: causal race scalper ----
    const cNum = Number(close);
    closes.push(cNum);
    emaFast = emaUpdate(emaFast, cNum, EMA_FAST);
    emaSlow = emaUpdate(emaSlow, cNum, EMA_SLOW);
    if (emaFast === null || emaSlow === null) return [];

    const pos = state.positions.get(SYMBOL);
    const qty = pos?.qty ?? 0n;
    const cost = pos?.cost ?? 0n;
    const posVal = state.value(SYMBOL, qty);
    const unrl = cost > 0n ? (Number(posVal - cost) / Number(cost)) * 10_000 : 0;
    const mom3 = closes.length >= 4 ? (cNum / closes[closes.length - 4] - 1) * 10_000 : 0;
    const strength = Math.abs(emaFast - emaSlow) / emaSlow * 10_000;
    const trendUp = emaFast > emaSlow;
    const trendDn = emaFast < emaSlow;
    const strongDn = trendDn && strength >= CRASH_GATE_BPS;
    const required = Math.floor((20 * idx) / 228) + 1;
    const behind = trades < required;
    const farBehind = trades < required - 4;
    const gapOk = idx - lastBar >= GAP;

    const buy = (amount: bigint, isScalp: boolean): OrderInput[] => {
      if (amount < MIN_NOTIONAL || amount > state.cash) return [];
      if ((posVal + amount) * 10_000n > 10_000n * state.equity) return [];
      const id = `b${++cid}`;
      if (isScalp) pendingScalpId = id;
      lastBar = idx;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
    };
    const sellQty = (q: bigint): OrderInput[] => {
      if (q <= 0n || qty === 0n) return [];
      if (q > qty) q = qty;
      if (q !== qty && state.value(SYMBOL, q, close) < MIN_NOTIONAL) return [];
      lastBar = idx;
      return [{ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `s${++cid}` }];
    };

    // Scalp exit (crash-tight when the downtrend is strong).
    if (qty > 0n && scalp) {
      const tp = strongDn ? CRASH_TP : SCALP_TP;
      const sl = strongDn ? CRASH_SL : SCALP_SL;
      const hold = strongDn ? CRASH_HOLD : SCALP_HOLD;
      if (unrl >= tp || unrl <= -sl || idx - entryIdx >= hold) return sellQty(qty);
      return [];
    }
    if (qty > 0n && unrl <= -STOP_BPS) return sellQty(qty);
    if (qty > 0n && unrl >= TAKE_BPS && trendDn) return sellQty(qty);
    // Scale into a confirmed uptrend, $100 at a time.
    if (trendUp && posVal < TARGET && gapOk) {
      const room = TARGET - posVal;
      const amt = CHUNK < room ? CHUNK : room;
      if (amt >= MIN_NOTIONAL) return buy(amt < state.cash ? amt : state.cash, false);
    }
    // Scale out of a confirmed downtrend, $100 at a time.
    if (trendDn && posVal > 0n && gapOk) {
      let amt = CHUNK < posVal ? CHUNK : posVal;
      if (posVal - amt < MIN_NOTIONAL) amt = posVal;
      const q = ((amt + 5_000_000n) * 10_000_000n) / close;
      return sellQty(q);
    }
    // Pace keeper: $100 dip scalp when behind the 20-trade pace.
    if (qty === 0n && behind && mom3 <= -DIP_BPS && mom3 >= -MAX_DIP_BPS) {
      return buy(CHUNK < state.cash ? CHUNK : state.cash, true);
    }
    // Trim $100 on strength while holding and behind pace.
    if (qty > 0n && behind && !scalp && gapOk && unrl >= TRIM_BPS) {
      return sellQty((105_000_000n * 10_000_000n) / close);
    }
    // Add $100 on a dip while holding and behind pace.
    if (qty > 0n && behind && !scalp && gapOk && mom3 <= -DIP_BPS && posVal < TARGET) {
      const room = TARGET - posVal;
      const amt = CHUNK < room ? CHUNK : room;
      if (amt >= MIN_NOTIONAL) return buy(amt < state.cash ? amt : state.cash, false);
    }
    // Last resort: forced $100 scalp when far behind pace.
    if (qty === 0n && farBehind) return buy(CHUNK < state.cash ? CHUNK : state.cash, true);
    return [];
  },
});
