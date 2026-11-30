# Closed biological system designer

A browser tool that computes steady-state mass balances for four kinds of system and flags imbalances.

Status: version 0.1.0. Not hosted. Open `web/index.html` locally, or serve the `web/` folder with GitHub Pages.

## Systems

| Tab | Computes | Warns when |
|---|---|---|
| Crew life support | Crop area to meet oxygen demand, take up carbon dioxide, and supply food | The areas for the two gases differ by more than 5 percent; the available area falls short |
| Recirculating aquaculture | TAN production, biofilter flow and media volume, oxygen demand, carbon dioxide and solids production, nitrate level | No water exchange is entered; nitrate exceeds a limit |
| Aquaponics | Nitrogen released by fish and the plant area that takes it up | Plants take up only part of the nitrogen; the plant area exceeds supply |
| Hydroponics | Daily light integral, lighting energy, expected biomass, water lost | Harvest water and discharge exceed make-up water |

Each tab has a Load example values button. The page states which example values come from a published source and which are arbitrary.

## Design report

Print design report produces a document with the project name, the balance, warnings, every input entered, the inputs left blank, the method for that system, and the limits of the calculation. Use the browser's print dialog to save it as a PDF.

## How it is checked

`web/designer.js` is a JavaScript port of functions in the `closedloop`, `rasbudget`, and `hydroloop` Python packages. `tests/test_designer.py` runs it under Node and compares every output with the Python function it ports. The recirculating aquaculture tab reproduces the published flow of 2,453,333 litres per day for the Losordo and DeLong example.

```
pip install pytest
PYTHONPATH=../closedloop/src:../rasbudget/src:../hydroloop/src pytest
```

The tests need Node and the three Python packages.

## Limits

- Steady state only. No dynamics, start-up, or failure cases.
- The warnings cover a few common imbalances. They are not a design review.
- Default oxygen, carbon dioxide, and solids coefficients on the aquaculture tab are published design values. Every other parameter is a user input.

## License

MIT.
