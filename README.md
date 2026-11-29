# T-Marbouta Simulation Lab

Run .\run.bat on Windows or bash run.sh on macOS/Linux, then open [the local simulator](http://127.0.0.1:8000). Python 3.11+ and a WebGL browser are required. The package includes the built interface. To rebuild it, run npm install and npm run build in ui/ with Node.js 20.19+ or 22.12+.

## Host a shareable demo

Put the contents of the extracted T-Marbouta folder in a Git repository. Keep the included ui/dist folder so the server can serve the built interface. Point a Python Web Service at the folder containing api.py and requirements.txt.

| Host setting | Value |
|---|---|
| Build command | pip install -r requirements.txt |
| Start command | uvicorn api:app --host 0.0.0.0 --port $PORT |
| Environment variable | TM_WORKSPACE_MODE=browser |

Share the public HTTPS link assigned by the host. In browser workspace mode, each visitor’s model inputs and scenarios are saved in that browser. Open the deployed site to enter its inputs. The local installation’s saved workspace does not appear on the hosted address. Export reports you need to keep, since reports are held by the running server.

## Enter, apply and save inputs

1. Open **Input Analyzer**. Choose a variable, pick its units, then paste observations or import a column from your CSV.
2. Select **Fit variable**. Under **Fit criterion**, choose square error, KS, chi-square, AIC, or BIC. **Best fit** uses the highest-ranked scored candidate for that criterion. You can also select a candidate directly or use an empirical, fixed, or manual value.
3. Press **Apply to model**. The active expression appears immediately in **Model setup → Model inputs** and is used on the next run. Model setup also lets you save a value directly.
4. Use **Save workspace** for an immediate save. The simulator also autosaves observations, applied distributions, model settings and saved scenarios. Reopen the same installation to resume. The app stores the workspace in a local file beside the launcher, with a browser copy for recovery. Run reports, replication detail and the latest animated replay reopen from the same browser. Export report data for a portable copy. PDF and spreadsheet exports use the current server session.

The first launch opens with empty timing inputs. A run requires the timings used by the configured routes. An applied hourly arrival profile can also supply arrivals.

Click a chart or its expand button to open a larger view. In an expanded chart with two numeric axes, set the number of **X-axis labels** and **Y-axis labels** independently. Pinch with two fingers over the plot to zoom around the pointer. You can also drag over an area or enter exact bounds. **Reset zoom** restores the original range.

Set **Model setup → Arrival & routing → Arrival group mix** to model 1–12 people per arrival. For example, weights of 70 for one person and 30 for two people produce a 70%/30% mix of solo arrivals and pairs. The cashier processes one order per party. With **Model setup → Resources & seating → Borrow chairs from nearby tables** enabled, a group can add up to two available chairs to a table and sit together. The playback moves those same chairs to the group’s table and returns them after dining.

## Model scope

The baseline has **one cashier**, **one grill worker**, **one fryer worker**, **one assembly/toasting worker**, **one cold-station employee** and **one drink-station employee**. One cashier transaction covers ordering and payment. Hot and cold work can proceed in parallel. Drink preparation follows the required food, and the completed order is handed over. Cold Station prep uses its applied distribution and defaults to zero minutes when unset. Tables are seating inventory, with 20 indoor and 100 seats in the outdoor area. A table becomes available when its customer exits.

In **Model setup → Resources & seating**, **Simultaneous orders per worker** defaults to 3 for grill, 6 for frying, 3 for assembly/toasting and 1 at the other stations. Each order runs for its sampled service time once a slot opens. Worker counts and shifts determine total available slots and payroll tracks workers. Failure removes one worker's slots from availability for new starts while work already in progress can finish.

| Input | Meaning |
|---|---|
| Interarrivals | Gap between arrivals |
| Payment at cashier | Combined ordering and paying time |
| Grill prep | Service duration at the grill |
| Fry prep | Service duration at the fryer |
| Assembly / toasting prep | Service duration at assembly |
| Drink prep | Beverage service duration |
| Dining | Time seated |
| Dispose customers | Exit event and count |

## Run, compare and review

- **Simulation** starts at the configured service hours and plays the event log. Station views show live queue counts and worker status. Use drag to orbit, Shift+drag to pan, the wheel to zoom, or the Full screen button. Customers follow visual paths around counters and furniture.
- **Scenarios** captures your current Model setup. Enter a name and press **Save current setup** after changing worker counts. The first saved row is the baseline. **Replay** animates the worker counts in that row.
- **Reports** contains **Run Findings**, **Category Overview**, and **Category by Replication**. Categories group entity, process, queue, resource and user statistics. Exports include HTML, PDF, Excel and CSV for simulation results. Findings record disposal counts, waiting and the busiest measurements for each run. The report structure follows the [Arena User’s Guide](https://karenrempel.com/wp-content/uploads/2019/09/Arena-Users-Guide.pdf).

## Files and verification

| Directory | Purpose |
|---|---|
| engine/ | Event calendar, customer routing, queues and resource measurement |
| analyzer/ | Distribution fitting and the arrival-rate estimator |
| reports/ | Replication aggregation and output formats |
| scenarios/ | Scenario comparison, sensitivity, optimization and validation |
| ui/ | React and Three.js replay, built UI and replay tests |

Run python -m unittest discover -v from the project folder. Run npm test from ui/ for replay and path checks. The optional TM_WORKSPACE_STATE environment variable sets an alternate local workspace file.

Read [model assumptions](ASSUMPTIONS.md) and the [data dictionary](DATA_DICTIONARY.md) for the scope of timings and report findings.

