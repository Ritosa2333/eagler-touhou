"""Exercise local startup, background updates and recovery with incompatible JS/Wasm."""
import argparse
import importlib.util
import json
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

SPEC = importlib.util.spec_from_file_location("pwa_boot", Path(__file__).with_name("test-pwa-boot.py"))
boot_fixture = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(boot_fixture)


launch = boot_fixture.launch_fixture


def value(page, frame_id, method):
    return page.evaluate("([id, method]) => document.getElementById(id).contentWindow[method]()", [frame_id, method])


def reject_multiplayer(page, origin, reason, **options):
    program = boot_fixture.prepare_fixture(page, origin, requireCurrent=True, capture_error=True, **options)
    result = program.json_value()
    program.dispose()
    assert reason in result.get("error", ""), (reason, result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", choices=["chromium", "webkit", "firefox"], required=True)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="runtime-recovery-") as temp:
        work = Path(temp)
        site = work / "site"
        handler = boot_fixture.Handler
        server, environment = boot_fixture.fixture_server(site)
        try:
            (site / "site-network.json").write_text(json.dumps({
                "schema": "eagler-touhou/site-network/1", "mirrors": [],
            }), encoding="utf-8")
            build_a = boot_fixture.build(site, "a", environment)
            wasm_a = boot_fixture.runtime_file(site, "empty.wasm").read_bytes()
            glue_a = boot_fixture.runtime_file(site, "glue.mjs").read_text(encoding="utf-8")
        except BaseException:
            server.server_close()
            raise
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f"http://127.0.0.1:{server.server_port}/"
        errors = []
        try:
            with sync_playwright() as playwright:
                engine = getattr(playwright, args.browser)
                emulation = boot_fixture.probe_offline_emulation(engine, origin)
                def outage(context, enabled):
                    # Also block the origin for every engine: offline emulation
                    # alone need not cover the SW's own network process.
                    handler.drop_connections = enabled
                    if emulation:
                        context.set_offline(enabled)
                context = engine.launch_persistent_context(str(work / "profile"), headless=True, **boot_fixture.browser_options(engine))
                context.on("page", lambda p: boot_fixture.watch_errors(p, errors))
                page = context.new_page()
                boot_fixture.boot(page, origin)
                boot_fixture.wait_async(page, "async () => (await navigator.serviceWorker.getRegistration('./'))?.active?.state === 'activated'")
                boot_fixture.boot(page, origin)
                page.evaluate("window.__runtimeLaunchSentinel = 'not-reloaded'")
                launch(page, origin, "a", "A")
                boot_fixture.mark("matching-EM_ASM-glue-wasm-A-starts")
                generation_a = boot_fixture.runtime_file(site, "empty.wasm").parent.name
                before = len(handler.manifest_responses)
                agreed = boot_fixture.prepare_fixture(page, origin, requireCurrent=True, expectedGeneration=generation_a)
                assert agreed.evaluate("program => program.generation") == generation_a
                agreed.dispose()
                assert 304 in handler.manifest_responses[before:], ("missing conditional manifest check", handler.manifest_responses)
                print(json.dumps({"manifest_http": handler.manifest_responses}), flush=True)
                boot_fixture.build(site, "b", environment, runtime_only=True)
                reject_multiplayer(page, origin, "双方重新准备", expectedGeneration=generation_a)
                assert handler.manifest_responses[-1] == 200, "changed publication did not reach the browser"
                boot_fixture.mark("ordinary-room-preparation-revalidates-and-refuses-previous-generation")
                wasm_b = boot_fixture.runtime_file(site, "empty.wasm").relative_to(site).as_posix()
                # Legacy labels are not reliable: reproduce the old glue/new
                # Wasm cache without modifying the already committed snapshot.
                page.evaluate("""async ([glue, wasmPath]) => {
                    const cache = await caches.open('eagler-touhou-app-shell-poisoned');
                    await cache.put(new URL('runtime/pwa-test/glue.mjs', location.href).href, new Response(glue));
                    await cache.put(new URL('runtime/pwa-test/empty.wasm', location.href).href,
                        await fetch(wasmPath, {cache: 'no-store'}));
                }""", [glue_a, origin + wasm_b])
                update = launch(page, origin, "a", "checkingB")
                assert update is not None
                launch(page, origin, "b", "B")
                assert boot_fixture.status(page)["build"] == build_a, "Runtime update must not require Launcher SW activation"
                assert page.evaluate("window.__runtimeLaunchSentinel") == "not-reloaded"
                assert value(page, "A", "fixtureLate") == "a"
                assert value(page, "A", "fixtureWorker") == "a"
                assert value(page, "B", "fixtureWorker") == "b"
                boot_fixture.mark("verified-update-used-next-start-live-A-still-pinned")
                # Only seats that agreed on A before publication can still use it.
                # Read the real worker's verified snapshot without repinning solo.
                before = len(handler.manifest_responses)
                retained = boot_fixture.prepare_fixture(page, origin, agreedRoom=True, expectedGeneration=generation_a)
                assert retained.evaluate("p => p.cached && p.generation") == generation_a
                retained.dispose()
                assert handler.manifest_responses[before:], "agreed room skipped online publication check"
                ordinary = boot_fixture.prepare_fixture(page, origin)
                assert ordinary.evaluate("p => p.generation") == update["generation"]
                ordinary.dispose()
                boot_fixture.mark("agreed-room-verifies-retained-A-without-changing-default-B")
                boot_fixture.build(site, "c", environment, runtime_only=True)
                c_wasm = boot_fixture.runtime_file(site, "empty.wasm")
                valid_c_wasm = c_wasm.read_bytes()
                c_wasm.write_bytes(wasm_a)
                update = launch(page, origin, "b", "badC")
                assert update is None
                assert "/" + c_wasm.relative_to(site).as_posix() in handler.runtime_hits()
                assert value(page, "badC", "fixtureWorker") == "b"
                boot_fixture.mark("bad-new-Wasm-automatically-starts-complete-B")
                reject_multiplayer(page, origin, "empty.wasm")
                outage(context, True)
                reject_multiplayer(page, origin, "版本检查失败")
                reject_multiplayer(page, origin, "版本检查失败", agreedRoom=True, expectedGeneration=generation_a)
                boot_fixture.mark("multiplayer-refuses-corrupt-and-unverified-programs")
                assert launch(page, origin, "b", "offlineB") is None, "offline metadata cannot announce an update"
                boot_fixture.assert_network_unavailable(page, origin)
                boot_fixture.mark("offline-starts-complete-B")
                removed = page.evaluate("""async path => {
                    const results = await Promise.all((await caches.keys()).map(async name =>
                        (await caches.open(name)).delete(new URL(path, location.href))));
                    return results.some(Boolean);
                }""", wasm_b)
                assert removed
                launch(page, origin, "a", "fallbackA")
                assert value(page, "fallbackA", "fixtureWorker") == "a"
                boot_fixture.mark("partial-B-offline-starts-entire-A")
                outage(context, False)
                c_wasm.write_bytes(valid_c_wasm)  # end the deliberately corrupted publication
                boot_fixture.build(site, "d", environment, runtime_only=True)
                update = launch(page, origin, "a", "checkingD")
                assert update is not None
                launch(page, origin, "d", "D")
                assert page.evaluate("window.__runtimeLaunchSentinel") == "not-reloaded"
                boot_fixture.mark("network-restored-and-verified-D-starts")
                other = context.new_page()
                boot_fixture.boot(other, origin)
                boot_fixture.build(site, "e", environment, runtime_only=True)
                update = launch(other, origin, "d", "checkingE")
                assert update is not None
                launch(other, origin, "e", "E")
                assert value(page, "D", "fixtureLate") == "d"
                assert value(page, "D", "fixtureWorker") == "d"
                boot_fixture.mark("second-tab-new-E-does-not-switch-live-D")
                diagnostic = page.evaluate("""async () => ({
                    registrations: (await navigator.serviceWorker.getRegistrations()).map(r => ({
                        scope: r.scope, active: r.active?.state, waiting: r.waiting?.state, installing: r.installing?.state
                    })),
                    caches: await Promise.all((await caches.keys()).filter(name => name.startsWith('eagler-touhou-app-shell-')).map(async name => {
                        const cache = await caches.open(name);
                        const keys = await cache.keys();
                        return {name, entries: keys.length, home: !!await cache.match(location.origin + '/')};
                    }))
                })""")
                print(json.dumps({"before_shutdown": diagnostic}), flush=True)
                context.close()
                handler.drop_connections = True  # offline before the browser process starts
                cold = engine.launch_persistent_context(str(work / "profile"), headless=True, **boot_fixture.browser_options(engine))
                cold.on("page", lambda p: boot_fixture.watch_errors(p, errors))
                outage(cold, True)
                cold_page = cold.new_page()
                boot_fixture.boot(cold_page, origin)
                launch(cold_page, origin, "e", "coldE")
                assert value(cold_page, "coldE", "fixtureWorker") == "e"
                boot_fixture.assert_network_unavailable(cold_page, origin)
                cold.close()
                boot_fixture.assert_no_page_errors(errors, engine, origin, origin + c_wasm.relative_to(site).as_posix())
                print(json.dumps({"browser": args.browser, "runtime_recovery": "PASS",
                    "outage_mode": "browser-offline-plus-origin-drop" if emulation else "origin-connection-drop",
                    "physical_device": False, "real_Touhou_game": False}), flush=True)
        finally:
            handler.drop_connections = False
            handler.unavailable = False
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)


if __name__ == "__main__":
    main()
