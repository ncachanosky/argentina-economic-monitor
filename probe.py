import asyncio, os, json
from playwright.async_api import async_playwright
async def main():
    res = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(accept_downloads=True, locale="es-AR")
        pg = await ctx.new_page()
        # analytics requests and their answers (checks the GoatCounter tag)
        net = []
        pg.on("response", lambda r: net.append(f"{r.status} {r.url[:160]}") if ("goatcounter" in r.url or "zgo.at" in r.url) else None)
        pg.on("requestfailed", lambda q: net.append(f"FAILED {q.url[:160]} {q.failure}") if ("goatcounter" in q.url or "zgo.at" in q.url) else None)
        for i, url in enumerate(os.environ["URLS"].split()):
            try:
                r = await pg.goto(url, wait_until="load", timeout=60000)
                await pg.wait_for_timeout(5000)
                res[url] = {"status": r.status if r else None, "title": await pg.title(), "html": (await pg.content())[:400]}
                # full rendered page, its text and a full-page screenshot, for reading JS-built sites
                open(f"page{i}.html", "w").write(await pg.content())
                open(f"page{i}.txt", "w").write(await pg.inner_text("body"))
                await pg.set_viewport_size({"width": 1400, "height": 900})
                await pg.screenshot(path=f"page{i}.png", full_page=True)
            except Exception as e:
                if "Download is starting" in str(e):
                    async with pg.expect_download(timeout=60000) as d:
                        await pg.evaluate(f"window.location.href = {json.dumps(url)}")
                    dl = await d.value; await dl.save_as(f"file{i}_" + dl.suggested_filename)
                    res[url] = {"download": dl.suggested_filename, "size": os.path.getsize(f"file{i}_" + dl.suggested_filename)}
                else:
                    res[url] = {"error": str(e)[:300]}
        # a file fetched with the page's cookies
        for i, url in enumerate(os.environ["URLS"].split()):
            r = await ctx.request.get(url)
            res[url]["request_with_cookies"] = r.status
        res["cookies"] = [c["name"] for c in await ctx.cookies()]
        res["analytics"] = net
        await b.close()
    json.dump(res, open("probe.json", "w"), indent=1)
    print(json.dumps(res, indent=1))
asyncio.run(main())
