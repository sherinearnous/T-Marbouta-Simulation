"""Selected 11 November 2026 receipt totals in LBP, grouped by modeled route."""

# The IDs are order numbers printed on the checks. Each check is a single
# modeled ticket, even if it includes multiple portions.
RECEIPTS = {
    "sandwich": {47:600_000, 201:500_000, 222:500_000, 158:500_000},
    "platter": {112:900_000, 116:950_000, 140:1_250_000},
    "hot_drink": {92:750_000, 187:1_440_000, 189:600_000, 66:1_150_000, 57:900_000},
    "hot_cold": {93:450_000, 137:1_350_000, 206:450_000, 142:450_000, 211:450_000},
    "mixed": {80:1_850_000, 107:1_150_000, 175:3_050_000},
    "cold": {83:225_000, 122:400_000},
    "drinks": {52:200_000, 193:100_000},
}
LBP_PER_USD = 90_000
RECEIPT_MENU = {route:len(checks) for route,checks in RECEIPTS.items()}
MEAN_LBP = {route:sum(checks.values())/len(checks) for route,checks in RECEIPTS.items()}
MEAN_LBP.update(cold_drink=MEAN_LBP["cold"]+MEAN_LBP["drinks"],
                fries=350_000,
                manakish=(sum(RECEIPTS["sandwich"].values())+sum(RECEIPTS["platter"].values()))/7)
PRICE_BASIS = {
    **{route:f"Mean of {len(checks)} receipt totals" for route,checks in RECEIPTS.items()},
    "cold_drink":"Sum of cold-only and drink-only receipt means",
    "fries":"French fries line on order 80",
    "manakish":"Hot-only receipt mean used as a proxy",
}
