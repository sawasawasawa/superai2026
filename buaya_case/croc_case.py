#!/usr/bin/env python3
"""
Relevnt v2 — cute crocodile case for the DJI Mic Mini transmitter.
TOP-LOAD + CLIP-LATCH edition.

Hardware (official DJI spec): transmitter 26.55 x 26.06 x 15.96 mm (L x W x H), ~10 g.
  - Power + Link buttons  -> SIDE      - Mic intake -> TOP
  - USB-C charging        -> BOTTOM    - Status LEDs -> FRONT (upper)
  - Magnetic clip         -> BACK

How it works (per Kuan's spec):
  * The mic SLOTS STRAIGHT DOWN through a clean open-top channel (nothing overhangs it).
  * The mic's own CLIP clamps the case's THIN BACK PANEL (open air behind it) -> tight latch.
    No tight gripping pocket needed; the clip does the holding.
  * The croc FACE is on the FRONT: eyes on the upper corners (pupil bores let the
    status LEDs glow through), snout + nostrils + smiley mouth with teeth.
  * Flat base (no tail) for clean printing.  Buttons via side windows, USB via bottom slot.

Coordinate frame (mm):  X = width, Y = depth (+Y front / -Y back), Z = height (+Z up)

Run:   ./.venv-cad/bin/python buaya_case/croc_case.py
Out:   BUAYA_DJI_MicMini_Case.stl  +  BUAYA_preview.png
"""
import numpy as np
import trimesh
from trimesh.creation import box, icosphere, cylinder, cone, annulus
from trimesh.transformations import rotation_matrix as rot

# ----------------------------------------------------------------------------
# PARAMETERS  (tweak, re-run)
# ----------------------------------------------------------------------------
TX_W, TX_D, TX_H = 26.06, 15.96, 26.55     # DJI Mic Mini transmitter (X, Y, Z)
CLEAR        = 0.6                          # slide-fit clearance per side (top-load)
WALL_FRONT   = 2.0                          # front face thickness
WALL_SIDE    = 2.4
WALL_BOTTOM  = 2.6
BACK_T       = 1.6                          # THIN clampable back panel (mic clip grabs this)
WALL_TOP_Z   = 26.0                         # walls stop here -> top channel open above, lit
                                            # top corners of the mic exposed
CORNER_R     = 4.0
ADD_BAIL     = False                        # off by default (clip is the attachment)

# eye / LED alignment — adjust after a test fit so pupils sit over the real LEDs
EYE_X, EYE_Z, EYE_R = 8.5, 23.5, 5.7       # upper-front corners (peek above the rim)
PUPIL_R          = 1.6

# derived pocket
POCK_W = TX_W + 2 * CLEAR
POCK_D = TX_D + 2 * CLEAR
POCK_H = TX_H + 2 * CLEAR
SHELL_W = POCK_W + 2 * WALL_SIDE
SHELL_D = POCK_D + WALL_FRONT + BACK_T
POCK_Y0, POCK_Y1 = -POCK_D / 2, POCK_D / 2     # pocket centred on y=0
BODY_YB = POCK_Y0 - BACK_T                      # back face (panel outer)
BODY_YF = POCK_Y1 + WALL_FRONT                  # front face
BODY_CY = (BODY_YB + BODY_YF) / 2
TX_TOP  = WALL_BOTTOM + TX_H

# ----------------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------------
def rounded_box(size, r, center=(0, 0, 0)):
    sx, sy, sz = size
    r = min(r, sx / 2 - 0.1, sy / 2 - 0.1, sz / 2 - 0.1)
    sph = icosphere(subdivisions=2, radius=r)
    pts = [sph.vertices + np.array((dx*(sx/2-r), dy*(sy/2-r), dz*(sz/2-r)))
           for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)]
    hull = trimesh.Trimesh(vertices=np.vstack(pts)).convex_hull
    hull.apply_translation(center)
    return hull

