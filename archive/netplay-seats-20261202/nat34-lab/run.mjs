import { createRequire } from "node:module";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRtcStartup } from "../../../services/relay/src/rtc-startup.mjs";
import { createNat4CandidateExchange } from "../../../services/relay/src/nat4-candidates.mjs";
const project = fileURLToPath(new URL("../../../", import.meta.url));
const host = process.env.NAT_LAB_SSH || "api";
const output = process.env.NAT_LAB_REPORT_DIR;
if (!output)
	throw Error("Set NAT_LAB_REPORT_DIR to an experiment output directory");
mkdirSync(output, { recursive: true });
const reportFile = (name) => join(output, name + ".json");
const require = createRequire(
	new URL("../../../launcher/package.json", import.meta.url),
);
const pp = require("puppeteer-core");
const src = readFileSync(
	new URL(
		"../../../common/src/netplay/BrowserPeerTransport.cpp",
		import.meta.url,
	),
	"utf8",
);
const srcId = execFileSync(
	"git",
	["-C", project, "hash-object", "common/src/netplay/BrowserPeerTransport.cpp"],
	{ encoding: "utf8" },
).trim();
function emb(n, params) {
	const pos = src.indexOf("EM_JS(int, " + n + ",");
	if (pos < 0) throw Error(n);
	const start = src.indexOf("{", pos) + 1;
	return (
		"(" +
		params +
		")=>{" +
		src.slice(start, src.indexOf("\n});", start)) +
		"\n}"
	);
}
const functions = {
	connect: emb(
		"eagler_peer_connect",
		"relayUrlPtr,tagPtr,localPlayer,playerCount,stageSpectatorHistory",
	),
	control: emb("eagler_peer_send", "data,size,control"),
	input: emb("eagler_peer_send_to", "peerId,data,size"),
};
const base = "/var/tmp/issue344-nat34-experiment";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mode = process.argv[2] || "smoke";
const runs = [],
	probes = {};
