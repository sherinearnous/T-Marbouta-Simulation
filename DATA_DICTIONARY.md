# T-Marbouta data dictionary

All model durations are stored in minutes. The analyzer converts observations supplied in seconds, minutes or hours. Reports state the selected time unit.

| Variable | Model definition |
|---|---|
| Interarrivals | Time between customer arrivals or a user-applied hourly rate profile |
| Payment at cashier | A single duration covering ordering and paying |
| Grill prep | Time occupying a grill worker |
| Fry prep | Time occupying a fryer worker |
| Assembly / toasting prep | Time occupying an assembly/toasting worker |
| Drink prep | Time occupying a drink-station worker |
| Dining | Time occupying the assigned table |
| Dispose customers | Number of admitted customers who leave during the reporting window |

A distribution applied in Input Analyzer becomes the active model value. Changing raw observations or fitting options changes the analysis draft. Press **Apply to model** to activate the resulting distribution. The workspace stores raw observations, units, model values and scenarios locally.

## Reporting conventions

- **Entity** reports party counts, time in system, time waiting, value-added time and work in process, including breakdowns by configured group size. **People arrived**, **People disposed** and **People unfinished** count individuals.
- **Process** includes the documented variables above. Duration rows give applicable waiting, service and total time. The arrival and dispose sections include counts.
- **Queue** includes mean time waiting and the time-average number waiting. Observed minima and maxima come from the underlying events.
- **Resource** covers the six staffed stations. Number busy and number scheduled count order slots. Workers scheduled counts employees. All three are time-weighted. Scheduled utilization divides busy slot time by scheduled slot time. Number seized counts service starts.
- **Seat occupancy** is the time-average occupied share of all physical seats. **Table utilization** is the time-average share of arrangements with at least one diner. **Seat turns** counts seats released; **table turnover** counts arrangements becoming completely empty. Seating starts identify specific zero-based seat indices in the event log.
- **Chair loans** counts individual chairs borrowed. **Parties borrowing chairs** counts groups that used at least one borrowed chair. The chair_borrowed and chair_returned replay events identify both tables and the source and target seat indices.
- **Gross revenue (LBP/USD)** is the sum of fulfilled ticket prices within the reported cohort. Receipt pricing uses route-level means and the conversion of 90,000 LBP per USD. Staff, food, table and lost-sales cost inputs are in USD.
- **Run Findings** includes customer dispositions, mean and P95 wait, the share exceeding the wait target, the most utilized resource, the largest observed queue and unfinished demand.
- **Category Overview** shows the average, 95% half width, lowest/highest replication average and observed extremes. **Insufficient** indicates fewer than two independent observations for an interval. **Category by Replication** shows the corresponding values for a selected replication.