def cyl(radius, height, axis='z', center=(0, 0, 0), sections=48):
    c = cylinder(radius=radius, height=height, sections=sections)
    if axis == 'x': c.apply_transform(rot(np.pi/2, [0, 1, 0]))
    elif axis == 'y': c.apply_transform(rot(np.pi/2, [1, 0, 0]))
    c.apply_translation(center); return c

def sph(radius, center, subd=3):
    s = icosphere(subdivisions=subd, radius=radius); s.apply_translation(center); return s

def cone_at(radius, height, center, axis='z', flip=False, sections=24):
    k = cone(radius=radius, height=height, sections=sections)
    if flip: k.apply_transform(rot(np.pi, [1, 0, 0]))
    if axis == 'y': k.apply_transform(rot(np.pi/2, [1, 0, 0]))
    elif axis == 'x': k.apply_transform(rot(np.pi/2, [0, 1, 0]))
    k.apply_translation(center); return k

def capsule_x(length, radius, center):
    """A horizontal rounded slot/peg along X (for the mouth + side windows)."""
    parts = [cyl(radius, length, axis='x', center=center)]
    for s in (-1, 1):
        parts.append(sph(radius, (center[0] + s*length/2, center[1], center[2])))
    return trimesh.boolean.union(parts)

# ----------------------------------------------------------------------------
# 1) SHELL
# ----------------------------------------------------------------------------
body = rounded_box((SHELL_W, SHELL_D, WALL_TOP_Z), CORNER_R,
                   center=(0, BODY_CY, WALL_TOP_Z / 2))

# ----------------------------------------------------------------------------
# 2) FACE FEATURES  (unioned, all on the FRONT so the top stays clear)
# ----------------------------------------------------------------------------
feats = []
# eyes: domes on the upper-front corners (over the LEDs)
EYE_CL = (-EYE_X, BODY_YF - 0.5, EYE_Z)
EYE_CR = ( EYE_X, BODY_YF - 0.5, EYE_Z)
feats += [sph(EYE_R, EYE_CL), sph(EYE_R, EYE_CR)]
# snout / muzzle: a big rounded bump filling the lower-mid face, juts forward
SNOUT_Z = 10.5
feats.append(rounded_box((20, 8.5, 13), 3.6, center=(0, BODY_YF + 2.2, SNOUT_Z)))
# nostrils: two bumps near the snout tip (top-front of the muzzle)
feats += [sph(1.7, (-3.6, BODY_YF + 5.8, SNOUT_Z + 3.6)),
          sph(1.7, ( 3.6, BODY_YF + 5.8, SNOUT_Z + 3.6))]

body = trimesh.boolean.union([body] + feats)

# ----------------------------------------------------------------------------
# 3) CUTS  (pocket / open top / clip clearance / windows / USB / mouth / pupils)
# ----------------------------------------------------------------------------
cuts = []
# main pocket -> open TOP channel (extends way past the top so insertion is clear)
pocket = box(extents=(POCK_W, POCK_D, POCK_H + 80))
pocket.apply_translation((0, 0, WALL_BOTTOM + (POCK_H + 80) / 2))
cuts.append(pocket)

# side button windows (BOTH sides) — tall rounded windows, clip does the retention
for sgn in (-1, 1):
    cuts.append(rounded_box((WALL_SIDE + 9, 9.0, 15.0), 3.2,
                            center=(sgn * (POCK_W/2 + WALL_SIDE/2), 0, WALL_BOTTOM + TX_H*0.55)))

# bottom USB-C slot (~11 x 6 mm), no tail in the way
cuts.append(rounded_box((11.0, 6.0, WALL_BOTTOM + 6), 2.6, center=(0, 0, WALL_BOTTOM/2)))

# smiley mouth: a wide rounded slot cut through the muzzle front (decorative + vent)
cuts.append(rounded_box((15.0, WALL_FRONT + 9, 3.2), 1.5, center=(0, BODY_YF + 1.5, 7.4)))

