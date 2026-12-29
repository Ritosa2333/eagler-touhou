import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { memory, root, sha, wasm } from "../../th15/web/cpp/helpers.mjs";
import { compareAnm } from "../../th15/web/cpp/anm-oracle.mjs";
import { nativeGraphics } from "../../th15/web/cpp/rendering-oracle.mjs";
import { createOriginalWorld } from "./original-world.mjs";
import { createCandidateWorld } from "./candidate-world.mjs";

export async function compareWorld(spec, path, demo) {
  const frames = Number(process.env.TH15_WORLD_LIMIT || spec.frames);
  assert.ok(Number.isSafeInteger(frames) && frames > 0, "Expected a positive frame count");
  const fixtureHash = sha(readFileSync(wasm));
  const replayBytes = readFileSync(path);
  const verifier = process.env.TH15_VERIFIER_CAPTURE ? await import("./observation.mjs") : null;
  const capture = verifier?.pair(
    process.env.TH15_VERIFIER_CAPTURE,
    process.env.TH15_VERIFIER_CASE || "demo" + demo,
    verifier.identity(root, replayBytes),
  );
  const output = resolve(dirname(wasm), "verification");
  mkdirSync(output, { recursive: true });
  const samples = [],
    result = { demo, spec, coreSha256: fixtureHash, samples, verifiedFrames: 0 };
  const world = await createOriginalWorld(spec, path, {
    diagnostics: result,
    graphics: !spec.demo && process.env.TH15_WORLD_NATIVE_DRAW ? nativeGraphics : undefined,
  });
  const { m, nm, value } = world;
  let candidate,
    clear = null;
  try {
    candidate = await createCandidateWorld(spec, replayBytes, {
      bindCompletion: !!capture && !spec.demo,
      setViewport: !spec.demo,
    });
    const { c, run, out } = candidate;
    if (process.env.TH15_WORLD_VISUAL_SEED) {
      const seed = Number(process.env.TH15_WORLD_VISUAL_SEED);
      m.u32(0x4e9a40, seed);
      m.u32(0x4e9a44, 0);
      new DataView(c.memory.buffer).setUint32(c.run_session_world_player_field(run, 10), seed, true);
      new DataView(c.memory.buffer).setUint32(c.run_session_world_player_field(run, 10) + 4, 0, true);
    }
    for (let frame = 0; frame < frames; frame++) {
      world.tick(frame);
      candidate.tick();
      const cpp = candidate.state();
      const player = m.u32(0x4e9bb8),
        original = world.state();
      result.comparison = { frame, cpp, original };
      if (capture) {
        capture.original.tick(verifier.row(spec.stage, frame, original));
        capture.candidate.tick(verifier.row(spec.stage, frame, cpp));
      }
      c.run_gameplay_counts(run, out);
      result.controllers = {
        frame,
        cpp: Array.from(new Uint32Array(c.memory.buffer, out, 12)),
        nativeMessage: m.u32(m.u32(0x4e9a8c) + 0x1b8),
        nativeSpell: {
          flags: m.u32(m.u32(0x4e9a70) + 0x78),
          identifier: m.i32(m.u32(0x4e9a70) + 0x74),
          frames: m.i32(m.u32(0x4e9a70) + 0x8c),
        },
        nativeOffsets: m.readWords(0x51bc08, 4),
      };
      if (process.env.TH15_WORLD_HUD) {
        const v = new DataView(c.memory.buffer),
          display = c.run_session_hud_score(run),
          progress = c.run_gameplay_field(run, 0),
          session = c.run_gameplay_field(run, 1),
          hud = m.u32(0x4e9a8c);
        result.hudComparison = {
          frame,
          cpp: [
            v.getInt32(display, true),
            v.getInt32(display + 4, true),
            v.getInt32(progress + 40, true),
            v.getInt32(progress + 44, true),
            v.getUint32(session + 24, true),
          ],
          original: [m.i32(hud + 0x160), m.i32(hud + 0x164), m.i32(0x4e75bc), m.i32(0x4e75c0), m.u32(0x4e7794)],
        };
        assert.deepEqual(
          result.hudComparison.cpp,
          result.hudComparison.original,
          "whole-world animated HUD score/high score/flags " + frame,
        );
      }
      if (process.env.TH15_WORLD_SPELLS) {
        const card = c.run_gameplay_identity(run, 10),
          status = new DataView(c.memory.buffer).getUint32(card, true),
          native = m.u32(0x4e9a70);
        result.spellComparison = {
          frame,
          cpp: Array.from(new Uint32Array(c.memory.buffer, status, 3)),
          original: [m.u32(native + 0x78), m.u32(native + 0x24), m.u32(native + 0x7c)],
        };
        assert.deepEqual(result.spellComparison.cpp, result.spellComparison.original, "Spell state frame " + frame);
        const previous = result.spellTransitions?.at(-1)?.flags;
        if (previous !== result.spellComparison.original[0]) {
          result.spellTransitions ??= [];
          result.spellTransitions.push({
            frame,
            flags: result.spellComparison.original[0],
            identifier: m.i32(native + 0x74),
          });
        }
      }
      result.visualRandom = {
        frame,
        cpp: Array.from(new Uint32Array(c.memory.buffer, c.run_session_world_player_field(run, 10), 2)),
        original: [m.u32(0x4e9a40), m.u32(0x4e9a44)],
      };
      if (process.env.TH15_WORLD_VISUAL_SEED)
        assert.deepEqual(result.visualRandom.cpp, result.visualRandom.original, "Visual RNG frame " + frame);
      for (const [field, offset, size] of [
        [2, 0x62c, 20],
        [3, 0x16280, 20],
        [4, 0x162d4, 12],
        [5, 0x16244, 20],
        [6, 0x16258, 20],
        [7, 0x1626c, 20],
        [9, 0x624, 8],
      ]) {
        const a = Buffer.from(memory(c, c.run_session_world_player_field(run, field), size)),
          b = Buffer.from(m.bytes(player + offset, size));
        assert.deepEqual(a, b, "Player frame " + frame + " field " + field);
      }
      if (process.env.TH15_WORLD_SHOTS) {
        const a = Buffer.from(memory(c, c.run_session_world_player_field(run, 1), 256 * 0xc0)),
          b = Buffer.from(m.bytes(player + 0xd88, 256 * 0xc0));
        for (let si = 0; si < 256; si++) {
          const x = a.subarray(si * 0xc0, (si + 1) * 0xc0),
            y = b.subarray(si * 0xc0, (si + 1) * 0xc0);
          if (x.readInt32LE(0x8c) && y.readInt32LE(0x8c)) {
            const ch = x.readUInt32LE(8),
              nh = y.readUInt32LE(8),
              cv = c.run_session_world_animation(run, ch),
              nv = nm + 0xec + (nh & 0x1fff) * 0x620;
            if ((spec.demo || process.env.TH15_WORLD_TRACE_SHOT) && si === 61 && frame >= 420) {
              result.shotTrace ??= [];
              result.shotTrace.push({
                frame,
                cppAnimation: ch,
                nativeAnimation: nh,
                cppVm: cv,
                cppCursor: cv ? c.anm_vm_offset(cv) : null,
                nativeCursor: m.i32(nv + 0x34),
                cppTimer: cv ? Array.from(memory(c, c.anm_vm_timer(cv), 20)) : null,
                nativeTimer: Array.from(m.bytes(nv + 0x54c, 20)),
                cppVisual: cv ? Buffer.from(memory(c, c.anm_vm_visual(cv), 144)).toString("hex") : null,
                nativeVisual: Buffer.from(m.bytes(nv, 0x90)).toString("hex"),
              });
            }
            if (cv && m.u32(nv + 0x544) === nh) {
              try {
                if (spec.demo && process.env.TH15_WORLD_COMPARE_ANM && si === 37 && frame >= 410)
                  compareAnm(c, m, cv, nv, "World shot37 " + frame);
                assert.equal(c.anm_vm_offset(cv), m.i32(nv + 0x34), "World shot cursor " + si + " frame " + frame);
                assert.deepEqual(
                  Buffer.from(memory(c, c.anm_vm_timer(cv), 20)),
                  Buffer.from(m.bytes(nv + 0x54c, 20)),
                  "World shot timer " + si + " frame " + frame,
                );
              } catch (e) {
                result.shotAnmMismatch = {
                  frame,
                  slot: si,
                  error: String(e),
                  cpp: x.toString("hex"),
                  original: y.toString("hex"),
                };
                throw e;
              }
            }
          }
          for (let offset = 0; offset < 0xc0; offset++) {
            if (offset >= 8 && offset < 12) continue;
            if (x[offset] !== y[offset]) {
              result.shotMismatch = { frame, slot: si, offset, cpp: x.toString("hex"), original: y.toString("hex") };
              throw Error("Shot pool mismatch " + JSON.stringify(result.shotMismatch));
            }
          }
        }
      }
      if (process.env.TH15_WORLD_ENEMIES) {
        const manager = m.u32(0x4e9a80);
        for (let node = m.u32(manager + 0x180); node; node = m.u32(node + 4)) {
          const enemy = m.u32(node),
            id = m.u32(enemy + 0x5740),
            ep = c.run_session_world_enemy_motion(run, id);
          if (!ep) {
            result.enemyMismatch = { frame, id, error: "Missing C++ target" };
            throw Error("Enemy motion mismatch " + JSON.stringify(result.enemyMismatch));
          }
          const a = Buffer.from(memory(c, ep, 0x44)),
            b = Buffer.from(m.bytes(enemy + 0x1250, 0x44));
          if (!a.equals(b)) {
            const ctx = c.run_session_world_enemy_context(run, id);
            result.enemyMismatch = {
              frame,
              id,
              cpp: a.toString("hex"),
              original: b.toString("hex"),
              cppFlags: c.run_session_world_enemy_flags(run, id),
              nativeFlags: m.u32(enemy + 0x526c),
              motions: [1, 2].map((field) => ({
                field,
                cpp: Buffer.from(memory(c, c.run_session_world_enemy_motion(run, id, field), 68)).toString("hex"),
                native: Buffer.from(m.bytes(enemy + 0x1294 + (field - 1) * 68, 68)).toString("hex"),
              })),
              cppContext: ctx ? Buffer.from(memory(c, c.ecl_context_state(ctx), 12)).toString("hex") : null,
              nativeContext: Buffer.from(m.bytes(enemy + 0x10, 12)).toString("hex"),
            };
            throw Error("Enemy motion mismatch " + JSON.stringify(result.enemyMismatch));
          }
        }
      }
      const cppDamage = Buffer.from(memory(c, c.run_session_world_player_field(run, 0), 256 * 0x94)),
        nativeDamage = Buffer.from(m.bytes(player + 0xcd8c, 256 * 0x94));
      if (!cppDamage.equals(nativeDamage)) {
        let index = 0;
        while (cppDamage[index] === nativeDamage[index]) index++;
        result.damageMismatch = {
          frame,
          index,
          slot: Math.floor(index / 0x94),
          offset: index % 0x94,
          cpp: cppDamage
            .subarray(Math.floor(index / 0x94) * 0x94, Math.floor(index / 0x94) * 0x94 + 0x94)
            .toString("hex"),
          original: nativeDamage
            .subarray(Math.floor(index / 0x94) * 0x94, Math.floor(index / 0x94) * 0x94 + 0x94)
            .toString("hex"),
        };
        throw Error("Damage pool mismatch " + JSON.stringify(result.damageMismatch));
      }
      assert.deepEqual(cpp, original, "World frame " + frame);
      result.verifiedFrames++;
      world.draw();
      if (capture && !spec.demo) {
        const completed = world.completed();
        assert.equal(candidate.completed(), completed, "Stage completion must match at frame " + frame);
        if (completed) {
          clear = { stage: spec.stage, frame, nativeFlags: world.flags(), finalState: original };
          break;
        }
      }
      if (frame % 600 === 0) {
        console.log("Verified original world frame", frame);
        writeFileSync(
          resolve(output, "world-bootstrap-progress-" + demo + ".json"),
          JSON.stringify({
            verifiedFrames: frame + 1,
            comparison: result.comparison,
            heap: m.heap,
            completeGame: false,
          }),
        );
      }
      if (frame % 15 === 0)
        samples.push({
          frame,
          stageFrame: m.i32(0x4e73fc),
          score: m.i32(0x4e740c),
          deaths: m.i32(0x4e742c),
          life: m.i32(player + 0x16220),
          position: [m.f32(player + 0x618), m.f32(player + 0x61c)],
          seed: m.u32(0x4e9a48),
          seedCalls: m.u32(0x4e9a4c),
          held: m.u32(0x4e6f28),
        });
    }
    if (capture) {
      const complete = spec.demo ? result.verifiedFrames === spec.frames : !!clear;
      const reason = complete ? (spec.demo ? "replay-fixture-consumed" : "stage-clear") : "capture-incomplete";
      for (const stream of Object.values(capture))
        stream.finish({ complete, reason, evidence: { spec, ...clear, sceneFlags: world.flags() } });
      assert.ok(complete, "Replay verification requires complete input or natural stage clear");
    }
    Object.assign(result, { passed: true, completeGame: false, value, heap: m.heap, sceneFlags: world.flags() });
    console.log(
      JSON.stringify({
        passed: true,
        demo,
        verifiedFrames: result.verifiedFrames,
        coreSha256: fixtureHash,
        comparison: result.comparison,
        spellComparison: result.spellComparison,
        hudComparison: result.hudComparison,
        visualRandom: result.visualRandom,
        completeGame: false,
      }),
    );
  } catch (e) {
    Object.assign(result, {
      rngTrace: world.rngTrace,
      cosmeticReads: world.cosmeticReads,
      error: String(e),
      fault: m.fault,
      heap: m.heap,
      pc: m.reg("EIP").toString(16),
      registers: Object.fromEntries(
        ["EAX", "EBX", "ECX", "EDX", "ESI", "EDI"].map((name) => [name, m.reg(name).toString(16)]),
      ),
      stack: m.readWords(m.reg("ESP"), 12).map((v) => v.toString(16)),
    });
    console.log(JSON.stringify(result));
    throw e;
  } finally {
    candidate?.close();
    world.close();
    const report = JSON.stringify(result, null, 2);
    writeFileSync(
      resolve(output, spec.demo ? "world-bootstrap-probe.json" : "world-bootstrap-" + demo + "-probe.json"),
      report,
    );
    writeFileSync(resolve(output, "world-bootstrap-demo-" + demo + ".json"), report);
  }
}