let endA, endB;
if (mode === "prepare") {
	const fixture = join(output, "fixture.html"),
		code = join(output, "source.js");
	writeFileSync(
		fixture,
		'<!doctype html><title>NAT3 NAT4 experiment</title><script src="/source.js"></script>',
	);
	writeFileSync(
		code,
		"window.testFunctions=" + JSON.stringify(functions) + ";\n",
	);
	const files = [
		"browser.sh",
		"driver.py",
		"nat.py",
		"setup.sh",
		"stun.py",
	].map((name) => fileURLToPath(new URL(name, import.meta.url)));
	execFileSync("ssh", ["-T", host, "mkdir -p " + base], { stdio: "inherit" });
	execFileSync("scp", [...files, fixture, code, host + ":" + base + "/"], {
		stdio: "inherit",
	});
	process.exit(0);
}
const driver = spawn(
	"ssh",
	[
		"-T",
		"-o",
		"BatchMode=yes",
		"-o",
		"ServerAliveInterval=5",
		host,
		"python3 -u " + base + "/driver.py",
	],
	{ stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
);
const pending = new Map();
let lines = "",
	serial = 0;
driver.stdout.on("data", (data) => {
	lines += data.toString();
	for (;;) {
		const end = lines.indexOf("\n");
		if (end < 0) break;
		const message = JSON.parse(lines.slice(0, end));
		lines = lines.slice(end + 1);
		const waiter = pending.get(message.id);
		if (!waiter) continue;
		pending.delete(message.id);
		clearTimeout(waiter.timer);
		if (message.error) waiter.reject(Error(message.error));
		else waiter.resolve(message.result);
	}
});
driver.once("close", () => {
	for (const waiter of pending.values()) {
		clearTimeout(waiter.timer);
		waiter.reject(Error("Control connection closed"));
	}
	pending.clear();
});
driver.stdin.on("error", () => {});
function command(request) {
	return new Promise((resolve, reject) => {
		const id = ++serial;
		const timer = setTimeout(() => {
			pending.delete(id);
			reject(Error("Control query timeout"));
		}, 20000);
		pending.set(id, { resolve, reject, timer });
		driver.stdin.write(JSON.stringify({ ...request, id }) + "\n");
	});
}
function store() {
	writeFileSync(
		reportFile(mode),
		JSON.stringify({ sourceBlob: srcId, versions, probes, runs }, null, 2),
	);
}
const versions = [];
async function remote(side, alias = host) {
	const cmd = spawn(
		"ssh",
		[
			"-T",
			"-o",
			"BatchMode=yes",
			alias,
			"bash " + base + "/browser.sh " + side,
		],
		{ stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
	);
	let chunks = Buffer.alloc(0);
	let transport = {
		send(x) {
			cmd.stdin.write(x + "\0");
		},
		close() {
			cmd.stdin.end();
		},
	};
	cmd.stdout.on("data", (data) => {
		chunks = Buffer.concat([chunks, data]);
		for (;;) {
			const i = chunks.indexOf(0);
			if (i < 0) break;
			const msg = chunks.subarray(0, i).toString();
			chunks = chunks.subarray(i + 1);
			transport.onmessage?.(msg);
		}
	});
	cmd.once("close", () => transport.onclose?.());
	cmd.stdin.on("error", () => {});
	try {
		return await pp.connect({
			transport,
			defaultViewport: null,
			protocolTimeout: 60000,
		});
	} catch (e) {
		cmd.stdin.end();
		cmd.kill();
		throw e;
	}
}

function nat(side, action = {}) {
	return command({ sides: side, command: action });
}
async function round(browsers, first, scenario, attempt) {
	const pages = [];
	const events = [],
		ready = new Set();
	let closed = false,
		chain = Promise.resolve(),
		failure,
		startup,
		predictor,
		selected,
		start;
	const log = (kind, extra = {}) =>
		events.push({ kind, ms: Date.now() - start, ...extra });
	const send = (index, message) =>
		pages[index].evaluate(
			(m) => sig.onmessage({ data: JSON.stringify(m) }),
			message,
		);
	const broadcast = (message) =>
		Promise.all(pages.map((_, i) => send(i, message)));
	const schedule = (action) => {
		chain = chain
			.then(() => (closed ? undefined : action()))
			.catch((e) => {
				failure = e.message;
			});
	};
	const natBefore = await nat("a,b", { beginRound: true });
	const turn = [
		{
			urls: "turn:198.18.0.1:3479?transport=udp",
			username: "test",
			credential: "test-secret",
		},
	];
	try {
		for (const browser of browsers) pages.push(await browser.newPage());
		for (const [index, page] of pages.entries()) {
			const seat = index === first ? 0 : 1;
			await page.goto("http://127.0.0.1:9899/fixture.html");
			page.on("pageerror", (e) => {
				failure = e.message;
			});
			await page.exposeFunction("toSignal", (text) => {
				if (closed) return;
				const msg = JSON.parse(text);
				if (msg.type === "signal") {
					if (msg.description)
						log("sdp", { index, type: msg.description.type });
					if (predictor) predictor.send(seat, msg);
					else schedule(() => send(1 - index, { ...msg, from: seat }));
				} else if (msg.type === "rtc-standby-signal") {
					schedule(() => send(1 - index, { ...msg, from: seat }));
				} else if (msg.type === "rtc-startup-quality") {
					log("quality", {
						index,
						serial: msg.serial,
						direct: msg.direct,
						quality: msg.quality,
					});
					startup.report(
						seat,
						msg.serial,
						msg.quality && { ...msg.quality, direct: msg.direct === true },
					);
				} else if (msg.type === "rtc-startup-selected") {
					startup.acknowledge(seat, msg.serial);
				} else if (msg.type === "rtc-ready" && !scenario.auto) {
					ready.add(index);
					if (ready.size === 2)
						schedule(() => broadcast({ type: "route", mode: "rtc" }));
				} else if (msg.type === "rtc-failed") {
					log("rtc-failed", { index, error: msg.error });
				}
			});
			await page.evaluate(
				({ seat, index, scenario }) => {
					const NativePeerConnection = RTCPeerConnection;
					let primary = true;
					window.RTCPeerConnection = class extends NativePeerConnection {
						constructor(options) {
							super(options);
							this.isPrimary = primary;
							primary = false;
							window.pcs ??= [];
							pcs.push(this);
						}
						async createOffer(...args) {
							if (this.isPrimary && index === 0 && scenario.delayA)
								await new Promise((resolve) =>
									setTimeout(resolve, scenario.delayA),
								);
							return super.createOffer(...args);
						}
					};
					window.Module = {
						eaglerOptions: {
							netplayIceServers: [{ urls: "stun:198.18.0.1:3478" }],
							netplayAdaptiveTurn: scenario.auto,
						},
					};
					window.HEAPU8 = new Uint8Array(1024);
					HEAPU8.set(new TextEncoder().encode("wss://fixture.test/room"), 0);
					HEAPU8.set(new TextEncoder().encode("th09"), 100);
					window.__eaglerNetplayLanActive = true;
					window.WebSocket = class {
						static OPEN = 1;
						static CONNECTING = 0;
						static CLOSING = 2;
						readyState = 0;
						bufferedAmount = 0;
						constructor(url) {
							this.signal = new URL(url).searchParams.get("signal") === "1";
							if (this.signal) window.sig = this;
							setTimeout(() => {
								this.readyState = 1;
								this.onopen?.();
							}, 0);
						}
						send(message) {
							if (this.signal) void window.toSignal(message);
						}
						close() {
							this.readyState = 3;
							this.onclose?.({ code: 1000 });
						}
					};
					for (const [name, body] of Object.entries(window.testFunctions))
						window[name] = (0, eval)(body);
					window.sendTestMarkers = async ({ marker, index, peer }) => {
						const results = { controlAttempts: 0, inputAttempts: 0 };
						async function accepted(send, key) {
							const until = performance.now() + 3000;
							do {
								results[key]++;
								if (send() === 1) return;
								await new Promise((resolve) => setTimeout(resolve, 10));
							} while (performance.now() < until);
							throw Error("Transport did not accept " + key);
						}
						HEAPU8.set([marker, index, 0], 210);
						await accepted(() => control(210, 3, 1), "controlAttempts");
						for (let n = 1; n <= 20; n++) {
							HEAPU8.set([marker, index, n], 210);
							await accepted(() => input(peer, 210, 3), "inputAttempts");
						}
						return results;
					};
					if (connect(0, 100, seat, 2, 0) !== 1) throw Error("connect failed");
				},
				{ seat, index, scenario },
			);
		}
		start = Date.now();
		if (scenario.predict) {
			const addresses =
				first === 0
					? ["198.18.0.11", "198.18.0.12"]
					: ["198.18.0.12", "198.18.0.11"];
			predictor = createNat4CandidateExchange(
				addresses,
				new Map([
					["198.18.0.11", 0],
					["198.18.0.12", scenario.predict],
				]),
				(seat, msg) => {
					const index = seat === 0 ? first : 1 - first;
					schedule(() =>
						send(1 - index, { type: "signal", from: seat, ...msg }),
					);
				},
			);
		}
		if (scenario.auto)
			startup = createRtcStartup({
				timeout: 7500,
				primaryMayUseSwarm: false,
				openTurn() {
					log("open-turn");
					schedule(() =>
						broadcast({
							type: "rtc-standby",
							serial: 1,
							phase: "measure",
							route: "turn",
							generation: 0,
							iceServers: turn,
						}),
					);
				},
				select(serial) {
					selected = serial;
					log("selected", { serial });
					schedule(() =>
						broadcast({
							type: "rtc-startup-select",
							serial,
							keepPrimary: true,
						}),
					);
				},
				complete(serial) {
					log("complete", { serial });
					schedule(() => broadcast({ type: "route", mode: "rtc" }));
				},
				fail() {
					failure = "startup failed";
					log("startup-failed");
				},
			});
		startup?.start();
		await Promise.all(
			pages.map((page, index) =>
				page.evaluate(
					({ peer, auto }) => {
						sig.onmessage({
							data: JSON.stringify({
								type: "peers",
								peers: [peer],
								iceServers: [{ urls: "stun:198.18.0.1:3478" }],
								onDemandTurn: auto,
							}),
						});
						if (auto)
							sig.onmessage({ data: JSON.stringify({ type: "rtc-startup" }) });
					},
					{ peer: index === first ? 1 : 0, auto: scenario.auto },
				),
			),
		);
		const readyBoth = await Promise.all(
			pages.map((page) =>
				page
					.waitForFunction(() => __eaglerPeerTransport.route === "rtc", {
						timeout: scenario.auto ? 10500 : 6500,
						polling: 80,
					})
					.then(
						() => true,
						(e) => {
							if (e.name === "TimeoutError") return false;
							throw e;
						},
					),
			),
		);
		const ms = Date.now() - start;
		let sends;
		if (readyBoth.every(Boolean)) {
			if (scenario.lateWait)
				await Promise.all(
					pages.map((page, index) =>
						page.evaluate(
							({ index, peer }) => {
								window.inputStream = setInterval(() => {
									HEAPU8.set([97, index, 1], 250);
									input(peer, 250, 3);
								}, 16);
							},
							{ index, peer: index === first ? 1 : 0 },
						),
					),
				);
			sends = await Promise.all(
				pages.map((page, index) =>
					page.evaluate((options) => sendTestMarkers(options), {
						marker: 93,
						index,
						peer: index === first ? 1 : 0,
					}),
				),
			);
			await Promise.all(
				pages.map((page, index) =>
					page
						.waitForFunction(
							(remote) => {
								const got = __eaglerPeerTransport.received.filter(
									(row) => row[0] === 93 && row[1] === remote,
								);
								return new Set(got.map((row) => row[2])).size === 21;
							},
							{ timeout: 2500 },
							1 - index,
						)
						.catch((e) => {
							if (e.name !== "TimeoutError") throw e;
						}),
				),
			);
		}
		const sides = await Promise.all(
			pages.map((page, index) =>
				page.evaluate(async (remote) => {
					const state = __eaglerPeerTransport,
						peer = [...state.peers.values()][0];
					const stats = await peer.pc.getStats();
					const pair = stats.get(
						[...stats.values()].find((row) => row.type === "transport")
							?.selectedCandidatePairId,
					);
					const candidate = (id) => {
						const row = stats.get(id);
						return row
							? { type: row.candidateType, protocol: row.protocol }
							: null;
					};
					const received = new Set(
						state.received
							.filter((row) => row[0] === 93 && row[1] === remote)
							.map((row) => row[2]),
					);
					const connections = [];
					for (const pc of pcs) {
						const report = await pc.getStats();
						const route = report.get(
							[...report.values()].find((row) => row.type === "transport")
								?.selectedCandidatePairId,
						);
						connections.push({
							state: pc.connectionState,
							candidates: route
								? [
										report.get(route.localCandidateId)?.candidateType,
										report.get(route.remoteCandidateId)?.candidateType,
									]
								: null,
						});
					}
					return {
						ice: peer.pc.iceConnectionState,
						pair: pair
							? [
									candidate(pair.localCandidateId),
									candidate(pair.remoteCandidateId),
								]
							: null,
						control: received.has(0),
						inputs: [...received].filter((n) => n > 0 && n <= 20).length,
						connections,
					};
				}, 1 - index),
			),
		);
		let late;
		let lateError;
		if (scenario.lateWait) {
			await sleep(scenario.lateWait);
			try {
				await Promise.all(
					pages.map((page, index) =>
						page.evaluate((options) => sendTestMarkers(options), {
							marker: 94,
							index,
							peer: index === first ? 1 : 0,
						}),
					),
				);
				await Promise.all(
					pages.map((page, index) =>
						page.waitForFunction(
							(remote) => {
								const got = __eaglerPeerTransport.received.filter(
									(row) => row[0] === 94 && row[1] === remote,
								);
								return new Set(got.map((row) => row[2])).size === 21;
							},
							{ timeout: 2500 },
							1 - index,
						),
					),
				);
			} catch (error) {
				lateError = error.message;
			}
			late = await Promise.all(
				pages.map((page, index) =>
					page.evaluate(async (remote) => {
						const state = __eaglerPeerTransport,
							peer = [...state.peers.values()][0];
						const stats = await peer.pc.getStats();
						const pair = stats.get(
							[...stats.values()].find((row) => row.type === "transport")
								?.selectedCandidatePairId,
						);
						const got = new Set(
							state.received
								.filter((row) => row[0] === 94 && row[1] === remote)
								.map((row) => row[2]),
						);
						return {
							failed: state.failed,
							error: state.error,
							candidates: pair
								? [
										stats.get(pair.localCandidateId)?.candidateType,
										stats.get(pair.remoteCandidateId)?.candidateType,
									]
								: null,
							primary: peer.primary.pc.connectionState,
							selection: peer.adaptive.snapshot(),
							control: got.has(0),
							inputs: [...got].filter((n) => n > 0 && n <= 20).length,
						};
					}, 1 - index),
				),
			);
		}
		const after = await nat("a,b");
		const ok = sides.every((side) => side.control && side.inputs === 20);
		const route = ok
			? sides.some((side) => side.pair.some((c) => c.type === "relay"))
				? "turn"
				: "direct"
			: "failed";
		if (failure && !failure.startsWith("startup") && !scenario.lateWait)
			throw Error(failure);
		const result = {
			scenario: scenario.name,
			first: first ? "B" : "A",
			attempt,
			fixture: "netns-http",
			ok,
			route,
			selected,
			ms,
			sides,
			sends,
			late,
			lateError,
			natBefore: natBefore.map((item) => ({
				counts: item.counts,
				mappings: item.mappings,
			})),
			natAfter: after,
			events,
		};
		console.log(
			scenario.name,
			attempt,
			first ? "B" : "A",
			route,
			selected ?? "",
			ms,
		);
		return result;
	} finally {
		closed = true;
		startup?.close();
		predictor?.close();
		await chain;
		for (const page of pages) await page.close().catch(() => {});
	}
}

try {
	endA = await remote("a");
	endB = await remote("b");
	versions.push(await endA.version(), await endB.version());
	console.log(versions);
	if (process.argv.includes("--resume")) {
		const old = JSON.parse(readFileSync(reportFile(mode)));
		if (old.sourceBlob !== srcId || String(old.versions) !== String(versions))
			throw Error("Source or browser changed");
		const counts = new Map();
		for (const row of old.runs)
			counts.set(row.scenario, (counts.get(row.scenario) || 0) + 1);
		for (const row of old.runs)
			if (counts.get(row.scenario) === 8)
				runs.push({ ...row, fixture: row.fixture || "inline-cdp" });
		Object.assign(probes, old.probes);
	}
	const scenarios =
		mode === "prediction-refresh"
			? [
				{name:"predicted-reused-mapping",a:"nat3",b:"seq",predict:1},
				{name:"predicted-delayed-mapping",a:"nat3",b:"seq",predict:1,auto:true,delayA:5500,lateWait:10000},
			]
			: mode === "predict-delay"
			? [
					{
						name: "auto-nat3-predict-baseline",
						a: "nat3",
						b: "seq",
						predict: 1,
						auto: true,
						coldEach: true,
					},
					{
						name: "auto-nat3-predict-delay",
						a: "nat3",
						b: "seq",
						predict: 1,
						auto: true,
						delayA: 5500,
						coldEach: true,
					},
				]
			: mode === "address-recheck"
				? [{ name: "auto-address", a: "address", b: "seq", auto: true }]
				: mode === "late"
					? [
							{
								name: "auto-delayed-A-retained",
								a: "address",
								b: "seq",
								auto: true,
								delayA: 5500,
								lateWait: 10000,
							},
						]
					: mode === "smoke"
						? [
								{ name: "nat3-preserve", a: "nat3", b: "preserve" },
								{ name: "nat3-seq", a: "nat3", b: "seq" },
								{ name: "address-seq", a: "address", b: "seq" },
								{
									name: "auto-delayed-A",
									a: "address",
									b: "seq",
									auto: true,
									delayA: 5500,
								},
							]
						: [
								{ name: "nat3-random", a: "nat3", b: "random" },
								{ name: "nat3-seq", a: "nat3", b: "seq" },
								{ name: "nat3-preserve", a: "nat3", b: "preserve" },
								{ name: "address-seq", a: "address", b: "seq" },
								{ name: "nat3-seq-predict", a: "nat3", b: "seq", predict: 1 },
								{ name: "auto-seq", a: "nat3", b: "seq", auto: true },
								{ name: "auto-address", a: "address", b: "seq", auto: true },
								{
									name: "auto-delayed-A",
									a: "address",
									b: "seq",
									auto: true,
									delayA: 5500,
								},
							];
	for (const scenario of scenarios) {
		if (runs.filter((row) => row.scenario === scenario.name).length === 8)
			continue;
		await nat("a,b", { a: { mode: scenario.a }, b: { mode: scenario.b } });
		probes[scenario.name] = await command({ op: "probe" });
		for (const [i, kind] of [scenario.a, scenario.b].entries()) {
			const probe = probes[scenario.name][i];
			if (
				probe.sameMapping !== ["nat3", "address", "preserve"].includes(kind) ||
				probe.acceptedUncontactedSource !== false ||
				probe.acceptedNewPortOnContactedAddress !== (kind === "address")
			)
				throw Error("NAT profile mismatch " + JSON.stringify(probe));
		}
		const order =
			mode === "smoke" || mode === "late"
				? [0, 1]
				: mode === "prediction-refresh"
					? [0,0,1,1]
					: mode === "predict-delay"
					? [0, 1, 1, 0]
					: [0, 0, 1, 1, 1, 1, 0, 0];
		for (const [attempt, first] of order.entries()) {
			if (attempt === 0 || attempt === 4 || scenario.coldEach)
				await nat("a,b", { reset: true });
			runs.push(await round([endA, endB], first, scenario, attempt));
			store();
		}
	}
} finally {
	await endA?.close().catch(() => {});
	await endB?.close().catch(() => {});
	driver.stdin.end();
}