# pupil bores: thin holes from each eye back into the pocket-front -> LED light pipe
for ex, _, ez in (EYE_CL, EYE_CR):
    cuts.append(cyl(PUPIL_R, 14, axis='y', center=(ex, BODY_YF, ez)))

body = trimesh.boolean.difference([body] + cuts)

# ----------------------------------------------------------------------------
# 4) TEETH (+ optional bail) added crisp after the cuts
# ----------------------------------------------------------------------------
add = []
for x in np.linspace(-6.5, 6.5, 5):                   # little teeth on the lower lip
    add.append(cone_at(1.4, 3.0, (x, BODY_YF + 2.0, 5.9), axis='z', flip=True))
if ADD_BAIL:
    bail = annulus(r_min=2.6, r_max=4.6, height=4.0)
    bail.apply_transform(rot(np.pi/2, [0, 1, 0]))
    bail.apply_translation((0, BODY_YB + 1.2, WALL_TOP_Z + 4.5))
    add += [bail, cyl(2.6, 7.0, axis='z', center=(0, BODY_YB + 1.2, WALL_TOP_Z + 1.0))]
if add:
    body = trimesh.boolean.union([body] + add)

# ----------------------------------------------------------------------------
# 5) FINALISE + EXPORT
# ----------------------------------------------------------------------------
body.merge_vertices(); body.fix_normals()
out_stl = "buaya_case/BUAYA_DJI_MicMini_Case.stl"
body.export(out_stl)

parts = body.split(only_watertight=False)
bb = body.bounds[1] - body.bounds[0]
print("=== Relevnt v2 — top-load + clip-latch ===")
print(f"watertight : {body.is_watertight} | components: {len(parts)} | faces: {len(body.faces)}")
print(f"volume     : {body.volume/1000:.2f} cm^3  (~{body.volume*1.24/1000:.0f} g PLA)")
print(f"bbox (mm)  : {bb[0]:.1f} W x {bb[1]:.1f} D x {bb[2]:.1f} H")
print(f"TX pocket  : {POCK_W:.2f} x {POCK_D:.2f} (open top)  | TX + {CLEAR}mm/side")
print(f"back panel : {BACK_T} mm thick, open behind  (mic clip clamps this)")
print(f"exported   : {out_stl}")

# ----------------------------------------------------------------------------
# 6) PREVIEW
# ----------------------------------------------------------------------------
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection
tris = body.vertices[body.faces]; n = body.face_normals
base = np.array([0.27, 0.80, 0.42])
def shade(L):
    L = np.array(L, float); L /= np.linalg.norm(L)
    inten = np.clip(n @ L, 0, 1) * 0.75 + 0.28
    return np.hstack([np.clip(base * inten[:, None], 0, 1), np.ones((len(n), 1))])
views = [("FRONT", 8, -90, (0.3,-1,0.5)), ("3/4", 20, -52, (0.6,-0.8,0.6)),
         ("SIDE", 6, 0, (1,-0.2,0.5)), ("TOP", 80, -90, (0.2,-0.3,1))]
fig = plt.figure(figsize=(16, 4.6)); b0, b1 = body.bounds
for i, (nm, el, az, L) in enumerate(views):
    ax = fig.add_subplot(1, 4, i+1, projection="3d")
    ax.add_collection3d(Poly3DCollection(tris, facecolors=shade(L), linewidths=0))
    ax.set_xlim(b0[0], b1[0]); ax.set_ylim(b0[1], b1[1]); ax.set_zlim(b0[2], b1[2])
    try: ax.set_box_aspect((b1-b0)[:3])
    except Exception: pass
    ax.view_init(elev=el, azim=az); ax.set_title(nm, weight="bold"); ax.set_axis_off()
fig.suptitle("Relevnt v2 — top-load, clip-latch, croc face on front", weight="bold")
fig.tight_layout(); fig.savefig("buaya_case/BUAYA_preview.png", dpi=140, bbox_inches="tight")
print("preview    : buaya_case/BUAYA_preview.png")
