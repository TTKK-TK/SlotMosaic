# Browser acceptance

The test launches a fresh Chromium context with Playwright and opens the same HTML, JavaScript worker and Wasm binary as a visitor. The default command starts a loopback server on a free port and stops it on completion. Node 20 or newer is required.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx --no-install playwright install chromium
node tools/browser-smoke.mjs
```

| Optional environment variable | Effect |
| --- | --- |
| `PORT` | Choose the local test server port. The default `0` requests a free port. |
| `SLOTMOSAIC_TEST_URL` | Exercise an existing deployment without starting a server. The local test fixtures must match the deployed version. |
| `BROWSER_BIN` | Use an existing Chromium executable. |
| `PLAYWRIGHT_MODULE` | Use an existing Playwright installation. |
| `SLOTMOSAIC_SCREENSHOT_DIR` | Save the 1360 × 940 desktop and 390 × 844 mobile screenshots. |

## Outcomes exercised

| Interaction | Assertion |
| --- | --- |
| Open the maintenance example | 16 meetings across five rooms, three moves, preference 12, and an identical proven lower bound. Each placement is checked against the scenario. |
| Close and reopen the optics room | Closing Monday’s second period changes the campus result from 0 moves / 3 points to 3 / 12. Reopening restores 0 / 3. Undo and rebasing are checked with exported references. |
| Inspect the repair | The change list selects the associated course and teaching day. Grid and list views agree with the course panel. |
| Explain the impossible example | The three-course conflict is irreducible. Each of the three possible one-course deletions is uploaded and solved independently through the UI. |
| Use one search node | The status is unknown, the result has no schedule, and CSV/calendar export is unavailable. Restoring the normal budget recovers the optimum. |
| Import and recover | Upload a named JSON file, then invalid syntax and a structurally invalid document. The existing timetable survives both errors, and a fresh valid file loads afterward. |
| Download files | Read actual JSON, CSV and iCalendar downloads. Check the witness, 16 course rows, 16 distinct calendar event IDs, room locations, date offsets, multi-period end times and 75-octet line folding. |
| Use a small screen | At 320 and 390 CSS pixels the document fits the viewport, the grid scrolls horizontally within its panel, and the list and day controls respond to touch. |

The captured desktop image comes from the default example during this run. Local files, synthetic teaching data and public same-origin assets were used. The checker fails on page errors or any observed HTTP request outside same-origin GETs. The narrow viewports use Chromium touch emulation.

![The solved optical-room maintenance example shown in Chromium](preview.png)
