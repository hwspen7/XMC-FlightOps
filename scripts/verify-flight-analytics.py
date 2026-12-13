"""Run against a local XMC server. Browser fixtures are synthetic and never drive the simulator."""

from playwright.sync_api import sync_playwright
import json, gzip, os, math, zlib, tempfile
from pathlib import Path

temporary = tempfile.TemporaryDirectory()
root = Path(temporary.name)


def fixture(name, offset):
    start = 1700000000000
    rows = [
        dict(
            type="manifest",
            schema="xmc.flight-package.v1",
            aircraftIcao="B738",
            source="native",
            startedAt=start,
            integrity="crc32-jsonl",
        )
    ]
    for i in range(1451):
        h = max(0, 1300 - i * 1.04)
        t = dict(
            aircraftIcao="B738",
            onGround=int(i >= 1250),
            latitudeDegrees=0,
            longitudeDegrees=(i - 1200) * 0.000064,
            aglFeet=h,
            altitudeFeet=h + 24 + offset,
            headingDegrees=90,
            nativeFlightPhase=6 if i < 1100 else 7 if i < 1250 else 8,
            verticalSpeedFpm=-624 if i < 1250 else 0,
            pitchDegrees=3,
            rollDegrees=2 * math.cos(i / 40),
            indicatedAirspeedKnots=142 + offset,
            trueAirspeedKnots=153 + math.sin(i / 80) * 5,
            windFromTrueDegrees=162,
            windSpeedKnots=25,
            normalLoadG=1.3 if i == 1254 else 1,
            groundSpeedKnots=147,
            fuelFlowLeftKgS=0.23,
            fuelFlowRightKgS=0.25,
            gearDeploy0Ratio=1,
            gearDeploy1Ratio=1,
            gearDeploy2Ratio=1,
            nativeAlertFlags=4 if 330 < i < 345 else 0,
            nativeSampleSequence=i,
            nativeSampleTimeUs=100000 * i,
        )
        rows.append(
            dict(
                type="sample",
                at=start + 100 * i,
                control={},
                mode="simulator",
                telemetry=t,
            )
        )
    data = "".join(json.dumps(r) + "\n" for r in rows).encode()
    data += (
        json.dumps(
            dict(
                type="end", samples=1451, reason="test", crc32="%08x" % zlib.crc32(data)
            )
        ).encode()
        + b"\n"
    )
    (root / name).write_bytes(gzip.compress(data))


