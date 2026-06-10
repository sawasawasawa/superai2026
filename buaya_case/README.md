# 🐊 Relevnt — cute crocodile case for the DJI Mic Mini  (v2: top-load + clip-latch)

A 3D-printable mascot case that turns the **DJI Mic Mini transmitter** into the Relevnt
pendant. Parametric (Python + trimesh CSG), watertight, single piece, print-ready.

![preview](BUAYA_preview.png)
![fit](BUAYA_fit_section.png)

## How it works
- **Slot the mic in from the TOP.** The top is a clean open channel — nothing overhangs
  it, so the transmitter drops straight down (no flexing/breaking the print).
- **The mic's own CLIP latches it.** The case back is a **thin 1.6 mm panel with open air
  behind it** — lower the mic and its clip clamps the panel's top edge → tight latch.
  No tight gripping pocket needed; the clip holds it.
- **Eyes on the top corners, over the LEDs.** Each eye has a **pupil bore** so the mic's
  status lights glow through the pupils. (Tune `EYE_X/EYE_Z` to match the real LED spots.)
- **Croc face on the front:** big eyes, a muzzle with nostrils, a smiley mouth + teeth.
- **Flat base, no tail** → clean to print. Buttons via side windows, USB-C via a bottom slot.

## The hardware
DJI Mic Mini **transmitter**: `26.55 × 26.06 × 15.96 mm (L×W×H)`, ~10 g.
([DJI specs](https://www.dji.com/mic-mini/specs))

| TX feature | Location | Case provision |
|---|---|---|
| Mic intake | top | open top channel (also the insertion slot) |
| Power + Link buttons | side | tall windows on **both** sides |
| USB-C | bottom | rounded bottom slot (~11 × 6 mm) |
| Status LEDs | front/upper | **pupil bores** in the eyes |
| Clip | back | **thin back panel**, open behind → clip clamps it |

Pocket = TX **+0.6 mm per side** (slide fit). Walls stop ~3 mm below the mic top so the
lit top corners are exposed for the eyes.

## Files
- **`BUAYA_DJI_MicMini_Case.stl`** — the printable model (watertight, single solid)
- `croc_case.py` — parametric source (all dims at the top — tweak & re-run)
- `preview.py` / `sections.py` — preview + fit cross-section renderers
- `BUAYA_preview.png` / `BUAYA_hero.png` / `BUAYA_fit_section.png` — renders

## Print settings
- **Material:** PLA (cute) or **PETG** (tougher for a worn pendant)
- **Layer:** 0.2 mm · **Walls:** 3 · **Infill:** 15 %
- **Orientation:** upright (flat base on the bed). Front face vertical = crisp.
- **Supports:** light, **only under the eyes + snout** (the forward overhangs). Everything
  else (open top, side windows, back panel, USB slot) prints support-free.
- **Glow-eyes option:** print the body in green, and (optional) drop a tiny clear/translucent
  bead into each pupil bore — or just leave the bores open so the LEDs shine through.
- ~6.4 cm³ (~8 g PLA)

## 2-part option (if you want it)
The model is one piece. If you'd rather print/finish separately, the natural split is the
**front face-plate** (eyes + muzzle) from the **cradle** — ask and I'll add locating pins +
a snap so the face clips on (e.g. for two-colour eyes). Single piece is recommended.

## Tune the fit (edit top of `croc_case.py`, re-run)
```
./.venv-cad/bin/python buaya_case/croc_case.py     # STL + preview
./.venv-cad/bin/python buaya_case/sections.py      # fit cross-section
```
- Mic too tight / loose → `CLEAR` (0.6 default; try 0.4–0.8).
- **Clip won't grip / grips too hard → `BACK_T`** (1.6 default) to match your clip's gap.
- Pupils don't sit over the LEDs → move `EYE_X`, `EYE_Z`.
- Want a lanyard loop too → set `ADD_BAIL = True`.

> The croc styling is built from CSG primitives (rounded body + domed eyes + muzzle +
> teeth), so it's "chunky-cute," not sculpted. For a hand-sculpted finish, import the STL
> into Blender and sculpt the face — the fit pocket and clip panel stay valid.
