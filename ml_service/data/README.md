# Crop recommendation dataset

`crop_recommendation.csv` is the Crop Recommendation Dataset by Atharva Ingle:

- Source: <https://www.kaggle.com/datasets/atharvaingle/crop-recommendation-dataset>
- License: Apache 2.0 (as listed by the dataset publisher)
- License text: [`LICENSE`](./LICENSE)
- Dataset fields: soil N, P, K, temperature, humidity, soil pH, rainfall, and crop label

The publisher describes the dataset as augmented from Indian rainfall, climate, and
fertilizer data. It is a prototype training source, not a field-validated agronomy
guide, and is not used by the current regional crop shortlist. The publisher does
not define a consistent time period for the rainfall feature or measurement units
for N/P/K; those inputs may not be directly comparable to every soil report or
local climate record.

## District and season crop history

`district_season_crop_production.csv.gz` is a compressed copy of the DES/APY
district-wise, season-wise crop-production resource, downloaded from the India
Data Portal mirror:

- Government catalog: <https://www.data.gov.in/catalog/district-wise-season-wise-crop-production-statistics-0>
- Resource mirror: <https://ckandev.indiadataportal.com/dataset/f2bbc28c-6c7c-462b-9064-ea4c4213d466/resource/f980409d-49a2-42ae-9eb0-182365005c04/download/crop-wise-area-production-yield.csv>
- Observed schema: crop-year, state and district names/codes, crop/type, season, area, production, and yield with units
- Observed coverage: 455,359 rows, 34 states/UTs, 740 state-district pairs, 115 crop labels, crop-years 1997–98 through 2022–23
- Observed seasonal labels include Kharif, Rabi, Summer, Autumn, Winter, Whole Year, and Total

The records describe reported district production; they do not contain farm-level
soil tests, water sources, or farm identifiers. For app context, Zaid is paired
with the source's Summer rows. Total and Whole Year records are not used for a
season-specific lookup, and blank or non-positive production records are
excluded. The current recommendation shortlist ranks crops by their median annual
district yield over the latest five available district crop-years, and requires
at least three positive crop-year observations. Soil N/P/K and pH are optional
and are not used in this ranking. High-water-demand crops are omitted when no
water source or irrigation is recorded; the dataset does not report seasonal
water quantity.

This is a regional historical shortlist, not a farm-specific suitability score,
causal soil/water-to-yield relationship, or future yield prediction. Historical
yield should not be compared as a guarantee of farm outcomes or profitability.
The current bundled records end in crop-year 2022–23, so users should confirm
that the data is sufficiently current for local decisions.

The government catalog returned HTTP 403 during retrieval; the mirror download
was successful. Verify current catalog attribution and license metadata before
redistributing the dataset or deploying it outside this project.