fixture("test.gz", 0)
fixture("other.gz", 10)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = b.new_page(viewport={"width": 1480, "height": 980})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)

    def btn(name):
        return page.get_by_role("button", name=name, exact=True)

    def export(kind):
        with page.expect_download() as d:
            btn("Export " + kind).click()
        data = d.value.path().read_text()
        return json.loads(data) if kind == "JSON" else data

    try:
        page.goto(
            "http://127.0.0.1:"
            + os.getenv("PORT", "3000")
            + "/?view=desktop&page=reconstruction",
            wait_until="domcontentloaded",
        )
        archive = page.locator(".xfr input[type=file]").first
        archive.set_input_files(root / "test.gz")
        btn("Export CSV").wait_for()
        page.screenshot(path=str(root / "review.png"))
        page.get_by_label("Comparison archive").set_input_files(root / "other.gz")
        page.get_by_text("Δ A − B", exact=True).wait_for()
        page.locator(".eng-limits input[name=target]").fill("145")
        btn("Apply settings").click()
        assert "Within settings" in page.locator(".eng").inner_text()
        out = export("JSON")
        assert (
            out["primary"]["contacts"][0]["peakG"] == 1.3
            and len(out["primary"]["gates"]) == 2
        )
        assert any(x["delta"] == -10 for x in out["comparison"])
        assert "A - B" in export("CSV")
        page.get_by_label("Comparison method").select_option("route")
        page.get_by_label("Comparison archive").set_input_files(root / "other.gz")
        page.locator(
            'svg[aria-label="Horizontal separation over normalized distance"]'
        ).wait_for()
        route = export("JSON")["route"]
        assert len(route["rows"]) == 101 and abs(route["verticalRmsFt"] - 10) < 0.001
        assert "Aligned route" in export("CSV")
        print("Route alignment passed", route["verticalRmsFt"])
        page.locator(".eng-time").first.click()
        btn("Takeoff & Landing").click()
        for inp, v in zip(
            page.locator(".xfr input[type=number]:visible").all(),
            ["0", "0", "0", ".03", "45"],
        ):
            inp.fill(v)
        btn("Engineering Review").click()
        assert export("JSON")["primary"]["contacts"][0]["thresholdM"] > 300
        print("Simulator package, approach, runway, comparison & exports passed")

        def samplefile(name, icao, count, age):
            lines = [
                json.loads(x)
                for x in gzip.decompress((root / "test.gz").read_bytes()).splitlines()[
                    :-1
                ]
            ]
            lines[0].update(aircraftIcao=icao, startedAt=lines[0]["startedAt"] - age)
            for i, row in enumerate(lines[1:]):
                row["at"] -= age
                t = row["telemetry"]
                t.update(
                    aircraftIcao=icao,
                    engineCount=count,
                    navLateralValid=1,
                    navVerticalValid=1,
                    navDeviationDots=math.cos(i / 30),
                    glideslopeDeviationDots=0.6,
                    gearRetractable=int(count > 1),
                    airDensity=1.1,
                    localVx=65,
                    liftN=5500,
                    dragN=550,
                    wheelX0=-2,
                    wheelX1=2,
                    wheelRadius0=0.3,
                    wheelRadius1=0.3,
                    wheelDeploy0=1,
                    wheelDeploy1=1,
                    wheelGround0=int(i >= 1250),
                    wheelGround1=int(i >= 1251),
                )
                for j in range(count):
                    t[f"engFlow{j}"] = 0.1 + j * 0.02
                    t[f"engThrust{j}"] = 10000 + j * 100 + math.sin(i / 20) * 300
                    t[f"engEgt{j}"] = 450 + j * 8 + math.cos(i / 30) * 8
            data = "".join(json.dumps(r) + "\n" for r in lines).encode()
            data += (
                json.dumps(
                    dict(
                        type="end",
                        samples=1451,
                        reason="test",
                        crc32="%08x" % zlib.crc32(data),
                    )
                ).encode()
                + b"\n"
            )
            (root / name).write_bytes(gzip.compress(data))

        for name, ac, count, age in [
            ("quad.gz", "A346", 4, 0),
            ("single.gz", "C172", 1, 0),
            ("old.gz", "A346", 4, 3000000),
            ("older.gz", "A346", 4, 6000000),
        ]:
            samplefile(name, ac, count, age)
        btn("FLIGHT ANALYTICS").click()

        def fbtn(name):
            return page.locator(".fs aside").get_by_role(
                "button", name=name, exact=True
            )

        archive.set_input_files(root / "single.gz")
        page.locator(".fs-main header small").first.get_by_text(
            "C172", exact=False
        ).wait_for()
        fbtn("Propulsion Analysis").click()
        assert (
            "Engine 1 · Thrust" in page.locator(".fs-main").inner_text()
            and "Engine 2 ·" not in page.locator(".fs-main").inner_text()
        )
        archive.set_input_files(root / "quad.gz")
        page.locator(".fs-main header small").first.get_by_text(
            "A346", exact=False
        ).wait_for()
        buttons = page.locator(".fs aside button").all()[:13]
        assert len(buttons) == 13
        for button in buttons:
            label = button.inner_text()
            button.click()
            assert page.locator(".fs-main h2").inner_text() == label
            if label == "Propulsion Analysis":
                assert "Engine 4 · Thrust" in page.locator(".fs-main").inner_text()
            if label == "Landing Analysis":
                assert "Right minus left" in page.locator(".fs-main").inner_text()
        fbtn("Flight Performance").click()
        page.locator(".fs-trace svg").first.click(position={"x": 140, "y": 60})
        btn("Start at cursor").click()
        page.locator(".fs-main").get_by_text(
            "Selected interval only", exact=False
        ).first.wait_for()
        btn("Full range").click()
        fbtn("Set runway").click()
        for inp, v in zip(
            page.locator(".xfr input[type=number]:visible").all(),
            ["0", "0", "0", ".03", "45"],
        ):
            inp.fill(v)
        btn("FLIGHT ANALYTICS").click()
        page.locator(".fs-settings summary").click()
        page.locator(".fs input[name=target]").fill("145")
        btn("Apply review").click()
        page.locator(".fs-settings summary").click()
        fbtn("Approach Analysis").click()
        page.screenshot(path=str(root / "flight.png"))
        fbtn("Flight Comparison").click()
        base = page.get_by_label("Analysis baseline")
        base.set_input_files(root / "old.gz")
        page.locator(".fs").get_by_text("A − B", exact=True).wait_for()
        page.get_by_label("Analysis comparison").select_option("route")
        base.set_input_files(root / "old.gz")
        page.locator(".fs").get_by_text(
            "Route separation · 101 stations", exact=True
        ).wait_for()
        page.get_by_label("Analysis comparison").select_option("history")
        base.set_input_files([root / "old.gz", root / "older.gz"])
        page.get_by_text("2 flights · 95% confidence intervals", exact=True).wait_for()
        for ext in ("JSON", "CSV"):
            with page.expect_download() as d:
                btn("Study " + ext).first.click()
            txt = d.value.path().read_text()
            if ext == "JSON":
                doc = json.loads(txt)
                assert (
                    len(doc["groups"]) == 13
                    and len(doc["comparison"]["trends"]) > 4
                    and doc["engineCount"] == 4
                )
                assert (
                    next(
                        x["value"]
                        for x in doc["groups"][7]["measures"]
                        if "Right minus left" in x["name"]
                    )
                    == 100
                )
            else:
                assert "Baseline" in txt and "Engine 4" in txt
        fbtn("Engineering Reports").click()
        btn("Report preview").click()
        page.pdf(path=str(root / "assessment.pdf"), format="A4")
        assert (root / "assessment.pdf").stat().st_size > 20000
        print(
            "13 analysis panels, segment, runway, 3 comparisons, C172 and A346, CSV/JSON/PDF passed"
        )
        assert not errors, errors
    finally:
        b.close()
